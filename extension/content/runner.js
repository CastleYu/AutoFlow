(() => {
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
  var RunStatus = class {
    static SUCCESS = "success";
    static PARTIAL = "partial";
    static SKIPPED = "skipped";
    static FAILED = "failed";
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

  // src/content/dom-actions.js
  var CLICKABLE_QUERY = [
    "button",
    "a",
    'input[type="submit"]',
    'input[type="button"]',
    '[role="button"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="radio"]',
    '[role="option"]',
    '[role="menuitem"]',
    ".ant-btn",
    ".el-button",
    ".arco-btn",
    ".t-button",
    ".n-button",
    ".ivu-btn",
    ".v-btn",
    ".MuiButton-root",
    ".p-button",
    ".semi-button",
    "label"
  ].join(", ");
  var BUTTON_ONLY_QUERY = [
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
  var FORM_CONTROL_QUERY = [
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
  var FORM_CONTAINER_QUERY = [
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
  var CUSTOM_SELECT_TRIGGER_QUERY = [
    ".el-select__wrapper",
    ".el-select",
    "mat-select",
    "nz-select",
    ".ant-select-selector",
    ".ant-select",
    ".arco-select-view",
    ".arco-select",
    ".t-select__wrap",
    ".t-select",
    ".n-base-selection",
    ".ivu-select-selection",
    ".v-select .v-field",
    ".MuiSelect-select",
    ".p-select",
    ".p-dropdown",
    ".semi-select",
    '[role="combobox"]',
    '[aria-haspopup="listbox"]'
  ].join(", ");
  var SPECIFIC_OPTION_QUERY = [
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
  var GENERIC_OPTION_QUERY = '[role="option"], [data-radix-collection-item], .dropdown-item';
  var HIDDEN_DROPDOWN_ANCESTORS = '.ant-select-dropdown-hidden, .el-select-dropdown[style*="display: none"], [aria-hidden="true"]';
  function normalizeCjkSpaces(str) {
    return String(str || "").replace(/\s+/g, " ").trim().replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "$1");
  }
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const view = el.ownerDocument?.defaultView || window;
    const style = view.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  }
  function collectRoots(root, out, maxRoots = 400) {
    if (!root || out.length >= maxRoots || out.includes(root)) return;
    out.push(root);
    const frames = root.querySelectorAll?.("iframe") || [];
    for (const frame of frames) {
      if (out.length >= maxRoots) break;
      try {
        if (frame.contentDocument) collectRoots(frame.contentDocument, out, maxRoots);
      } catch {
      }
    }
    const walkerRoot = root.body || root;
    if (walkerRoot && typeof walkerRoot.querySelectorAll === "function") {
      const all = walkerRoot.querySelectorAll("*");
      for (let i = 0; i < all.length && out.length < maxRoots; i++) {
        const el = all[i];
        if (!el.shadowRoot) continue;
        if (el.tagName.endsWith("-ICON")) continue;
        collectRoots(el.shadowRoot, out, maxRoots);
      }
    }
  }
  function getSearchRoots() {
    const out = [];
    collectRoots(document, out);
    return out;
  }
  function getLabelText(el) {
    const raw = (el.textContent || el.value || el.getAttribute?.("aria-label") || "").replace(/\s+/g, " ").trim();
    return normalizeCjkSpaces(raw);
  }
  function queryByPlaceholder(root, keyword, exactOnly = false) {
    const lower = keyword.toLowerCase();
    const candidates = Array.from(root.querySelectorAll("input[placeholder], textarea[placeholder]")).filter(isVisible);
    const exact = candidates.find((el) => (el.getAttribute("placeholder") || "").trim().toLowerCase() === lower);
    if (exact) return exact;
    if (exactOnly) return null;
    return candidates.find((el) => (el.getAttribute("placeholder") || "").toLowerCase().includes(lower)) || null;
  }
  function queryAfterLabel(root, keyword, exactOnly = false) {
    const lower = keyword.toLowerCase();
    const norm = (t) => t.replace(/[:：*]+$/, "").trim().toLowerCase();
    const labels = Array.from(root.querySelectorAll("label")).filter(
      (lb) => isVisible(lb) && !lb.closest('nav, aside, [role="navigation"]')
    );
    const matchLabel = (pred) => labels.find((lb) => pred(getLabelText(lb)));
    const matchedLabel = matchLabel((t) => norm(t) === lower) || (!exactOnly ? matchLabel((t) => t.toLowerCase().includes(lower)) : null);
    if (matchedLabel) {
      if (matchedLabel.control && isVisible(matchedLabel.control)) return matchedLabel.control;
      const forId = matchedLabel.getAttribute("for");
      if (forId && typeof root.getElementById === "function") {
        const byId = root.getElementById(forId);
        if (byId && isVisible(byId)) return byId;
      }
      const inner = matchedLabel.querySelector(FORM_CONTROL_QUERY);
      if (inner && isVisible(inner)) return inner;
    }
    const labelPriority = (el) => {
      const t = el.tagName.toLowerCase();
      if (t === "label" || t === "mat-label" || t === "nz-form-label" || t === "th" || t === "dt") return 0;
      return 1;
    };
    const titleCandidates = Array.from(
      root.querySelectorAll("label, mat-label, nz-form-label, th, td, dt, span, div, p, h1, h2, h3, h4, h5, h6")
    ).filter(
      (el) => isVisible(el) && !el.matches(FORM_CONTROL_QUERY) && !el.closest('nav, aside, a, button, [role="navigation"]')
    ).map((el) => ({ el, text: getLabelText(el), prio: labelPriority(el) })).filter(({ text }) => {
      if (text.length === 0 || text.length > 60) return false;
      return exactOnly ? norm(text) === lower : text.toLowerCase().includes(lower);
    }).sort((a, b) => a.prio - b.prio || a.text.length - b.text.length);
    for (const { el } of titleCandidates) {
      const container = el.closest(FORM_CONTAINER_QUERY) || el.parentElement;
      if (container) {
        const controls = Array.from(container.querySelectorAll(FORM_CONTROL_QUERY)).filter(isVisible);
        const after = controls.find(
          (ctrl) => (el.compareDocumentPosition(ctrl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        );
        if (after) return after;
        if (controls.length > 0) return controls[0];
      }
      const allControls = Array.from(root.querySelectorAll(FORM_CONTROL_QUERY)).filter(isVisible);
      const nextInDoc = allControls.find(
        (ctrl) => (el.compareDocumentPosition(ctrl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      );
      if (nextInDoc) return nextInDoc;
    }
    return null;
  }
  function queryByButtonText(root, keyword, exactOnly) {
    const target = normalizeCjkSpaces(keyword);
    const candidates = Array.from(root.querySelectorAll(CLICKABLE_QUERY)).filter(isVisible);
    const exact = candidates.find((el) => getLabelText(el) === target);
    if (exact) return exact;
    if (exactOnly) return null;
    return candidates.find((el) => getLabelText(el).includes(target)) || null;
  }
  function queryParentTextButton(root, raw, exactOnly = false) {
    if (raw.includes(">>")) {
      const [parentText, btnText] = raw.split(">>").map((s) => normalizeCjkSpaces(s));
      if (parentText) {
        const containers = Array.from(root.querySelectorAll("dialog, section, article, tr, li, div, form")).filter((el) => isVisible(el) && getLabelText(el).includes(parentText)).sort((a, b) => getLabelText(a).length - getLabelText(b).length);
        for (const box of containers) {
          const btns = Array.from(box.querySelectorAll(BUTTON_ONLY_QUERY)).filter(isVisible);
          if (btns.length === 0) continue;
          if (!btnText) return btns[0];
          const exact = btns.find((b) => getLabelText(b) === btnText);
          if (exact) return exact;
          if (exactOnly) continue;
          const partial = btns.find((b) => getLabelText(b).includes(btnText));
          if (partial) return partial;
        }
      }
      return null;
    }
    const target = normalizeCjkSpaces(raw);
    const allEls = Array.from(root.querySelectorAll("*")).filter((el) => {
      if (!isVisible(el)) return false;
      const t = getLabelText(el);
      return exactOnly ? t === target : t.includes(target);
    }).sort((a, b) => getLabelText(a).length - getLabelText(b).length);
    for (const el of allEls) {
      const parentBtn = el.closest(BUTTON_ONLY_QUERY);
      if (parentBtn && isVisible(parentBtn)) {
        return parentBtn;
      }
    }
    for (const el of allEls) {
      const childBtn = Array.from(el.querySelectorAll(BUTTON_ONLY_QUERY)).find(isVisible);
      if (childBtn) return childBtn;
    }
    return null;
  }
  function queryInRoot(root, raw, mode, exactOnly = false) {
    switch (mode) {
      case SelectorMode.PLACEHOLDER:
        return queryByPlaceholder(root, raw, exactOnly);
      case SelectorMode.LABEL_AFTER:
        return queryAfterLabel(root, raw, exactOnly);
      case SelectorMode.TEXT_EXACT:
        return queryByButtonText(root, raw, true);
      case SelectorMode.TEXT_CONTAINS:
      case SelectorMode.TEXT:
        return queryByButtonText(root, raw, exactOnly);
      case SelectorMode.PARENT_TEXT_BUTTON:
        return queryParentTextButton(root, raw, exactOnly);
      case SelectorMode.XPATH: {
        const ownerDoc = root.nodeType === 9 ? root : root.ownerDocument;
        if (!ownerDoc || typeof ownerDoc.evaluate !== "function") return null;
        try {
          const snap = ownerDoc.evaluate(raw, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          let fallback = null;
          for (let i = 0; i < snap.snapshotLength; i++) {
            const node = snap.snapshotItem(i);
            if (node && node.nodeType === 1) {
              if (isVisible(node)) return node;
              if (!fallback) fallback = node;
            }
          }
          return fallback;
        } catch {
          return null;
        }
      }
      case SelectorMode.CSS:
      default: {
        try {
          const all = Array.from(root.querySelectorAll(raw));
          if (all.length === 0) return null;
          return all.find(isVisible) || all[0];
        } catch {
          return null;
        }
      }
    }
  }
  function queryTarget(selector, mode = SelectorMode.CSS, exactOnly = false) {
    const raw = String(selector || "").trim();
    if (!raw) return null;
    for (const root of getSearchRoots()) {
      const found = queryInRoot(root, raw, mode, exactOnly);
      if (found) return found;
    }
    return null;
  }
  function waitForTarget(selector, mode, timeoutMs = 5e3, exactOnly = false) {
    const immediate = queryTarget(selector, mode, exactOnly);
    if (immediate) return Promise.resolve(immediate);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (el) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(el);
      };
      const observer = new MutationObserver(() => {
        const found = queryTarget(selector, mode, exactOnly);
        if (found) finish(found);
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["open", "hidden", "class", "style"]
      });
      const timer = setTimeout(() => finish(queryTarget(selector, mode, exactOnly)), timeoutMs);
    });
  }
  function resolveValue(raw, variables = []) {
    const ctx = { url: location.href };
    const first = interpolate(raw, variables, ctx);
    return interpolate(first, variables, ctx);
  }
  function evaluateCondition(when, variables = []) {
    if (!when || !when.type || when.type === ConditionType.NONE) return true;
    const sel = (when.selector || "").trim();
    const mode = sel.startsWith("/") || sel.startsWith("(") ? SelectorMode.XPATH : SelectorMode.CSS;
    const target = sel ? queryTarget(sel, mode) : null;
    const expected = resolveValue(when.value || "", variables);
    const isTargetChecked = (el) => {
      if (!el) return false;
      if ("checked" in el) return Boolean(el.checked);
      if (el.getAttribute("aria-checked") === "true") return true;
      const inner = el.querySelector?.('input[type="checkbox"], input[type="radio"]');
      return Boolean(inner?.checked);
    };
    switch (when.type) {
      case ConditionType.EXISTS:
        return Boolean(target && isVisible(target));
      case ConditionType.NOT_EXISTS:
        return !target || !isVisible(target);
      case ConditionType.CHECKED:
        return isTargetChecked(target);
      case ConditionType.UNCHECKED:
        return Boolean(target) && !isTargetChecked(target);
      case ConditionType.VALUE_EQUALS:
        return Boolean(target && String(target.value ?? getLabelText(target)) === expected);
      case ConditionType.VALUE_CONTAINS:
        return Boolean(target && String(target.value ?? getLabelText(target)).includes(expected));
      case ConditionType.TEXT_CONTAINS:
        return Boolean(target && getLabelText(target).includes(expected));
      default:
        return true;
    }
  }
  function setNativeValue(el, value) {
    const win = el.ownerDocument?.defaultView || window;
    const proto = el instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : el instanceof win.HTMLSelectElement ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
  }
  function fillElement(el, value) {
    el.focus?.();
    if (el.isContentEditable) {
      el.textContent = value;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: value }));
      el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      el.blur?.();
      return;
    }
    setNativeValue(el, value);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: value }));
    el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    el.blur?.();
  }
  async function selectOption(el, targetValue) {
    const win = el.ownerDocument?.defaultView || window;
    const target = normalizeCjkSpaces(targetValue);
    if (el instanceof win.HTMLSelectElement) {
      const opts = Array.from(el.options);
      const matched = opts.find((o) => o.value === targetValue) || opts.find((o) => normalizeCjkSpaces(o.textContent) === target) || opts.find((o) => normalizeCjkSpaces(o.textContent).includes(target));
      if (!matched) {
        throw new Error(`\u672A\u627E\u5230\u5339\u914D\u9009\u9879\uFF1A${targetValue}`);
      }
      setNativeValue(el, matched.value);
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      return;
    }
    const isMousedownToggle = Boolean(el.closest(".ant-select")) && !el.closest("nz-select") || Boolean(el.closest(".MuiSelect-select"));
    const trigger = el.closest(CUSTOM_SELECT_TRIGGER_QUERY) || el;
    trigger.scrollIntoView?.({ block: "center", behavior: "instant" });
    if (isMousedownToggle) {
      trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, composed: true, button: 0 }));
    } else {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true, button: 0 }));
      trigger.click();
    }
    const findVisibleOption = () => {
      const roots = getSearchRoots();
      for (const q of [SPECIFIC_OPTION_QUERY, GENERIC_OPTION_QUERY]) {
        for (const root of roots) {
          const items = Array.from(root.querySelectorAll(q)).filter(
            (o) => isVisible(o) && !o.closest(HIDDEN_DROPDOWN_ANCESTORS)
          );
          const found = items.find((o) => getLabelText(o) === target) || items.find((o) => getLabelText(o).includes(target));
          if (found) return found;
        }
      }
      return null;
    };
    let opt = null;
    const deadline = Date.now() + 2200;
    while (Date.now() < deadline) {
      opt = findVisibleOption();
      if (opt) break;
      await sleep(80);
    }
    if (!opt) {
      throw new Error(`\u672A\u627E\u5230\u81EA\u5B9A\u4E49\u4E0B\u62C9\u9009\u9879\uFF1A${targetValue}`);
    }
    opt.click();
  }
  function setChecked(el, desired) {
    const win = el.ownerDocument?.defaultView || window;
    if (el instanceof win.HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (el.checked !== desired) {
        el.click();
        if (el.checked !== desired) {
          el.checked = desired;
          el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
          el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
        }
      }
      return;
    }
    const ariaChecked = el.getAttribute?.("aria-checked");
    if (ariaChecked === "true" || ariaChecked === "false") {
      if (ariaChecked === "true" !== desired) el.click();
      return;
    }
    const inner = el.querySelector?.('input[type="checkbox"], input[type="radio"]');
    if (inner) {
      if (inner.checked !== desired) el.click();
      return;
    }
    el.click();
  }
  function sendKeypress(el, keyName) {
    const target = el || document.activeElement || document.body;
    const key = keyName || "Enter";
    target.focus?.();
    for (const type of ["keydown", "keypress", "keyup"]) {
      target.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, composed: true, cancelable: true }));
    }
    if (key === "Enter" && target.form && typeof target.form.requestSubmit === "function") {
      target.form.requestSubmit();
    }
  }
  function scrollTarget(el, val) {
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const v = String(val || "").trim().toLowerCase();
    if (v === "top") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (v === "bottom" || !v) {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
    } else {
      const px = Number(v);
      window.scrollBy({ top: Number.isFinite(px) ? px : 500, behavior: "smooth" });
    }
  }
  function sanitizeScreenshotName(rawName) {
    const base = String(rawName || "").trim().replace(/[\\/:*?"<>|]/g, "_");
    const name = base || `autoflow-${(/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
    return name.toLowerCase().endsWith(".png") ? name : `${name}.png`;
  }
  function triggerImageDownload(dataUrl, filename) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = sanitizeScreenshotName(filename);
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 200);
  }
  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("\u622A\u56FE\u56FE\u50CF\u89E3\u7801\u5931\u8D25"));
      img.src = dataUrl;
    });
  }
  async function captureVisibleTabPng() {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      throw new Error("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u6269\u5C55\u539F\u751F\u622A\u56FE\uFF08\u9700\u5728 Chrome \u6269\u5C55\u4E0A\u4E0B\u6587\u4E2D\u8FD0\u884C\uFF09");
    }
    const resp = await chrome.runtime.sendMessage({ type: MessageType.CAPTURE_VISIBLE_TAB });
    if (!resp?.ok || !resp.dataUrl) {
      throw new Error(resp?.error || "\u9875\u9762\u622A\u56FE\u5931\u8D25");
    }
    return resp.dataUrl;
  }
  async function captureElementPng(el) {
    el.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
    await sleep(140);
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      throw new Error("\u76EE\u6807\u5143\u7D20\u5C3A\u5BF8\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u622A\u56FE");
    }
    const rawUrl = await captureVisibleTabPng();
    const img = await loadImage(rawUrl);
    const dpr = img.naturalWidth / Math.max(1, window.innerWidth);
    const sx = Math.max(0, Math.round(rect.left * dpr));
    const sy = Math.max(0, Math.round(rect.top * dpr));
    const sw = Math.min(img.naturalWidth - sx, Math.max(1, Math.round(rect.width * dpr)));
    const sh = Math.min(img.naturalHeight - sy, Math.max(1, Math.round(rect.height * dpr)));
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return canvas.toDataURL("image/png");
  }
  async function captureFullScrollPng(containerEl) {
    const MAX_CANVAS_HEIGHT = 16e3;
    if (containerEl && containerEl.scrollHeight > containerEl.clientHeight + 4) {
      containerEl.scrollIntoView({ behavior: "instant", block: "nearest" });
      await sleep(120);
      const origTop = containerEl.scrollTop;
      const totalH2 = Math.min(containerEl.scrollHeight, MAX_CANVAS_HEIGHT);
      const viewH2 = Math.max(1, containerEl.clientHeight);
      const rect = containerEl.getBoundingClientRect();
      let canvas2 = null;
      let ctx2 = null;
      let dpr2 = window.devicePixelRatio || 1;
      try {
        let y = 0;
        let first = true;
        while (y < totalH2) {
          containerEl.scrollTop = y;
          await sleep(first ? 160 : 540);
          first = false;
          const actualY = containerEl.scrollTop;
          const rawUrl = await captureVisibleTabPng();
          const img = await loadImage(rawUrl);
          if (!canvas2) {
            dpr2 = img.naturalWidth / Math.max(1, window.innerWidth);
            canvas2 = document.createElement("canvas");
            canvas2.width = Math.max(1, Math.round(rect.width * dpr2));
            canvas2.height = Math.max(1, Math.round(totalH2 * dpr2));
            ctx2 = canvas2.getContext("2d");
          }
          const sx = Math.max(0, Math.round(rect.left * dpr2));
          const sy = Math.max(0, Math.round(rect.top * dpr2));
          const sw = Math.min(img.naturalWidth - sx, canvas2.width);
          const drawH = Math.min(viewH2, totalH2 - actualY);
          const sh = Math.min(img.naturalHeight - sy, Math.max(1, Math.round(drawH * dpr2)));
          ctx2.drawImage(img, sx, sy, sw, sh, 0, Math.round(actualY * dpr2), sw, sh);
          if (actualY + viewH2 >= totalH2 - 2) break;
          const nextY = actualY + viewH2;
          if (nextY <= y) break;
          y = nextY;
        }
        return canvas2 ? canvas2.toDataURL("image/png") : await captureVisibleTabPng();
      } finally {
        containerEl.scrollTop = origTop;
      }
    }
    const origX = window.scrollX;
    const origY = window.scrollY;
    const docEl = document.documentElement;
    const totalH = Math.min(
      Math.max(docEl.scrollHeight, document.body?.scrollHeight || 0, window.innerHeight),
      MAX_CANVAS_HEIGHT
    );
    const viewH = Math.max(1, window.innerHeight);
    if (totalH <= viewH + 2) {
      return captureVisibleTabPng();
    }
    let canvas = null;
    let ctx = null;
    let dpr = window.devicePixelRatio || 1;
    try {
      let y = 0;
      let first = true;
      while (y < totalH) {
        window.scrollTo({ top: y, left: origX, behavior: "instant" });
        await sleep(first ? 160 : 540);
        first = false;
        const actualY = Math.round(window.scrollY);
        const rawUrl = await captureVisibleTabPng();
        const img = await loadImage(rawUrl);
        if (!canvas) {
          dpr = img.naturalWidth / Math.max(1, window.innerWidth);
          canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = Math.max(img.naturalHeight, Math.round(totalH * dpr));
          ctx = canvas.getContext("2d");
        }
        const destY = Math.min(canvas.height - img.naturalHeight, Math.round(actualY * dpr));
        ctx.drawImage(img, 0, Math.max(0, destY));
        if (actualY + viewH >= totalH - 2) break;
        const nextY = actualY + viewH;
        if (nextY <= y) break;
        y = nextY;
      }
      return canvas ? canvas.toDataURL("image/png") : await captureVisibleTabPng();
    } finally {
      window.scrollTo({ top: origY, left: origX, behavior: "instant" });
    }
  }
  async function performScreenshot(el, mode, filename) {
    let dataUrl;
    if (mode === ScreenshotMode.ELEMENT) {
      if (!el) throw new Error("\u5143\u7D20\u622A\u56FE\u9700\u8981\u6307\u5B9A\u76EE\u6807\u5143\u7D20");
      dataUrl = await captureElementPng(el);
    } else if (mode === ScreenshotMode.FULL_PAGE) {
      dataUrl = await captureFullScrollPng(el || null);
    } else {
      dataUrl = await captureVisibleTabPng();
    }
    triggerImageDownload(dataUrl, filename);
  }
  async function runStepOnce(step, variables) {
    const exactOnly = Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);
    if (step.action === ActionType.WAIT) {
      if (step.selector?.trim()) {
        const found = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs, exactOnly);
        if (!found) throw new Error(`\u7B49\u5F85\u5143\u7D20\u8D85\u65F6\uFF1A${step.selector}`);
      }
      if (step.delayMs > 0) await sleep(step.delayMs);
      return;
    }
    const val = resolveValue(step.value, variables);
    if (step.action === ActionType.SCREENSHOT) {
      const shotMode = step.screenshotMode || ScreenshotMode.VIEWPORT;
      let targetEl = null;
      if (step.selector?.trim()) {
        targetEl = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs, exactOnly);
        if (!targetEl && shotMode === ScreenshotMode.ELEMENT) {
          throw new Error(`\u672A\u627E\u5230\u622A\u56FE\u76EE\u6807\u5143\u7D20\uFF1A${step.selector}`);
        }
      } else if (shotMode === ScreenshotMode.ELEMENT) {
        throw new Error("\u5143\u7D20\u622A\u56FE\u7F3A\u5C11\u76EE\u6807\u9009\u62E9\u5668");
      }
      await performScreenshot(targetEl, shotMode, val);
      if (step.delayMs > 0) await sleep(step.delayMs);
      return;
    }
    if (step.action === ActionType.SCROLL && !step.selector?.trim()) {
      scrollTarget(null, val);
      if (step.delayMs > 0) await sleep(step.delayMs);
      return;
    }
    if (step.action === ActionType.KEYPRESS && !step.selector?.trim()) {
      sendKeypress(null, val);
      if (step.delayMs > 0) await sleep(step.delayMs);
      return;
    }
    const el = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs, exactOnly);
    if (!el) {
      throw new Error(`\u672A\u627E\u5230\u76EE\u6807\u5143\u7D20\uFF1A${step.selector}`);
    }
    switch (step.action) {
      case ActionType.INPUT:
        fillElement(el, val);
        break;
      case ActionType.CHECK:
        setChecked(el, Boolean(step.checked));
        break;
      case ActionType.SELECT:
        await selectOption(el, val);
        break;
      case ActionType.CLICK:
        el.scrollIntoView?.({ block: "center", behavior: "instant" });
        el.click();
        break;
      case ActionType.KEYPRESS:
        sendKeypress(el, val);
        break;
      case ActionType.SCROLL:
        scrollTarget(el, val);
        break;
      default:
        throw new Error(`\u4E0D\u652F\u6301\u7684\u64CD\u4F5C\u7C7B\u578B\uFF1A${step.action}`);
    }
    if (step.delayMs > 0) {
      await sleep(step.delayMs);
    }
  }
  async function executeStep(step, variables = []) {
    if (!evaluateCondition(step.when, variables)) {
      return { status: "skipped", reason: "\u6761\u4EF6\u672A\u6EE1\u8DB3" };
    }
    const repeat = Math.max(1, Number(step.repeatCount) || 1);
    const maxRetries = Math.max(0, Number(step.retryCount) || 0);
    const retryInterval = Math.max(100, Number(step.retryIntervalMs) || 800);
    const policy = step.onError || (step.optional ? ErrorPolicy.SKIP : ErrorPolicy.STOP);
    for (let rep = 0; rep < repeat; rep++) {
      let lastErr = null;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          await runStepOnce(step, variables);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt < maxRetries) {
            await sleep(retryInterval);
          }
        }
      }
      if (lastErr) {
        if (policy === ErrorPolicy.SKIP) {
          return { status: "skipped", reason: `${lastErr.message}\uFF08\u5DF2\u8DF3\u8FC7\uFF09` };
        }
        if (policy === ErrorPolicy.RELOAD) {
          return { status: "reload", reason: lastErr.message };
        }
        throw lastErr;
      }
    }
    return { status: "ok" };
  }

  // src/content/picker.js
  function escapeCss(val) {
    return CSS.escape ? CSS.escape(val) : String(val).replace(/([^\w-])/g, "\\$1");
  }
  function isUnique(selector) {
    try {
      return document.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }
  function buildXPath(el) {
    if (!el || !(el instanceof Element)) return "";
    if (el.id && !/\d{5,}/.test(el.id)) {
      return `//*[@id="${el.id.replace(/"/g, '\\"')}"]`;
    }
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === Node.ELEMENT_NODE && cur.tagName.toLowerCase() !== "html") {
      const tag = cur.tagName.toLowerCase();
      if (cur.id && !/\d{5,}/.test(cur.id)) {
        parts.unshift(`//*[@id="${cur.id.replace(/"/g, '\\"')}"]`);
        return parts.join("/");
      }
      let idx = 1;
      let sib = cur.previousElementSibling;
      while (sib) {
        if (sib.tagName === cur.tagName) idx++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(`${tag}[${idx}]`);
      cur = cur.parentElement;
    }
    return "/" + parts.join("/");
  }
  function buildSelector(el) {
    if (!el || !(el instanceof Element)) return "";
    if (el.id && !/\d{5,}/.test(el.id)) {
      const idSel = `#${escapeCss(el.id)}`;
      if (isUnique(idSel)) return idSel;
    }
    const tag = el.tagName.toLowerCase();
    for (const attr of ["data-testid", "name", "aria-label", "placeholder"]) {
      const val = el.getAttribute(attr);
      if (val) {
        const sel = `${tag}[${attr}="${val.replace(/"/g, '\\"')}"]`;
        if (isUnique(sel)) return sel;
      }
    }
    if (tag === "input" && el.type) {
      const sel = `input[type="${el.type}"]`;
      if (isUnique(sel)) return sel;
    }
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === Node.ELEMENT_NODE && parts.length < 4) {
      let part = cur.tagName.toLowerCase();
      if (cur.id && !/\d{5,}/.test(cur.id)) {
        parts.unshift(`#${escapeCss(cur.id)}`);
        break;
      }
      const parent = cur.parentElement;
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        if (sameTag.length > 1) {
          part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(part);
      const candidate = parts.join(" > ");
      if (isUnique(candidate)) return candidate;
      cur = parent;
    }
    return parts.join(" > ");
  }
  var activeCleanup = null;
  function startElementPicker(onPicked) {
    if (activeCleanup) activeCleanup();
    const host = document.createElement("div");
    host.id = "autoflow-picker-host";
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
    .box {
      position: fixed;
      pointer-events: none;
      border: 2px solid #2563EB;
      background: rgba(37, 99, 235, 0.14);
      border-radius: 4px;
      z-index: 2147483646;
      transition: all 40ms ease-out;
    }
    .banner {
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      background: #0F172A;
      color: #F8FAFC;
      padding: 8px 14px;
      border-radius: 999px;
      font: 13px/1.4 system-ui, -apple-system, sans-serif;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
      z-index: 2147483647;
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: 90vw;
    }
    .code {
      color: #93C5FD;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 48vw;
    }
    .hint { color: #94A3B8; font-size: 12px; }
  `;
    const box = document.createElement("div");
    box.className = "box";
    const banner = document.createElement("div");
    banner.className = "banner";
    const label = document.createElement("span");
    label.textContent = "AutoFlow \u62FE\u53D6\u4E2D";
    const code = document.createElement("span");
    code.className = "code";
    code.textContent = "\u79FB\u52A8\u9F20\u6807\u5230\u76EE\u6807\u5143\u7D20\u5E76\u70B9\u51FB";
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = "ESC \u53D6\u6D88";
    banner.append(label, code, hint);
    shadow.append(style, box, banner);
    document.documentElement.appendChild(host);
    let currentEl = null;
    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === host || host.contains(el)) return;
      currentEl = el;
      const rect = el.getBoundingClientRect();
      box.style.left = `${rect.left}px`;
      box.style.top = `${rect.top}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
      code.textContent = buildSelector(el);
    };
    const cleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      host.remove();
      activeCleanup = null;
    };
    const onClick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const el = currentEl || document.elementFromPoint(e.clientX, e.clientY);
      cleanup();
      if (!el) return;
      const selector = buildSelector(el);
      const xpath = buildXPath(el);
      const text = (el.textContent || el.value || "").trim().slice(0, 40);
      const tag = el.tagName.toLowerCase();
      try {
        await navigator.clipboard.writeText(selector);
      } catch {
      }
      const payload = { selector, xpath, text, tag };
      chrome.runtime.sendMessage({ type: MessageType.ELEMENT_PICKED, payload }).catch(() => {
      });
      onPicked?.(payload);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cleanup();
      }
    };
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    activeCleanup = cleanup;
  }

  // src/content/recorder.js
  var stopRecorderFn = null;
  function isRecordingActive() {
    return Boolean(stopRecorderFn);
  }
  function stopActionRecorder() {
    if (stopRecorderFn) stopRecorderFn();
  }
  function startActionRecorder(onSaved) {
    if (stopRecorderFn) stopRecorderFn();
    const recordedSteps = [];
    const variables = [];
    let secretCounter = 0;
    const host = document.createElement("div");
    host.id = "autoflow-recorder-host";
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
    .bar {
      position: fixed;
      top: 14px;
      right: 18px;
      z-index: 2147483647;
      background: #0F172A;
      color: #F8FAFC;
      border-radius: 999px;
      padding: 8px 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      font: 13px/1.4 system-ui, -apple-system, sans-serif;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.35);
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #EF4444;
    }
    .count { color: #93C5FD; font-weight: 600; }
    .btn {
      border: 0;
      border-radius: 999px;
      padding: 5px 11px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .save { background: #2563EB; color: #FFFFFF; }
    .cancel { background: rgba(255,255,255,0.14); color: #F8FAFC; }
  `;
    const bar = document.createElement("div");
    bar.className = "bar";
    const dot = document.createElement("span");
    dot.className = "dot";
    const text = document.createElement("span");
    text.textContent = "AutoFlow \u5F55\u5236\u4E2D";
    const countEl = document.createElement("span");
    countEl.className = "count";
    countEl.textContent = "0 \u6B65";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn save";
    saveBtn.textContent = "\u505C\u6B62\u5E76\u4FDD\u5B58";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn cancel";
    cancelBtn.textContent = "\u53D6\u6D88";
    bar.append(dot, text, countEl, saveBtn, cancelBtn);
    shadow.append(style, bar);
    document.documentElement.appendChild(host);
    const updateCount = () => {
      countEl.textContent = `${recordedSteps.length} \u6B65`;
    };
    const pushOrUpdateStep = (step) => {
      const last = recordedSteps[recordedSteps.length - 1];
      if (last && last.action === step.action && last.selector === step.selector && step.action === ActionType.INPUT) {
        recordedSteps[recordedSteps.length - 1] = step;
      } else {
        recordedSteps.push(step);
      }
      updateCount();
    };
    const isOwnUi = (target) => target === host || host.contains(target);
    const onChange = (e) => {
      const el = e.target;
      if (!el || !(el instanceof Element) || isOwnUi(el)) return;
      const selector = buildSelector(el);
      if (!selector) return;
      if (el instanceof HTMLSelectElement) {
        pushOrUpdateStep(
          normalizeStep({
            action: ActionType.SELECT,
            selectorMode: SelectorMode.CSS,
            selector,
            value: el.value
          })
        );
        return;
      }
      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
        pushOrUpdateStep(
          normalizeStep({
            action: ActionType.CHECK,
            selectorMode: SelectorMode.CSS,
            selector,
            checked: el.checked
          })
        );
        return;
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        let val = el.value;
        if (el instanceof HTMLInputElement && el.type === "password") {
          secretCounter++;
          const key = secretCounter === 1 ? "password" : `password_${secretCounter}`;
          variables.push({ key, value: val, secret: true });
          val = `{{${key}}}`;
        }
        pushOrUpdateStep(
          normalizeStep({
            action: ActionType.INPUT,
            selectorMode: SelectorMode.CSS,
            selector,
            value: val
          })
        );
      }
    };
    const onClick = (e) => {
      const el = e.target instanceof Element ? e.target.closest('button, a, input[type="submit"], input[type="button"], [role="button"]') : null;
      if (!el || isOwnUi(el)) return;
      const label = (el.textContent || el.value || "").trim();
      const useText = label.length > 0 && label.length <= 16;
      pushOrUpdateStep(
        normalizeStep({
          action: ActionType.CLICK,
          selectorMode: useText ? SelectorMode.TEXT : SelectorMode.CSS,
          selector: useText ? label : buildSelector(el)
        })
      );
    };
    const cleanup = () => {
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("click", onClick, true);
      host.remove();
      stopRecorderFn = null;
    };
    saveBtn.addEventListener("click", async () => {
      cleanup();
      if (recordedSteps.length === 0) {
        onSaved?.(null);
        return;
      }
      const cleanUrl = location.href.split("?")[0];
      const rule = normalizeRule({
        id: makeId("rule"),
        name: `\u5F55\u5236\u89C4\u5219 \xB7 ${location.host}`,
        group: "\u5F55\u5236\u751F\u6210",
        notes: `\u5F55\u5236\u4E8E ${(/* @__PURE__ */ new Date()).toLocaleString("zh-CN", { hour12: false })}`,
        enabled: true,
        triggerMode: TriggerMode.AUTO,
        urlMatch: {
          type: MatchType.PREFIX,
          pattern: cleanUrl
        },
        variables,
        steps: recordedSteps
      });
      await chrome.runtime.sendMessage({
        type: MessageType.SAVE_RECORDED_RULE,
        payload: rule
      });
      onSaved?.(rule);
    });
    cancelBtn.addEventListener("click", () => {
      cleanup();
    });
    document.addEventListener("change", onChange, true);
    document.addEventListener("click", onClick, true);
    stopRecorderFn = cleanup;
  }

  // src/content/toast.js
  var toastHost = null;
  var dismissTimer = null;
  function showToast({ title, detail, tone = "info", onPause = null }) {
    if (toastHost) {
      toastHost.remove();
      clearTimeout(dismissTimer);
    }
    toastHost = document.createElement("div");
    toastHost.id = "autoflow-toast-host";
    const shadow = toastHost.attachShadow({ mode: "open" });
    const accent = tone === "success" ? "#16A34A" : tone === "error" ? "#DC2626" : "#2563EB";
    const style = document.createElement("style");
    style.textContent = `
    .wrap {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 2147483647;
      background: #0F172A;
      color: #F8FAFC;
      border-left: 4px solid ${accent};
      border-radius: 10px;
      padding: 10px 14px;
      min-width: 240px;
      max-width: 360px;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.28);
      font: 13px/1.45 system-ui, -apple-system, sans-serif;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .title { font-weight: 600; color: #FFFFFF; }
    .detail { font-size: 12px; color: #CBD5E1; margin-top: 2px; word-break: break-word; }
    .btn {
      background: rgba(255,255,255,0.12);
      color: #F8FAFC;
      border: 0;
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover { background: rgba(255,255,255,0.22); }
  `;
    const wrap = document.createElement("div");
    wrap.className = "wrap";
    const body = document.createElement("div");
    const t = document.createElement("div");
    t.className = "title";
    t.textContent = title;
    body.appendChild(t);
    if (detail) {
      const d = document.createElement("div");
      d.className = "detail";
      d.textContent = detail;
      body.appendChild(d);
    }
    wrap.appendChild(body);
    if (onPause) {
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.textContent = "\u6682\u505C\u672C\u9875";
      btn.addEventListener("click", () => {
        onPause();
        toastHost?.remove();
      });
      wrap.appendChild(btn);
    }
    shadow.append(style, wrap);
    document.documentElement.appendChild(toastHost);
    dismissTimer = setTimeout(() => {
      toastHost?.remove();
      toastHost = null;
    }, 4200);
  }

  // src/content/runner.js
  var lastRunByRule = /* @__PURE__ */ new Map();
  var pagePaused = false;
  var lastHref = location.href;
  var isRunning = false;
  async function recordLog(entry) {
    try {
      await chrome.runtime.sendMessage({
        type: MessageType.RECORD_LOG,
        payload: entry
      });
    } catch {
    }
  }
  function tryGuardedReload(ruleId) {
    const key = `af_reloads_${ruleId}`;
    const count = Number(sessionStorage.getItem(key) || "0");
    if (count >= Limits.MAX_AUTO_RELOADS) {
      return false;
    }
    sessionStorage.setItem(key, String(count + 1));
    setTimeout(() => location.reload(), 600);
    return true;
  }
  async function runSingleRule(rule, { manual = false, showNotice = true } = {}) {
    const now = Date.now();
    const prev = lastRunByRule.get(rule.id) || 0;
    if (!manual && rule.cooldownMs > 0 && now - prev < rule.cooldownMs) {
      return { status: RunStatus.SKIPPED, reason: "\u51B7\u5374\u4FDD\u62A4\u4E2D" };
    }
    lastRunByRule.set(rule.id, now);
    let okCount = 0;
    let skipCount = 0;
    const errors = [];
    let reloaded = false;
    for (let i = 0; i < rule.steps.length; i++) {
      const step = rule.steps[i];
      try {
        const res = await executeStep(step, rule.variables);
        if (res.status === "skipped") {
          skipCount++;
        } else if (res.status === "reload") {
          reloaded = tryGuardedReload(rule.id);
          errors.push(`\u6B65\u9AA4 ${i + 1}: ${res.reason}${reloaded ? "\uFF08\u5373\u5C06\u5237\u65B0\u91CD\u8BD5\uFF09" : "\uFF08\u5DF2\u8FBE\u6700\u5927\u5237\u65B0\u6B21\u6570\uFF09"}`);
          break;
        } else {
          okCount++;
        }
      } catch (err) {
        errors.push(`\u6B65\u9AA4 ${i + 1}: ${err?.message || String(err)}`);
        break;
      }
    }
    if (errors.length === 0) {
      try {
        sessionStorage.removeItem(`af_reloads_${rule.id}`);
      } catch {
      }
    }
    const status = errors.length > 0 ? okCount > 0 ? RunStatus.PARTIAL : RunStatus.FAILED : okCount === 0 && skipCount > 0 ? RunStatus.SKIPPED : RunStatus.SUCCESS;
    const summary = errors.length > 0 ? errors[0] : `\u5B8C\u6210 ${okCount} \u6B65${skipCount > 0 ? `\uFF0C\u8DF3\u8FC7 ${skipCount} \u6B65` : ""}`;
    await recordLog({
      id: `log_${now.toString(36)}`,
      time: (/* @__PURE__ */ new Date()).toISOString(),
      url: location.href,
      ruleId: rule.id,
      ruleName: rule.name,
      trigger: manual ? TriggerMode.MANUAL : TriggerMode.AUTO,
      status,
      summary
    });
    if (showNotice && window === window.top) {
      const tone = status === RunStatus.FAILED ? "error" : status === RunStatus.SUCCESS ? "success" : "info";
      showToast({
        title: `AutoFlow \xB7 ${rule.name}`,
        detail: summary,
        tone,
        onPause: () => {
          pagePaused = true;
        }
      });
    }
    return { status, summary };
  }
  async function runAutoRules() {
    if (pagePaused || isRunning || isRecordingActive()) return;
    const settings = await Store.getSettings();
    if (!settings.globalEnabled) return;
    const rules = await Store.getRules();
    const matched = findMatchingRules(location.href, rules, { onlyEnabled: true }).filter(
      (r) => r.triggerMode === TriggerMode.AUTO
    );
    if (matched.length === 0) return;
    isRunning = true;
    try {
      for (const rule of matched) {
        if (pagePaused) break;
        await runSingleRule(rule, { manual: false, showNotice: settings.showToast });
      }
    } finally {
      isRunning = false;
    }
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      try {
        switch (message?.type) {
          case MessageType.RUN_RULE: {
            const rules = await Store.getRules();
            const target = rules.find((r) => r.id === message.ruleId);
            if (!target) {
              sendResponse({ ok: false, error: "\u672A\u627E\u5230\u89C4\u5219" });
              return;
            }
            const settings = await Store.getSettings();
            const res = await runSingleRule(target, { manual: true, showNotice: settings.showToast });
            sendResponse({ ok: true, result: res });
            break;
          }
          case MessageType.RUN_MATCHED: {
            const rules = await Store.getRules();
            const settings = await Store.getSettings();
            const matched = findMatchingRules(location.href, rules, { onlyEnabled: true });
            const results = [];
            for (const rule of matched) {
              results.push(await runSingleRule(rule, { manual: true, showNotice: settings.showToast }));
            }
            sendResponse({ ok: true, count: results.length, results });
            break;
          }
          case MessageType.START_PICKER: {
            if (window !== window.top) return;
            startElementPicker((picked) => {
              showToast({
                title: "\u5DF2\u62FE\u53D6\u5143\u7D20\u9009\u62E9\u5668",
                detail: `${picked.selector}\uFF08\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F\uFF09`,
                tone: "success"
              });
            });
            sendResponse({ ok: true });
            break;
          }
          case MessageType.START_RECORDER: {
            if (window !== window.top) return;
            startActionRecorder((savedRule) => {
              showToast({
                title: savedRule ? "\u5F55\u5236\u5DF2\u4FDD\u5B58\u4E3A\u65B0\u89C4\u5219" : "\u5F55\u5236\u5DF2\u53D6\u6D88",
                detail: savedRule ? `${savedRule.name}\uFF08\u5171 ${savedRule.steps.length} \u6B65\uFF09` : "\u672A\u8BB0\u5F55\u4EFB\u4F55\u64CD\u4F5C\u6B65\u9AA4",
                tone: savedRule ? "success" : "info"
              });
            });
            sendResponse({ ok: true });
            break;
          }
          case MessageType.STOP_RECORDER: {
            stopActionRecorder();
            sendResponse({ ok: true });
            break;
          }
          case MessageType.PAUSE_PAGE: {
            pagePaused = Boolean(message.paused ?? true);
            sendResponse({ ok: true, paused: pagePaused });
            break;
          }
          default:
            sendResponse({ ok: false, error: "Unsupported action" });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  });
  var urlTimer = null;
  function handlePossibleUrlChange() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    chrome.runtime.sendMessage({ type: MessageType.UPDATE_BADGE }).catch(() => {
    });
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      runAutoRules();
    }, 350);
  }
  window.addEventListener("popstate", handlePossibleUrlChange);
  window.addEventListener("hashchange", handlePossibleUrlChange);
  var spaObserver = new MutationObserver(() => {
    if (location.href !== lastHref) {
      handlePossibleUrlChange();
    }
  });
  spaObserver.observe(document.documentElement, { childList: true, subtree: true });
  runAutoRules();
})();
