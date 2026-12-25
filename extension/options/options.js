// src/shared/constants.js
var StorageKey = class {
  static RULES = "af_rules";
  static SETTINGS = "af_settings";
  static LOGS = "af_logs";
  static LAST_PICK = "af_last_pick";
};
var MatchType = class {
  static WILDCARD = "wildcard";
  static PREFIX = "prefix";
  static EXACT = "exact";
  static REGEX = "regex";
};
var TriggerMode = class {
  static AUTO = "auto";
  static MANUAL = "manual";
};
var ActionType = class {
  static INPUT = "input";
  static CHECK = "check";
  static SELECT = "select";
  static CLICK = "click";
  static KEYPRESS = "keypress";
  static SCROLL = "scroll";
  static WAIT = "wait";
};
var SelectorMode = class {
  static CSS = "css";
  static XPATH = "xpath";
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
  static SCHEMA_VERSION = 2;
};

// src/shared/matcher.js
function escapeRegex(str) {
  return str.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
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

// src/shared/schema.js
function makeId(prefix = "r") {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
function normalizeStep(step = {}) {
  const onError = Object.values(ErrorPolicy).includes(step.onError) ? step.onError : step.optional ? ErrorPolicy.SKIP : ErrorPolicy.STOP;
  return {
    id: step.id || makeId("s"),
    action: Object.values(ActionType).includes(step.action) ? step.action : ActionType.INPUT,
    selectorMode: Object.values(SelectorMode).includes(step.selectorMode) ? step.selectorMode : SelectorMode.CSS,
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
  return {
    id: rule.id || makeId("rule"),
    name: String(rule.name ?? "\u672A\u547D\u540D\u89C4\u5219").trim() || "\u672A\u547D\u540D\u89C4\u5219",
    group: String(rule.group ?? "\u9ED8\u8BA4\u5206\u7EC4").trim() || "\u9ED8\u8BA4\u5206\u7EC4",
    notes: String(rule.notes ?? ""),
    enabled: rule.enabled !== false,
    triggerMode: Object.values(TriggerMode).includes(rule.triggerMode) ? rule.triggerMode : TriggerMode.AUTO,
    cooldownMs: Number.isFinite(Number(rule.cooldownMs)) ? Math.max(0, Number(rule.cooldownMs)) : Limits.DEFAULT_COOLDOWN_MS,
    urlMatch: {
      type: Object.values(MatchType).includes(rule.urlMatch?.type) ? rule.urlMatch.type : MatchType.WILDCARD,
      pattern: String(rule.urlMatch?.pattern ?? "")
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
  if (!rule.urlMatch?.pattern?.trim()) errors.push("\u7F51\u5740\u5339\u914D\u89C4\u5219\u4E0D\u80FD\u4E3A\u7A7A");
  if (rule.urlMatch?.type === MatchType.REGEX) {
    try {
      new RegExp(rule.urlMatch.pattern);
    } catch (err) {
      errors.push(`\u6B63\u5219\u8868\u8FBE\u5F0F\u65E0\u6548\uFF1A${err.message}`);
    }
  }
  if (!Array.isArray(rule.steps) || rule.steps.length === 0) {
    errors.push("\u81F3\u5C11\u9700\u8981\u6DFB\u52A0\u4E00\u4E2A\u6267\u884C\u6B65\u9AA4");
  } else {
    rule.steps.forEach((step, idx) => {
      if (!OPTIONAL_SELECTOR_ACTIONS.has(step.action) && !step.selector?.trim()) {
        errors.push(`\u7B2C ${idx + 1} \u6B65\u7F3A\u5C11\u76EE\u6807\u9009\u62E9\u5668\u6216\u6587\u672C`);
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
  return normalizeRule({
    ...structuredClone(rule),
    id: makeId("rule"),
    name: overrides.name || `${rule.name} (\u526F\u672C)`,
    urlMatch: overrides.urlMatch || { ...rule.urlMatch },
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
      name: "\u5185\u7F51\u6D4B\u8BD5\u73AF\u5883 A - \u81EA\u52A8\u767B\u5F55",
      group: "\u5185\u7F51\u591A\u5B9E\u4F8B",
      notes: "\u590D\u5236\u6B64\u89C4\u5219\u5E76\u4FEE\u6539 IP \u4E0E\u53D8\u91CF\u5373\u53EF\u5FEB\u901F\u9002\u914D\u540C\u9879\u76EE\u5176\u4ED6\u5B9E\u4F8B",
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 1e4,
      urlMatch: {
        type: MatchType.WILDCARD,
        pattern: "http://192.168.*.*/login*"
      },
      variables: [
        { key: "username", value: "admin", secret: false },
        { key: "password", value: "demo-pass-123", secret: true }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.CSS,
          selector: '#username, input[name="username"]',
          value: "{{username}}",
          delayMs: 80,
          retryCount: 2,
          retryIntervalMs: 500
        },
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.CSS,
          selector: '#password, input[type="password"]',
          value: "{{password}}",
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.TEXT,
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
      name: "\u5DE5\u5355\u8868\u5355\u6761\u4EF6\u586B\u5199\u4E0E\u81EA\u52A8\u786E\u8BA4",
      group: "\u8868\u5355\u81EA\u52A8\u5316",
      notes: "\u652F\u6301\u52A8\u6001\u65E5\u671F {{$date}}\u3001\u6761\u4EF6\u52FE\u9009\u5907\u4EFD\u4E0E\u81EA\u52A8\u70B9\u51FB\u4E8C\u6B21\u786E\u8BA4\u5F39\u7A97",
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 6e3,
      urlMatch: {
        type: MatchType.WILDCARD,
        pattern: "*://*/forms/*"
      },
      variables: [
        { key: "applicant", value: "\u5F20\u5DE5", secret: false },
        { key: "reason", value: "\u5E38\u89C4\u7248\u672C\u53D1\u5E03\u540C\u6B65 ({{$date}})", secret: false }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.CSS,
          selector: "#applicant",
          value: "{{applicant}}",
          delayMs: 80
        },
        {
          action: ActionType.SELECT,
          selectorMode: SelectorMode.CSS,
          selector: "#env-select",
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
          selectorMode: SelectorMode.CSS,
          selector: "#reason",
          value: "{{reason}}",
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.TEXT,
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
          selectorMode: SelectorMode.TEXT,
          selector: "\u786E\u8BA4\u7EE7\u7EED",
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
var elSearch = document.getElementById("search-rules");
var elFilterGroup = document.getElementById("filter-group");
var elExportGroup = document.getElementById("export-group");
var elEditorEmpty = document.getElementById("editor-empty");
var elForm = document.getElementById("rule-form");
var elErrors = document.getElementById("form-errors");
var elVarsList = document.getElementById("vars-list");
var elStepsList = document.getElementById("steps-list");
var elToast = document.getElementById("page-toast");
var elTesterInput = document.getElementById("url-tester-input");
var elTesterResult = document.getElementById("url-tester-result");
var elTemplateDialog = document.getElementById("template-dialog");
var elDeleteDialog = document.getElementById("delete-dialog");
function notify(msg) {
  elToast.textContent = msg;
  elToast.hidden = false;
  clearTimeout(notify._t);
  notify._t = setTimeout(() => {
    elToast.hidden = true;
  }, 2800);
}
function updateGroupSelects() {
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
    return r.name.toLowerCase().includes(kw) || r.urlMatch.pattern.toLowerCase().includes(kw) || r.group.toLowerCase().includes(kw);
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
    const card = document.createElement("div");
    card.className = `rule-card ${rule.id === selectedId ? "selected" : ""}`;
    card.addEventListener("click", () => selectRule(rule.id));
    const top = document.createElement("div");
    top.className = "rule-card-top";
    const name = document.createElement("span");
    name.className = "rule-card-name";
    name.textContent = rule.name;
    const status = document.createElement("span");
    status.className = `pill ${rule.enabled ? "ok" : ""}`;
    status.textContent = rule.enabled ? "\u542F\u7528" : "\u505C\u7528";
    top.append(name, status);
    const pat = document.createElement("div");
    pat.className = "rule-card-pattern mono";
    pat.textContent = rule.urlMatch.pattern || "(\u672A\u8BBE\u7F6E\u7F51\u5740\u89C4\u5219)";
    const meta = document.createElement("div");
    meta.className = "rule-card-meta";
    meta.textContent = `${rule.group} \xB7 ${rule.steps.length} \u6B65 \xB7 ${rule.triggerMode === TriggerMode.AUTO ? "\u81EA\u52A8" : "\u624B\u52A8"}`;
    card.append(top, pat, meta);
    elCards.appendChild(card);
  }
}
function runUrlTester() {
  const testUrl = elTesterInput.value.trim();
  if (!testUrl) {
    elTesterResult.textContent = "\u7B49\u5F85\u6D4B\u8BD5";
    elTesterResult.className = "tester-result";
    return;
  }
  const hit = matchUrl(testUrl, {
    type: document.getElementById("f-match-type").value,
    pattern: document.getElementById("f-match-pattern").value
  });
  elTesterResult.textContent = hit ? "\u5339\u914D\u6210\u529F" : "\u4E0D\u5339\u914D";
  elTesterResult.className = `tester-result ${hit ? "hit" : "miss"}`;
}
function renderVariables() {
  elVarsList.textContent = "";
  if (!draftRule) return;
  if (draftRule.variables.length === 0) {
    const p = document.createElement("div");
    p.className = "muted-text";
    p.textContent = "\u6682\u65E0\u53D8\u91CF\u3002\u591A\u5B9E\u4F8B\u767B\u5F55\u573A\u666F\u53EF\u5C06 username\u3001password \u8BBE\u4E3A\u53D8\u91CF\uFF0C\u65B9\u4FBF\u590D\u5236\u89C4\u5219\u540E\u53EA\u6539\u8D26\u5BC6\u3002";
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
    valInput.placeholder = "\u53D8\u91CF\u503C";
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
function renderSteps() {
  elStepsList.textContent = "";
  if (!draftRule) return;
  const actionOpts = [
    [ActionType.INPUT, "\u586B\u5199\u8F93\u5165 (input)"],
    [ActionType.CHECK, "\u52FE\u9009/\u5355\u9009 (check)"],
    [ActionType.SELECT, "\u4E0B\u62C9\u9009\u62E9 (select)"],
    [ActionType.CLICK, "\u70B9\u51FB\u6309\u94AE (click)"],
    [ActionType.KEYPRESS, "\u6309\u952E\u89E6\u53D1 (keypress)"],
    [ActionType.SCROLL, "\u6EDA\u52A8\u9875\u9762 (scroll)"],
    [ActionType.WAIT, "\u7B49\u5F85\u5143\u7D20/\u5EF6\u65F6 (wait)"]
  ];
  const modeOpts = [
    [SelectorMode.CSS, "CSS \u9009\u62E9\u5668"],
    [SelectorMode.XPATH, "XPath \u8DEF\u5F84"],
    [SelectorMode.TEXT, "\u6309\u94AE/\u6587\u672C\u5339\u914D"]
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
    badge.textContent = `\u6B65\u9AA4 ${idx + 1}`;
    const ops = document.createElement("div");
    ops.className = "step-ops";
    if (lastPick?.selector) {
      const pasteBtn = document.createElement("button");
      pasteBtn.type = "button";
      pasteBtn.className = "btn sm";
      pasteBtn.textContent = "\u586B\u5165\u4E0A\u6B21\u62FE\u53D6";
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
    const fMode = document.createElement("label");
    fMode.className = "field";
    fMode.append(
      Object.assign(document.createElement("span"), { textContent: "\u5B9A\u4F4D\u65B9\u5F0F" }),
      createSelect(modeOpts, step.selectorMode, (val) => {
        step.selectorMode = val;
      })
    );
    const fSel = document.createElement("label");
    fSel.className = "field";
    const selInput = document.createElement("input");
    selInput.type = "text";
    selInput.className = "mono";
    selInput.value = step.selector;
    selInput.placeholder = step.selectorMode === SelectorMode.TEXT ? "\u6309\u94AE\u6587\u672C\uFF0C\u5982 \u767B\u5F55 / \u786E\u8BA4" : step.selectorMode === SelectorMode.XPATH ? 'XPath\uFF0C\u5982 //button[contains(text(),"\u767B\u5F55")]' : "CSS \u9009\u62E9\u5668\uFF0C\u5982 #username";
    selInput.addEventListener("input", () => {
      step.selector = selInput.value;
    });
    fSel.append(Object.assign(document.createElement("span"), { textContent: "\u76EE\u6807\u9009\u62E9\u5668 / \u6587\u672C" }), selInput);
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
      dummy.placeholder = step.action === ActionType.CLICK ? "\u70B9\u51FB\u64CD\u4F5C\u65E0\u9700\u586B\u5199\u503C" : "\u7B49\u5F85\u5143\u7D20\u51FA\u73B0\u6216\u5EF6\u65F6";
      fVal.append(Object.assign(document.createElement("span"), { textContent: "\u503C" }), dummy);
    } else {
      const valInput = document.createElement("input");
      valInput.type = "text";
      valInput.value = step.value;
      valInput.placeholder = step.action === ActionType.SELECT ? "\u9009\u9879 value \u6216\u6587\u672C" : step.action === ActionType.KEYPRESS ? "\u6309\u952E\u540D\uFF0C\u5982 Enter / Tab / Escape" : step.action === ActionType.SCROLL ? "bottom / top / \u50CF\u7D20\u503C\uFF08\u6709\u9009\u62E9\u5668\u65F6\u53EF\u7559\u7A7A\uFF09" : "\u652F\u6301 {{\u53D8\u91CF}} \u53CA {{$date}} {{$rand:6}} {{$query:id}}";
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
    delayLabel.append(document.createTextNode("\u6B65\u540E\u5EF6\u65F6(ms)"), delayInput);
    const timeoutInput = document.createElement("input");
    timeoutInput.type = "number";
    timeoutInput.min = "200";
    timeoutInput.step = "200";
    timeoutInput.value = String(step.waitTimeoutMs);
    timeoutInput.addEventListener("input", () => {
      step.waitTimeoutMs = Math.max(200, Number(timeoutInput.value) || 200);
    });
    const timeoutLabel = document.createElement("label");
    timeoutLabel.append(document.createTextNode("\u7B49\u5F85\u8D85\u65F6(ms)"), timeoutInput);
    const repeatInput = document.createElement("input");
    repeatInput.type = "number";
    repeatInput.min = "1";
    repeatInput.max = "50";
    repeatInput.value = String(step.repeatCount ?? 1);
    repeatInput.addEventListener("input", () => {
      step.repeatCount = Math.min(50, Math.max(1, Number(repeatInput.value) || 1));
    });
    const repeatLabel = document.createElement("label");
    repeatLabel.append(document.createTextNode("\u91CD\u590D\u6B21\u6570"), repeatInput);
    const retryInput = document.createElement("input");
    retryInput.type = "number";
    retryInput.min = "0";
    retryInput.max = "20";
    retryInput.value = String(step.retryCount ?? 0);
    retryInput.addEventListener("input", () => {
      step.retryCount = Math.min(20, Math.max(0, Number(retryInput.value) || 0));
    });
    const retryLabel = document.createElement("label");
    retryLabel.append(document.createTextNode("\u5931\u8D25\u91CD\u8BD5"), retryInput);
    const errSelect = createSelect(errorOpts, step.onError || ErrorPolicy.STOP, (val) => {
      step.onError = val;
      step.optional = val === ErrorPolicy.SKIP;
    });
    errSelect.style.width = "auto";
    const errLabel = document.createElement("label");
    errLabel.append(document.createTextNode("\u5931\u8D25\u7B56\u7565"), errSelect);
    extra.append(delayLabel, timeoutLabel, repeatLabel, retryLabel, errLabel);
    const details = document.createElement("details");
    details.className = "cond-box";
    if (step.when?.type && step.when.type !== ConditionType.NONE) {
      details.open = true;
    }
    const summary = document.createElement("summary");
    summary.textContent = step.when?.type && step.when.type !== ConditionType.NONE ? `\u524D\u7F6E\u6761\u4EF6\uFF1A\u5DF2\u542F\u7528 (${step.when.type})` : "\u914D\u7F6E\u524D\u7F6E\u6761\u4EF6\uFF08\u53EF\u9009\uFF1A\u6309\u8868\u5355\u9009\u62E9\u51B3\u5B9A\u662F\u5426\u6267\u884C\u6B64\u6B65\uFF09";
    const condGrid = document.createElement("div");
    condGrid.className = "cond-grid";
    const cType = createSelect(condOpts, step.when?.type || ConditionType.NONE, (val) => {
      step.when = { ...step.when || {}, type: val };
      summary.textContent = val !== ConditionType.NONE ? `\u524D\u7F6E\u6761\u4EF6\uFF1A\u5DF2\u542F\u7528 (${val})` : "\u914D\u7F6E\u524D\u7F6E\u6761\u4EF6\uFF08\u53EF\u9009\uFF09";
    });
    const cSel = document.createElement("input");
    cSel.type = "text";
    cSel.className = "mono";
    cSel.placeholder = "\u6761\u4EF6\u68C0\u67E5\u7684 CSS \u9009\u62E9\u5668\uFF0C\u5982 #env-select";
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
    condGrid.append(cType, cSel, cVal);
    details.append(summary, condGrid);
    card.append(top, grid, extra, details);
    elStepsList.appendChild(card);
  });
}
function bindEditor(rule) {
  draftRule = structuredClone(rule);
  elEditorEmpty.hidden = true;
  elForm.hidden = false;
  elErrors.hidden = true;
  document.getElementById("editor-title").textContent = `\u7F16\u8F91\u89C4\u5219 \xB7 ${draftRule.name}`;
  document.getElementById("f-enabled").checked = draftRule.enabled;
  document.getElementById("f-name").value = draftRule.name;
  document.getElementById("f-group").value = draftRule.group;
  document.getElementById("f-trigger").value = draftRule.triggerMode;
  document.getElementById("f-cooldown").value = String(draftRule.cooldownMs);
  document.getElementById("f-notes").value = draftRule.notes;
  document.getElementById("f-match-type").value = draftRule.urlMatch.type;
  document.getElementById("f-match-pattern").value = draftRule.urlMatch.pattern;
  renderVariables();
  renderSteps();
  runUrlTester();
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
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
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
document.getElementById("f-match-type").addEventListener("change", runUrlTester);
document.getElementById("f-match-pattern").addEventListener("input", runUrlTester);
document.getElementById("btn-add-rule").addEventListener("click", async () => {
  const newRule = normalizeRule({
    id: makeId("rule"),
    name: "\u65B0\u5EFA\u81EA\u52A8\u5316\u89C4\u5219",
    group: elFilterGroup.value || "\u9ED8\u8BA4\u5206\u7EC4",
    urlMatch: { type: MatchType.WILDCARD, pattern: "http://192.168.*.*/*" },
    steps: [normalizeStep({ action: ActionType.INPUT, selector: "#username", value: "" })]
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
    useBtn.textContent = "\u4F7F\u7528\u6A21\u677F";
    useBtn.addEventListener("click", async () => {
      const created = cloneRuleForInstance(tpl, { name: tpl.name });
      rules.unshift(created);
      await persistRules();
      selectRule(created.id);
      elTemplateDialog.close();
      notify(`\u5DF2\u4ECE\u6A21\u677F\u521B\u5EFA\u300C${created.name}\u300D`);
    });
    item.append(info, useBtn);
    list.appendChild(item);
  }
  elTemplateDialog.showModal();
});
document.getElementById("btn-close-template").addEventListener("click", () => {
  elTemplateDialog.close();
});
document.getElementById("btn-add-var").addEventListener("click", () => {
  if (!draftRule) return;
  draftRule.variables.push({ key: "", value: "", secret: false });
  renderVariables();
});
document.getElementById("btn-add-step").addEventListener("click", () => {
  if (!draftRule) return;
  draftRule.steps.push(normalizeStep({ action: ActionType.CLICK, selectorMode: SelectorMode.TEXT, selector: "" }));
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
    urlMatch: {
      type: document.getElementById("f-match-type").value,
      pattern: document.getElementById("f-match-pattern").value
    },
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
  notify("\u5DF2\u590D\u5236\u89C4\u5219\uFF0C\u8BF7\u4FEE\u6539\u76EE\u6807\u7F51\u5740\u4E0E\u53D8\u91CF\u540E\u4FDD\u5B58");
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
  updateGroupSelects();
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
    const created = normalizeRule({
      id: makeId("rule"),
      name: `\u89C4\u5219 \xB7 ${new URL(newUrl).host}`,
      group: "\u5F53\u524D\u7AD9\u70B9",
      urlMatch: { type: MatchType.PREFIX, pattern: newUrl.split("?")[0] },
      steps: [normalizeStep({ action: ActionType.INPUT, selector: "", value: "" })]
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
