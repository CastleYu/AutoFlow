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
import { matchUrl } from '../shared/matcher.js';
import {
  cloneRuleForInstance,
  createScenarioTemplates,
  exportRulesPayload,
  importRulesPayload,
  makeId,
  normalizeRule,
  normalizeStep,
  validateRule
} from '../shared/schema.js';
import { Store } from '../shared/storage.js';

let rules = [];
let selectedId = null;
let draftRule = null;
let lastPick = null;

const elCards = document.getElementById('rule-cards');
const elSearch = document.getElementById('search-rules');
const elFilterGroup = document.getElementById('filter-group');
const elExportGroup = document.getElementById('export-group');
const elEditorEmpty = document.getElementById('editor-empty');
const elForm = document.getElementById('rule-form');
const elErrors = document.getElementById('form-errors');
const elVarsList = document.getElementById('vars-list');
const elStepsList = document.getElementById('steps-list');
const elToast = document.getElementById('page-toast');
const elTesterInput = document.getElementById('url-tester-input');
const elTesterResult = document.getElementById('url-tester-result');
const elTemplateDialog = document.getElementById('template-dialog');
const elDeleteDialog = document.getElementById('delete-dialog');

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
    return (
      r.name.toLowerCase().includes(kw) ||
      r.urlMatch.pattern.toLowerCase().includes(kw) ||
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
    const card = document.createElement('div');
    card.className = `rule-card ${rule.id === selectedId ? 'selected' : ''}`;
    card.addEventListener('click', () => selectRule(rule.id));

    const top = document.createElement('div');
    top.className = 'rule-card-top';
    const name = document.createElement('span');
    name.className = 'rule-card-name';
    name.textContent = rule.name;
    const status = document.createElement('span');
    status.className = `pill ${rule.enabled ? 'ok' : ''}`;
    status.textContent = rule.enabled ? '启用' : '停用';
    top.append(name, status);

    const pat = document.createElement('div');
    pat.className = 'rule-card-pattern mono';
    pat.textContent = rule.urlMatch.pattern || '(未设置网址规则)';

    const meta = document.createElement('div');
    meta.className = 'rule-card-meta';
    meta.textContent = `${rule.group} · ${rule.steps.length} 步 · ${
      rule.triggerMode === TriggerMode.AUTO ? '自动' : '手动'
    }`;

    card.append(top, pat, meta);
    elCards.appendChild(card);
  }
}

function runUrlTester() {
  const testUrl = elTesterInput.value.trim();
  if (!testUrl) {
    elTesterResult.textContent = '等待测试';
    elTesterResult.className = 'tester-result';
    return;
  }
  const hit = matchUrl(testUrl, {
    type: document.getElementById('f-match-type').value,
    pattern: document.getElementById('f-match-pattern').value
  });
  elTesterResult.textContent = hit ? '匹配成功' : '不匹配';
  elTesterResult.className = `tester-result ${hit ? 'hit' : 'miss'}`;
}

