import { icon } from './icons.js';
import { interpolate } from '../shared/matcher.js';

let activeMenu = null;
let activeTrigger = null;

export function closeDropdown() {
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
  if (activeTrigger) {
    activeTrigger.classList.remove('open');
    activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger = null;
  }
}

document.addEventListener('pointerdown', (e) => {
  if (!activeMenu) return;
  if (activeMenu.contains(e.target) || activeTrigger?.contains(e.target)) return;
  closeDropdown();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && activeMenu) closeDropdown();
});

window.addEventListener('resize', closeDropdown);
window.addEventListener('scroll', closeDropdown, true);

/**
 * Custom styled dropdown with optional groups, icons, and 1-line descriptions.
 * items: [{ value, label, desc?, icon?, group?, tone? }]
 */
export function createCustomSelect({ items, value, onChange, className = '', tip = '' }) {
  let current = value;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = `cs-trigger ${className}`.trim();
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (tip) trigger.dataset.tip = tip;

  const renderTrigger = () => {
    const found = items.find((it) => it.value === current) || items[0];
    trigger.textContent = '';
    if (found?.icon) {
      trigger.appendChild(icon(found.icon, 13, 2));
    }
    const labelSpan = document.createElement('span');
    labelSpan.className = 'cs-label';
    labelSpan.textContent = found?.label ?? '';
    const caret = icon('chevronDown', 12, 2.1);
    caret.classList.add('cs-caret');
    trigger.append(labelSpan, caret);
  };

  renderTrigger();

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    if (activeTrigger === trigger) {
      closeDropdown();
      return;
    }
    closeDropdown();

    const menu = document.createElement('div');
    menu.className = 'cs-menu';
    menu.setAttribute('role', 'listbox');

    let lastGroup = null;
    for (const item of items) {
      if (item.group && item.group !== lastGroup) {
        lastGroup = item.group;
        const header = document.createElement('div');
        header.className = 'cs-group-title';
        header.textContent = item.group;
        menu.appendChild(header);
      }

      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = `cs-option ${item.value === current ? 'selected' : ''}`;
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', String(item.value === current));
      if (item.desc) opt.dataset.tip = item.desc;

      const left = document.createElement('span');
      left.className = 'cs-opt-icon';
      if (item.icon) left.appendChild(icon(item.icon, 13, 2));

      const t = document.createElement('span');
      t.className = 'cs-opt-title';
      t.textContent = item.label;

      const checkWrap = document.createElement('span');
      checkWrap.className = 'cs-opt-check';
      if (item.value === current) checkWrap.appendChild(icon('check', 13, 2.4));

      opt.append(left, t, checkWrap);
      opt.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const prev = current;
        current = item.value;
        renderTrigger();
        closeDropdown();
        if (prev !== current) onChange(current);
      });
      menu.appendChild(opt);
    }

    document.body.appendChild(menu);
    const rect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < Math.min(menuRect.height, 260) && rect.top > spaceBelow;

    const leftPos = Math.min(Math.max(8, rect.left), window.innerWidth - menuRect.width - 8);
    const topPos = openUp
      ? Math.max(8, rect.top - menuRect.height - 4)
      : Math.min(window.innerHeight - menuRect.height - 8, rect.bottom + 4);

    menu.style.left = `${leftPos}px`;
    menu.style.top = `${topPos}px`;
    menu.style.minWidth = `${Math.max(rect.width, 178)}px`;
    menu.classList.add(openUp ? 'open-up' : 'open-down');

    trigger.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    activeMenu = menu;
    activeTrigger = trigger;
  });

  trigger.setValue = (v) => {
    current = v;
    renderTrigger();
  };

  return trigger;
}

/**
 * Global snappy floating tooltip for any element with [data-tip].
 */
