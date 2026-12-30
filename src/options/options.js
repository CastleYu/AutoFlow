import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  ExportMode,
  ImportMode,
  MatchType,
  PlaywrightFormat,
  PlaywrightSecretMode,
  RunStatus,
  ScreenshotMode,
  SelectorMode,
  TriggerMode
} from '../shared/constants.js';
import { getRuleUrlMatches, matchUrl } from '../shared/matcher.js';
import { generatePlaywrightScript, inferStartUrl } from '../shared/playwright-exporter.js';
import {
  cloneRuleForInstance,
  createScenarioTemplates,
  exportRulesPayload,
  importRulesPayload,
  makeId,
  normalizeRule,
  normalizeStep,
  normalizeUrlMatch,
  validateRule
} from '../shared/schema.js';
import { Store } from '../shared/storage.js';
import { icon } from './icons.js';
import { createCustomSelect, createTokenInput, initTooltipEngine } from './ui-kit.js';

let rules = [];
let selectedId = null;
let draftRule = null;
let pendingDeleteId = null;
let lastPick = null;
let triggerSelectWidget = null;
const expandedSteps = new Set();

const elCards = document.getElementById('rule-cards');
const elStats = document.getElementById('header-stats');
const elSearch = document.getElementById('search-rules');
const elFilterGroup = document.getElementById('filter-group');
const elExportGroup = document.getElementById('export-group');
const elPwSuiteGroup = document.getElementById('pw-suite-group');
const elPwDialog = document.getElementById('pw-dialog');
const elEditorEmpty = document.getElementById('editor-empty');
const elForm = document.getElementById('rule-form');
const elErrors = document.getElementById('form-errors');
const elUrlList = document.getElementById('url-matches-list');
const elUrlCountTag = document.getElementById('url-count-tag');
const elVarsList = document.getElementById('vars-list');
const elVarsCountMeta = document.getElementById('vars-count-meta');
const elStepsList = document.getElementById('steps-list');
const elStepsCountTag = document.getElementById('steps-count-tag');
const elToast = document.getElementById('page-toast');
const elTesterDrawer = document.getElementById('tester-drawer');
const elTesterInput = document.getElementById('url-tester-input');
const elTesterResult = document.getElementById('url-tester-result');
const elTemplateDialog = document.getElementById('template-dialog');
const elDeleteDialog = document.getElementById('delete-dialog');

const MATCH_TYPE_ITEMS = [
  { value: MatchType.IP, label: 'IP / 网段', desc: '如 192.168.3.0/24:8080 或 192.168.3.*', icon: 'globe' },
  { value: MatchType.WILDCARD, label: '通配符 (*)', desc: '用 * 匹配任意字符，如 http://192.168.*/*', icon: 'sparkles' },
  { value: MatchType.KEYWORD, label: '关键字', desc: '网址包含关键字即命中，多词用 && 连接', icon: 'tag' },
  { value: MatchType.REGEX, label: '正则表达式', desc: '高级正则匹配完整 URL', icon: 'code' },
  { value: MatchType.PREFIX, label: '前缀匹配', desc: '网址以指定路径开头即命中', icon: 'list' },
  { value: MatchType.EXACT, label: '精确匹配', desc: '网址必须完全一致', icon: 'check' }
];

const SELECTOR_ITEMS = [
  { value: SelectorMode.PLACEHOLDER, group: '语义定位', label: 'Placeholder', desc: '按输入框提示文字定位，如“密码”', icon: 'edit' },
  { value: SelectorMode.LABEL_AFTER, group: '语义定位', label: 'Label 后输入框', desc: '找跟在标题/标签后的输入框或下拉框', icon: 'tag' },
  { value: SelectorMode.TEXT_CONTAINS, group: '语义定位', label: '按钮文本', desc: '按按钮可见文字定位（右侧可切换等于/包含）', icon: 'click' },
  { value: SelectorMode.PARENT_TEXT_BUTTON, group: '语义定位', label: '父层级按钮', desc: '支持“容器 >> 按钮”定位弹窗/卡片内按钮', icon: 'layers' },
  { value: SelectorMode.CSS, group: '标准语法', label: 'CSS 选择器', desc: '如 #username、input[name="pwd"]', icon: 'code' },
  { value: SelectorMode.XPATH, group: '标准语法', label: 'XPath', desc: '如 //button[contains(text(),"登录")]', icon: 'crosshair' }
];

const ACTION_ITEMS = [
  { value: ActionType.INPUT, label: '输入', desc: '自动向输入框填入文本或 {{变量}}', icon: 'edit' },
  { value: ActionType.CLICK, label: '点击', desc: '自动点击目标按钮或链接（无需填值）', icon: 'click' },
  { value: ActionType.CHECK, label: '勾选', desc: '设置复选框或单选框的勾选状态', icon: 'checkBox' },
  { value: ActionType.SELECT, label: '下拉', desc: '按选项值或文字自动选择下拉框', icon: 'list' },
  { value: ActionType.WAIT, label: '等待', desc: '等待目标元素出现（填最大超时毫秒）', icon: 'clock' },
  { value: ActionType.KEYPRESS, label: '按键', desc: '模拟键盘按键，如 Enter 自动提交', icon: 'keyboard' },
  { value: ActionType.SCROLL, label: '滚动', desc: '滚动到目标元素，或填 bottom / top', icon: 'scroll' },
  { value: ActionType.SCREENSHOT, label: '截屏', desc: '截取当前可视区域、指定元素或整页/容器长截图', icon: 'camera' }
];

const SCREENSHOT_MODE_ITEMS = [
  { value: ScreenshotMode.VIEWPORT, label: '可视区域', desc: '截取当前窗口可见画面（无需填选择器）', icon: 'camera' },
  { value: ScreenshotMode.FULL_PAGE, label: '滚动长图', desc: '自动滚动拼接整页长图；若填了容器选择器则截取该滚动区域', icon: 'scroll' },
  { value: ScreenshotMode.ELEMENT, label: '指定元素', desc: '仅裁切截取左侧选择器命中的目标元素区域', icon: 'crosshair' }
];