function renderVariables() {
  elVarsList.textContent = '';
  if (!draftRule) return;
  if (draftRule.variables.length === 0) {
    const p = document.createElement('div');
    p.className = 'muted-text';
    p.textContent = '暂无变量。多实例登录场景可将 username、password 设为变量，方便复制规则后只改账密。';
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
    valInput.placeholder = '变量值';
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

function renderSteps() {
  elStepsList.textContent = '';
  if (!draftRule) return;

  const actionOpts = [
    [ActionType.INPUT, '填写输入 (input)'],
    [ActionType.CHECK, '勾选/单选 (check)'],
    [ActionType.SELECT, '下拉选择 (select)'],
    [ActionType.CLICK, '点击按钮 (click)'],
    [ActionType.KEYPRESS, '按键触发 (keypress)'],
    [ActionType.SCROLL, '滚动页面 (scroll)'],
    [ActionType.WAIT, '等待元素/延时 (wait)']
  ];
  const modeOpts = [
    [SelectorMode.CSS, 'CSS 选择器'],
    [SelectorMode.XPATH, 'XPath 路径'],
    [SelectorMode.TEXT, '按钮/文本匹配']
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
    badge.textContent = `步骤 ${idx + 1}`;

    const ops = document.createElement('div');
    ops.className = 'step-ops';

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

    const fMode = document.createElement('label');
    fMode.className = 'field';
    fMode.append(
      Object.assign(document.createElement('span'), { textContent: '定位方式' }),
      createSelect(modeOpts, step.selectorMode, (val) => {
        step.selectorMode = val;
      })
    );

    const fSel = document.createElement('label');
    fSel.className = 'field';
    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.className = 'mono';
    selInput.value = step.selector;
    selInput.placeholder =
      step.selectorMode === SelectorMode.TEXT
        ? '按钮文本，如 登录 / 确认'
        : step.selectorMode === SelectorMode.XPATH
          ? 'XPath，如 //button[contains(text(),"登录")]'
          : 'CSS 选择器，如 #username';
    selInput.addEventListener('input', () => {
      step.selector = selInput.value;
    });
    fSel.append(Object.assign(document.createElement('span'), { textContent: '目标选择器 / 文本' }), selInput);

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
      dummy.placeholder = step.action === ActionType.CLICK ? '点击操作无需填写值' : '等待元素出现或延时';
      fVal.append(Object.assign(document.createElement('span'), { textContent: '值' }), dummy);
    } else {
      const valInput = document.createElement('input');
      valInput.type = 'text';
      valInput.value = step.value;
      valInput.placeholder =
        step.action === ActionType.SELECT
          ? '选项 value 或文本'
          : step.action === ActionType.KEYPRESS
            ? '按键名，如 Enter / Tab / Escape'
            : step.action === ActionType.SCROLL
              ? 'bottom / top / 像素值（有选择器时可留空）'
              : '支持 {{变量}} 及 {{$date}} {{$rand:6}} {{$query:id}}';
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
    delayLabel.append(document.createTextNode('步后延时(ms)'), delayInput);

    const timeoutInput = document.createElement('input');
    timeoutInput.type = 'number';
    timeoutInput.min = '200';
    timeoutInput.step = '200';
    timeoutInput.value = String(step.waitTimeoutMs);
    timeoutInput.addEventListener('input', () => {
      step.waitTimeoutMs = Math.max(200, Number(timeoutInput.value) || 200);
    });
    const timeoutLabel = document.createElement('label');
    timeoutLabel.append(document.createTextNode('等待超时(ms)'), timeoutInput);

    const repeatInput = document.createElement('input');
    repeatInput.type = 'number';
    repeatInput.min = '1';
    repeatInput.max = '50';
    repeatInput.value = String(step.repeatCount ?? 1);
    repeatInput.addEventListener('input', () => {
      step.repeatCount = Math.min(50, Math.max(1, Number(repeatInput.value) || 1));
    });
    const repeatLabel = document.createElement('label');
    repeatLabel.append(document.createTextNode('重复次数'), repeatInput);

    const retryInput = document.createElement('input');
    retryInput.type = 'number';
    retryInput.min = '0';
    retryInput.max = '20';
    retryInput.value = String(step.retryCount ?? 0);
    retryInput.addEventListener('input', () => {
      step.retryCount = Math.min(20, Math.max(0, Number(retryInput.value) || 0));
    });
    const retryLabel = document.createElement('label');
    retryLabel.append(document.createTextNode('失败重试'), retryInput);

    const errSelect = createSelect(errorOpts, step.onError || ErrorPolicy.STOP, (val) => {
      step.onError = val;
      step.optional = val === ErrorPolicy.SKIP;
    });
    errSelect.style.width = 'auto';
    const errLabel = document.createElement('label');
    errLabel.append(document.createTextNode('失败策略'), errSelect);

    extra.append(delayLabel, timeoutLabel, repeatLabel, retryLabel, errLabel);

    // Optional Condition <details>
    const details = document.createElement('details');
    details.className = 'cond-box';
    if (step.when?.type && step.when.type !== ConditionType.NONE) {
      details.open = true;
    }
    const summary = document.createElement('summary');
    summary.textContent =
      step.when?.type && step.when.type !== ConditionType.NONE
        ? `前置条件：已启用 (${step.when.type})`
        : '配置前置条件（可选：按表单选择决定是否执行此步）';

    const condGrid = document.createElement('div');
    condGrid.className = 'cond-grid';

    const cType = createSelect(condOpts, step.when?.type || ConditionType.NONE, (val) => {
      step.when = { ...(step.when || {}), type: val };
      summary.textContent =
        val !== ConditionType.NONE ? `前置条件：已启用 (${val})` : '配置前置条件（可选）';
    });

    const cSel = document.createElement('input');
    cSel.type = 'text';
    cSel.className = 'mono';
    cSel.placeholder = '条件检查的 CSS 选择器，如 #env-select';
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

  document.getElementById('editor-title').textContent = `编辑规则 · ${draftRule.name}`;
  document.getElementById('f-enabled').checked = draftRule.enabled;
  document.getElementById('f-name').value = draftRule.name;
  document.getElementById('f-group').value = draftRule.group;
  document.getElementById('f-trigger').value = draftRule.triggerMode;
  document.getElementById('f-cooldown').value = String(draftRule.cooldownMs);
  document.getElementById('f-notes').value = draftRule.notes;
  document.getElementById('f-match-type').value = draftRule.urlMatch.type;
  document.getElementById('f-match-pattern').value = draftRule.urlMatch.pattern;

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

// Tabs switching
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'logs') renderLogs();
  });
});