export function initTooltipEngine() {
  const tipEl = document.createElement('div');
  tipEl.className = 'af-tooltip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.hidden = true;
  document.body.appendChild(tipEl);

  let showTimer = null;
  let currentTarget = null;

  const hide = () => {
    clearTimeout(showTimer);
    currentTarget = null;
    tipEl.classList.remove('visible');
    tipEl.hidden = true;
  };

  const position = (el) => {
    const rect = el.getBoundingClientRect();
    tipEl.hidden = false;
    const tr = tipEl.getBoundingClientRect();
    const gap = 7;
    let top = rect.top - tr.height - gap;
    let placement = 'top';
    if (top < 8) {
      top = rect.bottom + gap;
      placement = 'bottom';
    }
    let left = rect.left + rect.width / 2 - tr.width / 2;
    left = Math.min(Math.max(8, left), window.innerWidth - tr.width - 8);
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${top}px`;
    tipEl.dataset.placement = placement;
    requestAnimationFrame(() => tipEl.classList.add('visible'));
  };

  document.addEventListener('pointerover', (e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    if (!el || !el.dataset.tip) {
      if (currentTarget) hide();
      return;
    }
    if (el === currentTarget) return;
    clearTimeout(showTimer);
    currentTarget = el;
    tipEl.textContent = el.dataset.tip;
    showTimer = setTimeout(() => {
      if (currentTarget === el && document.contains(el)) {
        position(el);
      }
    }, 140);
  });

  document.addEventListener('pointerout', (e) => {
    if (!currentTarget) return;
    const next = e.relatedTarget instanceof Element ? e.relatedTarget.closest('[data-tip]') : null;
    if (next !== currentTarget) hide();
  });

  document.addEventListener('pointerdown', hide, true);
  window.addEventListener('scroll', hide, true);
}

const TOKEN_RE = /\{\{\s*([a-zA-Z0-9_.:$-]+)\s*\}\}/g;

const BUILTIN_DYNAMIC_RE = /^(\$date|\$time|\$timestamp|\$host|\$rand(:\d+)?|\$query:[a-zA-Z0-9_.-]+)$/;

/**
 * Wraps a standard <input> with a clickable token-pill overlay for active variables
 * ({{var}} present in getVariables() or built-in {{$date}} / {{$rand:6}} etc.).
 * Clicking or focusing seamlessly reveals the real native <input> for full editability.
 */
export function createTokenInput({
  value = '',
  placeholder = '',
  className = '',
  getVariables = () => [],
  allowRuleVars = true,
  onInput
}) {
  const wrap = document.createElement('div');
  wrap.className = `token-field ${className}`.trim();

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'token-native-input';
  input.value = value;
  input.placeholder = placeholder;

  const overlay = document.createElement('div');
  overlay.className = 'token-overlay';

  const renderOverlay = () => {
    const text = input.value || '';
    const vars = getVariables() || [];
    const varMap = new Map();
    for (const v of vars) {
      if (v && v.key) varMap.set(v.key, v);
    }

    let hasActiveToken = false;
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    TOKEN_RE.lastIndex = 0;
    let match;

    while ((match = TOKEN_RE.exec(text)) !== null) {
      const [raw, key] = match;
      const isDynamic = BUILTIN_DYNAMIC_RE.test(key);
      const ruleVar = allowRuleVars ? varMap.get(key) : null;

      if (!isDynamic && !ruleVar) {
        continue;
      }

      hasActiveToken = true;
      if (match.index > lastIdx) {
        frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
      }

      const pill = document.createElement('span');
      if (isDynamic) {
        pill.className = 'var-pill dynamic';
        const preview = interpolate(raw, [], { url: location.href });
        pill.dataset.tip = `动态变量 ${key} → 当前值：${preview || '(随网址变化)'}（点击可编辑）`;
        pill.append(icon('sparkles', 11, 2.1), document.createTextNode(key));
      } else {
        pill.className = `var-pill ${ruleVar.secret ? 'secret' : 'rule'}`;
        const preview = ruleVar.secret
          ? '••••••••（敏感变量）'
          : interpolate(ruleVar.value || '', vars, { url: location.href }) || '(空值)';
        pill.dataset.tip = `变量 ${key} = ${preview}（点击可编辑）`;
        if (ruleVar.secret) pill.appendChild(icon('lock', 10, 2.2));
        pill.appendChild(document.createTextNode(key));
      }

      frag.appendChild(pill);
      lastIdx = match.index + raw.length;
    }

    if (!hasActiveToken) {
      wrap.classList.remove('has-tokens');
      overlay.textContent = '';
      return;
    }

    if (lastIdx < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx)));
    }
    overlay.textContent = '';
    overlay.appendChild(frag);
    wrap.classList.add('has-tokens');
  };

  overlay.addEventListener('click', () => {
    wrap.classList.add('editing');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });

  input.addEventListener('focus', () => {
    wrap.classList.add('editing');
  });

  input.addEventListener('blur', () => {
    wrap.classList.remove('editing');
    renderOverlay();
  });

  input.addEventListener('input', () => {
    onInput?.(input.value);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.blur();
    }
  });

  wrap.append(input, overlay);
  wrap.input = input;
  wrap.refreshTokens = renderOverlay;
  renderOverlay();
  return wrap;
}
