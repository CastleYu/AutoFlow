import {
  ActionType,
  ConditionType,
  ErrorPolicy,
  MessageType,
  ScreenshotMode,
  SelectorMode
} from '../shared/constants.js';
import { interpolate } from '../shared/matcher.js';

const CLICKABLE_QUERY = [
  'button',
  'a',
  'input[type="submit"]',
  'input[type="button"]',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="option"]',
  '[role="menuitem"]',
  '.ant-btn',
  '.el-button',
  '.arco-btn',
  '.t-button',
  '.n-button',
  '.ivu-btn',
  '.v-btn',
  '.MuiButton-root',
  '.p-button',
  '.semi-button',
  'label'
].join(', ');

const BUTTON_ONLY_QUERY = [
  'button',
  'a',
  'input[type="submit"]',
  'input[type="button"]',
  '[role="button"]',
  '.ant-btn',
  '.el-button',
  '.arco-btn',
  '.t-button',
  '.n-button',
  '.ivu-btn',
  '.v-btn',
  '.MuiButton-root',
  '.p-button',
  '.semi-button'
].join(', ');

const FORM_CONTROL_QUERY = [
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[role="combobox"]',
  '[role="switch"]',
  '[aria-haspopup="listbox"]',
  '.el-select__wrapper',
  '.ant-select-selector',
  '.arco-select-view',
  '.t-select__wrap',
  '.n-base-selection',
  '.ivu-select-selection',
  '.v-select .v-field',
  '.MuiSelect-select',
  '.p-select',
  '.p-dropdown',
  '.semi-select',
  'mat-select',
  'nz-select'
].join(', ');

const FORM_CONTAINER_QUERY = [
  '.ant-form-item',
  '.el-form-item',
  '.arco-form-item',
  '.t-form__item',
  '.n-form-item',
  '.ivu-form-item',
  '.v-input',
  '.MuiFormControl-root',
  '.p-field',
  '.chakra-form-control',
  '.semi-form-field',
  'mat-form-field',
  'nz-form-item',
  '.form-group',
  '.field',
  'tr',
  'li',
  'dl'
].join(', ');

const CUSTOM_SELECT_TRIGGER_QUERY = [
  '.el-select__wrapper',
  '.el-select',
  'mat-select',
  'nz-select',
  '.ant-select-selector',
  '.ant-select',
  '.arco-select-view',
  '.arco-select',
  '.t-select__wrap',
  '.t-select',
  '.n-base-selection',
  '.ivu-select-selection',
  '.v-select .v-field',
  '.MuiSelect-select',
  '.p-select',
  '.p-dropdown',
  '.semi-select',
  '[role="combobox"]',
  '[aria-haspopup="listbox"]'
].join(', ');

const SPECIFIC_OPTION_QUERY = [
  '.el-select-dropdown__item',
  '.ant-select-item-option',
  'nz-option-item',
  'mat-option',
  '.arco-select-option',
  '.t-select-option',
  '.n-base-select-option',
  '.ivu-select-item',
  '.v-list-item',
  '.MuiMenuItem-root',
  '.p-select-option',
  '.p-dropdown-item',
  '.semi-select-option'
].join(', ');

const GENERIC_OPTION_QUERY = '[role="option"], [data-radix-collection-item], .dropdown-item';

const HIDDEN_DROPDOWN_ANCESTORS =
  '.ant-select-dropdown-hidden, .el-select-dropdown[style*="display: none"], [aria-hidden="true"]';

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

/**
 * Collects document, accessible same-origin iframes, and open Shadow DOM roots
 * (Lit, Shoelace, Ionic, Fluent UI, SAP UI5, custom Web Components).
 */
