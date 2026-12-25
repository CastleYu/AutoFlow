import { MessageType } from '../shared/constants.js';

function escapeCss(val) {
  return CSS.escape ? CSS.escape(val) : String(val).replace(/([^\w-])/g, '\\$1');
}

function isUnique(selector) {
  try {
    return document.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
}

export function buildXPath(el) {
  if (!el || !(el instanceof Element)) return '';
  if (el.id && !/\d{5,}/.test(el.id)) {
    return `//*[@id="${el.id.replace(/"/g, '\\"')}"]`;
  }
  const parts = [];
  let cur = el;
  while (cur && cur.nodeType === Node.ELEMENT_NODE && cur.tagName.toLowerCase() !== 'html') {
    const tag = cur.tagName.toLowerCase();
    if (cur.id && !/\d{5,}/.test(cur.id)) {
      parts.unshift(`//*[@id="${cur.id.replace(/"/g, '\\"')}"]`);
      return parts.join('/');
    }
    let idx = 1;
    let sib = cur.previousElementSibling;
    while (sib) {
      if (sib.tagName === cur.tagName) idx++;
      sib = sib.previousElementSibling;
    }
    parts.unshift(`${tag}[${idx}]`);
    cur = cur.parentElement;
  }
  return '/' + parts.join('/');
}

export function buildSelector(el) {
  if (!el || !(el instanceof Element)) return '';

  if (el.id && !/\d{5,}/.test(el.id)) {
    const idSel = `#${escapeCss(el.id)}`;
    if (isUnique(idSel)) return idSel;
  }

  const tag = el.tagName.toLowerCase();

  for (const attr of ['data-testid', 'name', 'aria-label', 'placeholder']) {
    const val = el.getAttribute(attr);
    if (val) {
      const sel = `${tag}[${attr}="${val.replace(/"/g, '\\"')}"]`;
      if (isUnique(sel)) return sel;
    }
  }

  if (tag === 'input' && el.type) {
    const sel = `input[type="${el.type}"]`;
    if (isUnique(sel)) return sel;
  }

  const parts = [];
  let cur = el;
  while (cur && cur.nodeType === Node.ELEMENT_NODE && parts.length < 4) {
    let part = cur.tagName.toLowerCase();
    if (cur.id && !/\d{5,}/.test(cur.id)) {
      parts.unshift(`#${escapeCss(cur.id)}`);
      break;
    }
    const parent = cur.parentElement;
    if (parent) {
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
      if (sameTag.length > 1) {
        part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
      }
    }
    parts.unshift(part);
    const candidate = parts.join(' > ');
    if (isUnique(candidate)) return candidate;
    cur = parent;
  }

  return parts.join(' > ');
}

let activeCleanup = null;

export function startElementPicker(onPicked) {
  if (activeCleanup) activeCleanup();

  const host = document.createElement('div');
  host.id = 'autoflow-picker-host';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    .box {
      position: fixed;
      pointer-events: none;
      border: 2px solid #2563EB;
      background: rgba(37, 99, 235, 0.14);
      border-radius: 4px;
      z-index: 2147483646;
      transition: all 40ms ease-out;
    }
    .banner {
      position: fixed;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      background: #0F172A;
      color: #F8FAFC;
      padding: 8px 14px;
      border-radius: 999px;
      font: 13px/1.4 system-ui, -apple-system, sans-serif;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
      z-index: 2147483647;
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: 90vw;
    }
    .code {
      color: #93C5FD;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 48vw;
    }
    .hint { color: #94A3B8; font-size: 12px; }
  `;

  const box = document.createElement('div');
  box.className = 'box';
  const banner = document.createElement('div');
  banner.className = 'banner';
  const label = document.createElement('span');
  label.textContent = 'AutoFlow 拾取中';
  const code = document.createElement('span');
  code.className = 'code';
  code.textContent = '移动鼠标到目标元素并点击';
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = 'ESC 取消';
  banner.append(label, code, hint);
  shadow.append(style, box, banner);
  document.documentElement.appendChild(host);

  let currentEl = null;

  const onMove = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === host || host.contains(el)) return;
    currentEl = el;
    const rect = el.getBoundingClientRect();
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    code.textContent = buildSelector(el);
  };

  const cleanup = () => {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    host.remove();
    activeCleanup = null;
  };

  const onClick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const el = currentEl || document.elementFromPoint(e.clientX, e.clientY);
    cleanup();
    if (!el) return;

    const selector = buildSelector(el);
    const xpath = buildXPath(el);
    const text = (el.textContent || el.value || '').trim().slice(0, 40);
    const tag = el.tagName.toLowerCase();
    try {
      await navigator.clipboard.writeText(selector);
    } catch {
      // Clipboard may require focus
    }
    const payload = { selector, xpath, text, tag };
    chrome.runtime.sendMessage({ type: MessageType.ELEMENT_PICKED, payload }).catch(() => {});
    onPicked?.(payload);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    }
  };

  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  activeCleanup = cleanup;
}
