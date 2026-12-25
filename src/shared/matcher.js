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

export function matchUrl(url, matchCfg) {
  if (!url || !matchCfg || !matchCfg.pattern) return false;
  const pattern = String(matchCfg.pattern).trim();
  if (!pattern) return false;

  switch (matchCfg.type) {
    case MatchType.EXACT:
      return url === pattern;
    case MatchType.PREFIX:
      return url.startsWith(pattern);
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

export function findMatchingRules(url, rules, { onlyEnabled = true } = {}) {
  if (!Array.isArray(rules)) return [];
  return rules.filter((rule) => {
    if (onlyEnabled && !rule.enabled) return false;
    return matchUrl(url, rule.urlMatch);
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