// Header settings
document.getElementById('set-global-enabled').addEventListener('change', async (e) => {
  await Store.saveSettings({ globalEnabled: e.target.checked });
  notify(e.target.checked ? '已启用全局自动执行' : '已暂停全局自动执行');
});

document.getElementById('set-show-toast').addEventListener('change', async (e) => {
  await Store.saveSettings({ showToast: e.target.checked });
});

// Search & filter
elSearch.addEventListener('input', renderSidebar);
elFilterGroup.addEventListener('change', renderSidebar);

// URL tester
elTesterInput.addEventListener('input', runUrlTester);
document.getElementById('f-match-type').addEventListener('change', runUrlTester);
document.getElementById('f-match-pattern').addEventListener('input', runUrlTester);

// Add rule
document.getElementById('btn-add-rule').addEventListener('click', async () => {
  const newRule = normalizeRule({
    id: makeId('rule'),
    name: '新建自动化规则',
    group: elFilterGroup.value || '默认分组',
    urlMatch: { type: MatchType.WILDCARD, pattern: 'http://192.168.*.*/*' },
    steps: [normalizeStep({ action: ActionType.INPUT, selector: '#username', value: '' })]
  });
  rules.unshift(newRule);
  await persistRules();
  selectRule(newRule.id);
});

// Templates modal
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
    useBtn.textContent = '使用模板';
    useBtn.addEventListener('click', async () => {
      const created = cloneRuleForInstance(tpl, { name: tpl.name });
      rules.unshift(created);
      await persistRules();
      selectRule(created.id);
      elTemplateDialog.close();
      notify(`已从模板创建「${created.name}」`);
    });

    item.append(info, useBtn);
    list.appendChild(item);
  }
  elTemplateDialog.showModal();
});

document.getElementById('btn-close-template').addEventListener('click', () => {
  elTemplateDialog.close();
});

// Add variable / step
document.getElementById('btn-add-var').addEventListener('click', () => {
  if (!draftRule) return;
  draftRule.variables.push({ key: '', value: '', secret: false });
  renderVariables();
});

document.getElementById('btn-add-step').addEventListener('click', () => {
  if (!draftRule) return;
  draftRule.steps.push(normalizeStep({ action: ActionType.CLICK, selectorMode: SelectorMode.TEXT, selector: '' }));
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
    urlMatch: {
      type: document.getElementById('f-match-type').value,
      pattern: document.getElementById('f-match-pattern').value
    },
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

// Clone rule for new intranet instance
document.getElementById('btn-clone-rule').addEventListener('click', async () => {
  if (!draftRule) return;
  const copy = cloneRuleForInstance(draftRule);
  rules.unshift(copy);
  await persistRules();
  selectRule(copy.id);
  notify('已复制规则，请修改目标网址与变量后保存');
});

// Delete rule with native <dialog> confirmation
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
  updateGroupSelects();
  renderSidebar();

  // Support quick-create (?newUrl=...) or open recorded rule (?edit=...)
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
    const created = normalizeRule({
      id: makeId('rule'),
      name: `规则 · ${new URL(newUrl).host}`,
      group: '当前站点',
      urlMatch: { type: MatchType.PREFIX, pattern: newUrl.split('?')[0] },
      steps: [normalizeStep({ action: ActionType.INPUT, selector: '', value: '' })]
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
