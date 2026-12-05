// ---- alerts and toasts: tab title badge + desktop notification when the tab is hidden ----
export function createAlerts({ hasDom, state, ledgerApi, realHidden, getUiShell }) {
  const badges = new Map();
  const TITLE_RE = /^⚠ [^·]*· /;
  function applyTitle() {
    if (!hasDom || state.unloaded) return;
    const base = document.title.replace(TITLE_RE, '');
    const want = badges.size ? '⚠ ' + [...badges.values()].join(', ') + ' · ' + base : base;
    if (document.title !== want) document.title = want;
  }
  let titleTimer = 0;
  function syncTitleTimer() {
    if (!hasDom || state.unloaded) return;
    if (badges.size > 0 && !titleTimer) titleTimer = setInterval(applyTitle, 2000);
    else if (badges.size === 0 && titleTimer) { clearInterval(titleTimer); titleTimer = 0; }
  }
  function setBadge(mod, text) { if (text) badges.set(mod, text); else badges.delete(mod); applyTitle(); syncTitleTimer(); }
  const notifyPerm = () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  async function askNotify() {
    if (typeof Notification === 'undefined') return 'unsupported';
    try { return await Notification.requestPermission(); } catch { return 'denied'; }
  }
  function notify(mod, title, body = '') {
    ledgerApi.add(mod, 'alert', title + (body ? ': ' + body : ''));
    if (hasDom && notifyPerm() === 'granted' && realHidden()) {
      try { new Notification(title, { body, tag: 'idlecorp-' + mod }); } catch { }
    }
  }

  let toastBox = null;
  const toasts = [];
  function toast(text, opts) {
    const o = typeof opts === 'string' ? { kind: opts } : opts || {};
    console.log('[idleCore] ' + text);
    if (!hasDom || state.unloaded) return;
    const { h, ensureStyle } = getUiShell();
    ensureStyle();
    if (!toastBox || !toastBox.isConnected) { toastBox = h('div', { class: 'idc-toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); toasts.length = 0; }
    const t = { el: null, timer: 0 };
    const dismiss = () => { clearTimeout(t.timer); t.el.remove(); const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); };
    const arm = (ms) => { clearTimeout(t.timer); t.timer = setTimeout(dismiss, ms); };
    const btn = o.undo ? ['Undo', o.undo] : o.action ? [o.action.label, o.action.run] : null;
    const act = btn ? [h('button', { type: 'button', onclick: () => { dismiss(); btn[1](); } }, btn[0])] : [];
    t.el = h('div', { class: 'idc-toast k-' + (o.kind || 'info') }, h('span', {}, text), ...act);
    for (const [on, off] of [['mouseenter', 'mouseleave'], ['focusin', 'focusout']]) {
      t.el.addEventListener(on, () => clearTimeout(t.timer));
      t.el.addEventListener(off, () => arm(1500));
    }
    toastBox.append(t.el);
    toasts.push(t);
    while (toasts.length > 3) { const old = toasts[0]; clearTimeout(old.timer); old.el.remove(); toasts.shift(); }
    arm(btn ? 7000 : 3500);
  }

  function cleanup() {
    clearInterval(titleTimer); titleTimer = 0;
    if (hasDom) { toastBox?.remove(); toastBox = null; }
  }

  return { setBadge, notifyPerm, askNotify, notify, applyTitle, toast, cleanup };
}
