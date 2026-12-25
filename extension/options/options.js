// src/shared/constants.js
var StorageKey = class {
  static RULES = "af_rules";
  static SETTINGS = "af_settings";
  static LOGS = "af_logs";
  static LAST_PICK = "af_last_pick";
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
var RunStatus = class {
  static SUCCESS = "success";
  static PARTIAL = "partial";
  static SKIPPED = "skipped";
  static FAILED = "failed";
};
var ExportMode = class {
  static REDACTED = "redacted";
  static FULL = "full";
};
var ImportMode = class {
  static MERGE = "merge";
  static REPLACE = "replace";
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
    selector: String(step.selector ?? ""),
    value: String(step.value ?? ""),
    checked: Boolean(step.checked ?? true),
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
var OPTIONAL_SELECTOR_ACTIONS = /* @__PURE__ */ new Set([ActionType.WAIT, ActionType.SCROLL, ActionType.KEYPRESS]);
function validateRule(rule) {
  const errors = [];
  if (!rule.name?.trim()) errors.push("\u89C4\u5219\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A");
  const urlList = Array.isArray(rule.urlMatches) && rule.urlMatches.length > 0 ? rule.urlMatches : rule.urlMatch ? [rule.urlMatch] : [];
  if (urlList.length === 0 || urlList.every((m) => !m.pattern?.trim())) {
    errors.push("\u81F3\u5C11\u9700\u8981\u914D\u7F6E\u4E00\u6761\u6709\u6548\u7684\u7F51\u5740\u5339\u914D\u89C4\u5219");
  } else {
    urlList.forEach((m, idx) => {
      if (!m.pattern?.trim()) {
        errors.push(`\u7B2C ${idx + 1} \u6761\u7F51\u5740\u89C4\u5219\u4E0D\u80FD\u4E3A\u7A7A`);
      } else if (m.type === MatchType.REGEX) {
        try {
          new RegExp(m.pattern);
        } catch (err) {
          errors.push(`\u7B2C ${idx + 1} \u6761\u7F51\u5740\u6B63\u5219\u65E0\u6548\uFF1A${err.message}`);
        }
      }
    });
  }
  if (!Array.isArray(rule.steps) || rule.steps.length === 0) {
    errors.push("\u81F3\u5C11\u9700\u8981\u6DFB\u52A0\u4E00\u4E2A\u6267\u884C\u6B65\u9AA4");
  } else {
    rule.steps.forEach((step, idx) => {
      if (!OPTIONAL_SELECTOR_ACTIONS.has(step.action) && !step.selector?.trim()) {
        errors.push(`\u7B2C ${idx + 1} \u6B65\u7F3A\u5C11\u76EE\u6807\u9009\u62E9\u5668\u6216\u5173\u952E\u5B57`);
      }
      if (step.selectorMode === SelectorMode.XPATH && step.selector?.trim()) {
        if (typeof document !== "undefined" && typeof document.createExpression === "function") {
          try {
            document.createExpression(step.selector, null);
          } catch (err) {
            errors.push(`\u7B2C ${idx + 1} \u6B65 XPath \u8BED\u6CD5\u65E0\u6548\uFF1A${err.message}`);
          }
        }
      }
    });
  }
  return errors;
}
function cloneRuleForInstance(rule, overrides = {}) {
  const copy = structuredClone(rule);
  return normalizeRule({
    ...copy,
    id: makeId("rule"),
    name: overrides.name || `${rule.name} (\u526F\u672C)`,
    urlMatches: overrides.urlMatches || (copy.urlMatches || [copy.urlMatch]).map((m) => ({ ...m, id: makeId("u") })),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function exportRulesPayload(rules2, mode = ExportMode.REDACTED) {
  const sanitized = rules2.map((raw) => {
    const r = normalizeRule(raw);
    if (mode === ExportMode.REDACTED) {
      r.variables = r.variables.map((v) => ({
        ...v,
        value: v.secret ? "" : v.value
      }));
    }
    return r;
  });
  return {
    schemaVersion: Limits.SCHEMA_VERSION,
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    exportMode: mode,
    rules: sanitized
  };
}
function importRulesPayload(existingRules, payload, mode = ImportMode.MERGE) {
  const list = Array.isArray(payload) ? payload : payload?.rules;
  if (!Array.isArray(list)) {
    throw new Error("\u5BFC\u5165\u6587\u4EF6\u683C\u5F0F\u65E0\u6548\uFF1A\u7F3A\u5C11 rules \u6570\u7EC4");
  }
  const incoming = list.map(normalizeRule);
  if (mode === ImportMode.REPLACE) {
    return { rules: incoming, added: incoming.length, updated: 0 };
  }
  const byId = new Map(existingRules.map((r) => [r.id, r]));
  let added = 0;
  let updated = 0;
  for (const item of incoming) {
    if (byId.has(item.id)) {
      updated++;
    } else {
      added++;
    }
    byId.set(item.id, item);
  }
  return { rules: Array.from(byId.values()), added, updated };
}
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
  static async saveRules(rules2) {
    const normalized = rules2.map(normalizeRule);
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

// src/options/options.js
var rules = [];
var selectedId = null;
var draftRule = null;
var lastPick = null;
var elCards = document.getElementById("rule-cards");
var elStats = document.getElementById("header-stats");
var elSearch = document.getElementById("search-rules");
var elFilterGroup = document.getElementById("filter-group");
var elExportGroup = document.getElementById("export-group");
var elEditorEmpty = document.getElementById("editor-empty");
var elForm = document.getElementById("rule-form");
var elErrors = document.getElementById("form-errors");
var elUrlList = document.getElementById("url-matches-list");
var elVarsList = document.getElementById("vars-list");
var elStepsList = document.getElementById("steps-list");
var elToast = document.getElementById("page-toast");
var elTesterInput = document.getElementById("url-tester-input");
var elTesterResult = document.getElementById("url-tester-result");
var elInspectorLogs = document.getElementById("inspector-logs");
var elTemplateDialog = document.getElementById("template-dialog");
var elDeleteDialog = document.getElementById("delete-dialog");
var MATCH_TYPE_OPTIONS = [
  [MatchType.IP, "IP / \u7F51\u6BB5"],
  [MatchType.WILDCARD, "\u901A\u914D\u7B26 (*)"],
  [MatchType.KEYWORD, "\u5173\u952E\u5B57 (&&)"],
  [MatchType.REGEX, "\u6B63\u5219\u8868\u8FBE\u5F0F"],
  [MatchType.PREFIX, "\u524D\u7F00\u5339\u914D"],
  [MatchType.EXACT, "\u7CBE\u786E\u5339\u914D"]
];
var MATCH_PLACEHOLDERS = {
  [MatchType.IP]: "192.168.3.0/24:8080 \u6216 192.168.3.* \u6216 192.168.3.10-192.168.3.50",
  [MatchType.WILDCARD]: "http://192.168.3.*:8080/login*",
  [MatchType.KEYWORD]: "login && admin\uFF08\u591A\u4E2A\u5173\u952E\u5B57\u7528 && \u8FDE\u63A5\uFF09",
  [MatchType.REGEX]: "^https?://192\\.168\\.\\d+\\.\\d+:8080/login",
  [MatchType.PREFIX]: "http://192.168.3.23:8080/admin/",
  [MatchType.EXACT]: "http://192.168.3.23:8080/login"
};
var SELECTOR_PLACEHOLDERS = {
  [SelectorMode.PLACEHOLDER]: "\u8F93\u5165 placeholder \u5173\u952E\u5B57\uFF0C\u5982 \u5BC6\u7801 / \u8BF7\u8F93\u5165\u8D26\u53F7",
  [SelectorMode.LABEL_AFTER]: "\u8F93\u5165\u6807\u9898\u6587\u672C\uFF0C\u5982 \u7528\u6237\u540D / \u7533\u8BF7\u4EBA / \u53D1\u5E03\u73AF\u5883",
  [SelectorMode.TEXT_EXACT]: "\u6309\u94AE\u5B8C\u6574\u6587\u672C\uFF0C\u5982 \u767B\u5F55",
  [SelectorMode.TEXT_CONTAINS]: "\u6309\u94AE\u5305\u542B\u7684\u6587\u672C\uFF0C\u5982 \u786E\u8BA4 / \u63D0\u4EA4",
  [SelectorMode.PARENT_TEXT_BUTTON]: '\u7236\u5C42\u7EA7\u6587\u672C\u6216 "\u5BB9\u5668\u6587\u672C >> \u6309\u94AE\u6587\u672C"\uFF0C\u5982 \u4E8C\u6B21\u786E\u8BA4 >> \u786E\u8BA4\u7EE7\u7EED',
  [SelectorMode.CSS]: 'CSS \u9009\u62E9\u5668\uFF0C\u5982 #username \u6216 input[name="user"]',
  [SelectorMode.XPATH]: 'XPath \u8DEF\u5F84\uFF0C\u5982 //button[contains(text(),"\u767B\u5F55")]'
};
function notify(msg) {
  elToast.textContent = msg;
  elToast.hidden = false;
  clearTimeout(notify._t);
  notify._t = setTimeout(() => {
    elToast.hidden = true;
  }, 2600);
}
function createSelect(options, value, onChange) {
  const sel = document.createElement("select");
  for (const [val, label] of options) {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    sel.appendChild(opt);
  }
  sel.value = value;
  sel.addEventListener("change", () => onChange(sel.value));
  return sel;
}
function createGroupedSelectorSelect(value, onChange) {
  const sel = document.createElement("select");
  const groups = [
    {
      label: "\u9AD8\u7EA7\u8BED\u4E49\u9009\u62E9\u5668",
      items: [
        [SelectorMode.PLACEHOLDER, "Placeholder \u542B\u5173\u952E\u5B57"],
        [SelectorMode.LABEL_AFTER, "Label \u6807\u9898\u540E\u8F93\u5165\u6846"],
        [SelectorMode.TEXT_EXACT, "\u6309\u94AE\u6587\u672C\u7B49\u4E8E"],
        [SelectorMode.TEXT_CONTAINS, "\u6309\u94AE\u6587\u672C\u5305\u542B"],
        [SelectorMode.PARENT_TEXT_BUTTON, "\u542B\u6587\u672C\u7684\u7236\u5C42\u7EA7\u6309\u94AE"]
      ]
    },
    {
      label: "\u6807\u51C6\u9009\u62E9\u5668",
      items: [
        [SelectorMode.CSS, "CSS \u9009\u62E9\u5668"],
        [SelectorMode.XPATH, "XPath \u8DEF\u5F84"]
      ]
    }
  ];
  for (const g of groups) {
    const og = document.createElement("optgroup");
    og.label = g.label;
    for (const [val, label] of g.items) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = label;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
  sel.value = value === SelectorMode.TEXT ? SelectorMode.TEXT_CONTAINS : value;
  sel.addEventListener("change", () => onChange(sel.value));
  return sel;
}
function updateStatsAndGroups() {
  const enabledCount = rules.filter((r) => r.enabled).length;
  elStats.textContent = `\u542F\u7528 ${enabledCount} / \u5171 ${rules.length} \u6761`;
  const groups = Array.from(new Set(rules.map((r) => r.group).filter(Boolean))).sort();
  for (const sel of [elFilterGroup, elExportGroup]) {
    const prev = sel.value;
    sel.textContent = "";
    const allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = sel === elFilterGroup ? "\u5168\u90E8\u5206\u7EC4" : "\u5168\u90E8\u89C4\u5219";
    sel.appendChild(allOpt);
    for (const g of groups) {
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = g;
      sel.appendChild(opt);
    }
    if (groups.includes(prev)) sel.value = prev;
  }
}
function renderSidebar() {
  const kw = elSearch.value.trim().toLowerCase();
  const grp = elFilterGroup.value;
  elCards.textContent = "";
  const filtered = rules.filter((r) => {
    if (grp && r.group !== grp) return false;
    if (!kw) return true;
    const urls = getRuleUrlMatches(r).map((m) => m.pattern).join(" ");
    return r.name.toLowerCase().includes(kw) || urls.toLowerCase().includes(kw) || r.group.toLowerCase().includes(kw);
  });
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted-text";
    empty.style.padding = "16px";
    empty.textContent = "\u6682\u65E0\u5339\u914D\u89C4\u5219";
    elCards.appendChild(empty);
    return;
  }
  for (const rule of filtered) {
    const urlList = getRuleUrlMatches(rule);
    const card = document.createElement("div");
    card.className = `rule-card ${rule.id === selectedId ? "selected" : ""}`;
    card.addEventListener("click", () => selectRule(rule.id));
    const top = document.createElement("div");
    top.className = "rule-card-top";
    const titleWrap = document.createElement("div");
    titleWrap.className = "rule-card-title";
    const dot = document.createElement("span");
    dot.className = `status-dot ${rule.enabled ? "on" : ""}`;
    const name = document.createElement("span");
    name.className = "rule-card-name";
    name.textContent = rule.name;
    titleWrap.append(dot, name);
    const cloneMini = document.createElement("button");
    cloneMini.type = "button";
    cloneMini.className = "mini-action";
    cloneMini.textContent = "\u590D\u5236";
    cloneMini.title = "\u590D\u5236\u6B64\u81EA\u52A8\u5316\u89C4\u5219";
    cloneMini.addEventListener("click", async (e) => {
      e.stopPropagation();
      const copy = cloneRuleForInstance(rule);
      rules.unshift(copy);
      await persistRules();
      selectRule(copy.id);
      notify(`\u5DF2\u590D\u5236\u300C${rule.name}\u300D`);
    });
    top.append(titleWrap, cloneMini);
    const pat = document.createElement("div");
    pat.className = "rule-card-pattern mono";
    pat.textContent = urlList[0]?.pattern || "(\u672A\u914D\u7F6E\u7F51\u5740)";
    const foot = document.createElement("div");
    foot.className = "rule-card-foot";
    foot.textContent = `${rule.group} \xB7 ${urlList.length} \u7F51\u5740 \xB7 ${rule.steps.length} \u6B65`;
    card.append(top, pat, foot);
    elCards.appendChild(card);
  }
}
function runUrlTester() {
  const testUrl = elTesterInput.value.trim();
  if (!draftRule) return;
  const rows = elUrlList.querySelectorAll(".url-row");
  if (!testUrl) {
    elTesterResult.textContent = "\u8F93\u5165\u7F51\u5740\u540E\u5C06\u5B9E\u65F6\u6807\u51FA\u547D\u4E2D\u7684\u89C4\u5219\u884C";
    elTesterResult.className = "tester-summary";
    rows.forEach((row) => {
      row.classList.remove("hit");
      const tag = row.querySelector(".hit-tag");
      if (tag) {
        tag.textContent = "\u5F85\u6D4B";
        tag.className = "hit-tag";
      }
    });
    return;
  }
  const hits = [];
  draftRule.urlMatches.forEach((m, idx) => {
    const matched = matchUrl(testUrl, m);
    if (matched) hits.push(idx + 1);
    const row = rows[idx];
    if (row) {
      row.classList.toggle("hit", matched);
      const tag = row.querySelector(".hit-tag");
      if (tag) {
        tag.textContent = matched ? "\u547D\u4E2D" : "\u672A\u4E2D";
        tag.className = `hit-tag ${matched ? "ok" : ""}`;
      }
    }
  });
  if (hits.length > 0) {
    elTesterResult.textContent = `\u5339\u914D\u6210\u529F\uFF1A\u547D\u4E2D\u7B2C ${hits.join("\u3001")} \u6761\u7F51\u5740\u89C4\u5219`;
    elTesterResult.className = "tester-summary hit";
  } else {
    elTesterResult.textContent = "\u672A\u547D\u4E2D\u5F53\u524D\u81EA\u52A8\u5316\u7684\u4EFB\u4F55\u7F51\u5740\u89C4\u5219";
    elTesterResult.className = "tester-summary miss";
  }
}
function renderUrlMatches() {
  elUrlList.textContent = "";
  if (!draftRule) return;
  if (!Array.isArray(draftRule.urlMatches) || draftRule.urlMatches.length === 0) {
    draftRule.urlMatches = [normalizeUrlMatch({ type: MatchType.IP, pattern: "" })];
  }
  draftRule.urlMatches.forEach((m, idx) => {
    const row = document.createElement("div");
    row.className = "url-row";
    const num = document.createElement("span");
    num.className = "url-idx";
    num.textContent = `#${idx + 1}`;
    const patInput = document.createElement("input");
    patInput.type = "text";
    patInput.className = "mono";
    patInput.value = m.pattern;
    patInput.placeholder = MATCH_PLACEHOLDERS[m.type] || "";
    patInput.addEventListener("input", () => {
      draftRule.urlMatches[idx].pattern = patInput.value;
      runUrlTester();
    });
    const typeSel = createSelect(MATCH_TYPE_OPTIONS, m.type, (val) => {
      draftRule.urlMatches[idx].type = val;
      patInput.placeholder = MATCH_PLACEHOLDERS[val] || "";
      runUrlTester();
    });
    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.value = m.note || "";
    noteInput.placeholder = "\u5907\u6CE8\uFF08\u5982 \u6D4B\u8BD5\u670D A\uFF09";
    noteInput.addEventListener("input", () => {
      draftRule.urlMatches[idx].note = noteInput.value;
    });
    const hitTag = document.createElement("span");
    hitTag.className = "hit-tag";
    hitTag.textContent = "\u5F85\u6D4B";
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn sm danger";
    delBtn.textContent = "\u79FB\u9664";
    delBtn.disabled = draftRule.urlMatches.length <= 1;
    delBtn.addEventListener("click", () => {
      draftRule.urlMatches.splice(idx, 1);
      renderUrlMatches();
      runUrlTester();
    });
    row.append(num, typeSel, patInput, noteInput, hitTag, delBtn);
    elUrlList.appendChild(row);
  });
  runUrlTester();
}
function renderVariables() {
  elVarsList.textContent = "";
  if (!draftRule) return;
  if (draftRule.variables.length === 0) {
    const p = document.createElement("div");
    p.className = "muted-text";
    p.textContent = "\u6682\u65E0\u53D8\u91CF\u3002\u53EF\u5C06 username\u3001password \u7B49\u62BD\u79BB\u4E3A\u53D8\u91CF\uFF0C\u65B9\u4FBF\u590D\u5236\u89C4\u5219\u540E\u53EA\u6539\u8D26\u5BC6\u3002";
    elVarsList.appendChild(p);
    return;
  }
  draftRule.variables.forEach((v, idx) => {
    const row = document.createElement("div");
    row.className = "var-row";
    const keyInput = document.createElement("input");
    keyInput.type = "text";
    keyInput.placeholder = "\u53D8\u91CF\u540D\uFF0C\u5982 password";
    keyInput.value = v.key;
    keyInput.addEventListener("input", () => {
      draftRule.variables[idx].key = keyInput.value.trim();
    });
    const valInput = document.createElement("input");
    valInput.type = v.secret ? "password" : "text";
    valInput.placeholder = "\u53D8\u91CF\u503C\uFF08\u53EF\u5D4C\u5957 {{$date}}\uFF09";
    valInput.value = v.value;
    valInput.addEventListener("input", () => {
      draftRule.variables[idx].value = valInput.value;
    });
    const secLabel = document.createElement("label");
    secLabel.className = "inline-check";
    const secCheck = document.createElement("input");
    secCheck.type = "checkbox";
    secCheck.checked = v.secret;
    secCheck.addEventListener("change", () => {
      draftRule.variables[idx].secret = secCheck.checked;
      valInput.type = secCheck.checked ? "password" : "text";
    });
    secLabel.append(secCheck, document.createTextNode("\u654F\u611F"));
    const revealBtn = document.createElement("button");
    revealBtn.type = "button";
    revealBtn.className = "btn sm";
    revealBtn.textContent = "\u663E\u9690";
    revealBtn.addEventListener("click", () => {
      valInput.type = valInput.type === "password" ? "text" : "password";
    });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn sm danger";
    delBtn.textContent = "\u79FB\u9664";
    delBtn.addEventListener("click", () => {
      draftRule.variables.splice(idx, 1);
      renderVariables();
    });
    row.append(keyInput, valInput, secLabel, revealBtn, delBtn);
    elVarsList.appendChild(row);
  });
}
function renderSteps() {
  elStepsList.textContent = "";
  if (!draftRule) return;
  const actionOpts = [
    [ActionType.INPUT, "\u586B\u5199\u8F93\u5165 (input)"],
    [ActionType.CLICK, "\u70B9\u51FB\u6309\u94AE (click)"],
    [ActionType.CHECK, "\u52FE\u9009/\u5355\u9009 (check)"],
    [ActionType.SELECT, "\u4E0B\u62C9\u9009\u62E9 (select)"],
    [ActionType.KEYPRESS, "\u6309\u952E\u89E6\u53D1 (keypress)"],
    [ActionType.SCROLL, "\u6EDA\u52A8\u9875\u9762 (scroll)"],
    [ActionType.WAIT, "\u7B49\u5F85\u5143\u7D20/\u5EF6\u65F6 (wait)"]
  ];
  const errorOpts = [
    [ErrorPolicy.STOP, "\u5931\u8D25\u505C\u6B62"],
    [ErrorPolicy.SKIP, "\u5931\u8D25\u8DF3\u8FC7"],
    [ErrorPolicy.RELOAD, "\u5237\u65B0\u91CD\u8BD5"]
  ];
  const condOpts = [
    [ConditionType.NONE, "\u65E0\u6761\u4EF6\uFF08\u59CB\u7EC8\u6267\u884C\uFF09"],
    [ConditionType.EXISTS, "\u6761\u4EF6\u5143\u7D20\u53EF\u89C1"],
    [ConditionType.NOT_EXISTS, "\u6761\u4EF6\u5143\u7D20\u4E0D\u5B58\u5728/\u9690\u85CF"],
    [ConditionType.VALUE_EQUALS, "\u5143\u7D20\u503C\u7B49\u4E8E"],
    [ConditionType.VALUE_CONTAINS, "\u5143\u7D20\u503C\u5305\u542B"],
    [ConditionType.CHECKED, "\u590D\u9009\u6846\u5DF2\u52FE\u9009"],
    [ConditionType.UNCHECKED, "\u590D\u9009\u6846\u672A\u52FE\u9009"],
    [ConditionType.TEXT_CONTAINS, "\u5143\u7D20\u6587\u672C\u5305\u542B"]
  ];
  draftRule.steps.forEach((step, idx) => {
    const card = document.createElement("div");
    card.className = "step-card";
    const top = document.createElement("div");
    top.className = "step-top";
    const badge = document.createElement("span");
    badge.className = "step-badge";
    badge.textContent = `STEP ${idx + 1}`;
    const ops = document.createElement("div");
    ops.className = "step-ops";
    if (lastPick?.selector) {
      const pasteBtn = document.createElement("button");
      pasteBtn.type = "button";
      pasteBtn.className = "btn sm";
      pasteBtn.textContent = "\u586B\u5165\u62FE\u53D6";
      pasteBtn.addEventListener("click", () => {
        if (step.selectorMode === SelectorMode.XPATH && lastPick.xpath) {
          step.selector = lastPick.xpath;
        } else {
          step.selectorMode = SelectorMode.CSS;
          step.selector = lastPick.selector;
        }
        renderSteps();
      });
      ops.appendChild(pasteBtn);
    }
    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "btn sm";
    upBtn.textContent = "\u4E0A\u79FB";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      [draftRule.steps[idx - 1], draftRule.steps[idx]] = [draftRule.steps[idx], draftRule.steps[idx - 1]];
      renderSteps();
    });
    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "btn sm";
    downBtn.textContent = "\u4E0B\u79FB";
    downBtn.disabled = idx === draftRule.steps.length - 1;
    downBtn.addEventListener("click", () => {
      [draftRule.steps[idx + 1], draftRule.steps[idx]] = [draftRule.steps[idx], draftRule.steps[idx + 1]];
      renderSteps();
    });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn sm danger";
    delBtn.textContent = "\u5220\u9664";
    delBtn.addEventListener("click", () => {
      draftRule.steps.splice(idx, 1);
      renderSteps();
    });
    ops.append(upBtn, downBtn, delBtn);
    top.append(badge, ops);
    const grid = document.createElement("div");
    grid.className = "step-grid";
    const fAction = document.createElement("label");
    fAction.className = "field";
    fAction.append(
      Object.assign(document.createElement("span"), { textContent: "\u64CD\u4F5C\u7C7B\u578B" }),
      createSelect(actionOpts, step.action, (val) => {
        step.action = val;
        renderSteps();
      })
    );
    const selInput = document.createElement("input");
    selInput.type = "text";
    selInput.className = "mono";
    selInput.value = step.selector;
    selInput.placeholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || "";
    selInput.addEventListener("input", () => {
      step.selector = selInput.value;
    });
    const fMode = document.createElement("label");
    fMode.className = "field";
    fMode.append(
      Object.assign(document.createElement("span"), { textContent: "\u5B9A\u4F4D\u65B9\u5F0F" }),
      createGroupedSelectorSelect(step.selectorMode, (val) => {
        step.selectorMode = val;
        selInput.placeholder = SELECTOR_PLACEHOLDERS[val] || "";
      })
    );
    const fSel = document.createElement("label");
    fSel.className = "field";
    fSel.append(Object.assign(document.createElement("span"), { textContent: "\u76EE\u6807\u9009\u62E9\u5668 / \u8BED\u4E49\u5173\u952E\u5B57" }), selInput);
    const fVal = document.createElement("label");
    fVal.className = "field";
    if (step.action === ActionType.CHECK) {
      fVal.append(
        Object.assign(document.createElement("span"), { textContent: "\u52FE\u9009\u72B6\u6001" }),
        createSelect(
          [
            ["true", "\u52FE\u9009 (checked)"],
            ["false", "\u53D6\u6D88\u52FE\u9009 (unchecked)"]
          ],
          String(step.checked),
          (v) => {
            step.checked = v === "true";
          }
        )
      );
    } else if (step.action === ActionType.CLICK || step.action === ActionType.WAIT) {
      const dummy = document.createElement("input");
      dummy.type = "text";
      dummy.disabled = true;
      dummy.placeholder = step.action === ActionType.CLICK ? "\u70B9\u51FB\u64CD\u4F5C\u65E0\u9700\u586B\u5199\u503C" : "\u7B49\u5F85\u76EE\u6807\u5143\u7D20\u6216\u5EF6\u65F6";
      fVal.append(Object.assign(document.createElement("span"), { textContent: "\u503C" }), dummy);
    } else {
      const valInput = document.createElement("input");
      valInput.type = "text";
      valInput.value = step.value;
      valInput.placeholder = step.action === ActionType.SELECT ? "\u9009\u9879 value \u6216\u6587\u672C" : step.action === ActionType.KEYPRESS ? "Enter / Tab / Escape" : step.action === ActionType.SCROLL ? "bottom / top / \u50CF\u7D20\u503C" : "\u652F\u6301 {{\u53D8\u91CF}} \u4E0E {{$date}} {{$rand:6}}";
      valInput.addEventListener("input", () => {
        step.value = valInput.value;
      });
      fVal.append(Object.assign(document.createElement("span"), { textContent: "\u8F93\u5165\u503C / \u9009\u9879" }), valInput);
    }
    grid.append(fAction, fMode, fSel, fVal);
    const extra = document.createElement("div");
    extra.className = "step-extra";
    const delayInput = document.createElement("input");
    delayInput.type = "number";
    delayInput.min = "0";
    delayInput.value = String(step.delayMs);
    delayInput.addEventListener("input", () => {
      step.delayMs = Math.max(0, Number(delayInput.value) || 0);
    });
    const delayLabel = document.createElement("label");
    delayLabel.append(document.createTextNode("\u5EF6\u65F6(ms)"), delayInput);
    const timeoutInput = document.createElement("input");
    timeoutInput.type = "number";
    timeoutInput.min = "200";
    timeoutInput.step = "200";
    timeoutInput.value = String(step.waitTimeoutMs);
    timeoutInput.addEventListener("input", () => {
      step.waitTimeoutMs = Math.max(200, Number(timeoutInput.value) || 200);
    });
    const timeoutLabel = document.createElement("label");
    timeoutLabel.append(document.createTextNode("\u8D85\u65F6(ms)"), timeoutInput);
    const repeatInput = document.createElement("input");
    repeatInput.type = "number";
    repeatInput.min = "1";
    repeatInput.max = "50";
    repeatInput.value = String(step.repeatCount ?? 1);
    repeatInput.addEventListener("input", () => {
      step.repeatCount = Math.min(50, Math.max(1, Number(repeatInput.value) || 1));
    });
    const repeatLabel = document.createElement("label");
    repeatLabel.append(document.createTextNode("\u91CD\u590D"), repeatInput);
    const retryInput = document.createElement("input");
    retryInput.type = "number";
    retryInput.min = "0";
    retryInput.max = "20";
    retryInput.value = String(step.retryCount ?? 0);
    retryInput.addEventListener("input", () => {
      step.retryCount = Math.min(20, Math.max(0, Number(retryInput.value) || 0));
    });
    const retryLabel = document.createElement("label");
    retryLabel.append(document.createTextNode("\u91CD\u8BD5"), retryInput);
    const errSelect = createSelect(errorOpts, step.onError || ErrorPolicy.STOP, (val) => {
      step.onError = val;
      step.optional = val === ErrorPolicy.SKIP;
    });
    const errLabel = document.createElement("label");
    errLabel.append(document.createTextNode("\u5931\u8D25\u7B56\u7565"), errSelect);
    extra.append(delayLabel, timeoutLabel, repeatLabel, retryLabel, errLabel);
    const details = document.createElement("details");
    details.className = "cond-box";
    if (step.when?.type && step.when.type !== ConditionType.NONE) {
      details.open = true;
    }
    const summary = document.createElement("summary");
    summary.textContent = step.when?.type && step.when.type !== ConditionType.NONE ? `\u524D\u7F6E\u6761\u4EF6\uFF1A\u5DF2\u542F\u7528 (${step.when.type})` : "\u524D\u7F6E\u6761\u4EF6\uFF08\u53EF\u9009\uFF1A\u6309\u8868\u5355\u503C\u6216\u5143\u7D20\u72B6\u6001\u51B3\u5B9A\u662F\u5426\u6267\u884C\u6B64\u6B65\uFF09";
    const condGrid = document.createElement("div");
    condGrid.className = "cond-grid";
    const cType = createSelect(condOpts, step.when?.type || ConditionType.NONE, (val) => {
      step.when = { ...step.when || {}, type: val };
      summary.textContent = val !== ConditionType.NONE ? `\u524D\u7F6E\u6761\u4EF6\uFF1A\u5DF2\u542F\u7528 (${val})` : "\u524D\u7F6E\u6761\u4EF6\uFF08\u53EF\u9009\uFF09";
    });
    const cSel = document.createElement("input");
    cSel.type = "text";
    cSel.className = "mono";
    cSel.placeholder = "\u6761\u4EF6\u5143\u7D20 CSS \u6216 XPath\uFF0C\u5982 #env-select";
    cSel.value = step.when?.selector || "";
    cSel.addEventListener("input", () => {
      step.when = { ...step.when || {}, selector: cSel.value };
    });
    const cVal = document.createElement("input");
    cVal.type = "text";
    cVal.placeholder = "\u671F\u671B\u503C\u6216\u6587\u672C";
    cVal.value = step.when?.value || "";
    cVal.addEventListener("input", () => {
      step.when = { ...step.when || {}, value: cVal.value };
    });
    condGrid.append(cType, cSel, cVal);
    details.append(summary, condGrid);
    card.append(top, grid, extra, details);
    elStepsList.appendChild(card);
  });
}
async function renderInspectorLogs(ruleId) {
  elInspectorLogs.textContent = "";
  const all = await Store.getLogs();
  const mine = ruleId ? all.filter((l) => l.ruleId === ruleId).slice(0, 6) : [];
  if (mine.length === 0) {
    const empty = document.createElement("div");
    empty.className = "muted-text";
    empty.textContent = "\u5F53\u524D\u89C4\u5219\u6682\u65E0\u6267\u884C\u8BB0\u5F55";
    elInspectorLogs.appendChild(empty);
    return;
  }
  for (const log of mine) {
    const item = document.createElement("div");
    item.className = "mini-log-item";
    const head = document.createElement("div");
    head.className = "mini-log-head";
    const pill = document.createElement("span");
    pill.className = `pill ${log.status === RunStatus.SUCCESS ? "ok" : log.status === RunStatus.FAILED ? "err" : ""}`;
    pill.textContent = log.status;
    const t = document.createElement("span");
    t.className = "muted-text";
    t.textContent = new Date(log.time).toLocaleTimeString("zh-CN", { hour12: false });
    head.append(pill, t);
    const sum = document.createElement("div");
    sum.className = "mini-log-summary";
    sum.textContent = log.summary || "-";
    item.append(head, sum);
    elInspectorLogs.appendChild(item);
  }
}
function bindEditor(rule) {
  draftRule = structuredClone(rule);
  elEditorEmpty.hidden = true;
  elForm.hidden = false;
  elErrors.hidden = true;
  document.getElementById("editor-title").textContent = draftRule.name;
  document.getElementById("editor-meta").textContent = `ID: ${draftRule.id}`;
  document.getElementById("f-enabled").checked = draftRule.enabled;
  document.getElementById("f-name").value = draftRule.name;
  document.getElementById("f-group").value = draftRule.group;
  document.getElementById("f-trigger").value = draftRule.triggerMode;
  document.getElementById("f-cooldown").value = String(draftRule.cooldownMs);
  document.getElementById("f-notes").value = draftRule.notes;
  renderUrlMatches();
  renderVariables();
  renderSteps();
  renderInspectorLogs(draftRule.id);
}
function selectRule(id) {
  selectedId = id;
  const found = rules.find((r) => r.id === id);
  renderSidebar();
  if (found) {
    bindEditor(found);
  } else {
    elEditorEmpty.hidden = false;
    elForm.hidden = true;
    draftRule = null;
    renderInspectorLogs(null);
  }
}
async function persistRules() {
  rules = await Store.saveRules(rules);
  updateStatsAndGroups();
  renderSidebar();
}
async function renderLogs() {
  const logs = await Store.getLogs();
  const tbody = document.getElementById("logs-tbody");
  tbody.textContent = "";
  if (logs.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "muted-text";
    td.textContent = "\u6682\u65E0\u6267\u884C\u65E5\u5FD7";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  for (const log of logs) {
    const tr = document.createElement("tr");
    const timeText = new Date(log.time).toLocaleString("zh-CN", { hour12: false });
    const statusClass = log.status === RunStatus.SUCCESS ? "ok" : log.status === RunStatus.FAILED ? "err" : "";
    const cells = [
      timeText,
      log.ruleName || "-",
      log.trigger === TriggerMode.AUTO ? "\u81EA\u52A8" : "\u624B\u52A8",
      null,
      log.url || "-",
      log.summary || "-"
    ];
    cells.forEach((val, idx) => {
      const td = document.createElement("td");
      if (idx === 3) {
        const pill = document.createElement("span");
        pill.className = `pill ${statusClass}`;
        pill.textContent = log.status;
        td.appendChild(pill);
      } else {
        if (idx === 4) td.className = "mono";
        td.textContent = val;
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
}
document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "logs") renderLogs();
  });
});
document.getElementById("set-global-enabled").addEventListener("change", async (e) => {
  await Store.saveSettings({ globalEnabled: e.target.checked });
  notify(e.target.checked ? "\u5DF2\u542F\u7528\u5168\u5C40\u81EA\u52A8\u6267\u884C" : "\u5DF2\u6682\u505C\u5168\u5C40\u81EA\u52A8\u6267\u884C");
});
document.getElementById("set-show-toast").addEventListener("change", async (e) => {
  await Store.saveSettings({ showToast: e.target.checked });
});
document.getElementById("token-chips").addEventListener("click", async (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  try {
    await navigator.clipboard.writeText(chip.dataset.token);
    notify(`\u5DF2\u590D\u5236 ${chip.dataset.token}`);
  } catch {
    notify(`\u8868\u8FBE\u5F0F\uFF1A${chip.dataset.token}`);
  }
});
elSearch.addEventListener("input", renderSidebar);
elFilterGroup.addEventListener("change", renderSidebar);
elTesterInput.addEventListener("input", runUrlTester);
document.getElementById("btn-add-rule").addEventListener("click", async () => {
  const newRule = normalizeRule({
    id: makeId("rule"),
    name: "\u65B0\u5EFA\u81EA\u52A8\u5316\u89C4\u5219",
    group: elFilterGroup.value || "\u9ED8\u8BA4\u5206\u7EC4",
    urlMatches: [{ type: MatchType.IP, pattern: "192.168.3.*:8080", note: "\u5185\u7F51\u5B9E\u4F8B" }],
    steps: [normalizeStep({ action: ActionType.INPUT, selectorMode: SelectorMode.PLACEHOLDER, selector: "\u8D26\u53F7", value: "" })]
  });
  rules.unshift(newRule);
  await persistRules();
  selectRule(newRule.id);
});
document.getElementById("btn-add-template").addEventListener("click", () => {
  const list = document.getElementById("template-list");
  list.textContent = "";
  for (const tpl of createScenarioTemplates()) {
    const item = document.createElement("div");
    item.className = "tpl-item";
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = tpl.name;
    const desc = document.createElement("div");
    desc.className = "muted-text";
    desc.textContent = tpl.notes;
    info.append(title, desc);
    const useBtn = document.createElement("button");
    useBtn.type = "button";
    useBtn.className = "btn primary sm";
    useBtn.textContent = "\u5BFC\u5165\u9884\u8BBE";
    useBtn.addEventListener("click", async () => {
      const created = cloneRuleForInstance(tpl, { name: tpl.name });
      rules.unshift(created);
      await persistRules();
      selectRule(created.id);
      elTemplateDialog.close();
      notify(`\u5DF2\u521B\u5EFA\u9884\u8BBE\u300C${created.name}\u300D`);
    });
    item.append(info, useBtn);
    list.appendChild(item);
  }
  elTemplateDialog.showModal();
});
document.getElementById("btn-close-template").addEventListener("click", () => {
  elTemplateDialog.close();
});
document.getElementById("btn-add-url").addEventListener("click", () => {
  if (!draftRule) return;
  draftRule.urlMatches.push(normalizeUrlMatch({ type: MatchType.IP, pattern: "", note: "" }));
  renderUrlMatches();
});
document.getElementById("btn-add-var").addEventListener("click", () => {
  if (!draftRule) return;
  draftRule.variables.push({ key: "", value: "", secret: false });
  renderVariables();
});
document.getElementById("btn-add-step").addEventListener("click", () => {
  if (!draftRule) return;
  draftRule.steps.push(
    normalizeStep({ action: ActionType.CLICK, selectorMode: SelectorMode.TEXT_CONTAINS, selector: "" })
  );
  renderSteps();
});
elForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!draftRule) return;
  const updated = normalizeRule({
    ...draftRule,
    enabled: document.getElementById("f-enabled").checked,
    name: document.getElementById("f-name").value,
    group: document.getElementById("f-group").value,
    triggerMode: document.getElementById("f-trigger").value,
    cooldownMs: Number(document.getElementById("f-cooldown").value) || 0,
    notes: document.getElementById("f-notes").value,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  const errs = validateRule(updated);
  if (errs.length > 0) {
    elErrors.textContent = errs.join("\uFF1B");
    elErrors.hidden = false;
    return;
  }
  elErrors.hidden = true;
  const idx = rules.findIndex((r) => r.id === updated.id);
  if (idx >= 0) rules[idx] = updated;
  else rules.unshift(updated);
  await persistRules();
  selectRule(updated.id);
  notify("\u89C4\u5219\u5DF2\u4FDD\u5B58");
});
document.getElementById("btn-clone-rule").addEventListener("click", async () => {
  if (!draftRule) return;
  const copy = cloneRuleForInstance(draftRule);
  rules.unshift(copy);
  await persistRules();
  selectRule(copy.id);
  notify("\u5DF2\u590D\u5236\u81EA\u52A8\u5316\uFF0C\u4FEE\u6539\u76EE\u6807\u7F51\u5740\u6216\u53D8\u91CF\u540E\u4FDD\u5B58\u5373\u53EF");
});
document.getElementById("btn-delete-rule").addEventListener("click", () => {
  if (!draftRule) return;
  document.getElementById("delete-dialog-msg").textContent = `\u5220\u9664\u300C${draftRule.name}\u300D\u540E\u65E0\u6CD5\u64A4\u9500\uFF0C\u786E\u5B9A\u7EE7\u7EED\u5417\uFF1F`;
  elDeleteDialog.showModal();
});
document.getElementById("btn-cancel-delete").addEventListener("click", () => {
  elDeleteDialog.close();
});
document.getElementById("btn-confirm-delete").addEventListener("click", async () => {
  if (!draftRule) return;
  const targetId = draftRule.id;
  rules = rules.filter((r) => r.id !== targetId);
  await persistRules();
  elDeleteDialog.close();
  selectRule(rules[0]?.id || null);
  notify("\u89C4\u5219\u5DF2\u5220\u9664");
});
function buildExportJson() {
  const grp = elExportGroup.value;
  const mode = document.getElementById("export-mode").value;
  const target = grp ? rules.filter((r) => r.group === grp) : rules;
  return JSON.stringify(exportRulesPayload(target, mode), null, 2);
}
document.getElementById("btn-export-download").addEventListener("click", () => {
  const json = buildExportJson();
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `autoflow-rules-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  notify("\u5DF2\u5BFC\u51FA JSON \u6587\u4EF6");
});
document.getElementById("btn-export-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(buildExportJson());
  notify("\u5DF2\u590D\u5236\u89C4\u5219 JSON \u5230\u526A\u8D34\u677F");
});
document.getElementById("import-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  document.getElementById("import-text").value = await file.text();
});
document.getElementById("btn-import-run").addEventListener("click", async () => {
  const raw = document.getElementById("import-text").value.trim();
  const statusEl = document.getElementById("import-status");
  if (!raw) {
    statusEl.textContent = "\u8BF7\u5148\u9009\u62E9\u6587\u4EF6\u6216\u7C98\u8D34 JSON";
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    const mode = document.getElementById("import-mode").value;
    const res = importRulesPayload(rules, parsed, mode);
    rules = res.rules;
    await persistRules();
    statusEl.textContent = `\u5BFC\u5165\u6210\u529F\uFF1A\u65B0\u589E ${res.added} \u6761\uFF0C\u66F4\u65B0 ${res.updated} \u6761`;
    notify(statusEl.textContent);
    if (rules[0]) selectRule(rules[0].id);
  } catch (err) {
    statusEl.textContent = `\u5BFC\u5165\u5931\u8D25\uFF1A${err.message}`;
  }
});
document.getElementById("btn-refresh-logs").addEventListener("click", renderLogs);
document.getElementById("btn-clear-logs").addEventListener("click", async () => {
  await Store.clearLogs();
  await renderLogs();
  await renderInspectorLogs(selectedId);
  notify("\u5DF2\u6E05\u7A7A\u6267\u884C\u65E5\u5FD7");
});
async function init() {
  const settings = await Store.getSettings();
  document.getElementById("set-global-enabled").checked = settings.globalEnabled;
  document.getElementById("set-show-toast").checked = settings.showToast;
  lastPick = await Store.getLastPick();
  if (lastPick?.selector) {
    const hint = document.getElementById("editor-pick-hint");
    hint.textContent = `\u6700\u8FD1\u62FE\u53D6\uFF1A${lastPick.selector}`;
    hint.hidden = false;
  }
  rules = await Store.getRules();
  updateStatsAndGroups();
  renderSidebar();
  const params = new URLSearchParams(location.search);
  const editId = params.get("edit");
  if (editId && rules.some((r) => r.id === editId)) {
    selectRule(editId);
    history.replaceState(null, "", location.pathname);
    notify("\u5DF2\u52A0\u8F7D\u521A\u5F55\u5236\u7684\u89C4\u5219\uFF0C\u53EF\u7EE7\u7EED\u8C03\u6574\u540E\u4FDD\u5B58");
    return;
  }
  const newUrl = params.get("newUrl");
  if (newUrl) {
    const host = (() => {
      try {
        return new URL(newUrl).host;
      } catch {
        return "\u5F53\u524D\u7AD9\u70B9";
      }
    })();
    const created = normalizeRule({
      id: makeId("rule"),
      name: `\u89C4\u5219 \xB7 ${host}`,
      group: "\u5F53\u524D\u7AD9\u70B9",
      urlMatches: [{ type: MatchType.PREFIX, pattern: newUrl.split("?")[0], note: "\u5F53\u524D\u9875\u9762" }],
      steps: [normalizeStep({ action: ActionType.INPUT, selectorMode: SelectorMode.PLACEHOLDER, selector: "", value: "" })]
    });
    rules.unshift(created);
    await persistRules();
    selectRule(created.id);
    history.replaceState(null, "", location.pathname);
    return;
  }
  if (rules.length > 0) {
    selectRule(rules[0].id);
  }
}
init();
