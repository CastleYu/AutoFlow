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

const elCards = document.getElementById('rule-cards');
const elStats = document.getElementById('header-stats');
const elSearch = document.getElementById('search-rules');
const elFilterGroup = document.getElementById('filter-group');
const elExportGroup = document.getElementById('export-group');
const elEditorEmpty = document.getElementById('editor-empty');
const elForm = document.getElementById('rule-form');
const elErrors = document.getElementById('form-errors');
const elUrlList = document.getElementById('url-matches-list');
const elVarsList = document.getElementById('vars-list');
const elStepsList = document.getElementById('steps-list');
const elToast = document.getElementById('page-toast');
const elTesterInput = document.getElementById('url-tester-input');
const elTesterResult = document.getElementById('url-tester-result');
const elInspectorLogs = document.getElementById('inspector-logs');
const elTemplateDialog = document.getElementById('template-dialog');
const elDeleteDialog = document.getElementById('delete-dialog');

const MATCH_TYPE_OPTIONS = [
  [MatchType.IP, 'IP / 网段'],
  [MatchType.WILDCARD, '通配符 (*)'],
  [MatchType.KEYWORD, '关键字 (&&)'],
  [MatchType.REGEX, '正则表达式'],
  [MatchType.PREFIX, '前缀匹配'],
  [MatchType.EXACT, '精确匹配']
];

const MATCH_PLACEHOLDERS = {
  [MatchType.IP]: '192.168.3.0/24:8080 或 192.168.3.* 或 192.168.3.10-192.168.3.50',
  [MatchType.WILDCARD]: 'http://192.168.3.*:8080/login*',
  [MatchType.KEYWORD]: 'login && admin（多个关键字用 && 连接）',
  [MatchType.REGEX]: '^https?://192\\.168\\.\\d+\\.\\d+:8080/login',
  [MatchType.PREFIX]: 'http://192.168.3.23:8080/admin/',
  [MatchType.EXACT]: 'http://192.168.3.23:8080/login'
};

