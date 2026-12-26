import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  ExportMode,
  ImportMode,
  MatchType,
  RunStatus,
  SelectorMode,
  TriggerMode
} from '../shared/constants.js';
import { getRuleUrlMatches, matchUrl } from '../shared/matcher.js';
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

let rules = [];
let selectedId = null;
let draftRule = null;
let lastPick = null;
const expandedSteps = new Set();

const elCards = document.getElementById('rule-cards');
const elStats = document.getElementById('header-stats');
const elSearch = document.getElementById('search-rules');
const elFilterGroup = document.getElementById('filter-group');
const elExportGroup = document.getElementById('export-group');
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

const MATCH_TYPE_OPTIONS = [
  [MatchType.IP, 'IP / 网段'],
  [MatchType.WILDCARD, '通配符 (*)'],
  [MatchType.KEYWORD, '关键字 (&&)'],
  [MatchType.REGEX, '正则表达式'],
  [MatchType.PREFIX, '前缀'],
  [MatchType.EXACT, '精确']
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
  [SelectorMode.PLACEHOLDER]: 'placeholder 关键字，如 账号 / 密码',
  [SelectorMode.LABEL_AFTER]: 'Label 标题文本，如 申请人 / 发布环境',
  [SelectorMode.TEXT_EXACT]: '按钮完整文本，如 登录',
  [SelectorMode.TEXT_CONTAINS]: '按钮包含文本，如 确认 / 提交',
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

function createSelect(options, value, onChange) {
  const sel = document.createElement('select');
  for (const [val, label] of options) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    sel.appendChild(opt);
  }
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function createGroupedSelectorSelect(value, onChange) {
  const sel = document.createElement('select');
  const groups = [
    {
      label: '语义选择器',
      items: [
        [SelectorMode.PLACEHOLDER, 'Placeholder 含关键字'],
        [SelectorMode.LABEL_AFTER, 'Label 后输入框'],
        [SelectorMode.TEXT_EXACT, '按钮文本等于'],
        [SelectorMode.TEXT_CONTAINS, '按钮文本包含'],
        [SelectorMode.PARENT_TEXT_BUTTON, '父层级按钮']
      ]
    },
    {
      label: '标准选择器',
      items: [
        [SelectorMode.CSS, 'CSS 选择器'],
        [SelectorMode.XPATH, 'XPath']
      ]
    }
  ];
  for (const g of groups) {
    const og = document.createElement('optgroup');
    og.label = g.label;
    for (const [val, label] of g.items) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
  sel.value = value === SelectorMode.TEXT ? SelectorMode.TEXT_CONTAINS : value;
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function hasStepAdvancedConfig(step) {
  return (
    (step.when?.type && step.when.type !== ConditionType.NONE) ||
    (step.repeatCount && step.repeatCount > 1) ||
    (step.retryCount && step.retryCount > 0) ||
    (step.onError && step.onError !== ErrorPolicy.STOP)
  );
}

function updateGroupSelects() {
  const enabledCount = rules.filter((r) => r.enabled).length;
  elStats.textContent = `${enabledCount} / ${rules.length}`;

  const groups = Array.from(new Set(rules.map((r) => r.group).filter(Boolean))).sort();
  for (const sel of [elFilterGroup, elExportGroup]) {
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
    empty.textContent = '暂无规则';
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
    const dot = document.createElement('span');
    dot.className = `dot ${rule.enabled ? 'on' : ''}`;
    const name = document.createElement('span');
    name.className = 'rule-item-name';
    name.textContent = rule.name;
    titleWrap.append(dot, name);

    const cloneBtn = document.createElement('button');
    cloneBtn.type = 'button';
    cloneBtn.className = 'clone-mini';
    cloneBtn.textContent = '复制';
    cloneBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const copy = cloneRuleForInstance(rule);
      rules.unshift(copy);
      await persistRules();
      selectRule(copy.id);
      notify(`已复制「${rule.name}」`);
    });

    top.append(titleWrap, cloneBtn);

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
    elTesterResult.textContent = '等待输入';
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

    const typeSel = createSelect(MATCH_TYPE_OPTIONS, m.type, (val) => {
      draftRule.urlMatches[idx].type = val;
      patInput.placeholder = MATCH_PLACEHOLDERS[val] || '';
      runUrlTester();
    });
    typeSel.className = 'url-mode';

    urlGroup.append(typeSel, patInput);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.textContent = '×';
    delBtn.title = '移除此网址规则';
    delBtn.disabled = draftRule.urlMatches.length <= 1;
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
    keyInput.placeholder = '变量名，如 password';
    keyInput.value = v.key;
    keyInput.addEventListener('input', () => {
      draftRule.variables[idx].key = keyInput.value.trim();
    });

    const valInput = document.createElement('input');
    valInput.type = v.secret ? 'password' : 'text';
    valInput.placeholder = '值（支持 {{$date}} {{$rand:6}}）';
    valInput.value = v.value;
    valInput.addEventListener('input', () => {
      draftRule.variables[idx].value = valInput.value;
    });

    const secLabel = document.createElement('label');
    secLabel.className = 'inline-check';
    const secCheck = document.createElement('input');
    secCheck.type = 'checkbox';
    secCheck.checked = v.secret;
    secCheck.addEventListener('change', () => {
      draftRule.variables[idx].secret = secCheck.checked;
      valInput.type = secCheck.checked ? 'password' : 'text';
    });
    secLabel.append(secCheck, document.createTextNode('敏感'));

    const revealBtn = document.createElement('button');
    revealBtn.type = 'button';
    revealBtn.className = 'btn sm';
    revealBtn.textContent = '显隐';
    revealBtn.addEventListener('click', () => {
      valInput.type = valInput.type === 'password' ? 'text' : 'password';
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => {
      draftRule.variables.splice(idx, 1);
      renderVariables();
    });

    row.append(keyInput, valInput, secLabel, revealBtn, delBtn);
    elVarsList.appendChild(row);
  });
}

function renderSteps() {
  elStepsList.textContent = '';
  if (!draftRule) return;
  elStepsCountTag.textContent = String(draftRule.steps.length);

  const actionOpts = [
    [ActionType.INPUT, '输入'],
    [ActionType.CLICK, '点击'],
    [ActionType.CHECK, '勾选'],
    [ActionType.SELECT, '下拉选择'],
    [ActionType.KEYPRESS, '按键'],
    [ActionType.SCROLL, '滚动'],
    [ActionType.WAIT, '等待']
  ];
  const errorOpts = [
    [ErrorPolicy.STOP, '失败停止'],
    [ErrorPolicy.SKIP, '失败跳过'],
    [ErrorPolicy.RELOAD, '刷新重试']
  ];
  const condOpts = [
    [ConditionType.NONE, '无前置条件'],
    [ConditionType.EXISTS, '条件元素可见'],
    [ConditionType.NOT_EXISTS, '条件元素不存在'],
    [ConditionType.VALUE_EQUALS, '元素值等于'],
    [ConditionType.VALUE_CONTAINS, '元素值包含'],
    [ConditionType.CHECKED, '已勾选'],
    [ConditionType.UNCHECKED, '未勾选'],
    [ConditionType.TEXT_CONTAINS, '文本包含']
  ];

  draftRule.steps.forEach((step, idx) => {
    const wrap = document.createElement('div');
    wrap.className = 'step-row-wrap';

    const main = document.createElement('div');
    main.className = 'step-main';

    const num = document.createElement('span');
    num.className = 'step-num';
    num.textContent = String(idx + 1).padStart(2, '0');

    // 1. Unified Action Pill (+ inline value for wait / keypress / scroll)
    const toneClass =
      step.action === ActionType.INPUT
        ? 'tone-input'
        : step.action === ActionType.CLICK
          ? 'tone-click'
          : step.action === ActionType.CHECK
            ? 'tone-check'
            : step.action === ActionType.SELECT
              ? 'tone-select'
              : 'tone-util';

    const actionGroup = document.createElement('div');
    actionGroup.className = `action-group ${toneClass}`;

    const actionSel = createSelect(actionOpts, step.action, (val) => {
      step.action = val;
      renderSteps();
    });
    actionSel.className = 'action-select';
    actionGroup.appendChild(actionSel);

    if (step.action === ActionType.WAIT) {
      const waitInp = document.createElement('input');
      waitInp.type = 'number';
      waitInp.min = '200';
      waitInp.step = '200';
      waitInp.className = 'action-inline-val mono';
      waitInp.value = String(step.waitTimeoutMs);
      waitInp.title = '最大等待超时 (ms)';
      waitInp.addEventListener('input', () => {
        step.waitTimeoutMs = Math.max(200, Number(waitInp.value) || 200);
      });
      actionGroup.appendChild(waitInp);
    } else if (step.action === ActionType.KEYPRESS || step.action === ActionType.SCROLL) {
      const inlineInp = document.createElement('input');
      inlineInp.type = 'text';
      inlineInp.className = 'action-inline-val mono';
      inlineInp.value = step.value;
      inlineInp.placeholder = step.action === ActionType.KEYPRESS ? 'Enter' : 'bottom';
      inlineInp.addEventListener('input', () => {
        step.value = inlineInp.value;
      });
      actionGroup.appendChild(inlineInp);
    }

    // 2. Unified Selector Composite Control: [Mode | Target]
    const selGroup = document.createElement('div');
    selGroup.className = 'selector-group';

    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.className = 'selector-input mono';
    selInput.value = step.selector;
    const basePlaceholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || '';
    selInput.placeholder =
      step.action === ActionType.WAIT || step.action === ActionType.KEYPRESS || step.action === ActionType.SCROLL
        ? `可选目标：${basePlaceholder}`
        : basePlaceholder;
    selInput.addEventListener('input', () => {
      step.selector = selInput.value;
    });

    const modeSel = createGroupedSelectorSelect(step.selectorMode, (val) => {
      step.selectorMode = val;
      selInput.placeholder = SELECTOR_PLACEHOLDERS[val] || '';
    });
    modeSel.className = 'selector-mode';

    selGroup.append(modeSel, selInput);

    // 3. Value Slot — ONLY rendered for input / select / check (no dead box for click/wait/keypress/scroll!)
    const needsValueSlot =
      step.action === ActionType.INPUT ||
      step.action === ActionType.SELECT ||
      step.action === ActionType.CHECK;

    let arrowEl = null;
    let valSlot = null;
    if (needsValueSlot) {
      arrowEl = document.createElement('span');
      arrowEl.className = 'value-arrow';
      arrowEl.textContent = '→';

      valSlot = document.createElement('div');
      valSlot.className = 'value-slot';

      if (step.action === ActionType.CHECK) {
        valSlot.appendChild(
          createSelect(
            [
              ['true', '设为勾选'],
              ['false', '取消勾选']
            ],
            String(step.checked),
            (v) => {
              step.checked = v === 'true';
            }
          )
        );
      } else {
        const valInput = document.createElement('input');
        valInput.type = 'text';
        valInput.value = step.value;
        valInput.placeholder =
          step.action === ActionType.SELECT ? '选项值或文本' : '输入内容或 {{变量}}';
        valInput.addEventListener('input', () => {
          step.value = valInput.value;
        });
        valSlot.appendChild(valInput);
      }
    }

    const actions = document.createElement('div');
    actions.className = 'step-actions';

    const isOpen = expandedSteps.has(step.id);
    const advBtn = document.createElement('button');
    advBtn.type = 'button';
    advBtn.className = `icon-btn ${isOpen ? 'active' : ''}`;
    advBtn.title = '高级选项（条件、重试、延时）';
    advBtn.textContent = '⚙';
    if (hasStepAdvancedConfig(step)) {
      const dot = document.createElement('span');
      dot.className = 'adv-dot';
      advBtn.appendChild(dot);
    }

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'icon-btn';
    upBtn.textContent = '↑';
    upBtn.title = '上移';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => {
      [draftRule.steps[idx - 1], draftRule.steps[idx]] = [draftRule.steps[idx], draftRule.steps[idx - 1]];
      renderSteps();
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'icon-btn';
    downBtn.textContent = '↓';
    downBtn.title = '下移';
    downBtn.disabled = idx === draftRule.steps.length - 1;
    downBtn.addEventListener('click', () => {
      [draftRule.steps[idx + 1], draftRule.steps[idx]] = [draftRule.steps[idx], draftRule.steps[idx + 1]];
      renderSteps();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn del';
    delBtn.textContent = '×';
    delBtn.title = '删除步骤';
    delBtn.addEventListener('click', () => {
      expandedSteps.delete(step.id);
      draftRule.steps.splice(idx, 1);
      renderSteps();
    });

    actions.append(advBtn, upBtn, downBtn, delBtn);
    if (needsValueSlot) {
      main.append(num, actionGroup, selGroup, arrowEl, valSlot, actions);
    } else {
      main.append(num, actionGroup, selGroup, actions);
    }

    // On-demand advanced drawer for this step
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

    const mkNum = (labelText, val, min, max, onInput) => {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = String(min);
      if (max != null) inp.max = String(max);
      inp.value = String(val);
      inp.addEventListener('input', () => onInput(Number(inp.value) || 0));
      const lb = document.createElement('label');
      lb.append(document.createTextNode(labelText), inp);
      return lb;
    };

    line1.append(
      mkNum('延时(ms)', step.delayMs, 0, null, (n) => { step.delayMs = Math.max(0, n); }),
      mkNum('超时(ms)', step.waitTimeoutMs, 200, null, (n) => { step.waitTimeoutMs = Math.max(200, n); }),
      mkNum('重复', step.repeatCount ?? 1, 1, 50, (n) => { step.repeatCount = Math.min(50, Math.max(1, n)); }),
      mkNum('重试', step.retryCount ?? 0, 0, 20, (n) => { step.retryCount = Math.min(20, Math.max(0, n)); })
    );

    const errLb = document.createElement('label');
    errLb.append(
      document.createTextNode('失败策略'),
      createSelect(errorOpts, step.onError || ErrorPolicy.STOP, (val) => {
        step.onError = val;
        step.optional = val === ErrorPolicy.SKIP;
      })
    );
    line1.appendChild(errLb);

    if (lastPick?.selector) {
      const pasteBtn = document.createElement('button');
      pasteBtn.type = 'button';
      pasteBtn.className = 'btn sm';
      pasteBtn.textContent = '填入上次拾取';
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
    const cType = createSelect(condOpts, step.when?.type || ConditionType.NONE, (val) => {
      step.when = { ...(step.when || {}), type: val };
    });
    const cSel = document.createElement('input');
    cSel.type = 'text';
    cSel.className = 'mono';
    cSel.placeholder = '前置条件元素 CSS / XPath';
    cSel.value = step.when?.selector || '';
    cSel.addEventListener('input', () => {
      step.when = { ...(step.when || {}), selector: cSel.value };
    });
    const cVal = document.createElement('input');
    cVal.type = 'text';
    cVal.placeholder = '期望值或文本';
    cVal.value = step.when?.value || '';
    cVal.addEventListener('input', () => {
      step.when = { ...(step.when || {}), value: cVal.value };
    });
    condLine.append(cType, cSel, cVal);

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
  document.getElementById('f-trigger').value = draftRule.triggerMode;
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

// Topbar settings
document.getElementById('set-global-enabled').addEventListener('change', async (e) => {
  await Store.saveSettings({ globalEnabled: e.target.checked });
  notify(e.target.checked ? '已启用全局自动执行' : '已暂停全局自动执行');
});

document.getElementById('set-show-toast').addEventListener('change', async (e) => {
  await Store.saveSettings({ showToast: e.target.checked });
});

// Search, filter & inline URL tester toggle
elSearch.addEventListener('input', renderSidebar);
elFilterGroup.addEventListener('change', renderSidebar);
elTesterInput.addEventListener('input', runUrlTester);

document.getElementById('btn-toggle-tester').addEventListener('click', () => {
  elTesterDrawer.hidden = !elTesterDrawer.hidden;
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
    useBtn.className = 'btn primary sm';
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
    triggerMode: document.getElementById('f-trigger').value,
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
  notify('已保存');
});

// Clone rule
document.getElementById('btn-clone-rule').addEventListener('click', async () => {
  if (!draftRule) return;
  const copy = cloneRuleForInstance(draftRule);
  rules.unshift(copy);
  await persistRules();
  selectRule(copy.id);
  notify('已复制规则');
});

// Delete rule
document.getElementById('btn-delete-rule').addEventListener('click', () => {
  if (!draftRule) return;
  document.getElementById('delete-dialog-msg').textContent = `确定删除「${draftRule.name}」吗？`;
  elDeleteDialog.showModal();
});

document.getElementById('btn-cancel-delete').addEventListener('click', () => {
  elDeleteDialog.close();
});

document.getElementById('btn-confirm-delete').addEventListener('click', async () => {
  if (!draftRule) return;
  const targetId = draftRule.id;
  rules = rules.filter((r) => r.id !== targetId);
  await persistRules();
  elDeleteDialog.close();
  selectRule(rules[0]?.id || null);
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
  const settings = await Store.getSettings();
  document.getElementById('set-global-enabled').checked = settings.globalEnabled;
  document.getElementById('set-show-toast').checked = settings.showToast;

  lastPick = await Store.getLastPick();
  if (lastPick?.selector) {
    const hint = document.getElementById('editor-pick-hint');
    hint.textContent = `最近拾取：${lastPick.selector}`;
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
