let toastHost = null;
let dismissTimer = null;

export function showToast({ title, detail, tone = 'info', onPause = null }) {
  if (toastHost) {
    toastHost.remove();
    clearTimeout(dismissTimer);
  }

  toastHost = document.createElement('div');
  toastHost.id = 'autoflow-toast-host';
  const shadow = toastHost.attachShadow({ mode: 'open' });

  const accent =
    tone === 'success' ? '#16A34A' : tone === 'error' ? '#DC2626' : '#2563EB';

  const style = document.createElement('style');
  style.textContent = `
    .wrap {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 2147483647;
      background: #0F172A;
      color: #F8FAFC;
      border-left: 4px solid ${accent};
      border-radius: 10px;
      padding: 10px 14px;
      min-width: 240px;
      max-width: 360px;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.28);
      font: 13px/1.45 system-ui, -apple-system, sans-serif;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .title { font-weight: 600; color: #FFFFFF; }
    .detail { font-size: 12px; color: #CBD5E1; margin-top: 2px; word-break: break-word; }
    .btn {
      background: rgba(255,255,255,0.12);
      color: #F8FAFC;
      border: 0;
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover { background: rgba(255,255,255,0.22); }
  `;

  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  const body = document.createElement('div');
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = title;
  body.appendChild(t);
  if (detail) {
    const d = document.createElement('div');
    d.className = 'detail';
    d.textContent = detail;
    body.appendChild(d);
  }
  wrap.appendChild(body);

  if (onPause) {
    const btn = document.createElement('button');
    btn.className = 'btn';
    btn.textContent = '暂停本页';
    btn.addEventListener('click', () => {
      onPause();
      toastHost?.remove();
    });
    wrap.appendChild(btn);
  }

  shadow.append(style, wrap);
  document.documentElement.appendChild(toastHost);

  dismissTimer = setTimeout(() => {
    toastHost?.remove();
    toastHost = null;
  }, 4200);
}
