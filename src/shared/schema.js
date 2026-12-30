import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  ExportMode,
  ImportMode,
  Limits,
  MatchType,
  ScreenshotMode,
  SelectorMode,
  TriggerMode
} from './constants.js';

export function makeId(prefix = 'r') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizeUrlMatch(m = {}) {
  return {
    id: m.id || makeId('u'),
    type: Object.values(MatchType).includes(m.type) ? m.type : MatchType.WILDCARD,
    pattern: String(m.pattern ?? ''),
    note: String(m.note ?? '')
  };
}

export function normalizeStep(step = {}) {
  const onError = Object.values(ErrorPolicy).includes(step.onError)
    ? step.onError
    : step.optional
      ? ErrorPolicy.SKIP
      : ErrorPolicy.STOP;

  let selectorMode = Object.values(SelectorMode).includes(step.selectorMode)
    ? step.selectorMode
    : SelectorMode.CSS;
  if (selectorMode === SelectorMode.TEXT) {
    selectorMode = SelectorMode.TEXT_CONTAINS;
  }

  return {
    id: step.id || makeId('s'),
    action: Object.values(ActionType).includes(step.action) ? step.action : ActionType.INPUT,
    selectorMode,
    exactMatch: Boolean(step.exactMatch ?? (selectorMode === SelectorMode.TEXT_EXACT)),
    selector: String(step.selector ?? ''),
    value: String(step.value ?? ''),
    checked: Boolean(step.checked ?? true),
    screenshotMode: Object.values(ScreenshotMode).includes(step.screenshotMode)
      ? step.screenshotMode
      : ScreenshotMode.VIEWPORT,
    delayMs: Number.isFinite(Number(step.delayMs))
      ? Math.max(0, Number(step.delayMs))
      : Limits.DEFAULT_STEP_DELAY_MS,
    waitTimeoutMs: Number.isFinite(Number(step.waitTimeoutMs))
      ? Math.max(200, Number(step.waitTimeoutMs))
      : Limits.DEFAULT_WAIT_MS,
    repeatCount: Number.isFinite(Number(step.repeatCount))
      ? Math.min(50, Math.max(1, Math.floor(Number(step.repeatCount))))
      : 1,
    retryCount: Number.isFinite(Number(step.retryCount))
      ? Math.min(20, Math.max(0, Math.floor(Number(step.retryCount))))
      : 0,
    retryIntervalMs: Number.isFinite(Number(step.retryIntervalMs))
      ? Math.max(100, Number(step.retryIntervalMs))
      : Limits.DEFAULT_RETRY_INTERVAL_MS,
    onError,
    optional: onError === ErrorPolicy.SKIP,
    when: {
      type: Object.values(ConditionType).includes(step.when?.type)
        ? step.when.type
        : ConditionType.NONE,
      selector: String(step.when?.selector ?? ''),
      value: String(step.when?.value ?? '')
    }
  };
}

export function normalizeVariable(v = {}) {
  return {
    key: String(v.key ?? '').trim(),
    value: String(v.value ?? ''),
    secret: Boolean(v.secret)
  };
}

export function normalizeRule(rule = {}) {
  let urlMatches = [];
  if (Array.isArray(rule.urlMatches) && rule.urlMatches.length > 0) {
    urlMatches = rule.urlMatches.map(normalizeUrlMatch);
  } else if (rule.urlMatch) {
    urlMatches = [normalizeUrlMatch(rule.urlMatch)];
  } else {
    urlMatches = [normalizeUrlMatch({ type: MatchType.WILDCARD, pattern: '' })];
  }

  return {
    id: rule.id || makeId('rule'),
    name: String(rule.name ?? '未命名规则').trim() || '未命名规则',
    group: String(rule.group ?? '默认分组').trim() || '默认分组',
    notes: String(rule.notes ?? ''),
    enabled: rule.enabled !== false,
    triggerMode: Object.values(TriggerMode).includes(rule.triggerMode)
      ? rule.triggerMode
      : TriggerMode.AUTO,
    cooldownMs: Number.isFinite(Number(rule.cooldownMs))
      ? Math.max(0, Number(rule.cooldownMs))
      : Limits.DEFAULT_COOLDOWN_MS,
    urlMatches,
    // Keep legacy urlMatch synced to first entry
    urlMatch: {
      type: urlMatches[0].type,
      pattern: urlMatches[0].pattern
    },
    variables: Array.isArray(rule.variables)
      ? rule.variables.map(normalizeVariable).filter((v) => v.key)
      : [],
    steps: Array.isArray(rule.steps) ? rule.steps.map(normalizeStep) : [],
    updatedAt: rule.updatedAt || new Date().toISOString()
  };
}

const OPTIONAL_SELECTOR_ACTIONS = new Set([
  ActionType.WAIT,
  ActionType.SCROLL,
  ActionType.KEYPRESS,
  ActionType.SCREENSHOT
]);

