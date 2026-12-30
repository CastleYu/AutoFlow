// src/shared/constants.js
var StorageKey = class {
  static RULES = "af_rules";
  static SETTINGS = "af_settings";
  static LOGS = "af_logs";
  static LAST_PICK = "af_last_pick";
};
var MessageType = class {
  static GET_STATE = "af:get_state";
  static RUN_RULE = "af:run_rule";
  static RUN_MATCHED = "af:run_matched";
  static START_PICKER = "af:start_picker";
  static ELEMENT_PICKED = "af:element_picked";
  static START_RECORDER = "af:start_recorder";
  static STOP_RECORDER = "af:stop_recorder";
  static SAVE_RECORDED_RULE = "af:save_recorded_rule";
  static PAUSE_PAGE = "af:pause_page";
  static RECORD_LOG = "af:record_log";
  static UPDATE_BADGE = "af:update_badge";
  static CAPTURE_VISIBLE_TAB = "af:capture_visible_tab";
};
var MatchType = class {
  static WILDCARD = "wildcard";
  static IP = "ip";
  static KEYWORD = "keyword";
  static REGEX = "regex";
  static PREFIX = "prefix";
  static EXACT = "exact";
};
var TriggerMode = class {
  static AUTO = "auto";
  static MANUAL = "manual";
};
var ActionType = class {
  static INPUT = "input";
  static CLICK = "click";
  static CHECK = "check";
  static SELECT = "select";
  static KEYPRESS = "keypress";
  static SCROLL = "scroll";
  static WAIT = "wait";
  static SCREENSHOT = "screenshot";
};
var ScreenshotMode = class {
  static VIEWPORT = "viewport";
  static FULL_PAGE = "full_page";
  static ELEMENT = "element";
};
var SelectorMode = class {
  static CSS = "css";
  static XPATH = "xpath";
  static PLACEHOLDER = "placeholder";
  static LABEL_AFTER = "label_after";
  static TEXT_EXACT = "text_exact";
  static TEXT_CONTAINS = "text_contains";
  static PARENT_TEXT_BUTTON = "parent_text_button";
  // Legacy alias kept for backward compatibility with v1.0/v1.1 rules
  static TEXT = "text";
};
var ConditionType = class {
  static NONE = "none";
  static EXISTS = "exists";
  static NOT_EXISTS = "not_exists";
  static VALUE_EQUALS = "value_equals";
  static VALUE_CONTAINS = "value_contains";
  static CHECKED = "checked";
  static UNCHECKED = "unchecked";
  static TEXT_CONTAINS = "text_contains";
};
var ErrorPolicy = class {
  static STOP = "stop";
  static SKIP = "skip";
  static RELOAD = "reload";
};
var Limits = class {
  static MAX_LOGS = 100;
  static DEFAULT_WAIT_MS = 5e3;
  static DEFAULT_STEP_DELAY_MS = 120;
  static DEFAULT_RETRY_INTERVAL_MS = 800;
  static DEFAULT_COOLDOWN_MS = 8e3;
  static MAX_AUTO_RELOADS = 2;
  static SCHEMA_VERSION = 3;
};

// src/shared/matcher.js
function escapeRegex(str) {
  return str.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}
function ipv4ToInt(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = num << 8 | n;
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
  const urlPort = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
  let ipExpr = rawPattern.trim();
  let reqPort = null;
  const portMatch = ipExpr.match(/^(.*):(\d+)$/);
  if (portMatch) {
    ipExpr = portMatch[1].trim();
    reqPort = portMatch[2];
    if (urlPort !== reqPort) return false;
  }
  if (ipExpr.includes("/")) {
    const [base, prefixStr] = ipExpr.split("/");
    const baseInt = ipv4ToInt(base);
    const hostInt = ipv4ToInt(hostname);
    const prefix = Number(prefixStr);
    if (baseInt === null || hostInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return false;
    }
    const mask = prefix === 0 ? 0 : ~0 << 32 - prefix >>> 0;
    return (baseInt & mask) === (hostInt & mask);
  }
  if (ipExpr.includes("-")) {
    const [startIp, endIp] = ipExpr.split("-").map((s) => s.trim());
    const startInt = ipv4ToInt(startIp);
    const endInt = ipv4ToInt(endIp);
    const hostInt = ipv4ToInt(hostname);
    if (startInt === null || endInt === null || hostInt === null) return false;
    const lo = Math.min(startInt, endInt);
    const hi = Math.max(startInt, endInt);
    return hostInt >= lo && hostInt <= hi;
  }
  if (ipExpr.includes("*")) {
    const expr = "^" + ipExpr.split("*").map(escapeRegex).join("[^.:/]+") + "$";
    try {
      return new RegExp(expr).test(hostname);
    } catch {
      return false;
    }
  }
  return hostname === ipExpr;
}
function matchKeywordPattern(url, rawPattern) {
  const lowerUrl = url.toLowerCase();
  const terms = rawPattern.split("&&").map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (terms.length === 0) return false;
  return terms.every((term) => lowerUrl.includes(term));
}
function matchUrl(url, matchCfg) {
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
      const expr = "^" + pattern.split("*").map(escapeRegex).join(".*") + "$";
      try {
        return new RegExp(expr).test(url);
      } catch {
        return false;
      }
    }
  }
}
function getRuleUrlMatches(rule) {
  if (Array.isArray(rule?.urlMatches) && rule.urlMatches.length > 0) {
    return rule.urlMatches;
  }
  if (rule?.urlMatch?.pattern) {
    return [rule.urlMatch];
  }
  return [];
}
function matchRuleUrl(url, rule) {
  const list = getRuleUrlMatches(rule);
  return list.some((m) => matchUrl(url, m));
}
function findMatchingRules(url, rules, { onlyEnabled = true } = {}) {
  if (!Array.isArray(rules)) return [];
  return rules.filter((rule) => {
    if (onlyEnabled && !rule.enabled) return false;
    return matchRuleUrl(url, rule);
  });
}

