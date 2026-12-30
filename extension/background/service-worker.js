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
function createScenarioTemplates() {
  return [
    normalizeRule({
      id: "tpl_intranet_login",
      name: "\u5185\u7F51\u591A\u5B9E\u4F8B\u767B\u5F55\u6A21\u677F\uFF08IP \u7F51\u6BB5 + \u8BED\u4E49\u5B9A\u4F4D\uFF09",
      group: "\u5185\u7F51\u591A\u5B9E\u4F8B",
      notes: "\u652F\u6301\u8FFD\u52A0\u591A\u4E2A\u5185\u7F51 IP/\u7F51\u6BB5\u89C4\u5219\uFF0C\u4F7F\u7528 placeholder \u4E0E\u6309\u94AE\u6587\u672C\u7CBE\u51C6\u767B\u5F55\uFF0C\u590D\u5236\u5373\u53EF\u9002\u914D\u4E0D\u540C\u5BC6\u7801\u5B9E\u4F8B",
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 1e4,
      urlMatches: [
        { type: MatchType.IP, pattern: "192.168.3.0/24:8080", note: "\u6D4B\u8BD5\u7F51\u6BB5 A" },
        { type: MatchType.KEYWORD, pattern: "login && admin", note: "\u540E\u53F0\u767B\u5F55\u5173\u952E\u5B57" }
      ],
      variables: [
        { key: "username", value: "admin", secret: false },
        { key: "password", value: "demo-pass-123", secret: true }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.PLACEHOLDER,
          selector: "\u8D26\u53F7",
          value: "{{username}}",
          delayMs: 80,
          retryCount: 2,
          retryIntervalMs: 500
        },
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.PLACEHOLDER,
          selector: "\u5BC6\u7801",
          value: "{{password}}",
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.TEXT_EXACT,
          selector: "\u767B\u5F55",
          delayMs: 150,
          when: {
            type: ConditionType.NOT_EXISTS,
            selector: ".login-error:not([hidden])",
            value: ""
          }
        }
      ]
    }),
    normalizeRule({
      id: "tpl_conditional_form",
      name: "\u6761\u4EF6\u8868\u5355\u81EA\u52A8\u586B\u5199\u4E0E\u5F39\u7A97\u786E\u8BA4\u6A21\u677F",
      group: "\u8868\u5355\u81EA\u52A8\u5316",
      notes: "\u4F7F\u7528\u300CLabel \u540E\u8F93\u5165\u6846\u300D\u300C\u7236\u5C42\u7EA7\u6309\u94AE\u300D\u53CA\u524D\u7F6E\u6761\u4EF6\u81EA\u52A8\u5B8C\u6210\u5DE5\u5355\u586B\u5199\u4E0E\u4E8C\u6B21\u786E\u8BA4",
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 6e3,
      urlMatches: [
        { type: MatchType.WILDCARD, pattern: "*://*/forms/*", note: "\u8868\u5355\u8DEF\u5F84\u901A\u914D" },
        { type: MatchType.REGEX, pattern: "^https?://.*(ticket|approval).*", note: "\u5BA1\u6279\u5355\u6B63\u5219" }
      ],
      variables: [
        { key: "applicant", value: "\u5F20\u5DE5", secret: false },
        { key: "reason", value: "\u5E38\u89C4\u7248\u672C\u53D1\u5E03\u540C\u6B65 ({{$date}})", secret: false }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.LABEL_AFTER,
          selector: "\u7533\u8BF7\u4EBA",
          value: "{{applicant}}",
          delayMs: 80
        },
        {
          action: ActionType.SELECT,
          selectorMode: SelectorMode.LABEL_AFTER,
          selector: "\u53D1\u5E03\u73AF\u5883",
          value: "staging",
          delayMs: 100
        },
        {
          action: ActionType.CHECK,
          selectorMode: SelectorMode.CSS,
          selector: "#enable-backup",
          checked: true,
          delayMs: 80,
          when: {
            type: ConditionType.VALUE_EQUALS,
            selector: "#env-select",
            value: "staging"
          }
        },
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.LABEL_AFTER,
          selector: "\u53D8\u66F4\u8BF4\u660E",
          value: "{{reason}}",
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.PARENT_TEXT_BUTTON,
          selector: "\u63D0\u4EA4\u5BA1\u6838",
          delayMs: 150
        },
        {
          action: ActionType.WAIT,
          selectorMode: SelectorMode.CSS,
          selector: "#confirm-dialog[open], .confirm-modal",
          waitTimeoutMs: 3e3,
          delayMs: 100,
          onError: ErrorPolicy.SKIP
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.PARENT_TEXT_BUTTON,
          selector: "\u4E8C\u6B21\u786E\u8BA4 >> \u786E\u8BA4\u7EE7\u7EED",
          delayMs: 120,
          onError: ErrorPolicy.SKIP,
          when: {
            type: ConditionType.EXISTS,
            selector: "#confirm-dialog[open], .confirm-modal",
            value: ""
          }
        }
      ]
    })
  ];
}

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

