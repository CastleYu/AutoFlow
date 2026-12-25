import { Limits, MessageType, RunStatus, TriggerMode } from '../shared/constants.js';
import { findMatchingRules } from '../shared/matcher.js';
import { Store } from '../shared/storage.js';
import { executeStep } from './dom-actions.js';
import { startElementPicker } from './picker.js';
import { isRecordingActive, startActionRecorder, stopActionRecorder } from './recorder.js';
import { showToast } from './toast.js';

const lastRunByRule = new Map();
let pagePaused = false;
let lastHref = location.href;
let isRunning = false;

async function recordLog(entry) {
  try {
    await chrome.runtime.sendMessage({
      type: MessageType.RECORD_LOG,
      payload: entry
    });
  } catch {
    // Extension context invalidated
  }
}

function tryGuardedReload(ruleId) {
  const key = `af_reloads_${ruleId}`;
  const count = Number(sessionStorage.getItem(key) || '0');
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
    return { status: RunStatus.SKIPPED, reason: '冷却保护中' };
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
      if (res.status === 'skipped') {
        skipCount++;
      } else if (res.status === 'reload') {
        reloaded = tryGuardedReload(rule.id);
        errors.push(`步骤 ${i + 1}: ${res.reason}${reloaded ? '（即将刷新重试）' : '（已达最大刷新次数）'}`);
        break;
      } else {
        okCount++;
      }
    } catch (err) {
      errors.push(`步骤 ${i + 1}: ${err?.message || String(err)}`);
      break;
    }
  }

  if (errors.length === 0) {
    try {
      sessionStorage.removeItem(`af_reloads_${rule.id}`);
    } catch {
      // Ignore restricted frame storage
    }
  }

  const status =
    errors.length > 0
      ? okCount > 0
        ? RunStatus.PARTIAL
        : RunStatus.FAILED
      : okCount === 0 && skipCount > 0
        ? RunStatus.SKIPPED
        : RunStatus.SUCCESS;

  const summary =
    errors.length > 0
      ? errors[0]
      : `完成 ${okCount} 步${skipCount > 0 ? `，跳过 ${skipCount} 步` : ''}`;

  await recordLog({
    id: `log_${now.toString(36)}`,
    time: new Date().toISOString(),
    url: location.href,
    ruleId: rule.id,
    ruleName: rule.name,
    trigger: manual ? TriggerMode.MANUAL : TriggerMode.AUTO,
    status,
    summary
  });

  if (showNotice && window === window.top) {
    const tone = status === RunStatus.FAILED ? 'error' : status === RunStatus.SUCCESS ? 'success' : 'info';
    showToast({
      title: `AutoFlow · ${rule.name}`,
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
            sendResponse({ ok: false, error: '未找到规则' });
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
              title: '已拾取元素选择器',
              detail: `${picked.selector}（已复制到剪贴板）`,
              tone: 'success'
            });
          });
          sendResponse({ ok: true });
          break;
        }
        case MessageType.START_RECORDER: {
          if (window !== window.top) return;
          startActionRecorder((savedRule) => {
            showToast({
              title: savedRule ? '录制已保存为新规则' : '录制已取消',
              detail: savedRule ? `${savedRule.name}（共 ${savedRule.steps.length} 步）` : '未记录任何操作步骤',
              tone: savedRule ? 'success' : 'info'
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
          sendResponse({ ok: false, error: 'Unsupported action' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});

let urlTimer = null;
function handlePossibleUrlChange() {
  if (location.href === lastHref) return;
  lastHref = location.href;
  chrome.runtime.sendMessage({ type: MessageType.UPDATE_BADGE }).catch(() => {});
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    runAutoRules();
  }, 350);
}

window.addEventListener('popstate', handlePossibleUrlChange);
window.addEventListener('hashchange', handlePossibleUrlChange);

const spaObserver = new MutationObserver(() => {
  if (location.href !== lastHref) {
    handlePossibleUrlChange();
  }
});
spaObserver.observe(document.documentElement, { childList: true, subtree: true });

runAutoRules();