// src/shared/schema.js
function makeId(prefix = "r") {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
function normalizeUrlMatch(m = {}) {
  return {
    id: m.id || makeId("u"),
    type: Object.values(MatchType).includes(m.type) ? m.type : MatchType.WILDCARD,
    pattern: String(m.pattern ?? ""),
    note: String(m.note ?? "")
  };
}
function normalizeStep(step = {}) {
  const onError = Object.values(ErrorPolicy).includes(step.onError) ? step.onError : step.optional ? ErrorPolicy.SKIP : ErrorPolicy.STOP;
  let selectorMode = Object.values(SelectorMode).includes(step.selectorMode) ? step.selectorMode : SelectorMode.CSS;
  if (selectorMode === SelectorMode.TEXT) {
    selectorMode = SelectorMode.TEXT_CONTAINS;
  }
  return {
    id: step.id || makeId("s"),
    action: Object.values(ActionType).includes(step.action) ? step.action : ActionType.INPUT,
    selectorMode,
    exactMatch: Boolean(step.exactMatch ?? selectorMode === SelectorMode.TEXT_EXACT),
    selector: String(step.selector ?? ""),
    value: String(step.value ?? ""),
    checked: Boolean(step.checked ?? true),
    screenshotMode: Object.values(ScreenshotMode).includes(step.screenshotMode) ? step.screenshotMode : ScreenshotMode.VIEWPORT,
    delayMs: Number.isFinite(Number(step.delayMs)) ? Math.max(0, Number(step.delayMs)) : Limits.DEFAULT_STEP_DELAY_MS,
    waitTimeoutMs: Number.isFinite(Number(step.waitTimeoutMs)) ? Math.max(200, Number(step.waitTimeoutMs)) : Limits.DEFAULT_WAIT_MS,
    repeatCount: Number.isFinite(Number(step.repeatCount)) ? Math.min(50, Math.max(1, Math.floor(Number(step.repeatCount)))) : 1,
    retryCount: Number.isFinite(Number(step.retryCount)) ? Math.min(20, Math.max(0, Math.floor(Number(step.retryCount)))) : 0,
    retryIntervalMs: Number.isFinite(Number(step.retryIntervalMs)) ? Math.max(100, Number(step.retryIntervalMs)) : Limits.DEFAULT_RETRY_INTERVAL_MS,
    onError,
    optional: onError === ErrorPolicy.SKIP,
    when: {
      type: Object.values(ConditionType).includes(step.when?.type) ? step.when.type : ConditionType.NONE,
      selector: String(step.when?.selector ?? ""),
      value: String(step.when?.value ?? "")
    }
  };
}
function normalizeVariable(v = {}) {
  return {
    key: String(v.key ?? "").trim(),
    value: String(v.value ?? ""),
    secret: Boolean(v.secret)
  };
}
function normalizeRule(rule = {}) {
  let urlMatches = [];
  if (Array.isArray(rule.urlMatches) && rule.urlMatches.length > 0) {
    urlMatches = rule.urlMatches.map(normalizeUrlMatch);
  } else if (rule.urlMatch) {
    urlMatches = [normalizeUrlMatch(rule.urlMatch)];
  } else {
    urlMatches = [normalizeUrlMatch({ type: MatchType.WILDCARD, pattern: "" })];
  }
  return {
    id: rule.id || makeId("rule"),
    name: String(rule.name ?? "\u672A\u547D\u540D\u89C4\u5219").trim() || "\u672A\u547D\u540D\u89C4\u5219",
    group: String(rule.group ?? "\u9ED8\u8BA4\u5206\u7EC4").trim() || "\u9ED8\u8BA4\u5206\u7EC4",
    notes: String(rule.notes ?? ""),
    enabled: rule.enabled !== false,
    triggerMode: Object.values(TriggerMode).includes(rule.triggerMode) ? rule.triggerMode : TriggerMode.AUTO,
    cooldownMs: Number.isFinite(Number(rule.cooldownMs)) ? Math.max(0, Number(rule.cooldownMs)) : Limits.DEFAULT_COOLDOWN_MS,
    urlMatches,
    // Keep legacy urlMatch synced to first entry
    urlMatch: {
      type: urlMatches[0].type,
      pattern: urlMatches[0].pattern
    },
    variables: Array.isArray(rule.variables) ? rule.variables.map(normalizeVariable).filter((v) => v.key) : [],
    steps: Array.isArray(rule.steps) ? rule.steps.map(normalizeStep) : [],
    updatedAt: rule.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
  };
}
var OPTIONAL_SELECTOR_ACTIONS = /* @__PURE__ */ new Set([
  ActionType.WAIT,
  ActionType.SCROLL,
  ActionType.KEYPRESS,
  ActionType.SCREENSHOT
]);

// src/shared/storage.js
var DEFAULT_SETTINGS = Object.freeze({
  globalEnabled: true,
  showToast: true
});
var Store = class _Store {
  static async getRules() {
    const data = await chrome.storage.local.get(StorageKey.RULES);
    const list = data[StorageKey.RULES];
    return Array.isArray(list) ? list.map(normalizeRule) : [];
  }
  static async saveRules(rules) {
    const normalized = rules.map(normalizeRule);
    await chrome.storage.local.set({ [StorageKey.RULES]: normalized });
    return normalized;
  }
  static async getSettings() {
    const data = await chrome.storage.local.get(StorageKey.SETTINGS);
    return { ...DEFAULT_SETTINGS, ...data[StorageKey.SETTINGS] || {} };
  }
  static async saveSettings(patch) {
    const current = await _Store.getSettings();
    const next = { ...current, ...patch };
    await chrome.storage.local.set({ [StorageKey.SETTINGS]: next });
    return next;
  }
  static async getLogs() {
    const data = await chrome.storage.local.get(StorageKey.LOGS);
    return Array.isArray(data[StorageKey.LOGS]) ? data[StorageKey.LOGS] : [];
  }
  static async appendLog(entry) {
    const logs = await _Store.getLogs();
    const next = [entry, ...logs].slice(0, Limits.MAX_LOGS);
    await chrome.storage.local.set({ [StorageKey.LOGS]: next });
    return next;
  }
  static async clearLogs() {
    await chrome.storage.local.set({ [StorageKey.LOGS]: [] });
  }
  static async setLastPick(pick) {
    await chrome.storage.local.set({ [StorageKey.LAST_PICK]: pick });
  }
  static async getLastPick() {
    const data = await chrome.storage.local.get(StorageKey.LAST_PICK);
    return data[StorageKey.LAST_PICK] || null;
  }
};

// src/popup/popup.js
var elGlobal = document.getElementById("global-enabled");
var elUrl = document.getElementById("current-url");
var elBadge = document.getElementById("match-badge");
var elList = document.getElementById("rule-list");
var elEmpty = document.getElementById("empty-state");
var elRunAll = document.getElementById("btn-run-all");
var elPickBar = document.getElementById("pick-bar");
var elLastPick = document.getElementById("last-pick-code");
var elStatus = document.getElementById("status-bar");
var activeTab = null;
function setStatus(msg) {
  elStatus.textContent = msg;
  elStatus.hidden = !msg;
  if (msg) {
    setTimeout(() => {
      elStatus.hidden = true;
    }, 3e3);
  }
}
async function sendToTab(message) {
  if (!activeTab?.id) throw new Error("\u65E0\u53EF\u7528\u6807\u7B7E\u9875");
  return await chrome.tabs.sendMessage(activeTab.id, message);
}
function renderRules(matched) {
  elList.textContent = "";
  const enabledCount = matched.filter((r) => r.enabled).length;
  elBadge.textContent = `${enabledCount} \u6761\u5DF2\u542F\u7528`;
  elEmpty.hidden = matched.length > 0;
  elRunAll.hidden = enabledCount === 0;
  for (const rule of matched) {
    const card = document.createElement("div");
    card.className = "rule-item";
    const info = document.createElement("div");
    info.className = "rule-info";
    const name = document.createElement("div");
    name.className = "rule-name";
    name.textContent = rule.name;
    const sub = document.createElement("div");
    sub.className = "rule-sub";
    const groupPill = document.createElement("span");
    groupPill.className = "pill";
    groupPill.textContent = rule.group;
    const modePill = document.createElement("span");
    modePill.className = `pill ${rule.triggerMode === TriggerMode.AUTO ? "auto" : ""}`;
    modePill.textContent = rule.triggerMode === TriggerMode.AUTO ? "\u81EA\u52A8" : "\u624B\u52A8";
    const stepsText = document.createElement("span");
    stepsText.textContent = `${rule.steps.length} \u6B65`;
    sub.append(groupPill, modePill, stepsText);
    info.append(name, sub);
    const ops = document.createElement("div");
    ops.className = "rule-ops";
    const runBtn = document.createElement("button");
    runBtn.className = "btn-mini";
    runBtn.type = "button";
    runBtn.textContent = "\u6267\u884C";
    runBtn.addEventListener("click", async () => {
      try {
        const res = await sendToTab({ type: MessageType.RUN_RULE, ruleId: rule.id });
        setStatus(res?.result?.summary || "\u5DF2\u89E6\u53D1\u6267\u884C");
      } catch {
        setStatus("\u65E0\u6CD5\u8FDE\u63A5\u5F53\u524D\u9875\u9762\uFF0C\u8BF7\u5237\u65B0\u9875\u9762\u540E\u91CD\u8BD5");
      }
    });
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = rule.enabled;
    toggle.title = "\u542F\u7528\u6216\u505C\u7528\u89C4\u5219";
    toggle.addEventListener("change", async () => {
      const all = await Store.getRules();
      const next = all.map((r) => r.id === rule.id ? { ...r, enabled: toggle.checked } : r);
      await Store.saveRules(next);
      await init();
    });
    ops.append(runBtn, toggle);
    card.append(info, ops);
    elList.appendChild(card);
  }
}
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;
  const settings = await Store.getSettings();
  elGlobal.checked = settings.globalEnabled;
  const url = activeTab?.url || "";
  elUrl.textContent = url || "\u5F53\u524D\u9875\u9762\u4E0D\u652F\u6301\u81EA\u52A8\u5316";
  elUrl.title = url;
  const lastPick = await Store.getLastPick();
  if (lastPick?.selector) {
    elPickBar.hidden = false;
    elLastPick.textContent = lastPick.selector;
  } else {
    elPickBar.hidden = true;
  }
  const rules = await Store.getRules();
  const matched = findMatchingRules(url, rules, { onlyEnabled: false });
  renderRules(matched);
}
elGlobal.addEventListener("change", async () => {
  await Store.saveSettings({ globalEnabled: elGlobal.checked });
  setStatus(elGlobal.checked ? "\u5DF2\u5F00\u542F\u5168\u5C40\u81EA\u52A8\u6267\u884C" : "\u5DF2\u6682\u505C\u5168\u5C40\u81EA\u52A8\u6267\u884C");
});
document.getElementById("btn-record").addEventListener("click", async () => {
  try {
    await sendToTab({ type: MessageType.START_RECORDER });
    window.close();
  } catch {
    setStatus("\u5F53\u524D\u9875\u9762\u4E0D\u652F\u6301\u5F55\u5236\uFF08\u8BF7\u5207\u6362\u5230 http/https \u9875\u9762\uFF09");
  }
});
document.getElementById("btn-pick").addEventListener("click", async () => {
  try {
    await sendToTab({ type: MessageType.START_PICKER });
    window.close();
  } catch {
    setStatus("\u5F53\u524D\u9875\u9762\u4E0D\u652F\u6301\u62FE\u53D6\uFF08\u8BF7\u5207\u6362\u5230 http/https \u9875\u9762\uFF09");
  }
});
document.getElementById("btn-new-rule").addEventListener("click", () => {
  const url = activeTab?.url || "";
  const target = chrome.runtime.getURL(`options/options.html?newUrl=${encodeURIComponent(url)}`);
  chrome.tabs.create({ url: target });
});
document.getElementById("btn-open-options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
document.getElementById("btn-copy-pick").addEventListener("click", async () => {
  const text = elLastPick.textContent;
  if (!text) return;
  await navigator.clipboard.writeText(text);
  setStatus("\u5DF2\u590D\u5236\u9009\u62E9\u5668");
});
elRunAll.addEventListener("click", async () => {
  try {
    const res = await sendToTab({ type: MessageType.RUN_MATCHED });
    setStatus(`\u5DF2\u6267\u884C ${res?.count || 0} \u6761\u5339\u914D\u89C4\u5219`);
  } catch {
    setStatus("\u65E0\u6CD5\u8FDE\u63A5\u5F53\u524D\u9875\u9762\uFF0C\u8BF7\u5237\u65B0\u9875\u9762\u540E\u91CD\u8BD5");
  }
});
init();
