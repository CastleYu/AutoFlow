import { MatchType } from './constants.js';

function escapeRegex(str) {
  return str.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function randomAlphaNum(len = 6) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const size = Math.min(32, Math.max(1, Number(len) || 6));
  let out = '';
  for (let i = 0; i < size; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function resolveDynamicToken(token, ctx = {}) {
  const now = ctx.now instanceof Date ? ctx.now : new Date();
  if (token === '$date') {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }
  if (token === '$time') {
    return `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  }
  if (token === '$timestamp') {
    return String(now.getTime());
  }
  if (token === '$rand' || token.startsWith('$rand:')) {
    const len = token.includes(':') ? Number(token.split(':')[1]) : 6;
    return randomAlphaNum(len);
  }
  if (token === '$host' && ctx.url) {
    try {
      return new URL(ctx.url).host;
    } catch {
      return '';
    }
  }
  if (token.startsWith('$query:') && ctx.url) {
    const param = token.slice('$query:'.length);
    try {
      return new URL(ctx.url).searchParams.get(param) ?? '';
    } catch {
      return '';
    }
  }
  return null;
}

function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

function matchIpPattern(url, rawPattern) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const hostname = parsed.hostname;
  const urlPort = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');

  let ipExpr = rawPattern.trim();
  let reqPort = null;
  // Support optional port suffix like 192.168.3.*:8080 or 192.168.3.0/24:8080
  const portMatch = ipExpr.match(/^(.*):(\d+)$/);
  if (portMatch) {
    ipExpr = portMatch[1].trim();
    reqPort = portMatch[2];
    if (urlPort !== reqPort) return false;
  }

  // 1. CIDR e.g. 192.168.3.0/24
  if (ipExpr.includes('/')) {
    const [base, prefixStr] = ipExpr.split('/');
    const baseInt = ipv4ToInt(base);
    const hostInt = ipv4ToInt(hostname);
    const prefix = Number(prefixStr);
    if (baseInt === null || hostInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return false;
    }
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    return (baseInt & mask) === (hostInt & mask);
  }

  // 2. IP range e.g. 192.168.3.10-192.168.3.50
  if (ipExpr.includes('-')) {
    const [startIp, endIp] = ipExpr.split('-').map((s) => s.trim());
    const startInt = ipv4ToInt(startIp);
    const endInt = ipv4ToInt(endIp);
    const hostInt = ipv4ToInt(hostname);
    if (startInt === null || endInt === null || hostInt === null) return false;
    const lo = Math.min(startInt, endInt);
    const hi = Math.max(startInt, endInt);
    return hostInt >= lo && hostInt <= hi;
  }

  // 3. IP wildcard e.g. 192.168.3.*
  if (ipExpr.includes('*')) {
    const expr = '^' + ipExpr.split('*').map(escapeRegex).join('[^.:/]+') + '$';
    try {
      return new RegExp(expr).test(hostname);
    } catch {
      return false;
    }
  }

  // 4. Exact IP/host
  return hostname === ipExpr;
}

function matchKeywordPattern(url, rawPattern) {
  const lowerUrl = url.toLowerCase();
  const terms = rawPattern
    .split('&&')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (terms.length === 0) return false;
  return terms.every((term) => lowerUrl.includes(term));
}

export function matchUrl(url, matchCfg) {
  if (!url || !matchCfg || !matchCfg.pattern) return false;
  const pattern = String(matchCfg.pattern).trim();
  if (!pattern) return false;

  switch (matchCfg.type) {
    case MatchType.EXACT:
      return url === pattern;
    case MatchType.PREFIX:
      return url.startsWith(pattern);
    case MatchType.IP:
      return matchIpPattern(url, pattern);
    case MatchType.KEYWORD:
      return matchKeywordPattern(url, pattern);
    case MatchType.REGEX: {
      try {
        return new RegExp(pattern).test(url);
      } catch {
        return false;
      }
    }
    case MatchType.WILDCARD:
    default: {
      const expr = '^' + pattern.split('*').map(escapeRegex).join('.*') + '$';
      try {
        return new RegExp(expr).test(url);
      } catch {
        return false;
      }
    }
  }
}

export function getRuleUrlMatches(rule) {
  if (Array.isArray(rule?.urlMatches) && rule.urlMatches.length > 0) {
    return rule.urlMatches;
  }
  if (rule?.urlMatch?.pattern) {
    return [rule.urlMatch];
  }
  return [];
}

export function matchRuleUrl(url, rule) {
  const list = getRuleUrlMatches(rule);
  return list.some((m) => matchUrl(url, m));
}

export function findMatchingRules(url, rules, { onlyEnabled = true } = {}) {
  if (!Array.isArray(rules)) return [];
  return rules.filter((rule) => {
    if (onlyEnabled && !rule.enabled) return false;
    return matchRuleUrl(url, rule);
  });
}

export function interpolate(template, variables = [], ctx = {}) {
  if (typeof template !== 'string' || !template.includes('{{')) return template ?? '';
  const map = new Map();
  for (const item of variables) {
    if (item && item.key) map.set(item.key, item.value ?? '');
  }
  return template.replace(/\{\{\s*([a-zA-Z0-9_.:$-]+)\s*\}\}/g, (raw, key) => {
    if (key.startsWith('$')) {
      const dyn = resolveDynamicToken(key, ctx);
      if (dyn !== null) return dyn;
    }
    return map.has(key) ? String(map.get(key)) : raw;
  });
}