// src/background/service-worker.js
async function refreshBadgeForTab(tabId, url) {
  if (!tabId) return;
  try {
    const settings = await Store.getSettings();
    if (!settings.globalEnabled) {
      await chrome.action.setBadgeText({ tabId, text: "OFF" });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#64748B" });
      return;
    }
    if (!url || !url.startsWith("http://") && !url.startsWith("https://")) {
      await chrome.action.setBadgeText({ tabId, text: "" });
      return;
    }
    const rules = await Store.getRules();
    const matched = findMatchingRules(url, rules, { onlyEnabled: true });
    await chrome.action.setBadgeText({
      tabId,
      text: matched.length > 0 ? String(matched.length) : ""
    });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#2563EB" });
  } catch {
  }
}
async function refreshActiveTabBadge() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    await refreshBadgeForTab(tab.id, tab.url);
  }
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === "install") {
    const existing = await Store.getRules();
    if (existing.length === 0) {
      const templates = createScenarioTemplates().map((r) => ({ ...r, enabled: false }));
      await Store.saveRules(templates);
    }
  }
  await refreshActiveTabBadge();
});
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    await refreshBadgeForTab(tabId, changeInfo.url || tab.url);
  }
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await refreshBadgeForTab(tabId, tab.url);
  } catch {
  }
});
chrome.storage.onChanged.addListener(async () => {
  await refreshActiveTabBadge();
});
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case MessageType.RECORD_LOG: {
          if (message.payload) {
            await Store.appendLog(message.payload);
          }
          sendResponse({ ok: true });
          break;
        }
        case MessageType.ELEMENT_PICKED: {
          if (message.payload) {
            await Store.setLastPick({
              ...message.payload,
              url: sender.tab?.url || "",
              pickedAt: (/* @__PURE__ */ new Date()).toISOString()
            });
          }
          sendResponse({ ok: true });
          break;
        }
        case MessageType.SAVE_RECORDED_RULE: {
          if (message.payload) {
            const rule = normalizeRule(message.payload);
            const all = await Store.getRules();
            await Store.saveRules([rule, ...all]);
            const url = chrome.runtime.getURL(`options/options.html?edit=${encodeURIComponent(rule.id)}`);
            await chrome.tabs.create({ url });
            sendResponse({ ok: true, id: rule.id });
          } else {
            sendResponse({ ok: false, error: "Empty recorded rule" });
          }
          break;
        }
        case MessageType.UPDATE_BADGE: {
          if (sender.tab?.id) {
            await refreshBadgeForTab(sender.tab.id, sender.tab.url);
          }
          sendResponse({ ok: true });
          break;
        }
        case MessageType.CAPTURE_VISIBLE_TAB: {
          const winId = sender.tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT;
          const dataUrl = await chrome.tabs.captureVisibleTab(winId, { format: "png" });
          sendResponse({ ok: true, dataUrl });
          break;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message type" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
