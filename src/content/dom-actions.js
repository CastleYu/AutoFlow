import { ActionType, ConditionType, ErrorPolicy, SelectorMode } from '../shared/constants.js';
import { interpolate } from '../shared/matcher.js';

const CLICKABLE_QUERY =
  'button, a, input[type="submit"], input[type="button"], [role="button"], .ant-btn, .el-button, label, [role="option"], [role="menuitem"]';

const BUTTON_ONLY_QUERY =
  'button, a, input[type="submit"], input[type="button"], [role="button"], .ant-btn, .el-button';

const FORM_CONTROL_QUERY =
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select, [contenteditable="true"], .el-select__wrapper, .ant-select-selector, mat-select, nz-select, [role="combobox"]';

const SPECIFIC_OPTION_QUERY =
  '.el-select-dropdown__item, .ant-select-item-option, nz-option-item, mat-option, .arco-select-option, .n-base-select-option';
const GENERIC_OPTION_QUERY = '[role="option"], .dropdown-item';

function normalizeCjkSpaces(str) {
  return String(str || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1');
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isVisible(el) {
  if (!el || el.nodeType !== 1) return false;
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
      // Cross-origin iframe handled by all_frames content script
    }
  }
  return out;
}

function getLabelText(el) {
  const raw = (el.textContent || el.value || el.getAttribute?.('aria-label') || '')
    .replace(/\s+/g, ' ')
    .trim();
  return normalizeCjkSpaces(raw);
}

function queryByPlaceholder(doc, keyword, exactOnly = false) {
  const lower = keyword.toLowerCase();
  const candidates = Array.from(doc.querySelectorAll('input[placeholder], textarea[placeholder]')).filter(isVisible);
  const exact = candidates.find((el) => (el.getAttribute('placeholder') || '').trim().toLowerCase() === lower);
  if (exact) return exact;
  if (exactOnly) return null;
  return (
    candidates.find((el) => (el.getAttribute('placeholder') || '').toLowerCase().includes(lower)) ||
    null
  );
}

