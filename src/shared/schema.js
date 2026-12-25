import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  ExportMode,
  ImportMode,
  Limits,
  MatchType,
  SelectorMode,
  TriggerMode
} from './constants.js';

export function makeId(prefix = 'r') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizeStep(step = {}) {
  const onError = Object.values(ErrorPolicy).includes(step.onError)
    ? step.onError
    : step.optional
      ? ErrorPolicy.SKIP
      : ErrorPolicy.STOP;

  return {
    id: step.id || makeId('s'),
    action: Object.values(ActionType).includes(step.action) ? step.action : ActionType.INPUT,
    selectorMode: Object.values(SelectorMode).includes(step.selectorMode)
      ? step.selectorMode
      : SelectorMode.CSS,
    selector: String(step.selector ?? ''),
    value: String(step.value ?? ''),
    checked: Boolean(step.checked ?? true),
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
    urlMatch: {
      type: Object.values(MatchType).includes(rule.urlMatch?.type)
        ? rule.urlMatch.type
        : MatchType.WILDCARD,
      pattern: String(rule.urlMatch?.pattern ?? '')
    },
    variables: Array.isArray(rule.variables)
      ? rule.variables.map(normalizeVariable).filter((v) => v.key)
      : [],
    steps: Array.isArray(rule.steps) ? rule.steps.map(normalizeStep) : [],
    updatedAt: rule.updatedAt || new Date().toISOString()
  };
}

const OPTIONAL_SELECTOR_ACTIONS = new Set([ActionType.WAIT, ActionType.SCROLL, ActionType.KEYPRESS]);

export function validateRule(rule) {
  const errors = [];
  if (!rule.name?.trim()) errors.push('规则名称不能为空');
  if (!rule.urlMatch?.pattern?.trim()) errors.push('网址匹配规则不能为空');
  if (rule.urlMatch?.type === MatchType.REGEX) {
    try {
      new RegExp(rule.urlMatch.pattern);
    } catch (err) {
      errors.push(`正则表达式无效：${err.message}`);
    }
  }
  if (!Array.isArray(rule.steps) || rule.steps.length === 0) {
    errors.push('至少需要添加一个执行步骤');
  } else {
    rule.steps.forEach((step, idx) => {
      if (!OPTIONAL_SELECTOR_ACTIONS.has(step.action) && !step.selector?.trim()) {
        errors.push(`第 ${idx + 1} 步缺少目标选择器或文本`);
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
  return normalizeRule({
    ...structuredClone(rule),
    id: makeId('rule'),
    name: overrides.name || `${rule.name} (副本)`,
    urlMatch: overrides.urlMatch || { ...rule.urlMatch },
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
      name: '内网测试环境 A - 自动登录',
      group: '内网多实例',
      notes: '复制此规则并修改 IP 与变量即可快速适配同项目其他实例',
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 10000,
      urlMatch: {
        type: MatchType.WILDCARD,
        pattern: 'http://192.168.*.*/login*'
      },
      variables: [
        { key: 'username', value: 'admin', secret: false },
        { key: 'password', value: 'demo-pass-123', secret: true }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.CSS,
          selector: '#username, input[name="username"]',
          value: '{{username}}',
          delayMs: 80,
          retryCount: 2,
          retryIntervalMs: 500
        },
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.CSS,
          selector: '#password, input[type="password"]',
          value: '{{password}}',
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.TEXT,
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
      name: '工单表单条件填写与自动确认',
      group: '表单自动化',
      notes: '支持动态日期 {{$date}}、条件勾选备份与自动点击二次确认弹窗',
      enabled: true,
      triggerMode: TriggerMode.AUTO,
      cooldownMs: 6000,
      urlMatch: {
        type: MatchType.WILDCARD,
        pattern: '*://*/forms/*'
      },
      variables: [
        { key: 'applicant', value: '张工', secret: false },
        { key: 'reason', value: '常规版本发布同步 ({{$date}})', secret: false }
      ],
      steps: [
        {
          action: ActionType.INPUT,
          selectorMode: SelectorMode.CSS,
          selector: '#applicant',
          value: '{{applicant}}',
          delayMs: 80
        },
        {
          action: ActionType.SELECT,
          selectorMode: SelectorMode.CSS,
          selector: '#env-select',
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
          selectorMode: SelectorMode.CSS,
          selector: '#reason',
          value: '{{reason}}',
          delayMs: 80
        },
        {
          action: ActionType.CLICK,
          selectorMode: SelectorMode.TEXT,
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
          selectorMode: SelectorMode.TEXT,
          selector: '确认继续',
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
