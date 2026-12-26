import { icon } from './icons.js';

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

      const left = document.createElement('span');
      left.className = 'cs-opt-icon';
      if (item.icon) left.appendChild(icon(item.icon, 14, 2));

      const body = document.createElement('span');
      body.className = 'cs-opt-body';
      const t = document.createElement('span');
      t.className = 'cs-opt-title';
      t.textContent = item.label;
      body.appendChild(t);
      if (item.desc) {
        const d = document.createElement('span');
        d.className = 'cs-opt-desc';
        d.textContent = item.desc;
        body.appendChild(d);
      }

      const checkWrap = document.createElement('span');
      checkWrap.className = 'cs-opt-check';
      if (item.value === current) checkWrap.appendChild(icon('check', 13, 2.4));

      opt.append(left, body, checkWrap);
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