export function validateRule(rule) {
  const errors = [];
  if (!rule.name?.trim()) errors.push('规则名称不能为空');

  const urlList =
    Array.isArray(rule.urlMatches) && rule.urlMatches.length > 0
      ? rule.urlMatches
      : rule.urlMatch
        ? [rule.urlMatch]
        : [];

  if (urlList.length === 0 || urlList.every((m) => !m.pattern?.trim())) {
    errors.push('至少需要配置一条有效的网址匹配规则');
  } else {
    urlList.forEach((m, idx) => {
      if (!m.pattern?.trim()) {
        errors.push(`第 ${idx + 1} 条网址规则不能为空`);
      } else if (m.type === MatchType.REGEX) {
        try {
          new RegExp(m.pattern);
        } catch (err) {
          errors.push(`第 ${idx + 1} 条网址正则无效：${err.message}`);
        }
      }
    });
  }

  if (!Array.isArray(rule.steps) || rule.steps.length === 0) {
    errors.push('至少需要添加一个执行步骤');
  } else {
    rule.steps.forEach((step, idx) => {
      const needsElementSelector =
        !OPTIONAL_SELECTOR_ACTIONS.has(step.action) ||
        (step.action === ActionType.SCREENSHOT && step.screenshotMode === ScreenshotMode.ELEMENT);
      if (needsElementSelector && !step.selector?.trim()) {
        errors.push(`第 ${idx + 1} 步缺少目标选择器或关键字`);
      }
      if (step.selectorMode === SelectorMode.XPATH && step.selector?.trim()) {
        if (typeof document !== 'undefined' && typeof document.createExpression === 'function') {
          try {
            document.createExpression(step.selector, null);
          } catch (err) {
            errors.push(`第 ${idx + 1} 步 XPath 语法无效：${err.message}`);
          }
        }
      }
    });
  }
  return errors;
}

export function cloneRuleForInstance(rule, overrides = {}) {
  const copy = structuredClone(rule);
  return normalizeRule({
    ...copy,
    id: makeId('rule'),
    name: overrides.name || `${rule.name} (副本)`,
    urlMatches: overrides.urlMatches || (copy.urlMatches || [copy.urlMatch]).map((m) => ({ ...m, id: makeId('u') })),
    updatedAt: new Date().toISOString()
  });
}

export function exportRulesPayload(rules, mode = ExportMode.REDACTED) {
  const sanitized = rules.map((raw) => {
    const r = normalizeRule(raw);
    if (mode === ExportMode.REDACTED) {
      r.variables = r.variables.map((v) => ({
        ...v,
        value: v.secret ? '' : v.value
      }));
    }
    return r;
  });

  return {
    schemaVersion: Limits.SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    exportMode: mode,
    rules: sanitized
  };
}

export function importRulesPayload(existingRules, payload, mode = ImportMode.MERGE) {
  const list = Array.isArray(payload) ? payload : payload?.rules;
  if (!Array.isArray(list)) {
    throw new Error('导入文件格式无效：缺少 rules 数组');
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

export function createScenarioTemplates() {
  return [
    normalizeRule({
      id: 'tpl_intranet_login',
      name: '内网多实例登录模板（IP 网段 + 语义定位）',
      group: '内网多实例',
      notes: '支持追加多个内网 IP/网段规则，使用 placeholder 与按钮文本精准登录，复制即可适配不同密码实例',
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 10000,
      urlMatches: [
        { type: MatchType.IP, pattern: '192.168.3.0/24:8080', note: '测试网段 A' },
        { type: MatchType.KEYWORD, pattern: 'login && admin', note: '后台登录关键字' }
      ],
      variables: [
        { key: 'username', value: 'admin', secret: false },
        { key: 'password', value: 'demo-pass-123', secret: true }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.PLACEHOLDER,
          selector: '账号',
          value: '{{username}}',
          delayMs: 80,
          retryCount: 2,
          retryIntervalMs: 500
        },
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.PLACEHOLDER,
          selector: '密码',
          value: '{{password}}',
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.TEXT_EXACT,
          selector: '登录',
          delayMs: 150,
          when: {
            type: ConditionType.NOT_EXISTS,
            selector: '.login-error:not([hidden])',
            value: ''
          }
        }
      ]
    }),
    normalizeRule({
      id: 'tpl_conditional_form',
      name: '条件表单自动填写与弹窗确认模板',
      group: '表单自动化',
      notes: '使用「Label 后输入框」「父层级按钮」及前置条件自动完成工单填写与二次确认',
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 6000,
      urlMatches: [
        { type: MatchType.WILDCARD, pattern: '*://*/forms/*', note: '表单路径通配' },
        { type: MatchType.REGEX, pattern: '^https?://.*(ticket|approval).*', note: '审批单正则' }
      ],
      variables: [
        { key: 'applicant', value: '张工', secret: false },
        { key: 'reason', value: '常规版本发布同步 ({{$date}})', secret: false }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.LABEL_AFTER,
          selector: '申请人',
          value: '{{applicant}}',
          delayMs: 80
        },
        {
          action: ActionType.SELECT,
          selectorMode: SelectorMode.LABEL_AFTER,
          selector: '发布环境',
          value: 'staging',
          delayMs: 100
        },
        {
          action: ActionType.CHECK,
          selectorMode: SelectorMode.CSS,
          selector: '#enable-backup',
          checked: true,
          delayMs: 80,
          when: {
            type: ConditionType.VALUE_EQUALS,
            selector: '#env-select',
            value: 'staging'
          }
        },
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.LABEL_AFTER,
          selector: '变更说明',
          value: '{{reason}}',
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.PARENT_TEXT_BUTTON,
          selector: '提交审核',
          delayMs: 150
        },
        {
          action: ActionType.WAIT,
          selectorMode: SelectorMode.CSS,
          selector: '#confirm-dialog[open], .confirm-modal',
          waitTimeoutMs: 3000,
          delayMs: 100,
          onError: ErrorPolicy.SKIP
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.PARENT_TEXT_BUTTON,
          selector: '二次确认 >> 确认继续',
          delayMs: 120,
          onError: ErrorPolicy.SKIP,
          when: {
            type: ConditionType.EXISTS,
            selector: '#confirm-dialog[open], .confirm-modal',
            value: ''
          }
        }
      ]
    })
  ];
}