const TRIGGER_ITEMS = [
  { value: TriggerMode.AUTO, label: '自动触发', desc: '打开匹配网址后自动执行', icon: 'sparkles' },
  { value: TriggerMode.MANUAL, label: '仅手动', desc: '只在扩展弹窗点击执行时运行', icon: 'click' }
];

const ERROR_ITEMS = [
  { value: ErrorPolicy.STOP, label: '失败停止', desc: '找不到元素时中止后续步骤并记录日志', icon: 'x' },
  { value: ErrorPolicy.SKIP, label: '失败跳过', desc: '找不到元素时忽略此步，继续执行下一步', icon: 'check' },
  { value: ErrorPolicy.RELOAD, label: '刷新重试', desc: '刷新页面后重新尝试（最多 2 次防死循环）', icon: 'refresh' }
];

const CONDITION_ITEMS = [
  { value: ConditionType.NONE, label: '无前置条件', desc: '每次都直接执行此步骤' },
  { value: ConditionType.EXISTS, label: '条件元素可见', desc: '仅当指定元素出现在页面时执行' },
  { value: ConditionType.NOT_EXISTS, label: '条件元素不存在', desc: '如错误提示不存在时才点击登录' },
  { value: ConditionType.VALUE_EQUALS, label: '元素值等于', desc: '如环境选择等于 staging 时才勾选备份' },
  { value: ConditionType.VALUE_CONTAINS, label: '元素值包含', desc: '条件输入框/下拉框的值包含指定文本' },
  { value: ConditionType.CHECKED, label: '已勾选', desc: '指定复选框已勾选时执行' },
  { value: ConditionType.UNCHECKED, label: '未勾选', desc: '指定复选框未勾选时执行' },
  { value: ConditionType.TEXT_CONTAINS, label: '文本包含', desc: '条件元素显示的文字包含指定内容' }
];

const MATCH_PLACEHOLDERS = {
  [MatchType.IP]: '192.168.3.0/24:8080 或 192.168.3.* 或 192.168.3.10-192.168.3.50',
  [MatchType.WILDCARD]: 'http://192.168.3.*:8080/login*',
  [MatchType.KEYWORD]: 'login && admin',
  [MatchType.REGEX]: '^https?://192\\.168\\.\\d+\\.\\d+:8080/login',
  [MatchType.PREFIX]: 'http://192.168.3.23:8080/admin/',
  [MatchType.EXACT]: 'http://192.168.3.23:8080/login'
};

const SELECTOR_PLACEHOLDERS = {
  [SelectorMode.PLACEHOLDER]: '输入框提示词关键字，如 账号 / 密码',
  [SelectorMode.LABEL_AFTER]: '标题文本，如 申请人 / 发布环境',
  [SelectorMode.TEXT_EXACT]: '按钮完整文字，如 登录',
  [SelectorMode.TEXT_CONTAINS]: '按钮包含文字，如 确认 / 提交',
  [SelectorMode.PARENT_TEXT_BUTTON]: '父文本或 "容器 >> 按钮"，如 二次确认 >> 确认继续',
  [SelectorMode.CSS]: 'CSS 选择器，如 #username',
  [SelectorMode.XPATH]: 'XPath，如 //button[contains(text(),"登录")]'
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
  if (action === ActionType.INPUT) return 'tone-input';
  if (action === ActionType.CLICK) return 'tone-click';
  if (action === ActionType.CHECK) return 'tone-check';
  if (action === ActionType.SELECT) return 'tone-select';
  if (action === ActionType.SCREENSHOT) return 'tone-shot';
  return 'tone-util';
}

function hasStepAdvancedConfig(step) {
  return (
    (step.when?.type && step.when.type !== ConditionType.NONE) ||
    (step.repeatCount && step.repeatCount > 1) ||
    (step.retryCount && step.retryCount > 0) ||
    (step.onError && step.onError !== ErrorPolicy.STOP)
  );
}

function mountStaticIcons() {
  document.getElementById('btn-clone-rule').appendChild(icon('copy', 14));
  document.getElementById('btn-delete-rule').appendChild(icon('trash', 14));
  document.getElementById('btn-export-pw').prepend(icon('terminal', 13));
  document.getElementById('btn-pw-suite-preview').prepend(icon('terminal', 13));
  const saveBtn = document.getElementById('btn-save-rule');
  saveBtn.prepend(icon('save', 13));

  document.getElementById('btn-toggle-tester').appendChild(icon('flask', 14));
  document.getElementById('btn-add-url').prepend(icon('plus', 13));
  document.getElementById('btn-add-var').prepend(icon('plus', 13));
  document.getElementById('btn-add-step').prepend(icon('plus', 13));

  triggerSelectWidget = createCustomSelect({
    items: TRIGGER_ITEMS,
    value: TriggerMode.AUTO,
    tip: '选择访问匹配网址时自动执行，还是仅在弹窗手动点击执行',
    onChange: (val) => {
      if (draftRule) draftRule.triggerMode = val;
    }
  });
  document.getElementById('f-trigger-host').appendChild(triggerSelectWidget);
}

