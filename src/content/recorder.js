import { ActionType, MatchType, MessageType, SelectorMode, TriggerMode } from '../shared/constants.js';
import { makeId, normalizeRule, normalizeStep } from '../shared/schema.js';
import { buildSelector } from './picker.js';

let stopRecorderFn = null;

export function isRecordingActive() {
  return Boolean(stopRecorderFn);
}

export function stopActionRecorder() {
  if (stopRecorderFn) stopRecorderFn();
}

export function startActionRecorder(onSaved) {
  if (stopRecorderFn) stopRecorderFn();

  const recordedSteps = [];
  const variables = [];
  let secretCounter = 0;

  const host = document.createElement('div');
  host.id = 'autoflow-recorder-host';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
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

  const bar = document.createElement('div');
  bar.className = 'bar';
  const dot = document.createElement('span');
  dot.className = 'dot';
  const text = document.createElement('span');
  text.textContent = 'AutoFlow 录制中';
  const countEl = document.createElement('span');
  countEl.className = 'count';
  countEl.textContent = '0 步';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn save';
  saveBtn.textContent = '停止并保存';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn cancel';
  cancelBtn.textContent = '取消';

  bar.append(dot, text, countEl, saveBtn, cancelBtn);
  shadow.append(style, bar);
  document.documentElement.appendChild(host);

  const updateCount = () => {
    countEl.textContent = `${recordedSteps.length} 步`;
  };

  const pushOrUpdateStep = (step) => {
    const last = recordedSteps[recordedSteps.length - 1];
    if (
      last &&
      last.action === step.action &&
      last.selector === step.selector &&
      step.action === ActionType.INPUT
    ) {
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

    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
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
      if (el instanceof HTMLInputElement && el.type === 'password') {
        secretCounter++;
        const key = secretCounter === 1 ? 'password' : `password_${secretCounter}`;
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
    const label = (el.textContent || el.value || '').trim();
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
    document.removeEventListener('change', onChange, true);
    document.removeEventListener('click', onClick, true);
    host.remove();
    stopRecorderFn = null;
  };

  saveBtn.addEventListener('click', async () => {
    cleanup();
    if (recordedSteps.length === 0) {
      onSaved?.(null);
      return;
    }
    const cleanUrl = location.href.split('?')[0];
    const rule = normalizeRule({
      id: makeId('rule'),
      name: `录制规则 · ${location.host}`,
      group: '录制生成',
      notes: `录制于 ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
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

  cancelBtn.addEventListener('click', () => {
    cleanup();
  });

  document.addEventListener('change', onChange, true);
  document.addEventListener('click', onClick, true);
  stopRecorderFn = cleanup;
}