function collectRoots(root, out, maxRoots = 400) {
  if (!root || out.length >= maxRoots || out.includes(root)) return;
  out.push(root);

  const frames = root.querySelectorAll?.('iframe') || [];
  for (const frame of frames) {
    if (out.length >= maxRoots) break;
    try {
      if (frame.contentDocument) collectRoots(frame.contentDocument, out, maxRoots);
    } catch {
      // Cross-origin iframe handled by all_frames content script
    }
  }

  // Scan for open shadowRoots (skip icon-only custom elements for speed)
  const walkerRoot = root.body || root;
  if (walkerRoot && typeof walkerRoot.querySelectorAll === 'function') {
    const all = walkerRoot.querySelectorAll('*');
    for (let i = 0; i < all.length && out.length < maxRoots; i++) {
      const el = all[i];
      if (!el.shadowRoot) continue;
      if (el.tagName.endsWith('-ICON')) continue;
      collectRoots(el.shadowRoot, out, maxRoots);
    }
  }
}

function getSearchRoots() {
  const out = [];
  collectRoots(document, out);
  return out;
}

function getLabelText(el) {
  const raw = (el.textContent || el.value || el.getAttribute?.('aria-label') || '')
    .replace(/\s+/g, ' ')
    .trim();
  return normalizeCjkSpaces(raw);
}

function queryByPlaceholder(root, keyword, exactOnly = false) {
  const lower = keyword.toLowerCase();
  const candidates = Array.from(root.querySelectorAll('input[placeholder], textarea[placeholder]')).filter(isVisible);
  const exact = candidates.find((el) => (el.getAttribute('placeholder') || '').trim().toLowerCase() === lower);
  if (exact) return exact;
  if (exactOnly) return null;
  return (
    candidates.find((el) => (el.getAttribute('placeholder') || '').toLowerCase().includes(lower)) ||
    null
  );
}