function queryAfterLabel(doc, keyword, exactOnly = false) {
  const lower = keyword.toLowerCase();
  const norm = (t) => t.replace(/[:：*]+$/, '').trim().toLowerCase();

  // 1. Standard <label> elements (for="id" or wrapped control)
  const labels = Array.from(doc.querySelectorAll('label')).filter(isVisible);
  const matchLabel = (pred) => labels.find((lb) => pred(getLabelText(lb)));
  const matchedLabel =
    matchLabel((t) => norm(t) === lower) ||
    (!exactOnly ? matchLabel((t) => t.toLowerCase().includes(lower)) : null);

  if (matchedLabel) {
    if (matchedLabel.control && isVisible(matchedLabel.control)) return matchedLabel.control;
    const forId = matchedLabel.getAttribute('for');
    if (forId) {
      const byId = doc.getElementById(forId);
      if (byId && isVisible(byId)) return byId;
    }
    const inner = matchedLabel.querySelector(FORM_CONTROL_QUERY);
    if (inner && isVisible(inner)) return inner;
  }

  // 2. Semantic title/label nodes (prioritize real form labels before generic span/div; skip nav/link/button)
  const labelPriority = (el) => {
    const t = el.tagName.toLowerCase();
    if (t === 'label' || t === 'mat-label' || t === 'nz-form-label' || t === 'th' || t === 'dt') return 0;
    return 1;
  };
  const titleCandidates = Array.from(
    doc.querySelectorAll('label, mat-label, nz-form-label, th, td, dt, span, div, p, h1, h2, h3, h4, h5, h6')
  )
    .filter(
      (el) =>
        isVisible(el) &&
        !el.matches(FORM_CONTROL_QUERY) &&
        !el.closest('nav, aside, a, button, [role="navigation"]')
    )
    .map((el) => ({ el, text: getLabelText(el), prio: labelPriority(el) }))
    .filter(({ text }) => {
      if (text.length === 0 || text.length > 60) return false;
      return exactOnly ? norm(text) === lower : text.toLowerCase().includes(lower);
    })
    .sort((a, b) => a.prio - b.prio || a.text.length - b.text.length);

  for (const { el } of titleCandidates) {
    // Check immediate sibling or nearest form-row container
    const container =
      el.closest('.ant-form-item, .el-form-item, mat-form-field, nz-form-item, .form-group, .field, tr, li, dl') ||
      el.parentElement;
    if (container) {
      const controls = Array.from(container.querySelectorAll(FORM_CONTROL_QUERY)).filter(isVisible);
      const after = controls.find(
        (ctrl) => (el.compareDocumentPosition(ctrl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      );
      if (after) return after;
      if (controls.length > 0) return controls[0];
    }

    // Fallback: next visible form control in document order
    const allControls = Array.from(doc.querySelectorAll(FORM_CONTROL_QUERY)).filter(isVisible);
    const nextInDoc = allControls.find(
      (ctrl) => (el.compareDocumentPosition(ctrl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    );
    if (nextInDoc) return nextInDoc;
  }

  return null;
}

function queryByButtonText(doc, keyword, exactOnly) {
  const target = normalizeCjkSpaces(keyword);
  const candidates = Array.from(doc.querySelectorAll(CLICKABLE_QUERY)).filter(isVisible);
  const exact = candidates.find((el) => getLabelText(el) === target);
  if (exact) return exact;
  if (exactOnly) return null;
  return candidates.find((el) => getLabelText(el).includes(target)) || null;
}

function queryParentTextButton(doc, raw, exactOnly = false) {
  // Syntax A: "父容器文本 >> 按钮文本"
  if (raw.includes('>>')) {
    const [parentText, btnText] = raw.split('>>').map((s) => normalizeCjkSpaces(s));
    if (parentText) {
      const containers = Array.from(doc.querySelectorAll('dialog, section, article, tr, li, div, form'))
        .filter((el) => isVisible(el) && getLabelText(el).includes(parentText))
        .sort((a, b) => getLabelText(a).length - getLabelText(b).length);

      for (const box of containers) {
        const btns = Array.from(box.querySelectorAll(BUTTON_ONLY_QUERY)).filter(isVisible);
        if (btns.length === 0) continue;
        if (!btnText) return btns[0];
        const exact = btns.find((b) => getLabelText(b) === btnText);
        if (exact) return exact;
        if (exactOnly) continue;
        const partial = btns.find((b) => getLabelText(b).includes(btnText));
        if (partial) return partial;
      }
    }
    return null;
  }

  // Syntax B: "文本" -> find inner text element and climb to its parent button
  const target = normalizeCjkSpaces(raw);
  const allEls = Array.from(doc.querySelectorAll('*'))
    .filter((el) => {
      if (!isVisible(el)) return false;
      const t = getLabelText(el);
      return exactOnly ? t === target : t.includes(target);
    })
    .sort((a, b) => getLabelText(a).length - getLabelText(b).length);

  for (const el of allEls) {
    const parentBtn = el.closest(BUTTON_ONLY_QUERY);
    if (parentBtn && isVisible(parentBtn)) {
      return parentBtn;
    }
  }

  for (const el of allEls) {
    const childBtn = Array.from(el.querySelectorAll(BUTTON_ONLY_QUERY)).find(isVisible);
    if (childBtn) return childBtn;
  }

  return null;
}

function queryInDoc(doc, raw, mode, exactOnly = false) {
  switch (mode) {
    case SelectorMode.PLACEHOLDER:
      return queryByPlaceholder(doc, raw, exactOnly);
    case SelectorMode.LABEL_AFTER:
      return queryAfterLabel(doc, raw, exactOnly);
    case SelectorMode.TEXT_EXACT:
      return queryByButtonText(doc, raw, true);
    case SelectorMode.TEXT_CONTAINS:
    case SelectorMode.TEXT:
      return queryByButtonText(doc, raw, exactOnly);
    case SelectorMode.PARENT_TEXT_BUTTON:
      return queryParentTextButton(doc, raw, exactOnly);
    case SelectorMode.XPATH: {
      try {
        const snap = doc.evaluate(raw, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        let fallback = null;
      for (let i = 0; i < snap.snapshotLength; i++) {
        const node = snap.snapshotItem(i);
        if (node && node.nodeType === 1) {
          if (isVisible(node)) return node;
          if (!fallback) fallback = node;
        }
      }
        return fallback;
      } catch {
        return null;
      }
    }
    case SelectorMode.CSS:
    default: {
      try {
        const all = Array.from(doc.querySelectorAll(raw));
        if (all.length === 0) return null;
        return all.find(isVisible) || all[0];
      } catch {
        return null;
      }
    }
  }
}

export function queryTarget(selector, mode = SelectorMode.CSS, exactOnly = false) {
  const raw = String(selector || '').trim();
  if (!raw) return null;

  for (const doc of getSearchDocs(document)) {
    const found = queryInDoc(doc, raw, mode, exactOnly);
    if (found) return found;
  }
  return null;
}

export function waitForTarget(selector, mode, timeoutMs = 5000, exactOnly = false) {
  const immediate = queryTarget(selector, mode, exactOnly);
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
      const found = queryTarget(selector, mode, exactOnly);
      if (found) finish(found);
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'hidden', 'class', 'style']
    });

    const timer = setTimeout(() => finish(queryTarget(selector, mode, exactOnly)), timeoutMs);
  });
}

