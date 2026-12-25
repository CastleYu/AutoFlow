import { ActionType, ConditionType, ErrorPolicy, SelectorMode } from '../shared/constants.js';
import { interpolate } from '../shared/matcher.js';

const CLICKABLE_QUERY =
  'button, a, input[type="submit"], input[type="button"], [role="button"], label, [role="option"], [role="menuitem"]';

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isVisible(el) {
  if (!el || !(el instanceof Element)) return false;
  const view = el.ownerDocument?.defaultView || window;
  const style = view.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

function getSearchDocs(rootDoc = document, out = []) {
  out.push(rootDoc);
  const frames = rootDoc.querySelectorAll('iframe');
  for (const frame of frames) {
    try {
      const childDoc = frame.contentDocument;
      if (childDoc && !out.includes(childDoc)) {
        getSearchDocs(childDoc, out);
      }
    } catch {
      // Cross-origin iframe: handled by content script running inside all_frames
    }
  }
  return out;
}

function queryInDoc(doc, raw, mode) {
  if (mode === SelectorMode.TEXT) {
    const candidates = Array.from(doc.querySelectorAll(CLICKABLE_QUERY)).filter(isVisible);
    const exact = candidates.find((el) => (el.textContent || el.value || '').trim() === raw);
    if (exact) return exact;
    return candidates.find((el) => (el.textContent || el.value || '').trim().includes(raw)) || null;
  }

  if (mode === SelectorMode.XPATH) {
    try {
      const snap = doc.evaluate(raw, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      let fallback = null;
      for (let i = 0; i < snap.snapshotLength; i++) {
        const node = snap.snapshotItem(i);
        if (node instanceof Element) {
          if (isVisible(node)) return node;
          if (!fallback) fallback = node;
        }
      }
      return fallback;
    } catch {
      return null;
    }
  }

  try {
    const all = Array.from(doc.querySelectorAll(raw));
    if (all.length === 0) return null;
    return all.find(isVisible) || all[0];
  } catch {
    return null;
  }
}

export function queryTarget(selector, mode = SelectorMode.CSS) {
  const raw = String(selector || '').trim();
  if (!raw) return null;

  for (const doc of getSearchDocs(document)) {
    const found = queryInDoc(doc, raw, mode);
    if (found) return found;
  }
  return null;
}

export function waitForTarget(selector, mode, timeoutMs = 5000) {
  const immediate = queryTarget(selector, mode);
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
      const found = queryTarget(selector, mode);
      if (found) finish(found);
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'hidden', 'class', 'style']
    });

    const timer = setTimeout(() => finish(queryTarget(selector, mode)), timeoutMs);
  });
}

function resolveValue(raw, variables = []) {
  const ctx = { url: location.href };
  const first = interpolate(raw, variables, ctx);
  // Allow variables themselves to embed dynamic tokens like {{$date}}
  return interpolate(first, variables, ctx);
}

export function evaluateCondition(when, variables = []) {
  if (!when || !when.type || when.type === ConditionType.NONE) return true;
  const sel = (when.selector || '').trim();
  const mode = sel.startsWith('/') || sel.startsWith('(') ? SelectorMode.XPATH : SelectorMode.CSS;
  const target = sel ? queryTarget(sel, mode) : null;
  const expected = resolveValue(when.value || '', variables);

  switch (when.type) {
    case ConditionType.EXISTS:
      return Boolean(target && isVisible(target));
    case ConditionType.NOT_EXISTS:
      return !target || !isVisible(target);
    case ConditionType.CHECKED:
      return Boolean(target && 'checked' in target && target.checked);
    case ConditionType.UNCHECKED:
      return Boolean(target && 'checked' in target && !target.checked);
    case ConditionType.VALUE_EQUALS:
      return Boolean(target && String(target.value ?? '') === expected);
    case ConditionType.VALUE_CONTAINS:
      return Boolean(target && String(target.value ?? '').includes(expected));
    case ConditionType.TEXT_CONTAINS:
      return Boolean(target && (target.textContent || '').includes(expected));
    default:
      return true;
  }
}

function setNativeValue(el, value) {
  const win = el.ownerDocument?.defaultView || window;
  const proto =
    el instanceof win.HTMLTextAreaElement
      ? win.HTMLTextAreaElement.prototype
      : el instanceof win.HTMLSelectElement
        ? win.HTMLSelectElement.prototype
        : win.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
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
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur?.();
    return;
  }
  setNativeValue(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  el.blur?.();
}

function selectOption(el, targetValue) {
  const win = el.ownerDocument?.defaultView || window;
  if (!(el instanceof win.HTMLSelectElement)) {
    throw new Error('目标元素不是 <select> 下拉框');
  }
  const opts = Array.from(el.options);
  const matched =
    opts.find((o) => o.value === targetValue) ||
    opts.find((o) => o.textContent.trim() === targetValue) ||
    opts.find((o) => o.textContent.trim().includes(targetValue));
  if (!matched) {
    throw new Error(`未找到匹配选项：${targetValue}`);
  }
  setNativeValue(el, matched.value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function setChecked(el, desired) {
  const win = el.ownerDocument?.defaultView || window;
  if (el instanceof win.HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    if (el.checked !== desired) {
      el.click();
      if (el.checked !== desired) {
        el.checked = desired;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return;
  }
  el.click();
}

function sendKeypress(el, keyName) {
  const target = el || document.activeElement || document.body;
  const key = keyName || 'Enter';
  target.focus?.();
  for (const type of ['keydown', 'keypress', 'keyup']) {
    target.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true }));
  }
  if (key === 'Enter' && target.form && typeof target.form.requestSubmit === 'function') {
    target.form.requestSubmit();
  }
}

function scrollTarget(el, val) {
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const v = String(val || '').trim().toLowerCase();
  if (v === 'top') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (v === 'bottom' || !v) {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  } else {
    const px = Number(v);
    window.scrollBy({ top: Number.isFinite(px) ? px : 500, behavior: 'smooth' });
  }
}

async function runStepOnce(step, variables) {
  if (step.action === ActionType.WAIT) {
    if (step.selector?.trim()) {
      const found = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs);
      if (!found) throw new Error(`等待元素超时：${step.selector}`);
    }
    if (step.delayMs > 0) await sleep(step.delayMs);
    return;
  }

  const val = resolveValue(step.value, variables);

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

  const el = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs);
  if (!el) {
    throw new Error(`未找到目标元素：${step.selector}`);
  }

  switch (step.action) {
    case ActionType.INPUT:
      fillElement(el, val);
      break;
    case ActionType.CHECK:
      setChecked(el, Boolean(step.checked));
      break;
    case ActionType.SELECT:
      selectOption(el, val);
      break;
    case ActionType.CLICK:
      el.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      el.click();
      break;
    case ActionType.KEYPRESS:
      sendKeypress(el, val);
      break;
    case ActionType.SCROLL:
      scrollTarget(el, val);
      break;
    default:
      throw new Error(`不支持的操作类型：${step.action}`);
  }

  if (step.delayMs > 0) {
    await sleep(step.delayMs);
  }
}

export async function executeStep(step, variables = []) {
  if (!evaluateCondition(step.when, variables)) {
    return { status: 'skipped', reason: '条件未满足' };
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
        return { status: 'skipped', reason: `${lastErr.message}（已跳过）` };
      }
      if (policy === ErrorPolicy.RELOAD) {
        return { status: 'reload', reason: lastErr.message };
      }
      throw lastErr;
    }
  }

  return { status: 'ok' };
}