function updateGroupSelects() {
  const enabledCount = rules.filter((r) => r.enabled).length;
  elStats.textContent = `${enabledCount} / ${rules.length}`;

  const groups = Array.from(new Set(rules.map((r) => r.group).filter(Boolean))).sort();
  for (const sel of [elFilterGroup, elExportGroup, elPwSuiteGroup]) {
    const prev = sel.value;
    sel.textContent = '';
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = sel === elFilterGroup ? '全部分组' : '全部规则';
    sel.appendChild(allOpt);
    for (const g of groups) {
      const opt = document.createElement('option');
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
  document.getElementById('delete-dialog-msg').textContent = `确定删除「${rule.name}」吗？`;
  elDeleteDialog.showModal();
}

async function toggleRuleEnabled(ruleId, enabled) {
  rules = rules.map((r) => (r.id === ruleId ? { ...r, enabled } : r));
  if (draftRule && draftRule.id === ruleId) {
    draftRule.enabled = enabled;
    document.getElementById('f-enabled').checked = enabled;
  }
  await persistRules();
  notify(enabled ? '规则已启用' : '规则已停用');
}

async function cloneRuleById(rule) {
  if (!rule) return;
  const copy = cloneRuleForInstance(rule);
  rules.unshift(copy);
  await persistRules();
  selectRule(copy.id);
  notify(`已复制「${rule.name}」`);
}

function renderSidebar() {
  const kw = elSearch.value.trim().toLowerCase();
  const grp = elFilterGroup.value;
  elCards.textContent = '';

  const filtered = rules.filter((r) => {
    if (grp && r.group !== grp) return false;
    if (!kw) return true;
    const urls = getRuleUrlMatches(r).map((m) => m.pattern).join(' ');
    return (
      r.name.toLowerCase().includes(kw) ||
      urls.toLowerCase().includes(kw) ||
      r.group.toLowerCase().includes(kw)
    );
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-text';
    empty.style.padding = '16px';
    empty.textContent = '暂无匹配规则';
    elCards.appendChild(empty);
    return;
  }

  for (const rule of filtered) {
    const urlList = getRuleUrlMatches(rule);
    const item = document.createElement('div');
    item.className = `rule-item ${rule.id === selectedId ? 'selected' : ''}`;
    item.addEventListener('click', () => selectRule(rule.id));

    const top = document.createElement('div');
    top.className = 'rule-item-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'rule-item-title';
    const name = document.createElement('span');
    name.className = 'rule-item-name';
    name.textContent = rule.name;
    titleWrap.appendChild(name);

    const ops = document.createElement('div');
    ops.className = 'rule-item-ops';
    ops.addEventListener('click', (e) => e.stopPropagation());

    const swLabel = document.createElement('label');
    swLabel.className = 'pill-switch rail-mini';
    swLabel.dataset.tip = rule.enabled ? '已启用（点击停用）' : '已停用（点击启用）';
    const swInput = document.createElement('input');
    swInput.type = 'checkbox';
    swInput.checked = rule.enabled;
    swInput.addEventListener('change', () => toggleRuleEnabled(rule.id, swInput.checked));
    const swTrack = document.createElement('span');
    swTrack.className = 'pill-track';
    swLabel.append(swInput, swTrack);

    const cloneBtn = document.createElement('button');
    cloneBtn.type = 'button';
    cloneBtn.className = 'rail-op-btn';
    cloneBtn.dataset.tip = '复制规则';
    cloneBtn.appendChild(icon('copy', 12));
    cloneBtn.addEventListener('click', () => cloneRuleById(rule));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'rail-op-btn danger';
    delBtn.dataset.tip = '删除规则';
    delBtn.appendChild(icon('trash', 12));
    delBtn.addEventListener('click', () => requestDeleteRule(rule));

    ops.append(swLabel, cloneBtn, delBtn);
    top.append(titleWrap, ops);

    const sub = document.createElement('div');
    sub.className = 'rule-item-sub';
    const pat = document.createElement('span');
    pat.className = 'rule-item-pat mono';
    pat.textContent = urlList[0]?.pattern || '未设网址';
    const cnt = document.createElement('span');
    cnt.className = 'rule-item-cnt';
    cnt.textContent = `${urlList.length}址·${rule.steps.length}步`;
    sub.append(pat, cnt);

    item.append(top, sub);
    elCards.appendChild(item);
  }
}

function runUrlTester() {
  if (!draftRule) return;
  const testUrl = elTesterInput.value.trim();
  const rows = elUrlList.querySelectorAll('.url-row');
  if (!testUrl) {
    elTesterResult.textContent = '待测';
    elTesterResult.className = 'tester-badge';
    rows.forEach((r) => r.classList.remove('hit'));
    return;
  }

  const hits = [];
  draftRule.urlMatches.forEach((m, idx) => {
    const matched = matchUrl(testUrl, m);
    if (matched) hits.push(idx + 1);
    rows[idx]?.classList.toggle('hit', matched);
  });

  if (hits.length > 0) {
    elTesterResult.textContent = `命中第 ${hits.join('、')} 条`;
    elTesterResult.className = 'tester-badge hit';
  } else {
    elTesterResult.textContent = '未命中';
    elTesterResult.className = 'tester-badge miss';
  }
}

function renderUrlMatches() {
  elUrlList.textContent = '';
  if (!draftRule) return;
  if (!Array.isArray(draftRule.urlMatches) || draftRule.urlMatches.length === 0) {
    draftRule.urlMatches = [normalizeUrlMatch({ type: MatchType.IP, pattern: '' })];
  }
  elUrlCountTag.textContent = String(draftRule.urlMatches.length);

  draftRule.urlMatches.forEach((m, idx) => {
    const row = document.createElement('div');
    row.className = 'url-row';

    const urlGroup = document.createElement('div');
    urlGroup.className = 'url-group';

    const patInput = document.createElement('input');
    patInput.type = 'text';
    patInput.className = 'url-input mono';
    patInput.value = m.pattern;
    patInput.placeholder = MATCH_PLACEHOLDERS[m.type] || '';
    patInput.addEventListener('input', () => {
      draftRule.urlMatches[idx].pattern = patInput.value;
      runUrlTester();
    });

    const typeSelect = createCustomSelect({
      items: MATCH_TYPE_ITEMS,
      value: m.type,
      tip: '选择网址匹配方式：支持 IP/网段、通配符、关键字、正则等',
      onChange: (val) => {
        draftRule.urlMatches[idx].type = val;
        patInput.placeholder = MATCH_PLACEHOLDERS[val] || '';
        runUrlTester();
      }
    });

    urlGroup.append(typeSelect, patInput);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.dataset.tip = '移除此条网址规则';
    delBtn.disabled = draftRule.urlMatches.length <= 1;
    delBtn.appendChild(icon('x', 13));
    delBtn.addEventListener('click', () => {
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
  document.querySelectorAll('.token-field').forEach((el) => {
    if (typeof el.refreshTokens === 'function') el.refreshTokens();
  });
}

function renderVariables() {
  elVarsList.textContent = '';
  if (!draftRule) return;
  const count = draftRule.variables.length;
  elVarsCountMeta.textContent = String(count);
  if (count === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-text';
    empty.textContent = '无变量（可添加 {{username}} / {{password}} 复用账密）';
    elVarsList.appendChild(empty);
    return;
  }

  draftRule.variables.forEach((v, idx) => {
    const row = document.createElement('div');
    row.className = 'var-row';

    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.className = 'mono';
    keyInput.placeholder = '变量名';
    keyInput.value = v.key;
    keyInput.dataset.tip = '在动作值里用 {{变量名}} 引用此变量';
    keyInput.addEventListener('input', () => {
      draftRule.variables[idx].key = keyInput.value.trim();
      refreshAllTokenFields();
    });

    let valControl;
    let rawValInput;
    if (v.secret) {
      rawValInput = document.createElement('input');
      rawValInput.type = 'password';
      rawValInput.placeholder = '值（支持 {{$date}} {{$rand:6}}）';
      rawValInput.value = v.value;
      rawValInput.addEventListener('input', () => {
        draftRule.variables[idx].value = rawValInput.value;
        refreshAllTokenFields();
      });
      valControl = rawValInput;
    } else {
      valControl = createTokenInput({
        value: v.value,
        placeholder: '值（支持 {{$date}} {{$rand:6}}）',
        allowRuleVars: false,
        onInput: (val) => {
          draftRule.variables[idx].value = val;
          refreshAllTokenFields();
        }
      });
      rawValInput = valControl.input;
    }

    const secBtn = document.createElement('button');
    secBtn.type = 'button';
    secBtn.className = `icon-btn ${v.secret ? 'active' : ''}`;
    secBtn.dataset.tip = v.secret
      ? '已标记为敏感变量：脱敏导出时将自动清空此值（点击取消）'
      : '点击标记为敏感变量（隐藏密码，脱敏导出时清空）';
    secBtn.appendChild(icon(v.secret ? 'lock' : 'unlock', 13));
    secBtn.addEventListener('click', () => {
      draftRule.variables[idx].secret = !draftRule.variables[idx].secret;
      renderVariables();
      refreshAllTokenFields();
    });

    let revealed = !v.secret;
    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'icon-btn';
    eyeBtn.dataset.tip = '切换显示或隐藏变量明文';
    eyeBtn.appendChild(icon(revealed ? 'eye' : 'eyeOff', 13));
    eyeBtn.addEventListener('click', () => {
      revealed = !revealed;
      rawValInput.type = revealed ? 'text' : 'password';
      eyeBtn.textContent = '';
      eyeBtn.appendChild(icon(revealed ? 'eye' : 'eyeOff', 13));
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.dataset.tip = '移除此变量';
    delBtn.appendChild(icon('trash', 13));
    delBtn.addEventListener('click', () => {
      draftRule.variables.splice(idx, 1);
      renderVariables();
      refreshAllTokenFields();
    });

    row.append(keyInput, valControl, secBtn, eyeBtn, delBtn);
    elVarsList.appendChild(row);
  });
}

// Helper to populate the value input inside .action-val-area without recreating the outer .action-box
function renderActionValueControl(valArea, step) {
  // Preserve the animated .action-cover element
  const existingCover = valArea.querySelector('.action-cover');
  Array.from(valArea.children).forEach((child) => {
    if (child !== existingCover) child.remove();
  });

  if (step.action === ActionType.CHECK) {
    const checkSelect = createCustomSelect({
      items: [
        { value: 'true', label: '设为勾选', desc: '确保复选框/单选框处于选中状态', icon: 'checkBox' },
        { value: 'false', label: '取消勾选', desc: '确保复选框处于未选中状态', icon: 'x' }
      ],
      value: String(step.checked),
      className: 'val-check-trigger',
      tip: '设置目标复选框的最终勾选状态',
      onChange: (v) => {
        step.checked = v === 'true';
      }
    });
    valArea.prepend(checkSelect);
    return;
  }

  if (step.action === ActionType.WAIT) {
    const inp = document.createElement('input');
    inp.className = 'action-val-input mono';
    inp.type = 'number';
    inp.min = '200';
    inp.step = '200';
    inp.value = String(step.waitTimeoutMs);
    inp.placeholder = '最大等待毫秒 (如 3000)';
    inp.dataset.tip = '等待目标元素出现的最长时间（毫秒）';
    inp.addEventListener('input', () => {
      step.waitTimeoutMs = Math.max(200, Number(inp.value) || 200);
    });
    valArea.prepend(inp);
    return;
  }

  if (step.action === ActionType.SCREENSHOT) {
    const shotWrap = document.createElement('div');
    shotWrap.className = 'shot-val-wrap';

    const shotModeSelect = createCustomSelect({
      items: SCREENSHOT_MODE_ITEMS,
      value: step.screenshotMode || ScreenshotMode.VIEWPORT,
      className: 'val-shot-trigger',
      tip: '选择截屏范围：当前可视区域、整页/容器长截图，或指定元素截图',
      onChange: (v) => {
        step.screenshotMode = v;
      }
    });

    const nameField = createTokenInput({
      value: step.value,
      placeholder: '文件名（可选，如 shot-{{$date}}.png）',
      className: 'bare',
      getVariables: () => draftRule?.variables || [],
      onInput: (val) => {
        step.value = val;
      }
    });

    shotWrap.append(shotModeSelect, nameField);
    valArea.prepend(shotWrap);
    return;
  }

  const placeholder =
    step.action === ActionType.SELECT
      ? '下拉选项值或可见文字'
      : step.action === ActionType.KEYPRESS
        ? '按键名，如 Enter / Tab / Escape'
        : step.action === ActionType.SCROLL
          ? 'bottom / top / 滚动像素'
          : '输入内容或 {{变量}} / {{$date}}';

  const tokenField = createTokenInput({
    value: step.value,
    placeholder,
    className: 'bare',
    getVariables: () => draftRule?.variables || [],
    onInput: (val) => {
      step.value = val;
    }
  });
  valArea.prepend(tokenField);
}

let dragSourceIdx = null;

function renderSteps() {
  elStepsList.textContent = '';
  if (!draftRule) return;
  elStepsCountTag.textContent = String(draftRule.steps.length);

  draftRule.steps.forEach((step, idx) => {
    const wrap = document.createElement('div');
    wrap.className = 'step-row-wrap';
    wrap.dataset.index = String(idx);

    const main = document.createElement('div');
    main.className = 'step-main';

    const num = document.createElement('span');
    num.className = 'step-num';
    num.textContent = String(idx + 1).padStart(2, '0');

    // 1. Unified Composite Selector (Fig 2 style + inline Exact/Contains toggle!)
    const selGroup = document.createElement('div');
    selGroup.className = 'selector-group';

    const isSemanticTextMode = (mode) =>
      mode !== SelectorMode.CSS && mode !== SelectorMode.XPATH;

    const getCanonicalMode = (mode) =>
      mode === SelectorMode.TEXT_EXACT || mode === SelectorMode.TEXT
        ? SelectorMode.TEXT_CONTAINS
        : mode;

    const isExact = () =>
      Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);

    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.className = 'selector-input mono';
    selInput.value = step.selector;
    selInput.placeholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || '';
    selInput.addEventListener('input', () => {
      step.selector = selInput.value;
    });

    const matchToggleBtn = document.createElement('button');
    matchToggleBtn.type = 'button';
    matchToggleBtn.className = 'match-mode-btn';

    const syncMatchToggle = () => {
      const show = isSemanticTextMode(step.selectorMode);
      matchToggleBtn.hidden = !show;
      const exact = isExact();
      matchToggleBtn.textContent = exact ? '等于' : '包含';
      matchToggleBtn.classList.toggle('exact', exact);
      matchToggleBtn.dataset.tip = exact
        ? '当前：精确等于（点击切换为包含匹配）'
        : '当前：模糊包含（点击切换为精确等于）';
    };

    matchToggleBtn.addEventListener('click', () => {
      const nextExact = !isExact();
      step.exactMatch = nextExact;
      if (
        step.selectorMode === SelectorMode.TEXT_EXACT ||
        step.selectorMode === SelectorMode.TEXT_CONTAINS ||
        step.selectorMode === SelectorMode.TEXT
      ) {
        step.selectorMode = nextExact ? SelectorMode.TEXT_EXACT : SelectorMode.TEXT_CONTAINS;
      }
      syncMatchToggle();
    });

    const modeSelect = createCustomSelect({
      items: SELECTOR_ITEMS,
      value: getCanonicalMode(step.selectorMode),
      tip: '选择如何找到网页上的输入框或按钮（悬停选项可查看说明）',
      onChange: (val) => {
        if (val === SelectorMode.TEXT_CONTAINS) {
          step.selectorMode = step.exactMatch ? SelectorMode.TEXT_EXACT : SelectorMode.TEXT_CONTAINS;
        } else {
          step.selectorMode = val;
        }
        selInput.placeholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || '';
        syncMatchToggle();
      }
    });

    syncMatchToggle();
    selGroup.append(modeSelect, selInput, matchToggleBtn);

    const arrow = document.createElement('span');
    arrow.className = 'flow-arrow';
    arrow.textContent = '→';

    // 2. Unified Action-Prefix + Value Box (Fig 2 style + animated cover for Click!)
    const actionBox = document.createElement('div');
    const isNoInput = step.action === ActionType.CLICK;
    actionBox.className = `action-box ${getActionTone(step.action)} ${isNoInput ? 'no-input' : ''}`;

    const valArea = document.createElement('div');
    valArea.className = 'action-val-area';

    const cover = document.createElement('div');
    cover.className = 'action-cover';
    cover.append(icon('click', 13), document.createTextNode('直接点击目标 · 无需填写'));
    valArea.appendChild(cover);
    renderActionValueControl(valArea, step);

    const actionSelect = createCustomSelect({
      items: ACTION_ITEMS,
      value: step.action,
      tip: '选择找到元素后要执行的操作类型',
      onChange: (val) => {
        step.action = val;
        // Mutate classes in place so the smooth cover animation plays live!
        actionBox.className = `action-box ${getActionTone(val)} ${val === ActionType.CLICK ? 'no-input' : ''}`;
        renderActionValueControl(valArea, step);
      }
    });

    actionBox.append(actionSelect, valArea);

    // 3. Right Icon Tools: Grip (drag-to-reorder) + Sliders (advanced) + Trash (delete)
    const actions = document.createElement('div');
    actions.className = 'step-actions';

    const gripBtn = document.createElement('button');
    gripBtn.type = 'button';
    gripBtn.className = 'icon-btn drag-handle';
    gripBtn.draggable = true;
    gripBtn.dataset.tip = '按住拖动可调整步骤执行顺序';
    gripBtn.appendChild(icon('grip', 14, 2.2));
    gripBtn.addEventListener('dragstart', (e) => {
      dragSourceIdx = idx;
      wrap.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(idx));
      if (e.dataTransfer.setDragImage) {
        e.dataTransfer.setDragImage(wrap, 24, 18);
      }
    });
    gripBtn.addEventListener('dragend', () => {
      wrap.classList.remove('dragging');
      dragSourceIdx = null;
      elStepsList.querySelectorAll('.drop-before, .drop-after').forEach((el) => {
        el.classList.remove('drop-before', 'drop-after');
      });
    });

    const isOpen = expandedSteps.has(step.id);
    const advBtn = document.createElement('button');
    advBtn.type = 'button';
    advBtn.className = `icon-btn ${isOpen ? 'active' : ''}`;
    advBtn.dataset.tip = '高级选项：前置条件、重复次数、失败重试与延时';
    advBtn.appendChild(icon('sliders', 13));
    if (hasStepAdvancedConfig(step)) {
      const dot = document.createElement('span');
      dot.className = 'adv-dot';
      advBtn.appendChild(dot);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.dataset.tip = '删除此执行步骤';
    delBtn.appendChild(icon('trash', 13));
    delBtn.addEventListener('click', () => {
      expandedSteps.delete(step.id);
      draftRule.steps.splice(idx, 1);
      renderSteps();
    });

    actions.append(gripBtn, advBtn, delBtn);
    main.append(num, selGroup, arrow, actionBox, actions);

    // Drop target handlers on step row
    wrap.addEventListener('dragover', (e) => {
      if (dragSourceIdx === null || dragSourceIdx === idx) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = wrap.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      wrap.classList.toggle('drop-before', !after);
      wrap.classList.toggle('drop-after', after);
    });

    wrap.addEventListener('dragleave', () => {
      wrap.classList.remove('drop-before', 'drop-after');
    });

    wrap.addEventListener('drop', (e) => {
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

    // Step Advanced Drawer
    const adv = document.createElement('div');
    adv.className = 'step-adv';
    adv.hidden = !isOpen;

    advBtn.addEventListener('click', () => {
      if (expandedSteps.has(step.id)) {
        expandedSteps.delete(step.id);
        adv.hidden = true;
        advBtn.classList.remove('active');
      } else {
        expandedSteps.add(step.id);
        adv.hidden = false;
        advBtn.classList.add('active');
      }
    });

    const line1 = document.createElement('div');
    line1.className = 'adv-line';

    const mkNum = (labelText, tip, val, min, max, onInput) => {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = String(min);
      if (max != null) inp.max = String(max);
      inp.value = String(val);
      inp.addEventListener('input', () => onInput(Number(inp.value) || 0));
      const lb = document.createElement('label');
      lb.dataset.tip = tip;
      lb.append(document.createTextNode(labelText), inp);
      return lb;
    };

    line1.append(
      mkNum('延时(ms)', '本步执行完后暂停多少毫秒再执行下一步', step.delayMs, 0, null, (n) => { step.delayMs = Math.max(0, n); }),
      mkNum('超时(ms)', '元素尚未加载出来时最多等待多少毫秒', step.waitTimeoutMs, 200, null, (n) => { step.waitTimeoutMs = Math.max(200, n); }),
      mkNum('重复', '本步连续重复执行的次数（适合连点按钮）', step.repeatCount ?? 1, 1, 50, (n) => { step.repeatCount = Math.min(50, Math.max(1, n)); }),
      mkNum('重试', '找不到元素时自动重试的次数', step.retryCount ?? 0, 0, 20, (n) => { step.retryCount = Math.min(20, Math.max(0, n)); })
    );

    const errSelect = createCustomSelect({
      items: ERROR_ITEMS,
      value: step.onError || ErrorPolicy.STOP,
      tip: '本步执行失败或找不到元素时的处理策略',
      onChange: (val) => {
        step.onError = val;
        step.optional = val === ErrorPolicy.SKIP;
      }
    });
    line1.appendChild(errSelect);

    if (lastPick?.selector) {
      const pasteBtn = document.createElement('button');
      pasteBtn.type = 'button';
      pasteBtn.className = 'btn xs with-ico';
      pasteBtn.dataset.tip = `一键填入上次拾取的选择器：${lastPick.selector}`;
      pasteBtn.append(icon('crosshair', 12), document.createTextNode('填入拾取'));
      pasteBtn.addEventListener('click', () => {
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

    const condLine = document.createElement('div');
    condLine.className = 'cond-line';
    const condSelect = createCustomSelect({
      items: CONDITION_ITEMS,
      value: step.when?.type || ConditionType.NONE,
      tip: '设置执行此步骤的前提条件（不满足则自动跳过此步）',
      onChange: (val) => {
        step.when = { ...(step.when || {}), type: val };
      }
    });
    const cSel = document.createElement('input');
    cSel.type = 'text';
    cSel.className = 'mono';
    cSel.placeholder = '条件元素的 CSS / XPath（如 #env-select）';
    cSel.value = step.when?.selector || '';
    cSel.addEventListener('input', () => {
      step.when = { ...(step.when || {}), selector: cSel.value };
    });
    const cVal = document.createElement('input');
    cVal.type = 'text';
    cVal.placeholder = '期望值或文本（如 staging）';
    cVal.value = step.when?.value || '';
    cVal.addEventListener('input', () => {
      step.when = { ...(step.when || {}), value: cVal.value };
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

  document.getElementById('f-name').value = draftRule.name;
  document.getElementById('f-enabled').checked = draftRule.enabled;
  document.getElementById('f-group').value = draftRule.group;
  triggerSelectWidget?.setValue(draftRule.triggerMode);
  document.getElementById('f-cooldown').value = String(draftRule.cooldownMs);
  document.getElementById('f-notes').value = draftRule.notes;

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
  const tbody = document.getElementById('logs-tbody');
  tbody.textContent = '';

  if (logs.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'muted-text';
    td.textContent = '暂无执行日志';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const log of logs) {
    const tr = document.createElement('tr');
    const timeText = new Date(log.time).toLocaleString('zh-CN', { hour12: false });
    const statusClass =
      log.status === RunStatus.SUCCESS ? 'ok' : log.status === RunStatus.FAILED ? 'err' : '';

    const cells = [
      timeText,
      log.ruleName || '-',
      log.trigger === TriggerMode.AUTO ? '自动' : '手动',
      null,
      log.url || '-',
      log.summary || '-'
    ];

    cells.forEach((val, idx) => {
      const td = document.createElement('td');
      if (idx === 3) {
        const pill = document.createElement('span');
        pill.className = `pill ${statusClass}`;
        pill.textContent = log.status;
        td.appendChild(pill);
      } else {
        if (idx === 4) td.className = 'mono';
        td.textContent = val;
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
}

// Nav tabs
document.querySelectorAll('.nav-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'logs') renderLogs();
  });
});

// Rail toggles
document.getElementById('set-global-enabled').addEventListener('change', async (e) => {
  await Store.saveSettings({ globalEnabled: e.target.checked });
  notify(e.target.checked ? '已启用全局自动执行' : '已暂停全局自动执行');
});

document.getElementById('set-show-toast').addEventListener('change', async (e) => {
  await Store.saveSettings({ showToast: e.target.checked });
});

// Search, filter & tester toggle
elSearch.addEventListener('input', renderSidebar);
elFilterGroup.addEventListener('change', renderSidebar);
elTesterInput.addEventListener('input', runUrlTester);

document.getElementById('btn-toggle-tester').addEventListener('click', (e) => {
  elTesterDrawer.hidden = !elTesterDrawer.hidden;
  e.currentTarget.classList.toggle('active', !elTesterDrawer.hidden);
  if (!elTesterDrawer.hidden) elTesterInput.focus();
});

// Add rule
document.getElementById('btn-add-rule').addEventListener('click', async () => {
  const newRule = normalizeRule({
    id: makeId('rule'),
    name: '新建自动化规则',
    group: elFilterGroup.value || '默认分组',
    urlMatches: [{ type: MatchType.IP, pattern: '192.168.3.*:8080' }],
    steps: [normalizeStep({ action: ActionType.INPUT, selectorMode: SelectorMode.PLACEHOLDER, selector: '账号', value: '' })]
  });
  rules.unshift(newRule);
  await persistRules();
  selectRule(newRule.id);
});

// Presets modal
document.getElementById('btn-add-template').addEventListener('click', () => {
  const list = document.getElementById('template-list');
  list.textContent = '';
  for (const tpl of createScenarioTemplates()) {
    const item = document.createElement('div');
    item.className = 'tpl-item';
    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = tpl.name;
    const desc = document.createElement('div');
    desc.className = 'muted-text';
    desc.textContent = tpl.notes;
    info.append(title, desc);

    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.className = 'btn primary xs';
    useBtn.textContent = '使用';
    useBtn.addEventListener('click', async () => {
      const created = cloneRuleForInstance(tpl, { name: tpl.name });
      rules.unshift(created);
      await persistRules();
      selectRule(created.id);
      elTemplateDialog.close();
      notify(`已创建「${created.name}」`);
    });

    item.append(info, useBtn);
    list.appendChild(item);
  }
  elTemplateDialog.showModal();
});

document.getElementById('btn-close-template').addEventListener('click', () => {
  elTemplateDialog.close();
});

// Add URL / variable / step
document.getElementById('btn-add-url').addEventListener('click', () => {
  if (!draftRule) return;
  draftRule.urlMatches.push(normalizeUrlMatch({ type: MatchType.IP, pattern: '' }));
  renderUrlMatches();
});

document.getElementById('btn-add-var').addEventListener('click', () => {
  if (!draftRule) return;
  draftRule.variables.push({ key: '', value: '', secret: false });
  renderVariables();
});

document.getElementById('btn-add-step').addEventListener('click', () => {
  if (!draftRule) return;
  draftRule.steps.push(
    normalizeStep({ action: ActionType.CLICK, selectorMode: SelectorMode.TEXT_CONTAINS, selector: '' })
  );
  renderSteps();
});

// Save rule
elForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!draftRule) return;

  const updated = normalizeRule({
    ...draftRule,
    enabled: document.getElementById('f-enabled').checked,
    name: document.getElementById('f-name').value,
    group: document.getElementById('f-group').value,
    cooldownMs: Number(document.getElementById('f-cooldown').value) || 0,
    notes: document.getElementById('f-notes').value,
    updatedAt: new Date().toISOString()
  });

  const errs = validateRule(updated);
  if (errs.length > 0) {
    elErrors.textContent = errs.join('；');
    elErrors.hidden = false;
    return;
  }
  elErrors.hidden = true;

  const idx = rules.findIndex((r) => r.id === updated.id);
  if (idx >= 0) rules[idx] = updated;
  else rules.unshift(updated);

  await persistRules();
  selectRule(updated.id);
  notify('规则已保存');
});

// Command bar unified rule actions: Enable toggle, Clone, Delete
document.getElementById('f-enabled').addEventListener('change', async (e) => {
  if (!draftRule) return;
  await toggleRuleEnabled(draftRule.id, e.target.checked);
});

document.getElementById('btn-clone-rule').addEventListener('click', async () => {
  await cloneRuleById(draftRule);
});

document.getElementById('btn-delete-rule').addEventListener('click', () => {
  requestDeleteRule(draftRule);
});

document.getElementById('btn-cancel-delete').addEventListener('click', () => {
  pendingDeleteId = null;
  elDeleteDialog.close();
});

document.getElementById('btn-confirm-delete').addEventListener('click', async () => {
  const targetId = pendingDeleteId || draftRule?.id;
  if (!targetId) return;
  pendingDeleteId = null;
  rules = rules.filter((r) => r.id !== targetId);
  await persistRules();
  elDeleteDialog.close();
  if (selectedId === targetId) {
    selectRule(rules[0]?.id || null);
  }
  notify('已删除');
});

// Export / Import
function buildExportJson() {
  const grp = elExportGroup.value;
  const mode = document.getElementById('export-mode').value;
  const target = grp ? rules.filter((r) => r.group === grp) : rules;
  return JSON.stringify(exportRulesPayload(target, mode), null, 2);
}

document.getElementById('btn-export-download').addEventListener('click', () => {
  const json = buildExportJson();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `autoflow-rules-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  notify('已导出 JSON');
});

document.getElementById('btn-export-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(buildExportJson());
  notify('已复制到剪贴板');
});

// Playwright Export Dialog Logic
let pwExportState = {
  rules: [],
  logs: [],
  format: PlaywrightFormat.TS_TEST,
  lastOutput: null
};

function renderPlaywrightPreview() {
  if (!pwExportState.rules.length) return;
  const format = pwExportState.format;
  const secretMode = document.getElementById('pw-secret-mode').value;
  const startUrl = document.getElementById('pw-start-url').value.trim();
  const includeDelays = document.getElementById('pw-include-delays').checked;
  const headless = document.getElementById('pw-headless').checked;

  document.getElementById('pw-headless-wrap').hidden = format === PlaywrightFormat.TS_TEST;
  document.getElementById('pw-url-wrap').hidden = pwExportState.rules.length > 1;

  const out = generatePlaywrightScript(pwExportState.rules, {
    format,
    secretMode,
    startUrl,
    logs: pwExportState.logs,
    includeDelays,
    headless
  });
  pwExportState.lastOutput = out;

  document.getElementById('pw-filename').textContent = out.filename;
  const linesCount = out.code.split('\n').length;
  document.getElementById('pw-code-meta').textContent = `${linesCount} 行 · ${out.code.length} 字符`;
  document.getElementById('pw-code-preview').textContent = out.code;
  document.getElementById('pw-run-cmd').textContent = out.runCommand;

  const warnBox = document.getElementById('pw-warn-box');
  if (out.warnings.length > 0) {
    warnBox.textContent = out.warnings.join('；');
    warnBox.hidden = false;
  } else {
    warnBox.hidden = true;
  }
}

async function openPlaywrightDialog(targetRules, presetOpts = {}) {
  const validRules = targetRules.filter(Boolean);
  if (validRules.length === 0) {
    notify('当前没有可导出的规则');
    return;
  }
  const logs = await Store.getLogs();
  pwExportState.rules = validRules;
  pwExportState.logs = logs;
  pwExportState.format = presetOpts.format || PlaywrightFormat.TS_TEST;

  document.querySelectorAll('#pw-format-tabs .pw-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.format === pwExportState.format);
  });

  if (presetOpts.secretMode) {
    document.getElementById('pw-secret-mode').value = presetOpts.secretMode;
  }

  document.getElementById('pw-dialog-title').textContent =
    validRules.length === 1
      ? `导出 Playwright · ${validRules[0].name}`
      : `导出 Playwright 套件（共 ${validRules.length} 条规则）`;
  document.getElementById('pw-dialog-subtitle').textContent =
    validRules.length === 1
      ? `共 ${validRules[0].steps.length} 个执行步骤，支持 TS / Node.js / Python`
      : '每条规则生成独立用例/函数，支持 TS / Node.js / Python';

  document.getElementById('pw-start-url').value =
    validRules.length === 1 ? inferStartUrl(validRules[0], logs) : '';

  renderPlaywrightPreview();
  elPwDialog.showModal();
}

document.getElementById('btn-export-pw').addEventListener('click', () => {
  if (!draftRule) return;
  const currentDraft = normalizeRule({
    ...draftRule,
    enabled: document.getElementById('f-enabled').checked,
    name: document.getElementById('f-name').value,
    group: document.getElementById('f-group').value,
    cooldownMs: Number(document.getElementById('f-cooldown').value) || 0,
    notes: document.getElementById('f-notes').value
  });
  openPlaywrightDialog([currentDraft]);
});

document.getElementById('btn-pw-suite-preview').addEventListener('click', () => {
  const grp = elPwSuiteGroup.value;
  const target = grp ? rules.filter((r) => r.group === grp) : rules;
  openPlaywrightDialog(target, {
    format: document.getElementById('pw-suite-format').value,
    secretMode: document.getElementById('pw-suite-secret').value
  });
});

document.querySelectorAll('#pw-format-tabs .pw-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    pwExportState.format = btn.dataset.format;
    document.querySelectorAll('#pw-format-tabs .pw-tab').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderPlaywrightPreview();
  });
});

for (const id of ['pw-start-url', 'pw-secret-mode', 'pw-include-delays', 'pw-headless']) {
  const evt = id === 'pw-start-url' ? 'input' : 'change';
  document.getElementById(id).addEventListener(evt, renderPlaywrightPreview);
}

document.getElementById('btn-pw-close').addEventListener('click', () => {
  elPwDialog.close();
});

document.getElementById('btn-pw-copy').addEventListener('click', async () => {
  if (!pwExportState.lastOutput) return;
  await navigator.clipboard.writeText(pwExportState.lastOutput.code);
  notify('Playwright 脚本已复制到剪贴板');
});

document.getElementById('btn-pw-download').addEventListener('click', () => {
  if (!pwExportState.lastOutput) return;
  const { code, filename } = pwExportState.lastOutput;
  const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  notify(`已下载 ${filename}`);
});

document.querySelector('.pw-run-cmd').addEventListener('click', async () => {
  const cmd = document.getElementById('pw-run-cmd').textContent;
  if (!cmd) return;
  await navigator.clipboard.writeText(cmd);
  notify('运行命令已复制');
});

document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  document.getElementById('import-text').value = await file.text();
});

document.getElementById('btn-import-run').addEventListener('click', async () => {
  const raw = document.getElementById('import-text').value.trim();
  const statusEl = document.getElementById('import-status');
  if (!raw) {
    statusEl.textContent = '请先选择文件或粘贴 JSON';
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    const mode = document.getElementById('import-mode').value;
    const res = importRulesPayload(rules, parsed, mode);
    rules = res.rules;
    await persistRules();
    statusEl.textContent = `导入成功：新增 ${res.added} 条，更新 ${res.updated} 条`;
    notify(statusEl.textContent);
    if (rules[0]) selectRule(rules[0].id);
  } catch (err) {
    statusEl.textContent = `导入失败：${err.message}`;
  }
});

// Logs
document.getElementById('btn-refresh-logs').addEventListener('click', renderLogs);
document.getElementById('btn-clear-logs').addEventListener('click', async () => {
  await Store.clearLogs();
  await renderLogs();
  notify('已清空日志');
});

// Init
async function init() {
  initTooltipEngine();
  mountStaticIcons();

  const settings = await Store.getSettings();
  document.getElementById('set-global-enabled').checked = settings.globalEnabled;
  document.getElementById('set-show-toast').checked = settings.showToast;

  lastPick = await Store.getLastPick();
  if (lastPick?.selector) {
    const hint = document.getElementById('editor-pick-hint');
    hint.textContent = `拾取: ${lastPick.selector}`;
    hint.hidden = false;
  }

  rules = await Store.getRules();
  updateGroupSelects();
  renderSidebar();

  const params = new URLSearchParams(location.search);
  const editId = params.get('edit');
  if (editId && rules.some((r) => r.id === editId)) {
    selectRule(editId);
    history.replaceState(null, '', location.pathname);
    notify('已加载录制的规则');
    return;
  }
  const newUrl = params.get('newUrl');
  if (newUrl) {
    const host = (() => {
      try { return new URL(newUrl).host; } catch { return '当前站点'; }
    })();
    const created = normalizeRule({
      id: makeId('rule'),
      name: `规则 · ${host}`,
      group: '当前站点',
      urlMatches: [{ type: MatchType.PREFIX, pattern: newUrl.split('?')[0] }],
      steps: [normalizeStep({ action: ActionType.INPUT, selectorMode: SelectorMode.PLACEHOLDER, selector: '', value: '' })]
    });
    rules.unshift(created);
    await persistRules();
    selectRule(created.id);
    history.replaceState(null, '', location.pathname);
    return;
  }

  if (rules.length > 0) {
    selectRule(rules[0].id);
  }
}

init();