function resolveValue(raw, variables = []) {
  const ctx = { url: location.href };
  const first = interpolate(raw, variables, ctx);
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

async function selectOption(el, targetValue) {
  const win = el.ownerDocument?.defaultView || window;
  const doc = el.ownerDocument || document;
  const target = normalizeCjkSpaces(targetValue);

  if (el instanceof win.HTMLSelectElement) {
    const opts = Array.from(el.options);
    const matched =
      opts.find((o) => o.value === targetValue) ||
      opts.find((o) => normalizeCjkSpaces(o.textContent) === target) ||
      opts.find((o) => normalizeCjkSpaces(o.textContent).includes(target));
    if (!matched) {
      throw new Error(`未找到匹配选项：${targetValue}`);
    }
    setNativeValue(el, matched.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }

  // Support custom dropdowns (Element Plus / Ant Design / Angular Material / NG-ZORRO / Arco / Naive UI)
  const isReactAntSelect = Boolean(el.closest('.ant-select')) && !el.closest('nz-select');
  const trigger =
    el.closest(
      '.el-select__wrapper, .el-select, mat-select, nz-select, .ant-select-selector, .ant-select, .arco-select, [role="combobox"]'
    ) || el;
  trigger.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  if (isReactAntSelect) {
    // React Ant Design (rc-select) toggles on mousedown; firing click right after would close it
    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  } else {
    trigger.click();
  }

  const findVisibleOption = () => {
    for (const q of [SPECIFIC_OPTION_QUERY, GENERIC_OPTION_QUERY]) {
      const items = Array.from(doc.querySelectorAll(q)).filter(
        (o) => isVisible(o) && !o.closest('.ant-select-dropdown-hidden')
      );
      const found =
        items.find((o) => getLabelText(o) === target) ||
        items.find((o) => getLabelText(o).includes(target));
      if (found) return found;
    }
    return null;
  };

  let opt = null;
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    opt = findVisibleOption();
    if (opt) break;
    await sleep(80);
  }
  if (!opt) {
    throw new Error(`未找到自定义下拉选项：${targetValue}`);
  }
  opt.click();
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
  const inner = el.querySelector?.('input[type="checkbox"], input[type="radio"]');
  if (inner) {
    if (inner.checked !== desired) el.click();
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
  const exactOnly = Boolean(step.exactMatch || step.selectorMode === SelectorMode.TEXT_EXACT);

  if (step.action === ActionType.WAIT) {
    if (step.selector?.trim()) {
      const found = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs, exactOnly);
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

  const el = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs, exactOnly);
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
      await selectOption(el, val);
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
