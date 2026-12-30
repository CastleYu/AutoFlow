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
  static SCREENSHOT = "screenshot";
};
var ScreenshotMode = class {
  static VIEWPORT = "viewport";
  static FULL_PAGE = "full_page";
  static ELEMENT = "element";
};
var PlaywrightFormat = class {
  static TS_TEST = "ts_test";
  static NODE_SCRIPT = "node_script";
  static PYTHON_SYNC = "python_sync";
};
var PlaywrightSecretMode = class {
  static ENV = "env";
  static INLINE = "inline";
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
function pad2(n) {
  return String(n).padStart(2, "0");
}
function randomAlphaNum(len = 6) {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const size = Math.min(32, Math.max(1, Number(len) || 6));
  let out = "";
  for (let i = 0; i < size; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}
function resolveDynamicToken(token, ctx = {}) {
  const now = ctx.now instanceof Date ? ctx.now : /* @__PURE__ */ new Date();
  if (token === "$date") {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }
  if (token === "$time") {
    return `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  }
  if (token === "$timestamp") {
    return String(now.getTime());
  }
  if (token === "$rand" || token.startsWith("$rand:")) {
    const len = token.includes(":") ? Number(token.split(":")[1]) : 6;
    return randomAlphaNum(len);
  }
  if (token === "$host" && ctx.url) {
    try {
      return new URL(ctx.url).host;
    } catch {
      return "";
    }
  }
  if (token.startsWith("$query:") && ctx.url) {
    const param = token.slice("$query:".length);
    try {
      return new URL(ctx.url).searchParams.get(param) ?? "";
    } catch {
      return "";
    }
  }
  return null;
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
function interpolate(template, variables = [], ctx = {}) {
  if (typeof template !== "string" || !template.includes("{{")) return template ?? "";
  const map = /* @__PURE__ */ new Map();
  for (const item of variables) {
    if (item && item.key) map.set(item.key, item.value ?? "");
  }
  return template.replace(/\{\{\s*([a-zA-Z0-9_.:$-]+)\s*\}\}/g, (raw, key) => {
    if (key.startsWith("$")) {
      const dyn = resolveDynamicToken(key, ctx);
      if (dyn !== null) return dyn;
    }
    return map.has(key) ? String(map.get(key)) : raw;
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
      const needsElementSelector = !OPTIONAL_SELECTOR_ACTIONS.has(step.action) || step.action === ActionType.SCREENSHOT && step.screenshotMode === ScreenshotMode.ELEMENT;
      if (needsElementSelector && !step.selector?.trim()) {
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

// src/shared/playwright-exporter.js
var BTN_SELECTOR = [
  "button",
  "a",
  'input[type="submit"]',
  'input[type="button"]',
  '[role="button"]',
  ".ant-btn",
  ".el-button",
  ".arco-btn",
  ".t-button",
  ".n-button",
  ".ivu-btn",
  ".v-btn",
  ".MuiButton-root",
  ".p-button",
  ".semi-button"
].join(", ");
var FORM_CONTROL_SELECTOR = [
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"])',
  "textarea",
  "select",
  '[contenteditable="true"]',
  '[role="combobox"]',
  '[role="switch"]',
  '[aria-haspopup="listbox"]',
  ".el-select__wrapper",
  ".ant-select-selector",
  ".arco-select-view",
  ".t-select__wrap",
  ".n-base-selection",
  ".ivu-select-selection",
  ".v-select .v-field",
  ".MuiSelect-select",
  ".p-select",
  ".p-dropdown",
  ".semi-select",
  "mat-select",
  "nz-select"
].join(", ");
var FORM_CONTAINER_SELECTOR = [
  ".ant-form-item",
  ".el-form-item",
  ".arco-form-item",
  ".t-form__item",
  ".n-form-item",
  ".ivu-form-item",
  ".v-input",
  ".MuiFormControl-root",
  ".p-field",
  ".chakra-form-control",
  ".semi-form-field",
  "mat-form-field",
  "nz-form-item",
  ".form-group",
  ".field",
  "tr",
  "li",
  "dl"
].join(", ");
var OPTION_SPECIFIC_SELECTOR = [
  ".el-select-dropdown__item",
  ".ant-select-item-option",
  "nz-option-item",
  "mat-option",
  ".arco-select-option",
  ".t-select-option",
  ".n-base-select-option",
  ".ivu-select-item",
  ".v-list-item",
  ".MuiMenuItem-root",
  ".p-select-option",
  ".p-dropdown-item",
  ".semi-select-option"
].join(", ");
var OPTION_GENERIC_SELECTOR = '[role="option"], [data-radix-collection-item], .dropdown-item';
function jsStr(value) {
  return JSON.stringify(String(value ?? ""));
}
function pyStr(value) {
  return JSON.stringify(String(value ?? ""));
}
function escapeRegexChars(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function buildCjkFlexiblePattern(text, exact) {
  const cleaned = String(text || "").trim().replace(/\s+/g, " ");
  const parts = Array.from(cleaned).map((ch) => escapeRegexChars(ch));
  let body = "";
  for (let i = 0; i < parts.length; i++) {
    body += parts[i];
    if (i < parts.length - 1 && /[\u4e00-\u9fff]/.test(cleaned[i]) && /[\u4e00-\u9fff]/.test(cleaned[i + 1])) {
      body += "\\s*";
    }
  }
  return exact ? `^\\s*${body}\\s*$` : body;
}
function toEnvKey(prefix, rawKey) {
  const clean = String(rawKey || "VAR").trim().replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  return `${prefix}_${clean || "VALUE"}`;
}
function slugifyName(name) {
  const ascii = String(name || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42);
  return ascii || "autoflow-script";
}
function inferStartUrl(rule, logs = []) {
  const r = normalizeRule(rule);
  if (Array.isArray(logs) && logs.length > 0) {
    const matchedLog = logs.find((l) => l && l.ruleId === r.id && /^https?:\/\//i.test(l.url || ""));
    if (matchedLog) return matchedLog.url;
  }
  const matches = getRuleUrlMatches(r);
  for (const m of matches) {
    const pat = String(m.pattern || "").trim();
    if (!pat) continue;
    if ((m.type === MatchType.EXACT || m.type === MatchType.PREFIX) && /^https?:\/\//i.test(pat)) {
      return pat;
    }
    if (m.type === MatchType.IP && !pat.includes("*") && !pat.includes("/") && !pat.includes("-")) {
      return /^https?:\/\//i.test(pat) ? pat : `http://${pat}`;
    }
  }
  for (const m of matches) {
    const pat = String(m.pattern || "").trim();
    if (m.type === MatchType.WILDCARD && /^https?:\/\//i.test(pat) && !pat.includes("*")) {
      return pat;
    }
  }
  return "";
}
function suggestExportFilename(rulesInput, format = PlaywrightFormat.TS_TEST) {
  const list = Array.isArray(rulesInput) ? rulesInput : [rulesInput];
  const base = list.length === 1 ? slugifyName(list[0]?.name) : `autoflow-suite-${list.length}`;
  if (format === PlaywrightFormat.PYTHON_SYNC) return `${base}.py`;
  if (format === PlaywrightFormat.NODE_SCRIPT) return `${base}.mjs`;
  return `${base}.spec.ts`;
}
function hasDynamicTokens(str) {
  return /\{\{\s*\$(?:date|time|timestamp|rand(?::\d+)?|host|query:[^}]+)\s*\}\}/.test(String(str || ""));
}
function hasTemplateTokens(str) {
  return /\{\{\s*[^}]+\s*\}\}/.test(String(str || ""));
}
function ensureScreenshotPath(rawValue, stepIdx) {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return `autoflow-step-${stepIdx + 1}.png`;
  return /\.(png|jpe?g)$/i.test(trimmed) ? trimmed : `${trimmed}.png`;
}
function describeStep(step, idx) {
  const labels = {
    [ActionType.INPUT]: "\u8F93\u5165",
    [ActionType.CLICK]: "\u70B9\u51FB",
    [ActionType.CHECK]: step.checked ? "\u52FE\u9009" : "\u53D6\u6D88\u52FE\u9009",
    [ActionType.SELECT]: "\u9009\u62E9\u4E0B\u62C9",
    [ActionType.KEYPRESS]: "\u6309\u952E",
    [ActionType.SCROLL]: "\u6EDA\u52A8",
    [ActionType.WAIT]: "\u7B49\u5F85",
    [ActionType.SCREENSHOT]: step.screenshotMode === ScreenshotMode.FULL_PAGE ? "\u957F\u622A\u56FE" : step.screenshotMode === ScreenshotMode.ELEMENT ? "\u5143\u7D20\u622A\u56FE" : "\u5C4F\u5E55\u622A\u56FE"
  };
  const act = labels[step.action] || step.action;
  const target = step.selector ? ` ${step.selector}` : "";
  return `\u6B65\u9AA4 ${idx + 1}: ${act}${target}`.trim();
}
function jsValueExpr(rawValue, varsVarName, helpers) {
  const text = String(rawValue ?? "");
  if (!hasTemplateTokens(text)) {
    return jsStr(text);
  }
  if (!hasDynamicTokens(text)) {
    const exactVar = text.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exactVar) {
      return `${varsVarName}[${jsStr(exactVar[1])}] ?? ''`;
    }
  }
  helpers.add("resolveTemplate");
  return `resolveTemplate(${jsStr(text)}, ${varsVarName}, page.url())`;
}
function jsLocatorExpr(step, helpers) {
  const sel = String(step.selector || "").trim();
  const exact = Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);
  switch (step.selectorMode) {
    case SelectorMode.XPATH:
      return `page.locator(${jsStr(`xpath=${sel}`)})`;
    case SelectorMode.PLACEHOLDER:
      return `page.getByPlaceholder(${jsStr(sel)}, { exact: ${exact} }).first()`;
    case SelectorMode.TEXT_EXACT:
    case SelectorMode.TEXT_CONTAINS:
    case SelectorMode.TEXT: {
      const pattern = buildCjkFlexiblePattern(sel, exact);
      return `page.locator(${jsStr(BTN_SELECTOR)}).filter({ hasText: new RegExp(${jsStr(pattern)}) }).first()`;
    }
    case SelectorMode.LABEL_AFTER:
      helpers.add("findAfterLabel");
      return `await findAfterLabel(page, ${jsStr(sel)}, ${exact})`;
    case SelectorMode.PARENT_TEXT_BUTTON:
      helpers.add("findParentButton");
      return `await findParentButton(page, ${jsStr(sel)}, ${exact})`;
    case SelectorMode.CSS:
    default:
      return `page.locator(${jsStr(sel)}).first()`;
  }
}
function jsConditionExpr(when, varsVarName, helpers) {
  if (!when || when.type === ConditionType.NONE) return null;
  helpers.add("checkCondition");
  const expectedExpr = jsValueExpr(when.value || "", varsVarName, helpers);
  return `await checkCondition(page, ${jsStr(when.type)}, ${jsStr(when.selector || "")}, ${expectedExpr})`;
}
function buildJsStepLines(step, idx, varsVarName, helpers, opts, indent) {
  const lines = [];
  const pad = " ".repeat(indent);
  const timeout = Math.max(200, Number(step.waitTimeoutMs) || 5e3);
  const delayMs = opts.includeDelays ? Math.max(0, Number(step.delayMs) || 0) : 0;
  const coreLines = [];
  const cPad = " ".repeat(indent + (step.repeatCount > 1 ? 2 : 0));
  const hasSel = Boolean(step.selector?.trim());
  const valExpr = jsValueExpr(step.value, varsVarName, helpers);
  if (step.action === ActionType.WAIT) {
    if (hasSel) {
      const loc = jsLocatorExpr(step, helpers);
      coreLines.push(`${cPad}await (${loc}).waitFor({ state: 'visible', timeout: ${timeout} });`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else if (step.action === ActionType.SCREENSHOT) {
    const shotMode = step.screenshotMode || ScreenshotMode.VIEWPORT;
    const pathVal = step.value?.trim() ? jsValueExpr(ensureScreenshotPath(step.value, idx), varsVarName, helpers) : jsStr(ensureScreenshotPath("", idx));
    if (shotMode === ScreenshotMode.ELEMENT && hasSel) {
      const loc = jsLocatorExpr(step, helpers);
      const shotVar = `shotTarget${idx + 1}`;
      coreLines.push(`${cPad}const ${shotVar} = ${loc};`);
      coreLines.push(`${cPad}await ${shotVar}.scrollIntoViewIfNeeded({ timeout: ${timeout} });`);
      coreLines.push(`${cPad}await ${shotVar}.screenshot({ path: ${pathVal} });`);
    } else if (shotMode === ScreenshotMode.FULL_PAGE) {
      if (hasSel) {
        helpers.add("screenshotScrollable");
        const loc = jsLocatorExpr(step, helpers);
        coreLines.push(`${cPad}await screenshotScrollable(page, ${loc}, ${pathVal});`);
      } else {
        coreLines.push(`${cPad}await page.screenshot({ path: ${pathVal}, fullPage: true });`);
      }
    } else {
      coreLines.push(`${cPad}await page.screenshot({ path: ${pathVal} });`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else if (step.action === ActionType.SCROLL && !hasSel) {
    const raw = String(step.value || "").trim().toLowerCase();
    if (raw === "top") {
      coreLines.push(`${cPad}await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));`);
    } else if (raw === "bottom" || !raw) {
      coreLines.push(`${cPad}await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));`);
    } else {
      const px = Number.isFinite(Number(raw)) ? Number(raw) : 500;
      coreLines.push(`${cPad}await page.evaluate(() => window.scrollBy({ top: ${px}, behavior: 'smooth' }));`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else if (step.action === ActionType.KEYPRESS && !hasSel) {
    coreLines.push(`${cPad}await page.keyboard.press(${valExpr} || 'Enter');`);
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  } else {
    const loc = jsLocatorExpr(step, helpers);
    const tVar = `target${idx + 1}`;
    coreLines.push(`${cPad}const ${tVar} = ${loc};`);
    if (step.action === ActionType.INPUT) {
      coreLines.push(`${cPad}await ${tVar}.waitFor({ state: 'visible', timeout: ${timeout} });`);
      coreLines.push(`${cPad}await ${tVar}.fill(${valExpr});`);
    } else if (step.action === ActionType.CLICK) {
      coreLines.push(`${cPad}await ${tVar}.click({ timeout: ${timeout} });`);
    } else if (step.action === ActionType.CHECK) {
      helpers.add("setCheckedSmart");
      coreLines.push(`${cPad}await setCheckedSmart(${tVar}, ${Boolean(step.checked)}, ${timeout});`);
    } else if (step.action === ActionType.SELECT) {
      helpers.add("selectOptionSmart");
      coreLines.push(`${cPad}await selectOptionSmart(page, ${tVar}, ${valExpr}, ${timeout});`);
    } else if (step.action === ActionType.KEYPRESS) {
      coreLines.push(`${cPad}await ${tVar}.press(${valExpr} || 'Enter', { timeout: ${timeout} });`);
    } else if (step.action === ActionType.SCROLL) {
      coreLines.push(`${cPad}await ${tVar}.scrollIntoViewIfNeeded({ timeout: ${timeout} });`);
    }
    if (delayMs > 0) coreLines.push(`${cPad}await page.waitForTimeout(${delayMs});`);
  }
  let body = coreLines;
  if (step.repeatCount > 1) {
    body = [
      `${pad}for (let rep = 0; rep < ${step.repeatCount}; rep++) {`,
      ...body,
      `${pad}}`
    ];
  }
  const needsPolicy = step.retryCount && step.retryCount > 0 || step.onError === ErrorPolicy.SKIP || step.onError === ErrorPolicy.RELOAD;
  if (needsPolicy) {
    helpers.add("runWithPolicy");
    const retries = Math.max(0, Number(step.retryCount) || 0);
    const interval = Math.max(100, Number(step.retryIntervalMs) || 800);
    const policy = step.onError || ErrorPolicy.STOP;
    const inner = body.map((l) => `  ${l}`);
    body = [
      `${pad}await runWithPolicy(page, async () => {`,
      ...inner,
      `${pad}}, { retries: ${retries}, retryIntervalMs: ${interval}, policy: ${jsStr(policy)} });`
    ];
  }
  const condExpr = jsConditionExpr(step.when, varsVarName, helpers);
  if (condExpr) {
    const inner = body.map((l) => `  ${l}`);
    lines.push(`${pad}if (${condExpr}) {`);
    lines.push(...inner);
    lines.push(`${pad}}`);
  } else {
    lines.push(...body);
  }
  return lines;
}
function buildJsHelpers(helpers, isTs) {
  if (helpers.size === 0) return "";
  const blocks = [];
  const pageT = isTs ? ": Page" : "";
  const locT = isTs ? ": Locator" : "";
  const strT = isTs ? ": string" : "";
  const boolT = isTs ? ": boolean" : "";
  const numT = isTs ? ": number" : "";
  const recT = isTs ? ": Record<string, string>" : "";
  if (helpers.has("resolveTemplate")) {
    blocks.push(`function resolveTemplate(tpl${strT}, vars${recT}, currentUrl${strT})${isTs ? ": string" : ""} {
  const now = new Date();
  const pad = (n${numT}) => String(n).padStart(2, '0');
  return String(tpl || '').replace(/\\{\\{\\s*([^}]+?)\\s*\\}\\}/g, (_, rawKey) => {
    const k = rawKey.trim();
    if (k === '$date') return \`\${now.getFullYear()}-\${pad(now.getMonth() + 1)}-\${pad(now.getDate())}\`;
    if (k === '$time') return \`\${pad(now.getHours())}:\${pad(now.getMinutes())}:\${pad(now.getSeconds())}\`;
    if (k === '$timestamp') return String(now.getTime());
    if (k === '$rand' || k.startsWith('$rand:')) {
      const len = k.includes(':') ? Math.min(32, Math.max(1, Number(k.split(':')[1]) || 6)) : 6;
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    }
    if (k === '$host') {
      try { return new URL(currentUrl).host; } catch { return ''; }
    }
    if (k.startsWith('$query:')) {
      try { return new URL(currentUrl).searchParams.get(k.slice(7)) ?? ''; } catch { return ''; }
    }
    return k in vars ? vars[k] : '';
  });
}`);
  }
  if (helpers.has("findAfterLabel")) {
    blocks.push(`async function findAfterLabel(page${pageT}, labelText${strT}, exact${boolT})${isTs ? ": Promise<Locator>" : ""} {
  const byLabel = page.getByLabel(labelText, { exact }).first();
  if (await byLabel.count()) return byLabel;
  const escaped = labelText.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  const re = new RegExp(exact ? \`^\\\\s*\${escaped}\\\\s*[:\uFF1A*]?\\\\s*$\` : escaped);
  const container = page.locator(${jsStr(FORM_CONTAINER_SELECTOR)}).filter({ hasText: re }).first();
  if (await container.count()) {
    const ctrl = container.locator(${jsStr(FORM_CONTROL_SELECTOR)}).first();
    if (await ctrl.count()) return ctrl;
  }
  return page.locator(\`xpath=(//*[self::label or self::th or self::dt or self::span or self::div][contains(normalize-space(.), \${JSON.stringify(labelText)})]/following::*[self::input or self::textarea or self::select][1])\`).first();
}`);
  }
  if (helpers.has("findParentButton")) {
    blocks.push(`async function findParentButton(page${pageT}, expr${strT}, exact${boolT})${isTs ? ": Promise<Locator>" : ""} {
  const parts = expr.split('>>').map((s) => s.trim()).filter(Boolean);
  const containerText = parts[0] || '';
  const btnText = parts[1] || '';
  const esc = (s${strT}) => s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  const cRe = new RegExp(esc(containerText));
  const container = page.locator('[role="dialog"], .ant-modal, .el-dialog, .arco-modal, dialog, section, article, .card, div').filter({ hasText: cRe }).last();
  if (btnText) {
    const bRe = new RegExp(exact ? \`^\\\\s*\${esc(btnText)}\\\\s*$\` : esc(btnText));
    return container.locator(${jsStr(BTN_SELECTOR)}).filter({ hasText: bRe }).first();
  }
  return container.locator(${jsStr(BTN_SELECTOR)}).first();
}`);
  }
  if (helpers.has("setCheckedSmart")) {
    blocks.push(`async function setCheckedSmart(target${locT}, desired${boolT}, timeout${numT}) {
  await target.waitFor({ state: 'visible', timeout });
  const tag = await target.evaluate((el) => el.tagName.toLowerCase());
  const type = await target.getAttribute('type');
  if (tag === 'input' && (type === 'checkbox' || type === 'radio')) {
    if (desired) await target.check({ timeout });
    else await target.uncheck({ timeout });
    return;
  }
  const aria = await target.getAttribute('aria-checked');
  if (aria === 'true' || aria === 'false') {
    if ((aria === 'true') !== desired) await target.click({ timeout });
    return;
  }
  const inner = target.locator('input[type="checkbox"], input[type="radio"]').first();
  if (await inner.count()) {
    if ((await inner.isChecked()) !== desired) await target.click({ timeout });
    return;
  }
  await target.click({ timeout });
}`);
  }
  if (helpers.has("selectOptionSmart")) {
    blocks.push(`async function selectOptionSmart(page${pageT}, target${locT}, value${strT}, timeout${numT}) {
  await target.waitFor({ state: 'visible', timeout });
  const tag = await target.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'select') {
    try { await target.selectOption({ label: value }, { timeout }); return; } catch {}
    await target.selectOption(value, { timeout });
    return;
  }
  const useMouseDown = await target.evaluate((el) => Boolean((el.closest('.ant-select') && !el.closest('nz-select')) || el.closest('.MuiSelect-select')));
  if (useMouseDown) {
    await target.dispatchEvent('mousedown', { button: 0, bubbles: true });
  } else {
    await target.click({ timeout });
  }
  const esc = value.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  for (const sel of [${jsStr(OPTION_SPECIFIC_SELECTOR)}, ${jsStr(OPTION_GENERIC_SELECTOR)}]) {
    const exactOpt = page.locator(sel).filter({ hasText: new RegExp(\`^\\\\s*\${esc}\\\\s*$\`) }).first();
    if (await exactOpt.isVisible().catch(() => false)) { await exactOpt.click({ timeout }); return; }
    const looseOpt = page.locator(sel).filter({ hasText: new RegExp(esc) }).first();
    if (await looseOpt.isVisible().catch(() => false)) { await looseOpt.click({ timeout }); return; }
  }
  await page.locator(${jsStr(OPTION_SPECIFIC_SELECTOR)} + ', ' + ${jsStr(OPTION_GENERIC_SELECTOR)}).filter({ hasText: value }).first().click({ timeout });
}`);
  }
  if (helpers.has("screenshotScrollable")) {
    blocks.push(`async function screenshotScrollable(page${pageT}, container${locT}, filePath${strT}) {
  const isScrollable = await container.evaluate((el) => el.scrollHeight > el.clientHeight + 4).catch(() => false);
  if (!isScrollable) {
    await container.screenshot({ path: filePath });
    return;
  }
  const prevStyle = await container.evaluate((el) => {
    const prev = { height: el.style.height, maxHeight: el.style.maxHeight, overflow: el.style.overflow };
    el.style.height = \`\${el.scrollHeight}px\`;
    el.style.maxHeight = 'none';
    el.style.overflow = 'visible';
    return prev;
  });
  try {
    await container.screenshot({ path: filePath });
  } finally {
    await container.evaluate((el, p) => {
      el.style.height = p.height;
      el.style.maxHeight = p.maxHeight;
      el.style.overflow = p.overflow;
    }, prevStyle);
  }
}`);
  }
  if (helpers.has("checkCondition")) {
    blocks.push(`async function checkCondition(page${pageT}, type${strT}, selector${strT}, expected${strT})${isTs ? ": Promise<boolean>" : ""} {
  if (!selector) return true;
  const loc = selector.startsWith('//') || selector.startsWith('(') ? page.locator(\`xpath=\${selector}\`).first() : page.locator(selector).first();
  const visible = await loc.isVisible().catch(() => false);
  if (type === 'exists') return visible;
  if (type === 'not_exists') return !visible;
  if (!visible) return false;
  if (type === 'checked' || type === 'unchecked') {
    const aria = await loc.getAttribute('aria-checked');
    const isChk = aria === 'true' ? true : aria === 'false' ? false : await loc.isChecked().catch(() => false);
    return type === 'checked' ? isChk : !isChk;
  }
  if (type === 'value_equals' || type === 'value_contains') {
    const cur = await loc.inputValue().catch(async () => (await loc.textContent()) || '');
    return type === 'value_equals' ? cur === expected : cur.includes(expected);
  }
  if (type === 'text_contains') {
    const txt = (await loc.textContent()) || '';
    return txt.includes(expected);
  }
  return true;
}`);
  }
  if (helpers.has("runWithPolicy")) {
    blocks.push(`async function runWithPolicy(page${pageT}, fn${isTs ? ": () => Promise<void>" : ""}, opts${isTs ? ": { retries: number; retryIntervalMs: number; policy: string }" : ""}) {
  let lastErr${isTs ? ": unknown" : ""} = null;
  for (let attempt = 0; attempt <= opts.retries; attempt++) {
    try {
      await fn();
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < opts.retries) await page.waitForTimeout(opts.retryIntervalMs);
    }
  }
  if (opts.policy === 'skip') return;
  if (opts.policy === 'reload') {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await fn();
    return;
  }
  throw lastErr;
}`);
  }
  return `
// ---- AutoFlow Helpers ----
${blocks.join("\n\n")}
`;
}
function generateJsOrTs(rules2, opts) {
  const isTs = opts.format === PlaywrightFormat.TS_TEST;
  const helpers = /* @__PURE__ */ new Set();
  const envKeys = /* @__PURE__ */ new Set();
  const warnings = [];
  const ruleBlocks = [];
  rules2.forEach((rawRule, rIdx) => {
    const rule = normalizeRule(rawRule);
    const inferred = rules2.length === 1 && opts.startUrl?.trim() || inferStartUrl(rule, opts.logs);
    const urlEnvKey = rules2.length === 1 ? "TARGET_URL" : `TARGET_URL_${rIdx + 1}`;
    if (!inferred) {
      envKeys.add(urlEnvKey);
      warnings.push(`\u89C4\u5219\u300C${rule.name}\u300D\u7684\u7F51\u5740\u5339\u914D\u4E3A\u901A\u914D/\u7F51\u6BB5/\u6B63\u5219\uFF0C\u8BF7\u5728\u8FD0\u884C\u65F6\u8BBE\u7F6E\u73AF\u5883\u53D8\u91CF ${urlEnvKey} \u6216\u4FEE\u6539\u811A\u672C\u4E2D\u7684\u76EE\u6807\u7F51\u5740`);
    }
    const varsVarName = "vars";
    const varLines = [];
    for (const v of rule.variables) {
      if (v.secret && opts.secretMode === PlaywrightSecretMode.ENV) {
        const envKey = toEnvKey("AF", v.key);
        envKeys.add(envKey);
        varLines.push(`    ${jsStr(v.key)}: process.env.${envKey} ?? '',`);
      } else {
        varLines.push(`    ${jsStr(v.key)}: ${jsStr(v.value)},`);
      }
    }
    const targetUrlExpr = inferred ? `process.env.${urlEnvKey} ?? ${jsStr(inferred)}` : `process.env.${urlEnvKey} ?? 'https://example.com'`;
    const bodyIndent = isTs ? 4 : 4;
    const stepBlocks = [];
    rule.steps.forEach((step, sIdx) => {
      const title = describeStep(step, sIdx);
      if (isTs) {
        const innerLines = buildJsStepLines(step, sIdx, varsVarName, helpers, opts, 6);
        stepBlocks.push(`    await test.step(${jsStr(title)}, async () => {
${innerLines.join("\n")}
    });`);
      } else {
        const innerLines = buildJsStepLines(step, sIdx, varsVarName, helpers, opts, bodyIndent);
        stepBlocks.push(`    // ${title}
${innerLines.join("\n")}`);
      }
    });
    const varsDecl = varLines.length > 0 ? `    const ${varsVarName}${isTs ? ": Record<string, string>" : ""} = {
${varLines.join("\n")}
    };
` : "";
    if (isTs) {
      ruleBlocks.push(
        `  test(${jsStr(rule.name)}, async ({ page }) => {
${varsDecl}    await page.goto(${targetUrlExpr}, { waitUntil: 'domcontentloaded' });

${stepBlocks.join("\n\n")}
  });`
      );
    } else {
      ruleBlocks.push(
        `  // \u89C4\u5219\uFF1A${rule.name}
  {
${varsDecl}    await page.goto(${targetUrlExpr}, { waitUntil: 'domcontentloaded' });

${stepBlocks.join("\n\n")}
  }`
      );
    }
  });
  const envHeader = envKeys.size > 0 ? `// \u73AF\u5883\u53D8\u91CF\uFF1A${Array.from(envKeys).join(", ")}
` : "";
  const helperCode = buildJsHelpers(helpers, isTs);
  let code = "";
  if (isTs) {
    const needLocator = helpers.has("findAfterLabel") || helpers.has("findParentButton") || helpers.has("setCheckedSmart") || helpers.has("selectOptionSmart") || helpers.has("screenshotScrollable");
    const needPage = needLocator || helpers.has("checkCondition") || helpers.has("runWithPolicy");
    const typeImports = [needPage ? "type Page" : "", needLocator ? "type Locator" : ""].filter(Boolean).join(", ");
    const importLine = `import { test${typeImports ? `, ${typeImports}` : ""} } from '@playwright/test';`;
    const suiteName = rules2.length === 1 ? rules2[0].name : `AutoFlow \u81EA\u52A8\u5316\u5957\u4EF6 (${rules2.length} \u6761\u89C4\u5219)`;
    code = `// \u7531 AutoFlow \u81EA\u52A8\u751F\u6210 (${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)})
${envHeader}${importLine}

test.describe(${jsStr(suiteName)}, () => {
${ruleBlocks.join("\n\n")}
});
${helperCode}`;
  } else {
    code = `// \u7531 AutoFlow \u81EA\u52A8\u751F\u6210 (${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)})
${envHeader}import { chromium } from 'playwright';

async function main() {
  const browser = await chromium.launch({ headless: ${Boolean(opts.headless)} });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
${ruleBlocks.join("\n\n")}
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
${helperCode}`;
  }
  return { code, envKeys: Array.from(envKeys), warnings };
}
function pyValueExpr(rawValue, helpers) {
  const text = String(rawValue ?? "");
  if (!hasTemplateTokens(text)) {
    return pyStr(text);
  }
  if (!hasDynamicTokens(text)) {
    const exactVar = text.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exactVar) {
      return `vars_map.get(${pyStr(exactVar[1])}, "")`;
    }
  }
  helpers.add("resolve_template");
  return `resolve_template(${pyStr(text)}, vars_map, page.url)`;
}
function pyLocatorExpr(step, helpers) {
  const sel = String(step.selector || "").trim();
  const exact = Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);
  const pyBool = exact ? "True" : "False";
  switch (step.selectorMode) {
    case SelectorMode.XPATH:
      return `page.locator(${pyStr(`xpath=${sel}`)})`;
    case SelectorMode.PLACEHOLDER:
      return `page.get_by_placeholder(${pyStr(sel)}, exact=${pyBool}).first`;
    case SelectorMode.TEXT_EXACT:
    case SelectorMode.TEXT_CONTAINS:
    case SelectorMode.TEXT: {
      helpers.add("re");
      const pattern = buildCjkFlexiblePattern(sel, exact);
      return `page.locator(${pyStr(BTN_SELECTOR)}).filter(has_text=re.compile(${pyStr(pattern)})).first`;
    }
    case SelectorMode.LABEL_AFTER:
      helpers.add("re");
      helpers.add("find_after_label");
      return `find_after_label(page, ${pyStr(sel)}, ${pyBool})`;
    case SelectorMode.PARENT_TEXT_BUTTON:
      helpers.add("re");
      helpers.add("find_parent_button");
      return `find_parent_button(page, ${pyStr(sel)}, ${pyBool})`;
    case SelectorMode.CSS:
    default:
      return `page.locator(${pyStr(sel)}).first`;
  }
}
function buildPyStepLines(step, idx, helpers, opts, indent) {
  const pad = " ".repeat(indent);
  const timeout = Math.max(200, Number(step.waitTimeoutMs) || 5e3);
  const delayMs = opts.includeDelays ? Math.max(0, Number(step.delayMs) || 0) : 0;
  const hasSel = Boolean(step.selector?.trim());
  const valExpr = pyValueExpr(step.value, helpers);
  const core = [];
  if (step.action === ActionType.WAIT) {
    if (hasSel) {
      const loc = pyLocatorExpr(step, helpers);
      core.push(`(${loc}).wait_for(state="visible", timeout=${timeout})`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else if (step.action === ActionType.SCREENSHOT) {
    const shotMode = step.screenshotMode || ScreenshotMode.VIEWPORT;
    const pathVal = step.value?.trim() ? pyValueExpr(ensureScreenshotPath(step.value, idx), helpers) : pyStr(ensureScreenshotPath("", idx));
    if (shotMode === ScreenshotMode.ELEMENT && hasSel) {
      const loc = pyLocatorExpr(step, helpers);
      core.push(`shot_target = ${loc}`);
      core.push(`shot_target.scroll_into_view_if_needed(timeout=${timeout})`);
      core.push(`shot_target.screenshot(path=${pathVal})`);
    } else if (shotMode === ScreenshotMode.FULL_PAGE) {
      if (hasSel) {
        helpers.add("screenshot_scrollable");
        const loc = pyLocatorExpr(step, helpers);
        core.push(`screenshot_scrollable(page, ${loc}, ${pathVal})`);
      } else {
        core.push(`page.screenshot(path=${pathVal}, full_page=True)`);
      }
    } else {
      core.push(`page.screenshot(path=${pathVal})`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else if (step.action === ActionType.SCROLL && !hasSel) {
    const raw = String(step.value || "").trim().toLowerCase();
    if (raw === "top") {
      core.push(`page.evaluate("window.scrollTo({ top: 0, behavior: 'smooth' })")`);
    } else if (raw === "bottom" || !raw) {
      core.push(`page.evaluate("window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })")`);
    } else {
      const px = Number.isFinite(Number(raw)) ? Number(raw) : 500;
      core.push(`page.evaluate("window.scrollBy({ top: ${px}, behavior: 'smooth' })")`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else if (step.action === ActionType.KEYPRESS && !hasSel) {
    core.push(`page.keyboard.press(${valExpr} or "Enter")`);
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  } else {
    const loc = pyLocatorExpr(step, helpers);
    core.push(`target = ${loc}`);
    if (step.action === ActionType.INPUT) {
      core.push(`target.wait_for(state="visible", timeout=${timeout})`);
      core.push(`target.fill(${valExpr})`);
    } else if (step.action === ActionType.CLICK) {
      core.push(`target.click(timeout=${timeout})`);
    } else if (step.action === ActionType.CHECK) {
      helpers.add("set_checked_smart");
      core.push(`set_checked_smart(target, ${step.checked ? "True" : "False"}, ${timeout})`);
    } else if (step.action === ActionType.SELECT) {
      helpers.add("re");
      helpers.add("select_option_smart");
      core.push(`select_option_smart(page, target, ${valExpr}, ${timeout})`);
    } else if (step.action === ActionType.KEYPRESS) {
      core.push(`target.press(${valExpr} or "Enter", timeout=${timeout})`);
    } else if (step.action === ActionType.SCROLL) {
      core.push(`target.scroll_into_view_if_needed(timeout=${timeout})`);
    }
    if (delayMs > 0) core.push(`page.wait_for_timeout(${delayMs})`);
  }
  let block = core;
  if (step.repeatCount > 1) {
    block = [`for _ in range(${step.repeatCount}):`, ...block.map((l) => `    ${l}`)];
  }
  const needsPolicy = step.retryCount && step.retryCount > 0 || step.onError === ErrorPolicy.SKIP || step.onError === ErrorPolicy.RELOAD;
  if (needsPolicy) {
    helpers.add("run_with_policy");
    const retries = Math.max(0, Number(step.retryCount) || 0);
    const interval = Math.max(100, Number(step.retryIntervalMs) || 800);
    const policy = step.onError || ErrorPolicy.STOP;
    const fnName = `_step_${idx + 1}`;
    block = [
      `def ${fnName}():`,
      ...block.map((l) => `    ${l}`),
      `run_with_policy(page, ${fnName}, retries=${retries}, retry_interval_ms=${interval}, policy=${pyStr(policy)})`
    ];
  }
  if (step.when && step.when.type !== ConditionType.NONE) {
    helpers.add("check_condition");
    const expExpr = pyValueExpr(step.when.value || "", helpers);
    block = [
      `if check_condition(page, ${pyStr(step.when.type)}, ${pyStr(step.when.selector || "")}, ${expExpr}):`,
      ...block.map((l) => `    ${l}`)
    ];
  }
  return block.map((l) => `${pad}${l}`);
}
function buildPyHelpers(helpers) {
  const blocks = [];
  if (helpers.has("resolve_template")) {
    blocks.push(`def resolve_template(tpl: str, vars_map: dict, current_url: str) -> str:
    now = datetime.now()
    def _replace(match):
        k = match.group(1).strip()
        if k == "$date":
            return now.strftime("%Y-%m-%d")
        if k == "$time":
            return now.strftime("%H:%M:%S")
        if k == "$timestamp":
            return str(int(now.timestamp() * 1000))
        if k == "$rand" or k.startswith("$rand:"):
            size = int(k.split(":")[1]) if ":" in k else 6
            size = min(32, max(1, size))
            return "".join(random.choices(string.ascii_lowercase + string.digits, k=size))
        if k == "$host":
            return urlparse(current_url).netloc
        if k.startswith("$query:"):
            qs = parse_qs(urlparse(current_url).query)
            return (qs.get(k[7:]) or [""])[0]
        return str(vars_map.get(k, ""))
    return re.sub(r"\\{\\{\\s*([^}]+?)\\s*\\}\\}", _replace, str(tpl or ""))`);
  }
  if (helpers.has("find_after_label")) {
    blocks.push(`def find_after_label(page, label_text: str, exact: bool):
    by_label = page.get_by_label(label_text, exact=exact).first
    if by_label.count() > 0:
        return by_label
    escaped = re.escape(label_text)
    pat = re.compile(rf"^\\s*{escaped}\\s*[:\uFF1A*]?\\s*$" if exact else escaped)
    container = page.locator(${pyStr(FORM_CONTAINER_SELECTOR)}).filter(has_text=pat).first
    if container.count() > 0:
        ctrl = container.locator(${pyStr(FORM_CONTROL_SELECTOR)}).first
        if ctrl.count() > 0:
            return ctrl
    return page.locator(f'xpath=(//*[self::label or self::th or self::dt or self::span or self::div][contains(normalize-space(.), {json.dumps(label_text)})]/following::*[self::input or self::textarea or self::select][1])').first`);
  }
  if (helpers.has("find_parent_button")) {
    blocks.push(`def find_parent_button(page, expr: str, exact: bool):
    parts = [s.strip() for s in expr.split(">>") if s.strip()]
    container_text = parts[0] if parts else ""
    btn_text = parts[1] if len(parts) > 1 else ""
    container = page.locator('[role="dialog"], .ant-modal, .el-dialog, .arco-modal, dialog, section, article, .card, div').filter(has_text=re.compile(re.escape(container_text))).last
    if btn_text:
        pat = re.compile(rf"^\\s*{re.escape(btn_text)}\\s*$" if exact else re.escape(btn_text))
        return container.locator(${pyStr(BTN_SELECTOR)}).filter(has_text=pat).first
    return container.locator(${pyStr(BTN_SELECTOR)}).first`);
  }
  if (helpers.has("set_checked_smart")) {
    blocks.push(`def set_checked_smart(target, desired: bool, timeout: int):
    target.wait_for(state="visible", timeout=timeout)
    tag = target.evaluate("el => el.tagName.toLowerCase()")
    input_type = target.get_attribute("type")
    if tag == "input" and input_type in ("checkbox", "radio"):
        if desired:
            target.check(timeout=timeout)
        else:
            target.uncheck(timeout=timeout)
        return
    aria = target.get_attribute("aria-checked")
    if aria in ("true", "false"):
        if (aria == "true") != desired:
            target.click(timeout=timeout)
        return
    inner = target.locator('input[type="checkbox"], input[type="radio"]').first
    if inner.count() > 0:
        if inner.is_checked() != desired:
            target.click(timeout=timeout)
        return
    target.click(timeout=timeout)`);
  }
  if (helpers.has("select_option_smart")) {
    blocks.push(`def select_option_smart(page, target, value: str, timeout: int):
    target.wait_for(state="visible", timeout=timeout)
    tag = target.evaluate("el => el.tagName.toLowerCase()")
    if tag == "select":
        try:
            target.select_option(label=value, timeout=timeout)
            return
        except Exception:
            target.select_option(value, timeout=timeout)
            return
    use_mousedown = target.evaluate("el => Boolean((el.closest('.ant-select') && !el.closest('nz-select')) || el.closest('.MuiSelect-select'))")
    if use_mousedown:
        target.dispatch_event("mousedown", {"button": 0, "bubbles": True})
    else:
        target.click(timeout=timeout)
    esc = re.escape(value)
    for sel in (${pyStr(OPTION_SPECIFIC_SELECTOR)}, ${pyStr(OPTION_GENERIC_SELECTOR)}):
        exact_opt = page.locator(sel).filter(has_text=re.compile(rf"^\\s*{esc}\\s*$")).first
        if exact_opt.is_visible():
            exact_opt.click(timeout=timeout)
            return
        loose_opt = page.locator(sel).filter(has_text=re.compile(esc)).first
        if loose_opt.is_visible():
            loose_opt.click(timeout=timeout)
            return
    page.locator(${pyStr(`${OPTION_SPECIFIC_SELECTOR}, ${OPTION_GENERIC_SELECTOR}`)}).filter(has_text=value).first.click(timeout=timeout)`);
  }
  if (helpers.has("screenshot_scrollable")) {
    blocks.push(`def screenshot_scrollable(page, container, file_path: str):
    is_scrollable = container.evaluate("el => el.scrollHeight > el.clientHeight + 4")
    if not is_scrollable:
        container.screenshot(path=file_path)
        return
    prev_style = container.evaluate("""el => {
        const prev = { height: el.style.height, maxHeight: el.style.maxHeight, overflow: el.style.overflow };
        el.style.height = el.scrollHeight + 'px';
        el.style.maxHeight = 'none';
        el.style.overflow = 'visible';
        return prev;
    }""")
    try:
        container.screenshot(path=file_path)
    finally:
        container.evaluate("""(el, p) => {
            el.style.height = p.height;
            el.style.maxHeight = p.maxHeight;
            el.style.overflow = p.overflow;
        }""", prev_style)`);
  }
  if (helpers.has("check_condition")) {
    blocks.push(`def check_condition(page, cond_type: str, selector: str, expected: str) -> bool:
    if not selector:
        return True
    loc = page.locator(f"xpath={selector}").first if selector.startswith(("//", "(")) else page.locator(selector).first
    visible = loc.is_visible()
    if cond_type == "exists":
        return visible
    if cond_type == "not_exists":
        return not visible
    if not visible:
        return False
    if cond_type in ("checked", "unchecked"):
        aria = loc.get_attribute("aria-checked")
        is_chk = (aria == "true") if aria in ("true", "false") else loc.is_checked()
        return is_chk if cond_type == "checked" else (not is_chk)
    if cond_type in ("value_equals", "value_contains"):
        try:
            cur = loc.input_value()
        except Exception:
            cur = loc.text_content() or ""
        return cur == expected if cond_type == "value_equals" else expected in cur
    if cond_type == "text_contains":
        return expected in (loc.text_content() or "")
    return True`);
  }
  if (helpers.has("run_with_policy")) {
    blocks.push(`def run_with_policy(page, fn, retries: int = 0, retry_interval_ms: int = 800, policy: str = "stop"):
    last_err = None
    for attempt in range(retries + 1):
        try:
            fn()
            return
        except Exception as err:
            last_err = err
            if attempt < retries:
                page.wait_for_timeout(retry_interval_ms)
    if policy == "skip":
        return
    if policy == "reload":
        page.reload(wait_until="domcontentloaded")
        fn()
        return
    raise last_err`);
  }
  return blocks.length > 0 ? `
# ---- AutoFlow Helpers ----
${blocks.join("\n\n\n")}
` : "";
}
function generatePython(rules2, opts) {
  const helpers = /* @__PURE__ */ new Set();
  const envKeys = /* @__PURE__ */ new Set();
  const warnings = [];
  const fnDefs = [];
  const fnCalls = [];
  rules2.forEach((rawRule, rIdx) => {
    const rule = normalizeRule(rawRule);
    const inferred = rules2.length === 1 && opts.startUrl?.trim() || inferStartUrl(rule, opts.logs);
    const urlEnvKey = rules2.length === 1 ? "TARGET_URL" : `TARGET_URL_${rIdx + 1}`;
    if (!inferred) {
      envKeys.add(urlEnvKey);
      warnings.push(`\u89C4\u5219\u300C${rule.name}\u300D\u7684\u7F51\u5740\u5339\u914D\u4E3A\u901A\u914D/\u7F51\u6BB5/\u6B63\u5219\uFF0C\u8BF7\u5728\u8FD0\u884C\u65F6\u8BBE\u7F6E\u73AF\u5883\u53D8\u91CF ${urlEnvKey} \u6216\u4FEE\u6539\u811A\u672C\u4E2D\u7684\u76EE\u6807\u7F51\u5740`);
    }
    const varEntries = [];
    for (const v of rule.variables) {
      if (v.secret && opts.secretMode === PlaywrightSecretMode.ENV) {
        const envKey = toEnvKey("AF", v.key);
        envKeys.add(envKey);
        varEntries.push(`        ${pyStr(v.key)}: os.getenv(${pyStr(envKey)}, ""),`);
      } else {
        varEntries.push(`        ${pyStr(v.key)}: ${pyStr(v.value)},`);
      }
    }
    const urlExpr = inferred ? `os.getenv(${pyStr(urlEnvKey)}, ${pyStr(inferred)})` : `os.getenv(${pyStr(urlEnvKey)}, "https://example.com")`;
    const stepBlocks = [];
    rule.steps.forEach((step, sIdx) => {
      const title = describeStep(step, sIdx);
      const lines = buildPyStepLines(step, sIdx, helpers, opts, 4);
      stepBlocks.push(`    # ${title}
${lines.join("\n")}`);
    });
    const fnName = `run_rule_${rIdx + 1}`;
    const varsDecl = varEntries.length > 0 ? `    vars_map = {
${varEntries.join("\n")}
    }
` : "    vars_map = {}\n";
    fnDefs.push(
      `def ${fnName}(page):
    """${rule.name.replace(/"""/g, "'''")}"""
${varsDecl}    page.goto(${urlExpr}, wait_until="domcontentloaded")

${stepBlocks.join("\n\n") || "    pass"}`
    );
    fnCalls.push(`            ${fnName}(page)`);
  });
  const stdImports = ["import os"];
  if (helpers.has("re") || helpers.has("resolve_template")) stdImports.push("import re");
  if (helpers.has("find_after_label")) stdImports.push("import json");
  if (helpers.has("resolve_template")) {
    stdImports.push("import random", "import string", "from datetime import datetime", "from urllib.parse import parse_qs, urlparse");
  }
  const envHeader = envKeys.size > 0 ? `# \u73AF\u5883\u53D8\u91CF\uFF1A${Array.from(envKeys).join(", ")}
` : "";
  const helperCode = buildPyHelpers(helpers);
  const code = `# \u7531 AutoFlow \u81EA\u52A8\u751F\u6210 (${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)})
${envHeader}${stdImports.join("\n")}
from playwright.sync_api import sync_playwright
${helperCode}

${fnDefs.join("\n\n\n")}


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=${opts.headless ? "True" : "False"})
        context = browser.new_context()
        page = context.new_page()
        try:
${fnCalls.join("\n")}
        finally:
            browser.close()


if __name__ == "__main__":
    main()
`;
  return { code, envKeys: Array.from(envKeys), warnings };
}
function generatePlaywrightScript(rulesInput, options = {}) {
  const list = (Array.isArray(rulesInput) ? rulesInput : [rulesInput]).filter(Boolean);
  if (list.length === 0) {
    throw new Error("\u81F3\u5C11\u9700\u8981\u4E00\u6761\u89C4\u5219\u624D\u80FD\u5BFC\u51FA Playwright \u811A\u672C");
  }
  const opts = {
    format: Object.values(PlaywrightFormat).includes(options.format) ? options.format : PlaywrightFormat.TS_TEST,
    secretMode: Object.values(PlaywrightSecretMode).includes(options.secretMode) ? options.secretMode : PlaywrightSecretMode.ENV,
    startUrl: String(options.startUrl || "").trim(),
    logs: Array.isArray(options.logs) ? options.logs : [],
    headless: Boolean(options.headless ?? false),
    includeDelays: options.includeDelays !== false
  };
  const result = opts.format === PlaywrightFormat.PYTHON_SYNC ? generatePython(list, opts) : generateJsOrTs(list, opts);
  const filename = suggestExportFilename(list, opts.format);
  let runCommand = "";
  if (opts.format === PlaywrightFormat.TS_TEST) {
    runCommand = `npx playwright test ${filename} --headed`;
  } else if (opts.format === PlaywrightFormat.NODE_SCRIPT) {
    runCommand = `node ${filename}`;
  } else {
    runCommand = `python ${filename}`;
  }
  return {
    code: result.code,
    filename,
    runCommand,
    envKeys: result.envKeys,
    warnings: result.warnings
  };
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

// src/options/icons.js
var SVG_NS = "http://www.w3.org/2000/svg";
var PATHS = {
  plus: "M12 5v14M5 12h14",
  layers: "M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  copy: "M9 9h11v11H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  save: "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8",
  grip: "M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01",
  sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eyeOff: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22",
  lock: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z",
  unlock: "M7 11V7a5 5 0 0 1 9.9-1M5 11h14v10H5z",
  globe: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z",
  flask: "M9 3h6M10 3v6.5L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9.5V3",
  x: "M18 6L6 18M6 6l12 12",
  chevronDown: "M6 9l6 6 6-6",
  check: "M20 6L9 17l-5-5",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z",
  click: "M9 3l12 7-5 2-2 5-5-14zM14 14l5 5",
  checkBox: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  keyboard: "M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8",
  scroll: "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2",
  crosshair: "M12 2v4M12 18v4M2 12h4M18 12h4M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z",
  code: "M16 18l6-6-6-6M8 6l-6 6 6 6",
  tag: "M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01",
  sparkles: "M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z",
  refresh: "M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.8-3.4L23 10M1 14l4.7 4.4A9 9 0 0 0 20.5 15",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  terminal: "M4 17l6-6-6-6M12 19h8"
};
function icon(name, size = 14, strokeWidth = 1.9) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("af-ico");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", PATHS[name] || PATHS.code);
  svg.appendChild(path);
  return svg;
}

// src/options/ui-kit.js
var activeMenu = null;
var activeTrigger = null;
function closeDropdown() {
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
  if (activeTrigger) {
    activeTrigger.classList.remove("open");
    activeTrigger.setAttribute("aria-expanded", "false");
    activeTrigger = null;
  }
}
document.addEventListener("pointerdown", (e) => {
  if (!activeMenu) return;
  if (activeMenu.contains(e.target) || activeTrigger?.contains(e.target)) return;
  closeDropdown();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && activeMenu) closeDropdown();
});
window.addEventListener("resize", closeDropdown);
window.addEventListener("scroll", closeDropdown, true);
function createCustomSelect({ items, value, onChange, className = "", tip = "" }) {
  let current = value;
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = `cs-trigger ${className}`.trim();
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  if (tip) trigger.dataset.tip = tip;
  const renderTrigger = () => {
    const found = items.find((it) => it.value === current) || items[0];
    trigger.textContent = "";
    if (found?.icon) {
      trigger.appendChild(icon(found.icon, 13, 2));
    }
    const labelSpan = document.createElement("span");
    labelSpan.className = "cs-label";
    labelSpan.textContent = found?.label ?? "";
    const caret = icon("chevronDown", 12, 2.1);
    caret.classList.add("cs-caret");
    trigger.append(labelSpan, caret);
  };
  renderTrigger();
  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (activeTrigger === trigger) {
      closeDropdown();
      return;
    }
    closeDropdown();
    const menu = document.createElement("div");
    menu.className = "cs-menu";
    menu.setAttribute("role", "listbox");
    let lastGroup = null;
    for (const item of items) {
      if (item.group && item.group !== lastGroup) {
        lastGroup = item.group;
        const header = document.createElement("div");
        header.className = "cs-group-title";
        header.textContent = item.group;
        menu.appendChild(header);
      }
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = `cs-option ${item.value === current ? "selected" : ""}`;
      opt.setAttribute("role", "option");
      opt.setAttribute("aria-selected", String(item.value === current));
      if (item.desc) opt.dataset.tip = item.desc;
      const left = document.createElement("span");
      left.className = "cs-opt-icon";
      if (item.icon) left.appendChild(icon(item.icon, 13, 2));
      const t = document.createElement("span");
      t.className = "cs-opt-title";
      t.textContent = item.label;
      const checkWrap = document.createElement("span");
      checkWrap.className = "cs-opt-check";
      if (item.value === current) checkWrap.appendChild(icon("check", 13, 2.4));
      opt.append(left, t, checkWrap);
      opt.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const prev = current;
        current = item.value;
        renderTrigger();
        closeDropdown();
        if (prev !== current) onChange(current);
      });
      menu.appendChild(opt);
    }
    document.body.appendChild(menu);
    const rect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < Math.min(menuRect.height, 260) && rect.top > spaceBelow;
    const leftPos = Math.min(Math.max(8, rect.left), window.innerWidth - menuRect.width - 8);
    const topPos = openUp ? Math.max(8, rect.top - menuRect.height - 4) : Math.min(window.innerHeight - menuRect.height - 8, rect.bottom + 4);
    menu.style.left = `${leftPos}px`;
    menu.style.top = `${topPos}px`;
    menu.style.minWidth = `${Math.max(rect.width, 178)}px`;
    menu.classList.add(openUp ? "open-up" : "open-down");
    trigger.classList.add("open");
    trigger.setAttribute("aria-expanded", "true");
    activeMenu = menu;
    activeTrigger = trigger;
  });
  trigger.setValue = (v) => {
    current = v;
    renderTrigger();
  };
  return trigger;
}
function initTooltipEngine() {
  const tipEl = document.createElement("div");
  tipEl.className = "af-tooltip";
  tipEl.setAttribute("role", "tooltip");
  tipEl.hidden = true;
  document.body.appendChild(tipEl);
  let showTimer = null;
  let currentTarget = null;
  const hide = () => {
    clearTimeout(showTimer);
    currentTarget = null;
    tipEl.classList.remove("visible");
    tipEl.hidden = true;
  };
  const position = (el) => {
    const rect = el.getBoundingClientRect();
    tipEl.hidden = false;
    const tr = tipEl.getBoundingClientRect();
    const gap = 7;
    let top = rect.top - tr.height - gap;
    let placement = "top";
    if (top < 8) {
      top = rect.bottom + gap;
      placement = "bottom";
    }
    let left = rect.left + rect.width / 2 - tr.width / 2;
    left = Math.min(Math.max(8, left), window.innerWidth - tr.width - 8);
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${top}px`;
    tipEl.dataset.placement = placement;
    requestAnimationFrame(() => tipEl.classList.add("visible"));
  };
  document.addEventListener("pointerover", (e) => {
    const el = e.target instanceof Element ? e.target.closest("[data-tip]") : null;
    if (!el || !el.dataset.tip) {
      if (currentTarget) hide();
      return;
    }
    if (el === currentTarget) return;
    clearTimeout(showTimer);
    currentTarget = el;
    tipEl.textContent = el.dataset.tip;
    showTimer = setTimeout(() => {
      if (currentTarget === el && document.contains(el)) {
        position(el);
      }
    }, 140);
  });
  document.addEventListener("pointerout", (e) => {
    if (!currentTarget) return;
    const next = e.relatedTarget instanceof Element ? e.relatedTarget.closest("[data-tip]") : null;
    if (next !== currentTarget) hide();
  });
  document.addEventListener("pointerdown", hide, true);
  window.addEventListener("scroll", hide, true);
}
var TOKEN_RE = /\{\{\s*([a-zA-Z0-9_.:$-]+)\s*\}\}/g;
var BUILTIN_DYNAMIC_RE = /^(\$date|\$time|\$timestamp|\$host|\$rand(:\d+)?|\$query:[a-zA-Z0-9_.-]+)$/;
function createTokenInput({
  value = "",
  placeholder = "",
  className = "",
  getVariables = () => [],
  allowRuleVars = true,
  onInput
}) {
  const wrap = document.createElement("div");
  wrap.className = `token-field ${className}`.trim();
  const input = document.createElement("input");
  input.type = "text";
  input.className = "token-native-input";
  input.value = value;
  input.placeholder = placeholder;
  const overlay = document.createElement("div");
  overlay.className = "token-overlay";
  const renderOverlay = () => {
    const text = input.value || "";
    const vars = getVariables() || [];
    const varMap = /* @__PURE__ */ new Map();
    for (const v of vars) {
      if (v && v.key) varMap.set(v.key, v);
    }
    let hasActiveToken = false;
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = TOKEN_RE.exec(text)) !== null) {
      const [raw, key] = match;
      const isDynamic = BUILTIN_DYNAMIC_RE.test(key);
      const ruleVar = allowRuleVars ? varMap.get(key) : null;
      if (!isDynamic && !ruleVar) {
        continue;
      }
      hasActiveToken = true;
      if (match.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      }
      const pill = document.createElement("span");
      if (isDynamic) {
        pill.className = "var-pill dynamic";
        const preview = interpolate(raw, [], { url: location.href });
        pill.dataset.tip = `\u52A8\u6001\u53D8\u91CF ${key} \u2192 \u5F53\u524D\u503C\uFF1A${preview || "(\u968F\u7F51\u5740\u53D8\u5316)"}\uFF08\u70B9\u51FB\u53EF\u7F16\u8F91\uFF09`;
        pill.append(icon("sparkles", 11, 2.1), document.createTextNode(key));
      } else {
        pill.className = `var-pill ${ruleVar.secret ? "secret" : "rule"}`;
        const preview = ruleVar.secret ? "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\uFF08\u654F\u611F\u53D8\u91CF\uFF09" : interpolate(ruleVar.value || "", vars, { url: location.href }) || "(\u7A7A\u503C)";
        pill.dataset.tip = `\u53D8\u91CF ${key} = ${preview}\uFF08\u70B9\u51FB\u53EF\u7F16\u8F91\uFF09`;
        if (ruleVar.secret) pill.appendChild(icon("lock", 10, 2.2));
        pill.appendChild(document.createTextNode(key));
      }
      frag.appendChild(pill);
      lastIdx = match.index + raw.length;
    }
    if (!hasActiveToken) {
      wrap.classList.remove("has-tokens");
      overlay.textContent = "";
      return;
    }
    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    overlay.textContent = "";
    overlay.appendChild(frag);
    wrap.classList.add("has-tokens");
  };
  overlay.addEventListener("click", () => {
    wrap.classList.add("editing");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  input.addEventListener("focus", () => {
    wrap.classList.add("editing");
  });
  input.addEventListener("blur", () => {
    wrap.classList.remove("editing");
    renderOverlay();
  });
  input.addEventListener("input", () => {
    onInput?.(input.value);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      input.blur();
    }
  });
  wrap.append(input, overlay);
  wrap.input = input;
  wrap.refreshTokens = renderOverlay;
  renderOverlay();
  return wrap;
}

// src/options/options.js
var rules = [];
var selectedId = null;
var draftRule = null;
var pendingDeleteId = null;
var lastPick = null;
var triggerSelectWidget = null;
var expandedSteps = /* @__PURE__ */ new Set();
var elCards = document.getElementById("rule-cards");
var elStats = document.getElementById("header-stats");
var elSearch = document.getElementById("search-rules");
var elFilterGroup = document.getElementById("filter-group");
var elExportGroup = document.getElementById("export-group");
var elPwSuiteGroup = document.getElementById("pw-suite-group");
var elPwDialog = document.getElementById("pw-dialog");
var elEditorEmpty = document.getElementById("editor-empty");
var elForm = document.getElementById("rule-form");
var elErrors = document.getElementById("form-errors");
var elUrlList = document.getElementById("url-matches-list");
var elUrlCountTag = document.getElementById("url-count-tag");
var elVarsList = document.getElementById("vars-list");
var elVarsCountMeta = document.getElementById("vars-count-meta");
var elStepsList = document.getElementById("steps-list");
var elStepsCountTag = document.getElementById("steps-count-tag");
var elToast = document.getElementById("page-toast");
var elTesterDrawer = document.getElementById("tester-drawer");
var elTesterInput = document.getElementById("url-tester-input");
var elTesterResult = document.getElementById("url-tester-result");
var elTemplateDialog = document.getElementById("template-dialog");
var elDeleteDialog = document.getElementById("delete-dialog");
var MATCH_TYPE_ITEMS = [
  { value: MatchType.IP, label: "IP / \u7F51\u6BB5", desc: "\u5982 192.168.3.0/24:8080 \u6216 192.168.3.*", icon: "globe" },
  { value: MatchType.WILDCARD, label: "\u901A\u914D\u7B26 (*)", desc: "\u7528 * \u5339\u914D\u4EFB\u610F\u5B57\u7B26\uFF0C\u5982 http://192.168.*/*", icon: "sparkles" },
  { value: MatchType.KEYWORD, label: "\u5173\u952E\u5B57", desc: "\u7F51\u5740\u5305\u542B\u5173\u952E\u5B57\u5373\u547D\u4E2D\uFF0C\u591A\u8BCD\u7528 && \u8FDE\u63A5", icon: "tag" },
  { value: MatchType.REGEX, label: "\u6B63\u5219\u8868\u8FBE\u5F0F", desc: "\u9AD8\u7EA7\u6B63\u5219\u5339\u914D\u5B8C\u6574 URL", icon: "code" },
  { value: MatchType.PREFIX, label: "\u524D\u7F00\u5339\u914D", desc: "\u7F51\u5740\u4EE5\u6307\u5B9A\u8DEF\u5F84\u5F00\u5934\u5373\u547D\u4E2D", icon: "list" },
  { value: MatchType.EXACT, label: "\u7CBE\u786E\u5339\u914D", desc: "\u7F51\u5740\u5FC5\u987B\u5B8C\u5168\u4E00\u81F4", icon: "check" }
];
var SELECTOR_ITEMS = [
  { value: SelectorMode.PLACEHOLDER, group: "\u8BED\u4E49\u5B9A\u4F4D", label: "Placeholder", desc: "\u6309\u8F93\u5165\u6846\u63D0\u793A\u6587\u5B57\u5B9A\u4F4D\uFF0C\u5982\u201C\u5BC6\u7801\u201D", icon: "edit" },
  { value: SelectorMode.LABEL_AFTER, group: "\u8BED\u4E49\u5B9A\u4F4D", label: "Label \u540E\u8F93\u5165\u6846", desc: "\u627E\u8DDF\u5728\u6807\u9898/\u6807\u7B7E\u540E\u7684\u8F93\u5165\u6846\u6216\u4E0B\u62C9\u6846", icon: "tag" },
  { value: SelectorMode.TEXT_CONTAINS, group: "\u8BED\u4E49\u5B9A\u4F4D", label: "\u6309\u94AE\u6587\u672C", desc: "\u6309\u6309\u94AE\u53EF\u89C1\u6587\u5B57\u5B9A\u4F4D\uFF08\u53F3\u4FA7\u53EF\u5207\u6362\u7B49\u4E8E/\u5305\u542B\uFF09", icon: "click" },
  { value: SelectorMode.PARENT_TEXT_BUTTON, group: "\u8BED\u4E49\u5B9A\u4F4D", label: "\u7236\u5C42\u7EA7\u6309\u94AE", desc: "\u652F\u6301\u201C\u5BB9\u5668 >> \u6309\u94AE\u201D\u5B9A\u4F4D\u5F39\u7A97/\u5361\u7247\u5185\u6309\u94AE", icon: "layers" },
  { value: SelectorMode.CSS, group: "\u6807\u51C6\u8BED\u6CD5", label: "CSS \u9009\u62E9\u5668", desc: '\u5982 #username\u3001input[name="pwd"]', icon: "code" },
  { value: SelectorMode.XPATH, group: "\u6807\u51C6\u8BED\u6CD5", label: "XPath", desc: '\u5982 //button[contains(text(),"\u767B\u5F55")]', icon: "crosshair" }
];
var ACTION_ITEMS = [
  { value: ActionType.INPUT, label: "\u8F93\u5165", desc: "\u81EA\u52A8\u5411\u8F93\u5165\u6846\u586B\u5165\u6587\u672C\u6216 {{\u53D8\u91CF}}", icon: "edit" },
  { value: ActionType.CLICK, label: "\u70B9\u51FB", desc: "\u81EA\u52A8\u70B9\u51FB\u76EE\u6807\u6309\u94AE\u6216\u94FE\u63A5\uFF08\u65E0\u9700\u586B\u503C\uFF09", icon: "click" },
  { value: ActionType.CHECK, label: "\u52FE\u9009", desc: "\u8BBE\u7F6E\u590D\u9009\u6846\u6216\u5355\u9009\u6846\u7684\u52FE\u9009\u72B6\u6001", icon: "checkBox" },
  { value: ActionType.SELECT, label: "\u4E0B\u62C9", desc: "\u6309\u9009\u9879\u503C\u6216\u6587\u5B57\u81EA\u52A8\u9009\u62E9\u4E0B\u62C9\u6846", icon: "list" },
  { value: ActionType.WAIT, label: "\u7B49\u5F85", desc: "\u7B49\u5F85\u76EE\u6807\u5143\u7D20\u51FA\u73B0\uFF08\u586B\u6700\u5927\u8D85\u65F6\u6BEB\u79D2\uFF09", icon: "clock" },
  { value: ActionType.KEYPRESS, label: "\u6309\u952E", desc: "\u6A21\u62DF\u952E\u76D8\u6309\u952E\uFF0C\u5982 Enter \u81EA\u52A8\u63D0\u4EA4", icon: "keyboard" },
  { value: ActionType.SCROLL, label: "\u6EDA\u52A8", desc: "\u6EDA\u52A8\u5230\u76EE\u6807\u5143\u7D20\uFF0C\u6216\u586B bottom / top", icon: "scroll" },
  { value: ActionType.SCREENSHOT, label: "\u622A\u5C4F", desc: "\u622A\u53D6\u5F53\u524D\u53EF\u89C6\u533A\u57DF\u3001\u6307\u5B9A\u5143\u7D20\u6216\u6574\u9875/\u5BB9\u5668\u957F\u622A\u56FE", icon: "camera" }
];
var SCREENSHOT_MODE_ITEMS = [
  { value: ScreenshotMode.VIEWPORT, label: "\u53EF\u89C6\u533A\u57DF", desc: "\u622A\u53D6\u5F53\u524D\u7A97\u53E3\u53EF\u89C1\u753B\u9762\uFF08\u65E0\u9700\u586B\u9009\u62E9\u5668\uFF09", icon: "camera" },
  { value: ScreenshotMode.FULL_PAGE, label: "\u6EDA\u52A8\u957F\u56FE", desc: "\u81EA\u52A8\u6EDA\u52A8\u62FC\u63A5\u6574\u9875\u957F\u56FE\uFF1B\u82E5\u586B\u4E86\u5BB9\u5668\u9009\u62E9\u5668\u5219\u622A\u53D6\u8BE5\u6EDA\u52A8\u533A\u57DF", icon: "scroll" },
  { value: ScreenshotMode.ELEMENT, label: "\u6307\u5B9A\u5143\u7D20", desc: "\u4EC5\u88C1\u5207\u622A\u53D6\u5DE6\u4FA7\u9009\u62E9\u5668\u547D\u4E2D\u7684\u76EE\u6807\u5143\u7D20\u533A\u57DF", icon: "crosshair" }
];
var TRIGGER_ITEMS = [
  { value: TriggerMode.AUTO, label: "\u81EA\u52A8\u89E6\u53D1", desc: "\u6253\u5F00\u5339\u914D\u7F51\u5740\u540E\u81EA\u52A8\u6267\u884C", icon: "sparkles" },
  { value: TriggerMode.MANUAL, label: "\u4EC5\u624B\u52A8", desc: "\u53EA\u5728\u6269\u5C55\u5F39\u7A97\u70B9\u51FB\u6267\u884C\u65F6\u8FD0\u884C", icon: "click" }
];
var ERROR_ITEMS = [
  { value: ErrorPolicy.STOP, label: "\u5931\u8D25\u505C\u6B62", desc: "\u627E\u4E0D\u5230\u5143\u7D20\u65F6\u4E2D\u6B62\u540E\u7EED\u6B65\u9AA4\u5E76\u8BB0\u5F55\u65E5\u5FD7", icon: "x" },
  { value: ErrorPolicy.SKIP, label: "\u5931\u8D25\u8DF3\u8FC7", desc: "\u627E\u4E0D\u5230\u5143\u7D20\u65F6\u5FFD\u7565\u6B64\u6B65\uFF0C\u7EE7\u7EED\u6267\u884C\u4E0B\u4E00\u6B65", icon: "check" },
  { value: ErrorPolicy.RELOAD, label: "\u5237\u65B0\u91CD\u8BD5", desc: "\u5237\u65B0\u9875\u9762\u540E\u91CD\u65B0\u5C1D\u8BD5\uFF08\u6700\u591A 2 \u6B21\u9632\u6B7B\u5FAA\u73AF\uFF09", icon: "refresh" }
];
var CONDITION_ITEMS = [
  { value: ConditionType.NONE, label: "\u65E0\u524D\u7F6E\u6761\u4EF6", desc: "\u6BCF\u6B21\u90FD\u76F4\u63A5\u6267\u884C\u6B64\u6B65\u9AA4" },
  { value: ConditionType.EXISTS, label: "\u6761\u4EF6\u5143\u7D20\u53EF\u89C1", desc: "\u4EC5\u5F53\u6307\u5B9A\u5143\u7D20\u51FA\u73B0\u5728\u9875\u9762\u65F6\u6267\u884C" },
  { value: ConditionType.NOT_EXISTS, label: "\u6761\u4EF6\u5143\u7D20\u4E0D\u5B58\u5728", desc: "\u5982\u9519\u8BEF\u63D0\u793A\u4E0D\u5B58\u5728\u65F6\u624D\u70B9\u51FB\u767B\u5F55" },
  { value: ConditionType.VALUE_EQUALS, label: "\u5143\u7D20\u503C\u7B49\u4E8E", desc: "\u5982\u73AF\u5883\u9009\u62E9\u7B49\u4E8E staging \u65F6\u624D\u52FE\u9009\u5907\u4EFD" },
  { value: ConditionType.VALUE_CONTAINS, label: "\u5143\u7D20\u503C\u5305\u542B", desc: "\u6761\u4EF6\u8F93\u5165\u6846/\u4E0B\u62C9\u6846\u7684\u503C\u5305\u542B\u6307\u5B9A\u6587\u672C" },
  { value: ConditionType.CHECKED, label: "\u5DF2\u52FE\u9009", desc: "\u6307\u5B9A\u590D\u9009\u6846\u5DF2\u52FE\u9009\u65F6\u6267\u884C" },
  { value: ConditionType.UNCHECKED, label: "\u672A\u52FE\u9009", desc: "\u6307\u5B9A\u590D\u9009\u6846\u672A\u52FE\u9009\u65F6\u6267\u884C" },
  { value: ConditionType.TEXT_CONTAINS, label: "\u6587\u672C\u5305\u542B", desc: "\u6761\u4EF6\u5143\u7D20\u663E\u793A\u7684\u6587\u5B57\u5305\u542B\u6307\u5B9A\u5185\u5BB9" }
];
var MATCH_PLACEHOLDERS = {
  [MatchType.IP]: "192.168.3.0/24:8080 \u6216 192.168.3.* \u6216 192.168.3.10-192.168.3.50",
  [MatchType.WILDCARD]: "http://192.168.3.*:8080/login*",
  [MatchType.KEYWORD]: "login && admin",
  [MatchType.REGEX]: "^https?://192\\.168\\.\\d+\\.\\d+:8080/login",
  [MatchType.PREFIX]: "http://192.168.3.23:8080/admin/",
  [MatchType.EXACT]: "http://192.168.3.23:8080/login"
};
var SELECTOR_PLACEHOLDERS = {
  [SelectorMode.PLACEHOLDER]: "\u8F93\u5165\u6846\u63D0\u793A\u8BCD\u5173\u952E\u5B57\uFF0C\u5982 \u8D26\u53F7 / \u5BC6\u7801",
  [SelectorMode.LABEL_AFTER]: "\u6807\u9898\u6587\u672C\uFF0C\u5982 \u7533\u8BF7\u4EBA / \u53D1\u5E03\u73AF\u5883",
  [SelectorMode.TEXT_EXACT]: "\u6309\u94AE\u5B8C\u6574\u6587\u5B57\uFF0C\u5982 \u767B\u5F55",
  [SelectorMode.TEXT_CONTAINS]: "\u6309\u94AE\u5305\u542B\u6587\u5B57\uFF0C\u5982 \u786E\u8BA4 / \u63D0\u4EA4",
  [SelectorMode.PARENT_TEXT_BUTTON]: '\u7236\u6587\u672C\u6216 "\u5BB9\u5668 >> \u6309\u94AE"\uFF0C\u5982 \u4E8C\u6B21\u786E\u8BA4 >> \u786E\u8BA4\u7EE7\u7EED',
  [SelectorMode.CSS]: "CSS \u9009\u62E9\u5668\uFF0C\u5982 #username",
  [SelectorMode.XPATH]: 'XPath\uFF0C\u5982 //button[contains(text(),"\u767B\u5F55")]'
};
function notify(msg) {
  elToast.textContent = msg;
  elToast.hidden = false;
  clearTimeout(notify._t);
  notify._t = setTimeout(() => {
    elToast.hidden = true;
  }, 2400);
}
function getActionTone(action) {
  if (action === ActionType.INPUT) return "tone-input";
  if (action === ActionType.CLICK) return "tone-click";
  if (action === ActionType.CHECK) return "tone-check";
  if (action === ActionType.SELECT) return "tone-select";
  if (action === ActionType.SCREENSHOT) return "tone-shot";
  return "tone-util";
}
function hasStepAdvancedConfig(step) {
  return step.when?.type && step.when.type !== ConditionType.NONE || step.repeatCount && step.repeatCount > 1 || step.retryCount && step.retryCount > 0 || step.onError && step.onError !== ErrorPolicy.STOP;
}
function mountStaticIcons() {
  document.getElementById("btn-clone-rule").appendChild(icon("copy", 14));
  document.getElementById("btn-delete-rule").appendChild(icon("trash", 14));
  document.getElementById("btn-export-pw").prepend(icon("terminal", 13));
  document.getElementById("btn-pw-suite-preview").prepend(icon("terminal", 13));
  const saveBtn = document.getElementById("btn-save-rule");
  saveBtn.prepend(icon("save", 13));
  document.getElementById("btn-toggle-tester").appendChild(icon("flask", 14));
  document.getElementById("btn-add-url").prepend(icon("plus", 13));
  document.getElementById("btn-add-var").prepend(icon("plus", 13));
  document.getElementById("btn-add-step").prepend(icon("plus", 13));
  triggerSelectWidget = createCustomSelect({
    items: TRIGGER_ITEMS,
    value: TriggerMode.AUTO,
    tip: "\u9009\u62E9\u8BBF\u95EE\u5339\u914D\u7F51\u5740\u65F6\u81EA\u52A8\u6267\u884C\uFF0C\u8FD8\u662F\u4EC5\u5728\u5F39\u7A97\u624B\u52A8\u70B9\u51FB\u6267\u884C",
    onChange: (val) => {
      if (draftRule) draftRule.triggerMode = val;
    }
  });
  document.getElementById("f-trigger-host").appendChild(triggerSelectWidget);
}
function updateGroupSelects() {
  const enabledCount = rules.filter((r) => r.enabled).length;
  elStats.textContent = `${enabledCount} / ${rules.length}`;
  const groups = Array.from(new Set(rules.map((r) => r.group).filter(Boolean))).sort();
  for (const sel of [elFilterGroup, elExportGroup, elPwSuiteGroup]) {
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
function requestDeleteRule(rule) {
  if (!rule) return;
  pendingDeleteId = rule.id;
  document.getElementById("delete-dialog-msg").textContent = `\u786E\u5B9A\u5220\u9664\u300C${rule.name}\u300D\u5417\uFF1F`;
  elDeleteDialog.showModal();
}
async function toggleRuleEnabled(ruleId, enabled) {
  rules = rules.map((r) => r.id === ruleId ? { ...r, enabled } : r);
  if (draftRule && draftRule.id === ruleId) {
    draftRule.enabled = enabled;
    document.getElementById("f-enabled").checked = enabled;
  }
  await persistRules();
  notify(enabled ? "\u89C4\u5219\u5DF2\u542F\u7528" : "\u89C4\u5219\u5DF2\u505C\u7528");
}
async function cloneRuleById(rule) {
  if (!rule) return;
  const copy = cloneRuleForInstance(rule);
  rules.unshift(copy);
  await persistRules();
  selectRule(copy.id);
  notify(`\u5DF2\u590D\u5236\u300C${rule.name}\u300D`);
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
    const item = document.createElement("div");
    item.className = `rule-item ${rule.id === selectedId ? "selected" : ""}`;
    item.addEventListener("click", () => selectRule(rule.id));
    const top = document.createElement("div");
    top.className = "rule-item-top";
    const titleWrap = document.createElement("div");
    titleWrap.className = "rule-item-title";
    const name = document.createElement("span");
    name.className = "rule-item-name";
    name.textContent = rule.name;
    titleWrap.appendChild(name);
    const ops = document.createElement("div");
    ops.className = "rule-item-ops";
    ops.addEventListener("click", (e) => e.stopPropagation());
    const swLabel = document.createElement("label");
    swLabel.className = "pill-switch rail-mini";
    swLabel.dataset.tip = rule.enabled ? "\u5DF2\u542F\u7528\uFF08\u70B9\u51FB\u505C\u7528\uFF09" : "\u5DF2\u505C\u7528\uFF08\u70B9\u51FB\u542F\u7528\uFF09";
    const swInput = document.createElement("input");
    swInput.type = "checkbox";
    swInput.checked = rule.enabled;
    swInput.addEventListener("change", () => toggleRuleEnabled(rule.id, swInput.checked));
    const swTrack = document.createElement("span");
    swTrack.className = "pill-track";
    swLabel.append(swInput, swTrack);
    const cloneBtn = document.createElement("button");
    cloneBtn.type = "button";
    cloneBtn.className = "rail-op-btn";
    cloneBtn.dataset.tip = "\u590D\u5236\u89C4\u5219";
    cloneBtn.appendChild(icon("copy", 12));
    cloneBtn.addEventListener("click", () => cloneRuleById(rule));
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "rail-op-btn danger";
    delBtn.dataset.tip = "\u5220\u9664\u89C4\u5219";
    delBtn.appendChild(icon("trash", 12));
    delBtn.addEventListener("click", () => requestDeleteRule(rule));
    ops.append(swLabel, cloneBtn, delBtn);
    top.append(titleWrap, ops);
    const sub = document.createElement("div");
    sub.className = "rule-item-sub";
    const pat = document.createElement("span");
    pat.className = "rule-item-pat mono";
    pat.textContent = urlList[0]?.pattern || "\u672A\u8BBE\u7F51\u5740";
    const cnt = document.createElement("span");
    cnt.className = "rule-item-cnt";
    cnt.textContent = `${urlList.length}\u5740\xB7${rule.steps.length}\u6B65`;
    sub.append(pat, cnt);
    item.append(top, sub);
    elCards.appendChild(item);
  }
}
function runUrlTester() {
  if (!draftRule) return;
  const testUrl = elTesterInput.value.trim();
  const rows = elUrlList.querySelectorAll(".url-row");
  if (!testUrl) {
    elTesterResult.textContent = "\u5F85\u6D4B";
    elTesterResult.className = "tester-badge";
    rows.forEach((r) => r.classList.remove("hit"));
    return;
  }
  const hits = [];
  draftRule.urlMatches.forEach((m, idx) => {
    const matched = matchUrl(testUrl, m);
    if (matched) hits.push(idx + 1);
    rows[idx]?.classList.toggle("hit", matched);
  });
  if (hits.length > 0) {
    elTesterResult.textContent = `\u547D\u4E2D\u7B2C ${hits.join("\u3001")} \u6761`;
    elTesterResult.className = "tester-badge hit";
  } else {
    elTesterResult.textContent = "\u672A\u547D\u4E2D";
    elTesterResult.className = "tester-badge miss";
  }
}
function renderUrlMatches() {
  elUrlList.textContent = "";
  if (!draftRule) return;
  if (!Array.isArray(draftRule.urlMatches) || draftRule.urlMatches.length === 0) {
    draftRule.urlMatches = [normalizeUrlMatch({ type: MatchType.IP, pattern: "" })];
  }
  elUrlCountTag.textContent = String(draftRule.urlMatches.length);
  draftRule.urlMatches.forEach((m, idx) => {
    const row = document.createElement("div");
    row.className = "url-row";
    const urlGroup = document.createElement("div");
    urlGroup.className = "url-group";
    const patInput = document.createElement("input");
    patInput.type = "text";
    patInput.className = "url-input mono";
    patInput.value = m.pattern;
    patInput.placeholder = MATCH_PLACEHOLDERS[m.type] || "";
    patInput.addEventListener("input", () => {
      draftRule.urlMatches[idx].pattern = patInput.value;
      runUrlTester();
    });
    const typeSelect = createCustomSelect({
      items: MATCH_TYPE_ITEMS,
      value: m.type,
      tip: "\u9009\u62E9\u7F51\u5740\u5339\u914D\u65B9\u5F0F\uFF1A\u652F\u6301 IP/\u7F51\u6BB5\u3001\u901A\u914D\u7B26\u3001\u5173\u952E\u5B57\u3001\u6B63\u5219\u7B49",
      onChange: (val) => {
        draftRule.urlMatches[idx].type = val;
        patInput.placeholder = MATCH_PLACEHOLDERS[val] || "";
        runUrlTester();
      }
    });
    urlGroup.append(typeSelect, patInput);
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn del";
    delBtn.dataset.tip = "\u79FB\u9664\u6B64\u6761\u7F51\u5740\u89C4\u5219";
    delBtn.disabled = draftRule.urlMatches.length <= 1;
    delBtn.appendChild(icon("x", 13));
    delBtn.addEventListener("click", () => {
      draftRule.urlMatches.splice(idx, 1);
      renderUrlMatches();
      runUrlTester();
    });
    row.append(urlGroup, delBtn);
    elUrlList.appendChild(row);
  });
  runUrlTester();
}
function refreshAllTokenFields() {
  document.querySelectorAll(".token-field").forEach((el) => {
    if (typeof el.refreshTokens === "function") el.refreshTokens();
  });
}
function renderVariables() {
  elVarsList.textContent = "";
  if (!draftRule) return;
  const count = draftRule.variables.length;
  elVarsCountMeta.textContent = String(count);
  if (count === 0) {
    const empty = document.createElement("div");
    empty.className = "muted-text";
    empty.textContent = "\u65E0\u53D8\u91CF\uFF08\u53EF\u6DFB\u52A0 {{username}} / {{password}} \u590D\u7528\u8D26\u5BC6\uFF09";
    elVarsList.appendChild(empty);
    return;
  }
  draftRule.variables.forEach((v, idx) => {
    const row = document.createElement("div");
    row.className = "var-row";
    const keyInput = document.createElement("input");
    keyInput.type = "text";
    keyInput.className = "mono";
    keyInput.placeholder = "\u53D8\u91CF\u540D";
    keyInput.value = v.key;
    keyInput.dataset.tip = "\u5728\u52A8\u4F5C\u503C\u91CC\u7528 {{\u53D8\u91CF\u540D}} \u5F15\u7528\u6B64\u53D8\u91CF";
    keyInput.addEventListener("input", () => {
      draftRule.variables[idx].key = keyInput.value.trim();
      refreshAllTokenFields();
    });
    let valControl;
    let rawValInput;
    if (v.secret) {
      rawValInput = document.createElement("input");
      rawValInput.type = "password";
      rawValInput.placeholder = "\u503C\uFF08\u652F\u6301 {{$date}} {{$rand:6}}\uFF09";
      rawValInput.value = v.value;
      rawValInput.addEventListener("input", () => {
        draftRule.variables[idx].value = rawValInput.value;
        refreshAllTokenFields();
      });
      valControl = rawValInput;
    } else {
      valControl = createTokenInput({
        value: v.value,
        placeholder: "\u503C\uFF08\u652F\u6301 {{$date}} {{$rand:6}}\uFF09",
        allowRuleVars: false,
        onInput: (val) => {
          draftRule.variables[idx].value = val;
          refreshAllTokenFields();
        }
      });
      rawValInput = valControl.input;
    }
    const secBtn = document.createElement("button");
    secBtn.type = "button";
    secBtn.className = `icon-btn ${v.secret ? "active" : ""}`;
    secBtn.dataset.tip = v.secret ? "\u5DF2\u6807\u8BB0\u4E3A\u654F\u611F\u53D8\u91CF\uFF1A\u8131\u654F\u5BFC\u51FA\u65F6\u5C06\u81EA\u52A8\u6E05\u7A7A\u6B64\u503C\uFF08\u70B9\u51FB\u53D6\u6D88\uFF09" : "\u70B9\u51FB\u6807\u8BB0\u4E3A\u654F\u611F\u53D8\u91CF\uFF08\u9690\u85CF\u5BC6\u7801\uFF0C\u8131\u654F\u5BFC\u51FA\u65F6\u6E05\u7A7A\uFF09";
    secBtn.appendChild(icon(v.secret ? "lock" : "unlock", 13));
    secBtn.addEventListener("click", () => {
      draftRule.variables[idx].secret = !draftRule.variables[idx].secret;
      renderVariables();
      refreshAllTokenFields();
    });
    let revealed = !v.secret;
    const eyeBtn = document.createElement("button");
    eyeBtn.type = "button";
    eyeBtn.className = "icon-btn";
    eyeBtn.dataset.tip = "\u5207\u6362\u663E\u793A\u6216\u9690\u85CF\u53D8\u91CF\u660E\u6587";
    eyeBtn.appendChild(icon(revealed ? "eye" : "eyeOff", 13));
    eyeBtn.addEventListener("click", () => {
      revealed = !revealed;
      rawValInput.type = revealed ? "text" : "password";
      eyeBtn.textContent = "";
      eyeBtn.appendChild(icon(revealed ? "eye" : "eyeOff", 13));
    });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn del";
    delBtn.dataset.tip = "\u79FB\u9664\u6B64\u53D8\u91CF";
    delBtn.appendChild(icon("trash", 13));
    delBtn.addEventListener("click", () => {
      draftRule.variables.splice(idx, 1);
      renderVariables();
      refreshAllTokenFields();
    });
    row.append(keyInput, valControl, secBtn, eyeBtn, delBtn);
    elVarsList.appendChild(row);
  });
}
function renderActionValueControl(valArea, step) {
  const existingCover = valArea.querySelector(".action-cover");
  Array.from(valArea.children).forEach((child) => {
    if (child !== existingCover) child.remove();
  });
  if (step.action === ActionType.CHECK) {
    const checkSelect = createCustomSelect({
      items: [
        { value: "true", label: "\u8BBE\u4E3A\u52FE\u9009", desc: "\u786E\u4FDD\u590D\u9009\u6846/\u5355\u9009\u6846\u5904\u4E8E\u9009\u4E2D\u72B6\u6001", icon: "checkBox" },
        { value: "false", label: "\u53D6\u6D88\u52FE\u9009", desc: "\u786E\u4FDD\u590D\u9009\u6846\u5904\u4E8E\u672A\u9009\u4E2D\u72B6\u6001", icon: "x" }
      ],
      value: String(step.checked),
      className: "val-check-trigger",
      tip: "\u8BBE\u7F6E\u76EE\u6807\u590D\u9009\u6846\u7684\u6700\u7EC8\u52FE\u9009\u72B6\u6001",
      onChange: (v) => {
        step.checked = v === "true";
      }
    });
    valArea.prepend(checkSelect);
    return;
  }
  if (step.action === ActionType.WAIT) {
    const inp = document.createElement("input");
    inp.className = "action-val-input mono";
    inp.type = "number";
    inp.min = "200";
    inp.step = "200";
    inp.value = String(step.waitTimeoutMs);
    inp.placeholder = "\u6700\u5927\u7B49\u5F85\u6BEB\u79D2 (\u5982 3000)";
    inp.dataset.tip = "\u7B49\u5F85\u76EE\u6807\u5143\u7D20\u51FA\u73B0\u7684\u6700\u957F\u65F6\u95F4\uFF08\u6BEB\u79D2\uFF09";
    inp.addEventListener("input", () => {
      step.waitTimeoutMs = Math.max(200, Number(inp.value) || 200);
    });
    valArea.prepend(inp);
    return;
  }
  if (step.action === ActionType.SCREENSHOT) {
    const shotWrap = document.createElement("div");
    shotWrap.className = "shot-val-wrap";
    const shotModeSelect = createCustomSelect({
      items: SCREENSHOT_MODE_ITEMS,
      value: step.screenshotMode || ScreenshotMode.VIEWPORT,
      className: "val-shot-trigger",
      tip: "\u9009\u62E9\u622A\u5C4F\u8303\u56F4\uFF1A\u5F53\u524D\u53EF\u89C6\u533A\u57DF\u3001\u6574\u9875/\u5BB9\u5668\u957F\u622A\u56FE\uFF0C\u6216\u6307\u5B9A\u5143\u7D20\u622A\u56FE",
      onChange: (v) => {
        step.screenshotMode = v;
      }
    });
    const nameField = createTokenInput({
      value: step.value,
      placeholder: "\u6587\u4EF6\u540D\uFF08\u53EF\u9009\uFF0C\u5982 shot-{{$date}}.png\uFF09",
      className: "bare",
      getVariables: () => draftRule?.variables || [],
      onInput: (val) => {
        step.value = val;
      }
    });
    shotWrap.append(shotModeSelect, nameField);
    valArea.prepend(shotWrap);
    return;
  }
  const placeholder = step.action === ActionType.SELECT ? "\u4E0B\u62C9\u9009\u9879\u503C\u6216\u53EF\u89C1\u6587\u5B57" : step.action === ActionType.KEYPRESS ? "\u6309\u952E\u540D\uFF0C\u5982 Enter / Tab / Escape" : step.action === ActionType.SCROLL ? "bottom / top / \u6EDA\u52A8\u50CF\u7D20" : "\u8F93\u5165\u5185\u5BB9\u6216 {{\u53D8\u91CF}} / {{$date}}";
  const tokenField = createTokenInput({
    value: step.value,
    placeholder,
    className: "bare",
    getVariables: () => draftRule?.variables || [],
    onInput: (val) => {
      step.value = val;
    }
  });
  valArea.prepend(tokenField);
}
var dragSourceIdx = null;
function renderSteps() {
  elStepsList.textContent = "";
  if (!draftRule) return;
  elStepsCountTag.textContent = String(draftRule.steps.length);
  draftRule.steps.forEach((step, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "step-row-wrap";
    wrap.dataset.index = String(idx);
    const main = document.createElement("div");
    main.className = "step-main";
    const num = document.createElement("span");
    num.className = "step-num";
    num.textContent = String(idx + 1).padStart(2, "0");
    const selGroup = document.createElement("div");
    selGroup.className = "selector-group";
    const isSemanticTextMode = (mode) => mode !== SelectorMode.CSS && mode !== SelectorMode.XPATH;
    const getCanonicalMode = (mode) => mode === SelectorMode.TEXT_EXACT || mode === SelectorMode.TEXT ? SelectorMode.TEXT_CONTAINS : mode;
    const isExact = () => Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);
    const selInput = document.createElement("input");
    selInput.type = "text";
    selInput.className = "selector-input mono";
    selInput.value = step.selector;
    selInput.placeholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || "";
    selInput.addEventListener("input", () => {
      step.selector = selInput.value;
    });
    const matchToggleBtn = document.createElement("button");
    matchToggleBtn.type = "button";
    matchToggleBtn.className = "match-mode-btn";
    const syncMatchToggle = () => {
      const show = isSemanticTextMode(step.selectorMode);
      matchToggleBtn.hidden = !show;
      const exact = isExact();
      matchToggleBtn.textContent = exact ? "\u7B49\u4E8E" : "\u5305\u542B";
      matchToggleBtn.classList.toggle("exact", exact);
      matchToggleBtn.dataset.tip = exact ? "\u5F53\u524D\uFF1A\u7CBE\u786E\u7B49\u4E8E\uFF08\u70B9\u51FB\u5207\u6362\u4E3A\u5305\u542B\u5339\u914D\uFF09" : "\u5F53\u524D\uFF1A\u6A21\u7CCA\u5305\u542B\uFF08\u70B9\u51FB\u5207\u6362\u4E3A\u7CBE\u786E\u7B49\u4E8E\uFF09";
    };
    matchToggleBtn.addEventListener("click", () => {
      const nextExact = !isExact();
      step.exactMatch = nextExact;
      if (step.selectorMode === SelectorMode.TEXT_EXACT || step.selectorMode === SelectorMode.TEXT_CONTAINS || step.selectorMode === SelectorMode.TEXT) {
        step.selectorMode = nextExact ? SelectorMode.TEXT_EXACT : SelectorMode.TEXT_CONTAINS;
      }
      syncMatchToggle();
    });
    const modeSelect = createCustomSelect({
      items: SELECTOR_ITEMS,
      value: getCanonicalMode(step.selectorMode),
      tip: "\u9009\u62E9\u5982\u4F55\u627E\u5230\u7F51\u9875\u4E0A\u7684\u8F93\u5165\u6846\u6216\u6309\u94AE\uFF08\u60AC\u505C\u9009\u9879\u53EF\u67E5\u770B\u8BF4\u660E\uFF09",
      onChange: (val) => {
        if (val === SelectorMode.TEXT_CONTAINS) {
          step.selectorMode = step.exactMatch ? SelectorMode.TEXT_EXACT : SelectorMode.TEXT_CONTAINS;
        } else {
          step.selectorMode = val;
        }
        selInput.placeholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || "";
        syncMatchToggle();
      }
    });
    syncMatchToggle();
    selGroup.append(modeSelect, selInput, matchToggleBtn);
    const arrow = document.createElement("span");
    arrow.className = "flow-arrow";
    arrow.textContent = "\u2192";
    const actionBox = document.createElement("div");
    const isNoInput = step.action === ActionType.CLICK;
    actionBox.className = `action-box ${getActionTone(step.action)} ${isNoInput ? "no-input" : ""}`;
    const valArea = document.createElement("div");
    valArea.className = "action-val-area";
    const cover = document.createElement("div");
    cover.className = "action-cover";
    cover.append(icon("click", 13), document.createTextNode("\u76F4\u63A5\u70B9\u51FB\u76EE\u6807 \xB7 \u65E0\u9700\u586B\u5199"));
    valArea.appendChild(cover);
    renderActionValueControl(valArea, step);
    const actionSelect = createCustomSelect({
      items: ACTION_ITEMS,
      value: step.action,
      tip: "\u9009\u62E9\u627E\u5230\u5143\u7D20\u540E\u8981\u6267\u884C\u7684\u64CD\u4F5C\u7C7B\u578B",
      onChange: (val) => {
        step.action = val;
        actionBox.className = `action-box ${getActionTone(val)} ${val === ActionType.CLICK ? "no-input" : ""}`;
        renderActionValueControl(valArea, step);
      }
    });
    actionBox.append(actionSelect, valArea);
    const actions = document.createElement("div");
    actions.className = "step-actions";
    const gripBtn = document.createElement("button");
    gripBtn.type = "button";
    gripBtn.className = "icon-btn drag-handle";
    gripBtn.draggable = true;
    gripBtn.dataset.tip = "\u6309\u4F4F\u62D6\u52A8\u53EF\u8C03\u6574\u6B65\u9AA4\u6267\u884C\u987A\u5E8F";
    gripBtn.appendChild(icon("grip", 14, 2.2));
    gripBtn.addEventListener("dragstart", (e) => {
      dragSourceIdx = idx;
      wrap.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(idx));
      if (e.dataTransfer.setDragImage) {
        e.dataTransfer.setDragImage(wrap, 24, 18);
      }
    });
    gripBtn.addEventListener("dragend", () => {
      wrap.classList.remove("dragging");
      dragSourceIdx = null;
      elStepsList.querySelectorAll(".drop-before, .drop-after").forEach((el) => {
        el.classList.remove("drop-before", "drop-after");
      });
    });
    const isOpen = expandedSteps.has(step.id);
    const advBtn = document.createElement("button");
    advBtn.type = "button";
    advBtn.className = `icon-btn ${isOpen ? "active" : ""}`;
    advBtn.dataset.tip = "\u9AD8\u7EA7\u9009\u9879\uFF1A\u524D\u7F6E\u6761\u4EF6\u3001\u91CD\u590D\u6B21\u6570\u3001\u5931\u8D25\u91CD\u8BD5\u4E0E\u5EF6\u65F6";
    advBtn.appendChild(icon("sliders", 13));
    if (hasStepAdvancedConfig(step)) {
      const dot = document.createElement("span");
      dot.className = "adv-dot";
      advBtn.appendChild(dot);
    }
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn del";
    delBtn.dataset.tip = "\u5220\u9664\u6B64\u6267\u884C\u6B65\u9AA4";
    delBtn.appendChild(icon("trash", 13));
    delBtn.addEventListener("click", () => {
      expandedSteps.delete(step.id);
      draftRule.steps.splice(idx, 1);
      renderSteps();
    });
    actions.append(gripBtn, advBtn, delBtn);
    main.append(num, selGroup, arrow, actionBox, actions);
    wrap.addEventListener("dragover", (e) => {
      if (dragSourceIdx === null || dragSourceIdx === idx) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = wrap.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      wrap.classList.toggle("drop-before", !after);
      wrap.classList.toggle("drop-after", after);
    });
    wrap.addEventListener("dragleave", () => {
      wrap.classList.remove("drop-before", "drop-after");
    });
    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      if (dragSourceIdx === null || dragSourceIdx === idx) return;
      const rect = wrap.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      const [moved] = draftRule.steps.splice(dragSourceIdx, 1);
      let targetIdx = idx;
      if (dragSourceIdx < idx) targetIdx--;
      if (after) targetIdx++;
      draftRule.steps.splice(targetIdx, 0, moved);
      dragSourceIdx = null;
      renderSteps();
    });
    const adv = document.createElement("div");
    adv.className = "step-adv";
    adv.hidden = !isOpen;
    advBtn.addEventListener("click", () => {
      if (expandedSteps.has(step.id)) {
        expandedSteps.delete(step.id);
        adv.hidden = true;
        advBtn.classList.remove("active");
      } else {
        expandedSteps.add(step.id);
        adv.hidden = false;
        advBtn.classList.add("active");
      }
    });
    const line1 = document.createElement("div");
    line1.className = "adv-line";
    const mkNum = (labelText, tip, val, min, max, onInput) => {
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = String(min);
      if (max != null) inp.max = String(max);
      inp.value = String(val);
      inp.addEventListener("input", () => onInput(Number(inp.value) || 0));
      const lb = document.createElement("label");
      lb.dataset.tip = tip;
      lb.append(document.createTextNode(labelText), inp);
      return lb;
    };
    line1.append(
      mkNum("\u5EF6\u65F6(ms)", "\u672C\u6B65\u6267\u884C\u5B8C\u540E\u6682\u505C\u591A\u5C11\u6BEB\u79D2\u518D\u6267\u884C\u4E0B\u4E00\u6B65", step.delayMs, 0, null, (n) => {
        step.delayMs = Math.max(0, n);
      }),
      mkNum("\u8D85\u65F6(ms)", "\u5143\u7D20\u5C1A\u672A\u52A0\u8F7D\u51FA\u6765\u65F6\u6700\u591A\u7B49\u5F85\u591A\u5C11\u6BEB\u79D2", step.waitTimeoutMs, 200, null, (n) => {
        step.waitTimeoutMs = Math.max(200, n);
      }),
      mkNum("\u91CD\u590D", "\u672C\u6B65\u8FDE\u7EED\u91CD\u590D\u6267\u884C\u7684\u6B21\u6570\uFF08\u9002\u5408\u8FDE\u70B9\u6309\u94AE\uFF09", step.repeatCount ?? 1, 1, 50, (n) => {
        step.repeatCount = Math.min(50, Math.max(1, n));
      }),
      mkNum("\u91CD\u8BD5", "\u627E\u4E0D\u5230\u5143\u7D20\u65F6\u81EA\u52A8\u91CD\u8BD5\u7684\u6B21\u6570", step.retryCount ?? 0, 0, 20, (n) => {
        step.retryCount = Math.min(20, Math.max(0, n));
      })
    );
    const errSelect = createCustomSelect({
      items: ERROR_ITEMS,
      value: step.onError || ErrorPolicy.STOP,
      tip: "\u672C\u6B65\u6267\u884C\u5931\u8D25\u6216\u627E\u4E0D\u5230\u5143\u7D20\u65F6\u7684\u5904\u7406\u7B56\u7565",
      onChange: (val) => {
        step.onError = val;
        step.optional = val === ErrorPolicy.SKIP;
      }
    });
    line1.appendChild(errSelect);
    if (lastPick?.selector) {
      const pasteBtn = document.createElement("button");
      pasteBtn.type = "button";
      pasteBtn.className = "btn xs with-ico";
      pasteBtn.dataset.tip = `\u4E00\u952E\u586B\u5165\u4E0A\u6B21\u62FE\u53D6\u7684\u9009\u62E9\u5668\uFF1A${lastPick.selector}`;
      pasteBtn.append(icon("crosshair", 12), document.createTextNode("\u586B\u5165\u62FE\u53D6"));
      pasteBtn.addEventListener("click", () => {
        if (step.selectorMode === SelectorMode.XPATH && lastPick.xpath) {
          step.selector = lastPick.xpath;
        } else {
          step.selectorMode = SelectorMode.CSS;
          step.selector = lastPick.selector;
        }
        renderSteps();
      });
      line1.appendChild(pasteBtn);
    }
    const condLine = document.createElement("div");
    condLine.className = "cond-line";
    const condSelect = createCustomSelect({
      items: CONDITION_ITEMS,
      value: step.when?.type || ConditionType.NONE,
      tip: "\u8BBE\u7F6E\u6267\u884C\u6B64\u6B65\u9AA4\u7684\u524D\u63D0\u6761\u4EF6\uFF08\u4E0D\u6EE1\u8DB3\u5219\u81EA\u52A8\u8DF3\u8FC7\u6B64\u6B65\uFF09",
      onChange: (val) => {
        step.when = { ...step.when || {}, type: val };
      }
    });
    const cSel = document.createElement("input");
    cSel.type = "text";
    cSel.className = "mono";
    cSel.placeholder = "\u6761\u4EF6\u5143\u7D20\u7684 CSS / XPath\uFF08\u5982 #env-select\uFF09";
    cSel.value = step.when?.selector || "";
    cSel.addEventListener("input", () => {
      step.when = { ...step.when || {}, selector: cSel.value };
    });
    const cVal = document.createElement("input");
    cVal.type = "text";
    cVal.placeholder = "\u671F\u671B\u503C\u6216\u6587\u672C\uFF08\u5982 staging\uFF09";
    cVal.value = step.when?.value || "";
    cVal.addEventListener("input", () => {
      step.when = { ...step.when || {}, value: cVal.value };
    });
    condLine.append(condSelect, cSel, cVal);
    adv.append(line1, condLine);
    wrap.append(main, adv);
    elStepsList.appendChild(wrap);
  });
}
function bindEditor(rule) {
  draftRule = structuredClone(rule);
  expandedSteps.clear();
  elEditorEmpty.hidden = true;
  elForm.hidden = false;
  elErrors.hidden = true;
  document.getElementById("f-name").value = draftRule.name;
  document.getElementById("f-enabled").checked = draftRule.enabled;
  document.getElementById("f-group").value = draftRule.group;
  triggerSelectWidget?.setValue(draftRule.triggerMode);
  document.getElementById("f-cooldown").value = String(draftRule.cooldownMs);
  document.getElementById("f-notes").value = draftRule.notes;
  renderUrlMatches();
  renderVariables();
  renderSteps();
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
  }
}
async function persistRules() {
  rules = await Store.saveRules(rules);
  updateGroupSelects();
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
elSearch.addEventListener("input", renderSidebar);
elFilterGroup.addEventListener("change", renderSidebar);
elTesterInput.addEventListener("input", runUrlTester);
document.getElementById("btn-toggle-tester").addEventListener("click", (e) => {
  elTesterDrawer.hidden = !elTesterDrawer.hidden;
  e.currentTarget.classList.toggle("active", !elTesterDrawer.hidden);
  if (!elTesterDrawer.hidden) elTesterInput.focus();
});
document.getElementById("btn-add-rule").addEventListener("click", async () => {
  const newRule = normalizeRule({
    id: makeId("rule"),
    name: "\u65B0\u5EFA\u81EA\u52A8\u5316\u89C4\u5219",
    group: elFilterGroup.value || "\u9ED8\u8BA4\u5206\u7EC4",
    urlMatches: [{ type: MatchType.IP, pattern: "192.168.3.*:8080" }],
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
    useBtn.className = "btn primary xs";
    useBtn.textContent = "\u4F7F\u7528";
    useBtn.addEventListener("click", async () => {
      const created = cloneRuleForInstance(tpl, { name: tpl.name });
      rules.unshift(created);
      await persistRules();
      selectRule(created.id);
      elTemplateDialog.close();
      notify(`\u5DF2\u521B\u5EFA\u300C${created.name}\u300D`);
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
  draftRule.urlMatches.push(normalizeUrlMatch({ type: MatchType.IP, pattern: "" }));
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
document.getElementById("f-enabled").addEventListener("change", async (e) => {
  if (!draftRule) return;
  await toggleRuleEnabled(draftRule.id, e.target.checked);
});
document.getElementById("btn-clone-rule").addEventListener("click", async () => {
  await cloneRuleById(draftRule);
});
document.getElementById("btn-delete-rule").addEventListener("click", () => {
  requestDeleteRule(draftRule);
});
document.getElementById("btn-cancel-delete").addEventListener("click", () => {
  pendingDeleteId = null;
  elDeleteDialog.close();
});
document.getElementById("btn-confirm-delete").addEventListener("click", async () => {
  const targetId = pendingDeleteId || draftRule?.id;
  if (!targetId) return;
  pendingDeleteId = null;
  rules = rules.filter((r) => r.id !== targetId);
  await persistRules();
  elDeleteDialog.close();
  if (selectedId === targetId) {
    selectRule(rules[0]?.id || null);
  }
  notify("\u5DF2\u5220\u9664");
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
  notify("\u5DF2\u5BFC\u51FA JSON");
});
document.getElementById("btn-export-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText(buildExportJson());
  notify("\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F");
});
var pwExportState = {
  rules: [],
  logs: [],
  format: PlaywrightFormat.TS_TEST,
  lastOutput: null
};
function renderPlaywrightPreview() {
  if (!pwExportState.rules.length) return;
  const format = pwExportState.format;
  const secretMode = document.getElementById("pw-secret-mode").value;
  const startUrl = document.getElementById("pw-start-url").value.trim();
  const includeDelays = document.getElementById("pw-include-delays").checked;
  const headless = document.getElementById("pw-headless").checked;
  document.getElementById("pw-headless-wrap").hidden = format === PlaywrightFormat.TS_TEST;
  document.getElementById("pw-url-wrap").hidden = pwExportState.rules.length > 1;
  const out = generatePlaywrightScript(pwExportState.rules, {
    format,
    secretMode,
    startUrl,
    logs: pwExportState.logs,
    includeDelays,
    headless
  });
  pwExportState.lastOutput = out;
  document.getElementById("pw-filename").textContent = out.filename;
  const linesCount = out.code.split("\n").length;
  document.getElementById("pw-code-meta").textContent = `${linesCount} \u884C \xB7 ${out.code.length} \u5B57\u7B26`;
  document.getElementById("pw-code-preview").textContent = out.code;
  document.getElementById("pw-run-cmd").textContent = out.runCommand;
  const warnBox = document.getElementById("pw-warn-box");
  if (out.warnings.length > 0) {
    warnBox.textContent = out.warnings.join("\uFF1B");
    warnBox.hidden = false;
  } else {
    warnBox.hidden = true;
  }
}
async function openPlaywrightDialog(targetRules, presetOpts = {}) {
  const validRules = targetRules.filter(Boolean);
  if (validRules.length === 0) {
    notify("\u5F53\u524D\u6CA1\u6709\u53EF\u5BFC\u51FA\u7684\u89C4\u5219");
    return;
  }
  const logs = await Store.getLogs();
  pwExportState.rules = validRules;
  pwExportState.logs = logs;
  pwExportState.format = presetOpts.format || PlaywrightFormat.TS_TEST;
  document.querySelectorAll("#pw-format-tabs .pw-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.format === pwExportState.format);
  });
  if (presetOpts.secretMode) {
    document.getElementById("pw-secret-mode").value = presetOpts.secretMode;
  }
  document.getElementById("pw-dialog-title").textContent = validRules.length === 1 ? `\u5BFC\u51FA Playwright \xB7 ${validRules[0].name}` : `\u5BFC\u51FA Playwright \u5957\u4EF6\uFF08\u5171 ${validRules.length} \u6761\u89C4\u5219\uFF09`;
  document.getElementById("pw-dialog-subtitle").textContent = validRules.length === 1 ? `\u5171 ${validRules[0].steps.length} \u4E2A\u6267\u884C\u6B65\u9AA4\uFF0C\u652F\u6301 TS / Node.js / Python` : "\u6BCF\u6761\u89C4\u5219\u751F\u6210\u72EC\u7ACB\u7528\u4F8B/\u51FD\u6570\uFF0C\u652F\u6301 TS / Node.js / Python";
  document.getElementById("pw-start-url").value = validRules.length === 1 ? inferStartUrl(validRules[0], logs) : "";
  renderPlaywrightPreview();
  elPwDialog.showModal();
}
document.getElementById("btn-export-pw").addEventListener("click", () => {
  if (!draftRule) return;
  const currentDraft = normalizeRule({
    ...draftRule,
    enabled: document.getElementById("f-enabled").checked,
    name: document.getElementById("f-name").value,
    group: document.getElementById("f-group").value,
    cooldownMs: Number(document.getElementById("f-cooldown").value) || 0,
    notes: document.getElementById("f-notes").value
  });
  openPlaywrightDialog([currentDraft]);
});
document.getElementById("btn-pw-suite-preview").addEventListener("click", () => {
  const grp = elPwSuiteGroup.value;
  const target = grp ? rules.filter((r) => r.group === grp) : rules;
  openPlaywrightDialog(target, {
    format: document.getElementById("pw-suite-format").value,
    secretMode: document.getElementById("pw-suite-secret").value
  });
});
document.querySelectorAll("#pw-format-tabs .pw-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    pwExportState.format = btn.dataset.format;
    document.querySelectorAll("#pw-format-tabs .pw-tab").forEach((b) => {
      b.classList.toggle("active", b === btn);
    });
    renderPlaywrightPreview();
  });
});
for (const id of ["pw-start-url", "pw-secret-mode", "pw-include-delays", "pw-headless"]) {
  const evt = id === "pw-start-url" ? "input" : "change";
  document.getElementById(id).addEventListener(evt, renderPlaywrightPreview);
}
document.getElementById("btn-pw-close").addEventListener("click", () => {
  elPwDialog.close();
});
document.getElementById("btn-pw-copy").addEventListener("click", async () => {
  if (!pwExportState.lastOutput) return;
  await navigator.clipboard.writeText(pwExportState.lastOutput.code);
  notify("Playwright \u811A\u672C\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F");
});
document.getElementById("btn-pw-download").addEventListener("click", () => {
  if (!pwExportState.lastOutput) return;
  const { code, filename } = pwExportState.lastOutput;
  const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  notify(`\u5DF2\u4E0B\u8F7D ${filename}`);
});
document.querySelector(".pw-run-cmd").addEventListener("click", async () => {
  const cmd = document.getElementById("pw-run-cmd").textContent;
  if (!cmd) return;
  await navigator.clipboard.writeText(cmd);
  notify("\u8FD0\u884C\u547D\u4EE4\u5DF2\u590D\u5236");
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
  notify("\u5DF2\u6E05\u7A7A\u65E5\u5FD7");
});
async function init() {
  initTooltipEngine();
  mountStaticIcons();
  const settings = await Store.getSettings();
  document.getElementById("set-global-enabled").checked = settings.globalEnabled;
  document.getElementById("set-show-toast").checked = settings.showToast;
  lastPick = await Store.getLastPick();
  if (lastPick?.selector) {
    const hint = document.getElementById("editor-pick-hint");
    hint.textContent = `\u62FE\u53D6: ${lastPick.selector}`;
    hint.hidden = false;
  }
  rules = await Store.getRules();
  updateGroupSelects();
  renderSidebar();
  const params = new URLSearchParams(location.search);
  const editId = params.get("edit");
  if (editId && rules.some((r) => r.id === editId)) {
    selectRule(editId);
    history.replaceState(null, "", location.pathname);
    notify("\u5DF2\u52A0\u8F7D\u5F55\u5236\u7684\u89C4\u5219");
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
      urlMatches: [{ type: MatchType.PREFIX, pattern: newUrl.split("?")[0] }],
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