function queryAfterLabel(root, keyword, exactOnly = false) {
  const lower = keyword.toLowerCase();
  const norm = (t) => t.replace(/[:：*]+$/, '').trim().toLowerCase();

  // 1. Standard <label> elements (for="id" or wrapped control)
  const labels = Array.from(root.querySelectorAll('label')).filter(
    (lb) => isVisible(lb) && !lb.closest('nav, aside, [role="navigation"]')
  );
  const matchLabel = (pred) => labels.find((lb) => pred(getLabelText(lb)));
  const matchedLabel =
    matchLabel((t) => norm(t) === lower) ||
    (!exactOnly ? matchLabel((t) => t.toLowerCase().includes(lower)) : null);

  if (matchedLabel) {
    if (matchedLabel.control && isVisible(matchedLabel.control)) return matchedLabel.control;
    const forId = matchedLabel.getAttribute('for');
    if (forId && typeof root.getElementById === 'function') {
      const byId = root.getElementById(forId);
      if (byId && isVisible(byId)) return byId;
    }
    const inner = matchedLabel.querySelector(FORM_CONTROL_QUERY);
    if (inner && isVisible(inner)) return inner;
  }

  // 2. Semantic title/label nodes (prioritize real form labels; skip nav/link/button)
  const labelPriority = (el) => {
    const t = el.tagName.toLowerCase();
    if (t === 'label' || t === 'mat-label' || t === 'nz-form-label' || t === 'th' || t === 'dt') return 0;
    return 1;
  };
  const titleCandidates = Array.from(
    root.querySelectorAll('label, mat-label, nz-form-label, th, td, dt, span, div, p, h1, h2, h3, h4, h5, h6')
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
    const container = el.closest(FORM_CONTAINER_QUERY) || el.parentElement;
    if (container) {
      const controls = Array.from(container.querySelectorAll(FORM_CONTROL_QUERY)).filter(isVisible);
      const after = controls.find(
        (ctrl) => (el.compareDocumentPosition(ctrl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      );
      if (after) return after;
      if (controls.length > 0) return controls[0];
    }

    const allControls = Array.from(root.querySelectorAll(FORM_CONTROL_QUERY)).filter(isVisible);
    const nextInDoc = allControls.find(
      (ctrl) => (el.compareDocumentPosition(ctrl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    );
    if (nextInDoc) return nextInDoc;
  }

  return null;
}

function queryByButtonText(root, keyword, exactOnly) {
  const target = normalizeCjkSpaces(keyword);
  const candidates = Array.from(root.querySelectorAll(CLICKABLE_QUERY)).filter(isVisible);
  const exact = candidates.find((el) => getLabelText(el) === target);
  if (exact) return exact;
  if (exactOnly) return null;
  return candidates.find((el) => getLabelText(el).includes(target)) || null;
}

function queryParentTextButton(root, raw, exactOnly = false) {
  if (raw.includes('>>')) {
    const [parentText, btnText] = raw.split('>>').map((s) => normalizeCjkSpaces(s));
    if (parentText) {
      const containers = Array.from(root.querySelectorAll('dialog, section, article, tr, li, div, form'))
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

  const target = normalizeCjkSpaces(raw);
  const allEls = Array.from(root.querySelectorAll('*'))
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

function queryInRoot(root, raw, mode, exactOnly = false) {
  switch (mode) {
    case SelectorMode.PLACEHOLDER:
      return queryByPlaceholder(root, raw, exactOnly);
    case SelectorMode.LABEL_AFTER:
      return queryAfterLabel(root, raw, exactOnly);
    case SelectorMode.TEXT_EXACT:
      return queryByButtonText(root, raw, true);
    case SelectorMode.TEXT_CONTAINS:
    case SelectorMode.TEXT:
      return queryByButtonText(root, raw, exactOnly);
    case SelectorMode.PARENT_TEXT_BUTTON:
      return queryParentTextButton(root, raw, exactOnly);
    case SelectorMode.XPATH: {
      const ownerDoc = root.nodeType === 9 ? root : root.ownerDocument;
      if (!ownerDoc || typeof ownerDoc.evaluate !== 'function') return null;
      try {
        const snap = ownerDoc.evaluate(raw, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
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
        const all = Array.from(root.querySelectorAll(raw));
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

  for (const root of getSearchRoots()) {
    const found = queryInRoot(root, raw, mode, exactOnly);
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

  const isTargetChecked = (el) => {
    if (!el) return false;
    if ('checked' in el) return Boolean(el.checked);
    if (el.getAttribute('aria-checked') === 'true') return true;
    const inner = el.querySelector?.('input[type="checkbox"], input[type="radio"]');
    return Boolean(inner?.checked);
  };

  switch (when.type) {
    case ConditionType.EXISTS:
      return Boolean(target && isVisible(target));
    case ConditionType.NOT_EXISTS:
      return !target || !isVisible(target);
    case ConditionType.CHECKED:
      return isTargetChecked(target);
    case ConditionType.UNCHECKED:
      return Boolean(target) && !isTargetChecked(target);
    case ConditionType.VALUE_EQUALS:
      return Boolean(target && String(target.value ?? getLabelText(target)) === expected);
    case ConditionType.VALUE_CONTAINS:
      return Boolean(target && String(target.value ?? getLabelText(target)).includes(expected));
    case ConditionType.TEXT_CONTAINS:
      return Boolean(target && getLabelText(target).includes(expected));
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
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    el.blur?.();
    return;
  }
  setNativeValue(el, value);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value }));
  el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  el.blur?.();
}

async function selectOption(el, targetValue) {
  const win = el.ownerDocument?.defaultView || window;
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
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    return;
  }

  // Custom dropdown trigger across React/Vue/Angular/Web Component libraries
  const isMousedownToggle =
    (Boolean(el.closest('.ant-select')) && !el.closest('nz-select')) ||
    Boolean(el.closest('.MuiSelect-select'));

  const trigger = el.closest(CUSTOM_SELECT_TRIGGER_QUERY) || el;
  trigger.scrollIntoView?.({ block: 'center', behavior: 'instant' });

  if (isMousedownToggle) {
    // React Ant Design (rc-select) & MUI Select open on mousedown (click right after can close it)
    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true, button: 0 }));
  } else {
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 }));
    trigger.click();
  }

  const findVisibleOption = () => {
    const roots = getSearchRoots();
    for (const q of [SPECIFIC_OPTION_QUERY, GENERIC_OPTION_QUERY]) {
      for (const root of roots) {
        const items = Array.from(root.querySelectorAll(q)).filter(
          (o) => isVisible(o) && !o.closest(HIDDEN_DROPDOWN_ANCESTORS)
        );
        const found =
          items.find((o) => getLabelText(o) === target) ||
          items.find((o) => getLabelText(o).includes(target));
        if (found) return found;
      }
    }
    return null;
  };

  let opt = null;
  const deadline = Date.now() + 2200;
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
        el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      }
    }
    return;
  }

  // ARIA checkbox / switch / radio (Radix UI, shadcn/ui, Headless UI, AntD/Element Switch)
  const ariaChecked = el.getAttribute?.('aria-checked');
  if (ariaChecked === 'true' || ariaChecked === 'false') {
    if ((ariaChecked === 'true') !== desired) el.click();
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
    target.dispatchEvent(new KeyboardEvent(type, { key, code: key, bubbles: true, composed: true, cancelable: true }));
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

function sanitizeScreenshotName(rawName) {
  const base = String(rawName || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_');
  const name = base || `autoflow-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  return name.toLowerCase().endsWith('.png') ? name : `${name}.png`;
}

function triggerImageDownload(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = sanitizeScreenshotName(filename);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 200);
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('截图图像解码失败'));
    img.src = dataUrl;
  });
}

async function captureVisibleTabPng() {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    throw new Error('当前环境不支持扩展原生截图（需在 Chrome 扩展上下文中运行）');
  }
  const resp = await chrome.runtime.sendMessage({ type: MessageType.CAPTURE_VISIBLE_TAB });
  if (!resp?.ok || !resp.dataUrl) {
    throw new Error(resp?.error || '页面截图失败');
  }
  return resp.dataUrl;
}

async function captureElementPng(el) {
  el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
  await sleep(140);
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    throw new Error('目标元素尺寸为空，无法截图');
  }

  const rawUrl = await captureVisibleTabPng();
  const img = await loadImage(rawUrl);
  const dpr = img.naturalWidth / Math.max(1, window.innerWidth);

  const sx = Math.max(0, Math.round(rect.left * dpr));
  const sy = Math.max(0, Math.round(rect.top * dpr));
  const sw = Math.min(img.naturalWidth - sx, Math.max(1, Math.round(rect.width * dpr)));
  const sh = Math.min(img.naturalHeight - sy, Math.max(1, Math.round(rect.height * dpr)));

  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return canvas.toDataURL('image/png');
}

async function captureFullScrollPng(containerEl) {
  const MAX_CANVAS_HEIGHT = 16000;
  // Scrollable container element mode (if user specified a scrollable container selector)
  if (containerEl && containerEl.scrollHeight > containerEl.clientHeight + 4) {
    containerEl.scrollIntoView({ behavior: 'instant', block: 'nearest' });
    await sleep(120);
    const origTop = containerEl.scrollTop;
    const totalH = Math.min(containerEl.scrollHeight, MAX_CANVAS_HEIGHT);
    const viewH = Math.max(1, containerEl.clientHeight);
    const rect = containerEl.getBoundingClientRect();
    let canvas = null;
    let ctx = null;
    let dpr = window.devicePixelRatio || 1;

    try {
      let y = 0;
      let first = true;
      while (y < totalH) {
        containerEl.scrollTop = y;
        await sleep(first ? 160 : 540);
        first = false;
        const actualY = containerEl.scrollTop;
        const rawUrl = await captureVisibleTabPng();
        const img = await loadImage(rawUrl);
        if (!canvas) {
          dpr = img.naturalWidth / Math.max(1, window.innerWidth);
          canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(rect.width * dpr));
          canvas.height = Math.max(1, Math.round(totalH * dpr));
          ctx = canvas.getContext('2d');
        }
        const sx = Math.max(0, Math.round(rect.left * dpr));
        const sy = Math.max(0, Math.round(rect.top * dpr));
        const sw = Math.min(img.naturalWidth - sx, canvas.width);
        const drawH = Math.min(viewH, totalH - actualY);
        const sh = Math.min(img.naturalHeight - sy, Math.max(1, Math.round(drawH * dpr)));
        ctx.drawImage(img, sx, sy, sw, sh, 0, Math.round(actualY * dpr), sw, sh);
        if (actualY + viewH >= totalH - 2) break;
        const nextY = actualY + viewH;
        if (nextY <= y) break;
        y = nextY;
      }
      return canvas ? canvas.toDataURL('image/png') : await captureVisibleTabPng();
    } finally {
      containerEl.scrollTop = origTop;
    }
  }

  // Whole-document full-page scroll stitching
  const origX = window.scrollX;
  const origY = window.scrollY;
  const docEl = document.documentElement;
  const totalH = Math.min(
    Math.max(docEl.scrollHeight, document.body?.scrollHeight || 0, window.innerHeight),
    MAX_CANVAS_HEIGHT
  );
  const viewH = Math.max(1, window.innerHeight);

  if (totalH <= viewH + 2) {
    return captureVisibleTabPng();
  }

  let canvas = null;
  let ctx = null;
  let dpr = window.devicePixelRatio || 1;

  try {
    let y = 0;
    let first = true;
    while (y < totalH) {
      window.scrollTo({ top: y, left: origX, behavior: 'instant' });
      // Chrome captureVisibleTab rate limit is ~2 calls/sec; throttle smoothly
      await sleep(first ? 160 : 540);
      first = false;
      const actualY = Math.round(window.scrollY);
      const rawUrl = await captureVisibleTabPng();
      const img = await loadImage(rawUrl);
      if (!canvas) {
        dpr = img.naturalWidth / Math.max(1, window.innerWidth);
        canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = Math.max(img.naturalHeight, Math.round(totalH * dpr));
        ctx = canvas.getContext('2d');
      }
      const destY = Math.min(canvas.height - img.naturalHeight, Math.round(actualY * dpr));
      ctx.drawImage(img, 0, Math.max(0, destY));
      if (actualY + viewH >= totalH - 2) break;
      const nextY = actualY + viewH;
      if (nextY <= y) break;
      y = nextY;
    }
    return canvas ? canvas.toDataURL('image/png') : await captureVisibleTabPng();
  } finally {
    window.scrollTo({ top: origY, left: origX, behavior: 'instant' });
  }
}

async function performScreenshot(el, mode, filename) {
  let dataUrl;
  if (mode === ScreenshotMode.ELEMENT) {
    if (!el) throw new Error('元素截图需要指定目标元素');
    dataUrl = await captureElementPng(el);
  } else if (mode === ScreenshotMode.FULL_PAGE) {
    dataUrl = await captureFullScrollPng(el || null);
  } else {
    dataUrl = await captureVisibleTabPng();
  }
  triggerImageDownload(dataUrl, filename);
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

  if (step.action === ActionType.SCREENSHOT) {
    const shotMode = step.screenshotMode || ScreenshotMode.VIEWPORT;
    let targetEl = null;
    if (step.selector?.trim()) {
      targetEl = await waitForTarget(step.selector, step.selectorMode, step.waitTimeoutMs, exactOnly);
      if (!targetEl && shotMode === ScreenshotMode.ELEMENT) {
        throw new Error(`未找到截图目标元素：${step.selector}`);
      }
    } else if (shotMode === ScreenshotMode.ELEMENT) {
      throw new Error('元素截图缺少目标选择器');
    }
    await performScreenshot(targetEl, shotMode, val);
    if (step.delayMs > 0) await sleep(step.delayMs);
    return;
  }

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