const SELECTOR_PLACEHOLDERS = {
  [SelectorMode.PLACEHOLDER]: '输入 placeholder 关键字，如 密码 / 请输入账号',
  [SelectorMode.LABEL_AFTER]: '输入标题文本，如 用户名 / 申请人 / 发布环境',
  [SelectorMode.TEXT_EXACT]: '按钮完整文本，如 登录',
  [SelectorMode.TEXT_CONTAINS]: '按钮包含的文本，如 确认 / 提交',
  [SelectorMode.PARENT_TEXT_BUTTON]: '父层级文本或 "容器文本 >> 按钮文本"，如 二次确认 >> 确认继续',
  [SelectorMode.CSS]: 'CSS 选择器，如 #username 或 input[name="user"]',
  [SelectorMode.XPATH]: 'XPath 路径，如 //button[contains(text(),"登录")]'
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
      label: '高级语义选择器',
      items: [
        [SelectorMode.PLACEHOLDER, 'Placeholder 含关键字'],
        [SelectorMode.LABEL_AFTER, 'Label 标题后输入框'],
        [SelectorMode.TEXT_EXACT, '按钮文本等于'],
        [SelectorMode.TEXT_CONTAINS, '按钮文本包含'],
        [SelectorMode.PARENT_TEXT_BUTTON, '含文本的父层级按钮']
      ]
    },
    {
      label: '标准选择器',
      items: [
        [SelectorMode.CSS, 'CSS 选择器'],
        [SelectorMode.XPATH, 'XPath 路径']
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

function updateStatsAndGroups() {
  const enabledCount = rules.filter((r) => r.enabled).length;
  elStats.textContent = `启用 ${enabledCount} / 共 ${rules.length} 条`;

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
    empty.textContent = '暂无匹配规则';
    elCards.appendChild(empty);
    return;
  }

  for (const rule of filtered) {
    const urlList = getRuleUrlMatches(rule);
    const card = document.createElement('div');
    card.className = `rule-card ${rule.id === selectedId ? 'selected' : ''}`;
    card.addEventListener('click', () => selectRule(rule.id));

    const top = document.createElement('div');
    top.className = 'rule-card-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'rule-card-title';
    const dot = document.createElement('span');
    dot.className = `status-dot ${rule.enabled ? 'on' : ''}`;
    const name = document.createElement('span');
    name.className = 'rule-card-name';
    name.textContent = rule.name;
    titleWrap.append(dot, name);

    const cloneMini = document.createElement('button');
    cloneMini.type = 'button';
    cloneMini.className = 'mini-action';
    cloneMini.textContent = '复制';
    cloneMini.title = '复制此自动化规则';
    cloneMini.addEventListener('click', async (e) => {
      e.stopPropagation();
      const copy = cloneRuleForInstance(rule);
      rules.unshift(copy);
      await persistRules();
      selectRule(copy.id);
      notify(`已复制「${rule.name}」`);
    });

    top.append(titleWrap, cloneMini);

    const pat = document.createElement('div');
    pat.className = 'rule-card-pattern mono';
    pat.textContent = urlList[0]?.pattern || '(未配置网址)';

    const foot = document.createElement('div');
    foot.className = 'rule-card-foot';
    foot.textContent = `${rule.group} · ${urlList.length} 网址 · ${rule.steps.length} 步`;

    card.append(top, pat, foot);
    elCards.appendChild(card);
  }
}

function runUrlTester() {
  const testUrl = elTesterInput.value.trim();
  if (!draftRule) return;

  const rows = elUrlList.querySelectorAll('.url-row');
  if (!testUrl) {
    elTesterResult.textContent = '输入网址后将实时标出命中的规则行';
    elTesterResult.className = 'tester-summary';
    rows.forEach((row) => {
      row.classList.remove('hit');
      const tag = row.querySelector('.hit-tag');
      if (tag) {
        tag.textContent = '待测';
        tag.className = 'hit-tag';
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
      row.classList.toggle('hit', matched);
      const tag = row.querySelector('.hit-tag');
      if (tag) {
        tag.textContent = matched ? '命中' : '未中';
        tag.className = `hit-tag ${matched ? 'ok' : ''}`;
      }
    }
  });

  if (hits.length > 0) {
    elTesterResult.textContent = `匹配成功：命中第 ${hits.join('、')} 条网址规则`;
    elTesterResult.className = 'tester-summary hit';
  } else {
    elTesterResult.textContent = '未命中当前自动化的任何网址规则';
    elTesterResult.className = 'tester-summary miss';
  }
}

function renderUrlMatches() {
  elUrlList.textContent = '';
  if (!draftRule) return;
  if (!Array.isArray(draftRule.urlMatches) || draftRule.urlMatches.length === 0) {
    draftRule.urlMatches = [normalizeUrlMatch({ type: MatchType.IP, pattern: '' })];
  }

  draftRule.urlMatches.forEach((m, idx) => {
    const row = document.createElement('div');
    row.className = 'url-row';

    const num = document.createElement('span');
    num.className = 'url-idx';
    num.textContent = `#${idx + 1}`;

    const patInput = document.createElement('input');
    patInput.type = 'text';
    patInput.className = 'mono';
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

    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.value = m.note || '';
    noteInput.placeholder = '备注（如 测试服 A）';
    noteInput.addEventListener('input', () => {
      draftRule.urlMatches[idx].note = noteInput.value;
    });

    const hitTag = document.createElement('span');
    hitTag.className = 'hit-tag';
    hitTag.textContent = '待测';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn sm danger';
    delBtn.textContent = '移除';
    delBtn.disabled = draftRule.urlMatches.length <= 1;
    delBtn.addEventListener('click', () => {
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
  elVarsList.textContent = '';
  if (!draftRule) return;
  if (draftRule.variables.length === 0) {
    const p = document.createElement('div');
    p.className = 'muted-text';
    p.textContent = '暂无变量。可将 username、password 等抽离为变量，方便复制规则后只改账密。';
    elVarsList.appendChild(p);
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
    valInput.placeholder = '变量值（可嵌套 {{$date}}）';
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
    delBtn.className = 'btn sm danger';
    delBtn.textContent = '移除';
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

  const actionOpts = [
    [ActionType.INPUT, '填写输入 (input)'],
    [ActionType.CLICK, '点击按钮 (click)'],
    [ActionType.CHECK, '勾选/单选 (check)'],
    [ActionType.SELECT, '下拉选择 (select)'],
    [ActionType.KEYPRESS, '按键触发 (keypress)'],
    [ActionType.SCROLL, '滚动页面 (scroll)'],
    [ActionType.WAIT, '等待元素/延时 (wait)']
  ];
  const errorOpts = [
    [ErrorPolicy.STOP, '失败停止'],
    [ErrorPolicy.SKIP, '失败跳过'],
    [ErrorPolicy.RELOAD, '刷新重试']
  ];
  const condOpts = [
    [ConditionType.NONE, '无条件（始终执行）'],
    [ConditionType.EXISTS, '条件元素可见'],
    [ConditionType.NOT_EXISTS, '条件元素不存在/隐藏'],
    [ConditionType.VALUE_EQUALS, '元素值等于'],
    [ConditionType.VALUE_CONTAINS, '元素值包含'],
    [ConditionType.CHECKED, '复选框已勾选'],
    [ConditionType.UNCHECKED, '复选框未勾选'],
    [ConditionType.TEXT_CONTAINS, '元素文本包含']
  ];

  draftRule.steps.forEach((step, idx) => {
    const card = document.createElement('div');
    card.className = 'step-card';

    const top = document.createElement('div');
    top.className = 'step-top';
    const badge = document.createElement('span');
    badge.className = 'step-badge';
    badge.textContent = `STEP ${idx + 1}`;

    const ops = document.createElement('div');
    ops.className = 'step-ops';

    if (lastPick?.selector) {
      const pasteBtn = document.createElement('button');
      pasteBtn.type = 'button';
      pasteBtn.className = 'btn sm';
      pasteBtn.textContent = '填入拾取';
      pasteBtn.addEventListener('click', () => {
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

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'btn sm';
    upBtn.textContent = '上移';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => {
      [draftRule.steps[idx - 1], draftRule.steps[idx]] = [draftRule.steps[idx], draftRule.steps[idx - 1]];
      renderSteps();
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'btn sm';
    downBtn.textContent = '下移';
    downBtn.disabled = idx === draftRule.steps.length - 1;
    downBtn.addEventListener('click', () => {
      [draftRule.steps[idx + 1], draftRule.steps[idx]] = [draftRule.steps[idx], draftRule.steps[idx + 1]];
      renderSteps();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn sm danger';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', () => {
      draftRule.steps.splice(idx, 1);
      renderSteps();
    });

    ops.append(upBtn, downBtn, delBtn);
    top.append(badge, ops);

    const grid = document.createElement('div');
    grid.className = 'step-grid';

    const fAction = document.createElement('label');
    fAction.className = 'field';
    fAction.append(
      Object.assign(document.createElement('span'), { textContent: '操作类型' }),
      createSelect(actionOpts, step.action, (val) => {
        step.action = val;
        renderSteps();
      })
    );

    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.className = 'mono';
    selInput.value = step.selector;
    selInput.placeholder = SELECTOR_PLACEHOLDERS[step.selectorMode] || '';
    selInput.addEventListener('input', () => {
      step.selector = selInput.value;
    });

    const fMode = document.createElement('label');
    fMode.className = 'field';
    fMode.append(
      Object.assign(document.createElement('span'), { textContent: '定位方式' }),
      createGroupedSelectorSelect(step.selectorMode, (val) => {
        step.selectorMode = val;
        selInput.placeholder = SELECTOR_PLACEHOLDERS[val] || '';
      })
    );

    const fSel = document.createElement('label');
    fSel.className = 'field';
    fSel.append(Object.assign(document.createElement('span'), { textContent: '目标选择器 / 语义关键字' }), selInput);

    const fVal = document.createElement('label');
    fVal.className = 'field';
    if (step.action === ActionType.CHECK) {
      fVal.append(
        Object.assign(document.createElement('span'), { textContent: '勾选状态' }),
        createSelect(
          [
            ['true', '勾选 (checked)'],
            ['false', '取消勾选 (unchecked)']
          ],
          String(step.checked),
          (v) => {
            step.checked = v === 'true';
          }
        )
      );
    } else if (step.action === ActionType.CLICK || step.action === ActionType.WAIT) {
      const dummy = document.createElement('input');
      dummy.type = 'text';
      dummy.disabled = true;
      dummy.placeholder = step.action === ActionType.CLICK ? '点击操作无需填写值' : '等待目标元素或延时';
      fVal.append(Object.assign(document.createElement('span'), { textContent: '值' }), dummy);
    } else {
      const valInput = document.createElement('input');
      valInput.type = 'text';
      valInput.value = step.value;
      valInput.placeholder =
        step.action === ActionType.SELECT
          ? '选项 value 或文本'
          : step.action === ActionType.KEYPRESS
            ? 'Enter / Tab / Escape'
            : step.action === ActionType.SCROLL
              ? 'bottom / top / 像素值'
              : '支持 {{变量}} 与 {{$date}} {{$rand:6}}';
      valInput.addEventListener('input', () => {
        step.value = valInput.value;
      });
      fVal.append(Object.assign(document.createElement('span'), { textContent: '输入值 / 选项' }), valInput);
    }

    grid.append(fAction, fMode, fSel, fVal);

    const extra = document.createElement('div');
    extra.className = 'step-extra';

    const delayInput = document.createElement('input');
    delayInput.type = 'number';
    delayInput.min = '0';
    delayInput.value = String(step.delayMs);
    delayInput.addEventListener('input', () => {
      step.delayMs = Math.max(0, Number(delayInput.value) || 0);
    });
    const delayLabel = document.createElement('label');
    delayLabel.append(document.createTextNode('延时(ms)'), delayInput);

    const timeoutInput = document.createElement('input');
    timeoutInput.type = 'number';
    timeoutInput.min = '200';
    timeoutInput.step = '200';
    timeoutInput.value = String(step.waitTimeoutMs);
    timeoutInput.addEventListener('input', () => {
      step.waitTimeoutMs = Math.max(200, Number(timeoutInput.value) || 200);
    });
    const timeoutLabel = document.createElement('label');
    timeoutLabel.append(document.createTextNode('超时(ms)'), timeoutInput);

    const repeatInput = document.createElement('input');
    repeatInput.type = 'number';
    repeatInput.min = '1';
    repeatInput.max = '50';
    repeatInput.value = String(step.repeatCount ?? 1);
    repeatInput.addEventListener('input', () => {
      step.repeatCount = Math.min(50, Math.max(1, Number(repeatInput.value) || 1));
    });
    const repeatLabel = document.createElement('label');
    repeatLabel.append(document.createTextNode('重复'), repeatInput);

    const retryInput = document.createElement('input');
    retryInput.type = 'number';
    retryInput.min = '0';
    retryInput.max = '20';
    retryInput.value = String(step.retryCount ?? 0);
    retryInput.addEventListener('input', () => {
      step.retryCount = Math.min(20, Math.max(0, Number(retryInput.value) || 0));
    });
    const retryLabel = document.createElement('label');
    retryLabel.append(document.createTextNode('重试'), retryInput);

    const errSelect = createSelect(errorOpts, step.onError || ErrorPolicy.STOP, (val) => {
      step.onError = val;
      step.optional = val === ErrorPolicy.SKIP;
    });
    const errLabel = document.createElement('label');
    errLabel.append(document.createTextNode('失败策略'), errSelect);

    extra.append(delayLabel, timeoutLabel, repeatLabel, retryLabel, errLabel);

    const details = document.createElement('details');
    details.className = 'cond-box';
    if (step.when?.type && step.when.type !== ConditionType.NONE) {
      details.open = true;
    }
    const summary = document.createElement('summary');
    summary.textContent =
      step.when?.type && step.when.type !== ConditionType.NONE
        ? `前置条件：已启用 (${step.when.type})`
        : '前置条件（可选：按表单值或元素状态决定是否执行此步）';

    const condGrid = document.createElement('div');
    condGrid.className = 'cond-grid';

    const cType = createSelect(condOpts, step.when?.type || ConditionType.NONE, (val) => {
      step.when = { ...(step.when || {}), type: val };
      summary.textContent =
        val !== ConditionType.NONE ? `前置条件：已启用 (${val})` : '前置条件（可选）';
    });

    const cSel = document.createElement('input');
    cSel.type = 'text';
    cSel.className = 'mono';
    cSel.placeholder = '条件元素 CSS 或 XPath，如 #env-select';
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

    condGrid.append(cType, cSel, cVal);
    details.append(summary, condGrid);

    card.append(top, grid, extra, details);
    elStepsList.appendChild(card);
  });
}

async function renderInspectorLogs(ruleId) {
  elInspectorLogs.textContent = '';
  const all = await Store.getLogs();
  const mine = ruleId ? all.filter((l) => l.ruleId === ruleId).slice(0, 6) : [];
  if (mine.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted-text';
    empty.textContent = '当前规则暂无执行记录';
    elInspectorLogs.appendChild(empty);
    return;
  }
  for (const log of mine) {
    const item = document.createElement('div');
    item.className = 'mini-log-item';
    const head = document.createElement('div');
    head.className = 'mini-log-head';
    const pill = document.createElement('span');
    pill.className = `pill ${log.status === RunStatus.SUCCESS ? 'ok' : log.status === RunStatus.FAILED ? 'err' : ''}`;
    pill.textContent = log.status;
    const t = document.createElement('span');
    t.className = 'muted-text';
    t.textContent = new Date(log.time).toLocaleTimeString('zh-CN', { hour12: false });
    head.append(pill, t);
    const sum = document.createElement('div');
    sum.className = 'mini-log-summary';
    sum.textContent = log.summary || '-';
    item.append(head, sum);
    elInspectorLogs.appendChild(item);
  }
}

function bindEditor(rule) {
  draftRule = structuredClone(rule);
  elEditorEmpty.hidden = true;
  elForm.hidden = false;
  elErrors.hidden = true;

  document.getElementById('editor-title').textContent = draftRule.name;
  document.getElementById('editor-meta').textContent = `ID: ${draftRule.id}`;
  document.getElementById('f-enabled').checked = draftRule.enabled;
  document.getElementById('f-name').value = draftRule.name;
  document.getElementById('f-group').value = draftRule.group;
  document.getElementById('f-trigger').value = draftRule.triggerMode;
  document.getElementById('f-cooldown').value = String(draftRule.cooldownMs);
  document.getElementById('f-notes').value = draftRule.notes;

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

// Dynamic token chips click to copy
document.getElementById('token-chips').addEventListener('click', async (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  try {
    await navigator.clipboard.writeText(chip.dataset.token);
    notify(`已复制 ${chip.dataset.token}`);
  } catch {
    notify(`表达式：${chip.dataset.token}`);
  }
});

// Search, filter & tester
elSearch.addEventListener('input', renderSidebar);
elFilterGroup.addEventListener('change', renderSidebar);
elTesterInput.addEventListener('input', runUrlTester);

// Add rule
document.getElementById('btn-add-rule').addEventListener('click', async () => {
  const newRule = normalizeRule({
    id: makeId('rule'),
    name: '新建自动化规则',
    group: elFilterGroup.value || '默认分组',
    urlMatches: [{ type: MatchType.IP, pattern: '192.168.3.*:8080', note: '内网实例' }],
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
    useBtn.textContent = '导入预设';
    useBtn.addEventListener('click', async () => {
      const created = cloneRuleForInstance(tpl, { name: tpl.name });
      rules.unshift(created);
      await persistRules();
      selectRule(created.id);
      elTemplateDialog.close();
      notify(`已创建预设「${created.name}」`);
    });

    item.append(info, useBtn);
    list.appendChild(item);
  }
  elTemplateDialog.showModal();
});

document.getElementById('btn-close-template').addEventListener('click', () => {
  elTemplateDialog.close();
});

// Add URL rule / variable / step
document.getElementById('btn-add-url').addEventListener('click', () => {
  if (!draftRule) return;
  draftRule.urlMatches.push(normalizeUrlMatch({ type: MatchType.IP, pattern: '', note: '' }));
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
  notify('规则已保存');
});

// Clone rule
document.getElementById('btn-clone-rule').addEventListener('click', async () => {
  if (!draftRule) return;
  const copy = cloneRuleForInstance(draftRule);
  rules.unshift(copy);
  await persistRules();
  selectRule(copy.id);
  notify('已复制自动化，修改目标网址或变量后保存即可');
});

// Delete rule
document.getElementById('btn-delete-rule').addEventListener('click', () => {
  if (!draftRule) return;
  document.getElementById('delete-dialog-msg').textContent = `删除「${draftRule.name}」后无法撤销，确定继续吗？`;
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
  notify('规则已删除');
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
  notify('已导出 JSON 文件');
});

document.getElementById('btn-export-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(buildExportJson());
  notify('已复制规则 JSON 到剪贴板');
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

// Logs buttons
document.getElementById('btn-refresh-logs').addEventListener('click', renderLogs);
document.getElementById('btn-clear-logs').addEventListener('click', async () => {
  await Store.clearLogs();
  await renderLogs();
  await renderInspectorLogs(selectedId);
  notify('已清空执行日志');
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
  updateStatsAndGroups();
  renderSidebar();

  const params = new URLSearchParams(location.search);
  const editId = params.get('edit');
  if (editId && rules.some((r) => r.id === editId)) {
    selectRule(editId);
    history.replaceState(null, '', location.pathname);
    notify('已加载刚录制的规则，可继续调整后保存');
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
      urlMatches: [{ type: MatchType.PREFIX, pattern: newUrl.split('?')[0], note: '当前页面' }],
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
