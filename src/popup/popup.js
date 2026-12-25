import { MessageType, TriggerMode } from '../shared/constants.js';
import { findMatchingRules } from '../shared/matcher.js';
import { Store } from '../shared/storage.js';

const elGlobal = document.getElementById('global-enabled');
const elUrl = document.getElementById('current-url');
const elBadge = document.getElementById('match-badge');
const elList = document.getElementById('rule-list');
const elEmpty = document.getElementById('empty-state');
const elRunAll = document.getElementById('btn-run-all');
const elPickBar = document.getElementById('pick-bar');
const elLastPick = document.getElementById('last-pick-code');
const elStatus = document.getElementById('status-bar');

let activeTab = null;

function setStatus(msg) {
  elStatus.textContent = msg;
  elStatus.hidden = !msg;
  if (msg) {
    setTimeout(() => {
      elStatus.hidden = true;
    }, 3000);
  }
}

async function sendToTab(message) {
  if (!activeTab?.id) throw new Error('无可用标签页');
  return await chrome.tabs.sendMessage(activeTab.id, message);
}

function renderRules(matched) {
  elList.textContent = '';
  const enabledCount = matched.filter((r) => r.enabled).length;
  elBadge.textContent = `${enabledCount} 条已启用`;
  elEmpty.hidden = matched.length > 0;
  elRunAll.hidden = enabledCount === 0;

  for (const rule of matched) {
    const card = document.createElement('div');
    card.className = 'rule-item';

    const info = document.createElement('div');
    info.className = 'rule-info';

    const name = document.createElement('div');
    name.className = 'rule-name';
    name.textContent = rule.name;

    const sub = document.createElement('div');
    sub.className = 'rule-sub';

    const groupPill = document.createElement('span');
    groupPill.className = 'pill';
    groupPill.textContent = rule.group;

    const modePill = document.createElement('span');
    modePill.className = `pill ${rule.triggerMode === TriggerMode.AUTO ? 'auto' : ''}`;
    modePill.textContent = rule.triggerMode === TriggerMode.AUTO ? '自动' : '手动';

    const stepsText = document.createElement('span');
    stepsText.textContent = `${rule.steps.length} 步`;

    sub.append(groupPill, modePill, stepsText);
    info.append(name, sub);

    const ops = document.createElement('div');
    ops.className = 'rule-ops';

    const runBtn = document.createElement('button');
    runBtn.className = 'btn-mini';
    runBtn.type = 'button';
    runBtn.textContent = '执行';
    runBtn.addEventListener('click', async () => {
      try {
        const res = await sendToTab({ type: MessageType.RUN_RULE, ruleId: rule.id });
        setStatus(res?.result?.summary || '已触发执行');
      } catch {
        setStatus('无法连接当前页面，请刷新页面后重试');
      }
    });

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = rule.enabled;
    toggle.title = '启用或停用规则';
    toggle.addEventListener('change', async () => {
      const all = await Store.getRules();
      const next = all.map((r) => (r.id === rule.id ? { ...r, enabled: toggle.checked } : r));
      await Store.saveRules(next);
      await init();
    });

    ops.append(runBtn, toggle);
    card.append(info, ops);
    elList.appendChild(card);
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  const settings = await Store.getSettings();
  elGlobal.checked = settings.globalEnabled;

  const url = activeTab?.url || '';
  elUrl.textContent = url || '当前页面不支持自动化';
  elUrl.title = url;

  const lastPick = await Store.getLastPick();
  if (lastPick?.selector) {
    elPickBar.hidden = false;
    elLastPick.textContent = lastPick.selector;
  } else {
    elPickBar.hidden = true;
  }

  const rules = await Store.getRules();
  const matched = findMatchingRules(url, rules, { onlyEnabled: false });
  renderRules(matched);
}

elGlobal.addEventListener('change', async () => {
  await Store.saveSettings({ globalEnabled: elGlobal.checked });
  setStatus(elGlobal.checked ? '已开启全局自动执行' : '已暂停全局自动执行');
});

document.getElementById('btn-record').addEventListener('click', async () => {
  try {
    await sendToTab({ type: MessageType.START_RECORDER });
    window.close();
  } catch {
    setStatus('当前页面不支持录制（请切换到 http/https 页面）');
  }
});

document.getElementById('btn-pick').addEventListener('click', async () => {
  try {
    await sendToTab({ type: MessageType.START_PICKER });
    window.close();
  } catch {
    setStatus('当前页面不支持拾取（请切换到 http/https 页面）');
  }
});

document.getElementById('btn-new-rule').addEventListener('click', () => {
  const url = activeTab?.url || '';
  const target = chrome.runtime.getURL(`options/options.html?newUrl=${encodeURIComponent(url)}`);
  chrome.tabs.create({ url: target });
});

document.getElementById('btn-open-options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById('btn-copy-pick').addEventListener('click', async () => {
  const text = elLastPick.textContent;
  if (!text) return;
  await navigator.clipboard.writeText(text);
  setStatus('已复制选择器');
});

elRunAll.addEventListener('click', async () => {
  try {
    const res = await sendToTab({ type: MessageType.RUN_MATCHED });
    setStatus(`已执行 ${res?.count || 0} 条匹配规则`);
  } catch {
    setStatus('无法连接当前页面，请刷新页面后重试');
  }
});

init();
