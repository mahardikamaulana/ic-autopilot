// ---- UI kit shell: stylesheet, panel shell, tabs, sidebar tab + top-bar chip, log view ----
import uiCss from './ui.css' with { type: 'text' };

export function createUiShell({ hasDom, state, ledgerApi, realHidden }) {
  const isHidden = () => (hasDom ? !!(realHidden ? realHidden() : document.hidden) : false);
  const visSubs = new Set();
  let domDirty = false;
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...kids);
    return el;
  };

  function makeDraggable(handle, getPanel, ui, place, saveUi, fixedHeight) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || getPanel().classList.contains('idc-docked')) return;
      const r = getPanel().getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const cachedFixed = fixedHeight?.();
      let raf = 0;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        ui.x = ev.clientX - dx; ui.y = ev.clientY - dy;
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(cachedFixed); });
      };
      const up = () => {
        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up);
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        place(cachedFixed); saveUi();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  }

  let uiStyleEl = null;
  function ensureStyle() {
    if (!hasDom || state.unloaded) return;
    if (!uiStyleEl || !uiStyleEl.isConnected) { uiStyleEl = h('style', { id: 'idc-style' }, uiCss); document.head.append(uiStyleEl); }
  }
  const svg = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const ICONS = {
    close: svg('<path d="M4 4l8 8M12 4l-8 8"/>'),
    reset: svg('<path d="M3 8a5 5 0 1 0 1.8-3.8M3 3v3h3"/>'),
    lock: svg('<rect x="3.5" y="7" width="9" height="6" rx="1.5"/><path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7"/>'),
  };
  const iconBtn = (icon, label, onclick) => { const b = h('button', { type: 'button', class: 'idc-ib', title: label, 'aria-label': label, onclick }); b.innerHTML = ICONS[icon]; return b; };
  const isTyping = (t) => /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName || '');

  const row = (k, v) => h('div', { class: 'idc-row' }, h('span', {}, k), h('span', {}, v));
  const group = (title, ...kids) => h('div', { class: 'idc-group' }, ...(title ? [h('h4', { class: 'idc-gh' }, title)] : []), ...kids);
  function field(label, ...kids) {
    const rst = h('button', { type: 'button', class: 'idc-rst', hidden: true, 'aria-label': 'Reset ' + label + ' to its default' });
    rst.innerHTML = ICONS.reset;
    const el = h('div', { class: 'idc-field' }, h('div', { class: 'idc-fl' }, h('span', { class: 'idc-flabel' }, label), rst), ...kids);
    el._rst = rst;
    return el;
  }
  function setModified(el, modified, hint, onReset) {
    if (!el?._rst) return;
    if (el._rst.hidden !== !modified) el._rst.hidden = !modified;
    if (modified) {
      if (el._rst.title !== hint) el._rst.title = hint;
      el._rst.onclick = () => { onReset(); (el.querySelector('input, select') || el.querySelector('.idc-seg button[aria-checked="true"]'))?.focus(); };
    }
  }
  function inputBox({ label, prefix, suffix, placeholder = '' }) {
    const input = h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, placeholder, 'aria-label': label });
    const box = h('div', { class: 'idc-inp' }, ...(prefix ? [h('span', {}, prefix)] : []), input, ...(suffix ? [h('span', {}, suffix)] : []));
    return { input, box };
  }
  function seg(opts, cur, onPick, label = '') {
    const btns = opts.map((o) => h('button', { type: 'button', role: 'radio', onclick: () => onPick(o.id), ...(o.full ? { title: o.full, 'aria-label': o.full } : {}) }, o.label));
    const el = h('div', { class: 'idc-seg', role: 'radiogroup', 'aria-label': label }, ...btns);
    el.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const i = btns.indexOf(document.activeElement);
      if (!d || i < 0) return;
      for (let n = 1; n <= btns.length; n++) {
        const b = btns[(i + d * n + btns.length * n) % btns.length];
        if (!b.disabled) { e.preventDefault(); b.focus(); b.click(); return; }
      }
    });
    return {
      el, btns,
      sync() {
        opts.forEach((o, i) => {
          const on = cur() === o.id, v = String(on), ti = on ? 0 : -1, b = btns[i];
          if (b.getAttribute('aria-checked') !== v) b.setAttribute('aria-checked', v);
          if (b.tabIndex !== ti) b.tabIndex = ti;
        });
      },
    };
  }
  function confirmBtn(label, onConfirm, armed = 'Click again to confirm') {
    let t = 0;
    const b = h('button', { type: 'button', class: 'danger' }, label);
    const disarm = () => { clearTimeout(t); t = 0; b.textContent = label; b.classList.remove('armed'); };
    b.addEventListener('click', () => { if (t) { disarm(); onConfirm(); } else { b.textContent = armed; b.classList.add('armed'); t = setTimeout(disarm, 4000); } });
    b.addEventListener('blur', disarm);
    return b;
  }

  function fadeOut(ghost) {
    ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    ghost.removeAttribute('id'); ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
    ghost.classList.add('idc-ghost'); ghost.style.zIndex = 9997;
    document.body.append(ghost);
    ghost.addEventListener('animationend', () => ghost.remove(), { once: true });
    setTimeout(() => ghost.remove(), 500);
  }

  const livePanels = new Set();
  const domSubs = new Set();
  let domObs = null, domQueued = false;
  function flushDom() {
    domQueued = false;
    if (state.unloaded) return;
    if (isHidden()) { domDirty = true; return; }
    for (const f of [...domSubs]) { try { f(); } catch (e) { console.error('[idleCore]', e); } }
  }
  function scheduleDom() {
    if (isHidden()) { domDirty = true; return; }
    if (domQueued) return;
    domQueued = true;
    requestAnimationFrame(flushDom);
  }
  function onDom(fn) {
    domSubs.add(fn);
    if (!domObs) {
      domObs = new MutationObserver(scheduleDom);
      domObs.observe(document.body, { childList: true, subtree: true });
    }
    return () => { domSubs.delete(fn); if (!domSubs.size) { domObs?.disconnect(); domObs = null; } };
  }
  function onVis() {
    if (!hasDom || state.unloaded) return;
    const hidden = isHidden();
    document.documentElement?.classList?.toggle?.('idc-hidden', hidden);
    if (!hidden && domDirty && domSubs.size) { domDirty = false; scheduleDom(); }
    for (const fn of [...visSubs]) { try { fn(hidden); } catch (e) { console.error('[idleCore]', e); } }
  }
  if (hasDom) {
    document.addEventListener?.('visibilitychange', onVis);
    document.documentElement?.classList?.toggle?.('idc-hidden', isHidden());
  }
  function onVisibility(fn) { visSubs.add(fn); return () => visSubs.delete(fn); }
  function uiLoop(fn, { activeMs = 1000, idleMs = 4000, isActive = () => false } = {}) {
    let t = 0, stopped = false;
    const sched = () => {
      clearTimeout(t); t = 0;
      if (stopped || state.unloaded || isHidden()) return;
      const ms = isActive() ? activeMs : idleMs;
      if (ms > 0) t = setTimeout(tick, ms);
    };
    const tick = () => {
      t = 0;
      if (stopped || state.unloaded || isHidden()) return;
      try { fn(); } catch (e) { console.error('[idleCore]', e); }
      sched();
    };
    const unvis = hasDom ? onVisibility((hidden) => { if (hidden) { clearTimeout(t); t = 0; } else tick(); }) : () => {};
    const trigger = () => {
      clearTimeout(t); t = 0;
      if (stopped || state.unloaded || isHidden()) return;
      try { fn(); } catch (e) { console.error('[idleCore]', e); }
      sched();
    };
    const stop = () => { stopped = true; clearTimeout(t); t = 0; unvis(); };
    sched();
    return { trigger, stop };
  }
  function updateBodyClasses() {
    if (!hasDom || !document.body?.classList) return;
    const hasShell = !!document.querySelector('.shell');
    let hasDock = false;
    for (const p of livePanels) if (p.el.isConnected && p.el.classList.contains('idc-docked')) { hasDock = true; break; }
    if (document.body.classList.contains('idc-has-shell') !== hasShell) document.body.classList.toggle('idc-has-shell', hasShell);
    if (document.body.classList.contains('idc-has-dock') !== hasDock) document.body.classList.toggle('idc-has-dock', hasDock);
  }
  let dockOff = null;
  function watchDock() {
    dockOff ||= onDom(() => {
      const can = !!document.querySelector('.shell');
      for (const p of livePanels) if (!p.state.min && p.el.classList.contains('idc-docked') !== can) p.place();
      updateBodyClasses();
    });
  }
  const motionOK = () => hasDom && matchMedia('(prefers-reduced-motion: no-preference)').matches;
  const EASE = 'cubic-bezier(.2,.8,.2,1)';

  function createPanel(o) {
    const st = o.state, save = o.save || (() => {});
    const dot = h('span', { class: 'idc-dot' });
    const closeBtn = iconBtn('close', 'Close', () => o.onClose());
    const head = h('div', { class: 'idc-head' }, dot, h('span', { class: 'idc-title' }, o.title), ...(o.headExtra || []), closeBtn);
    head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) setMin(!st.min); });

    const tabBtns = {}, panes = {}, order = o.tabs.map((t) => t.id);
    const tablist = h('div', { class: 'idc-tabs', role: 'tablist', 'aria-label': o.title + ' sections' });
    const scroll = h('div', { class: 'idc-scroll' });
    for (const t of o.tabs) {
      const badge = h('span', { class: 'idc-tabdot', hidden: true });
      const b = h('button', { type: 'button', class: 'idc-tabbtn', role: 'tab', id: 'idc-' + o.id + '-t-' + t.id, 'aria-controls': 'idc-' + o.id + '-p-' + t.id, onclick: () => setTab(t.id) }, h('span', { class: 'idc-tl', 'data-label': t.label }, t.label), badge);
      b._badge = badge;
      tabBtns[t.id] = b;
      panes[t.id] = h('div', { class: 'idc-pane', role: 'tabpanel', id: 'idc-' + o.id + '-p-' + t.id, 'aria-labelledby': b.id, hidden: true }, ...t.content);
      tablist.append(b); scroll.append(panes[t.id]);
    }
    tablist.addEventListener('keydown', (e) => {
      const i = order.indexOf(order.find((id) => tabBtns[id] === document.activeElement));
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: order.length - 1 }[e.key];
      if (i < 0 || j == null) return;
      e.preventDefault();
      const id = order[(j + order.length) % order.length];
      setTab(id); tabBtns[id].focus();
    });

    const el = h('div', { class: 'idc-panel ' + (o.cls || ''), role: 'dialog', 'aria-label': o.label || o.title, tabindex: '-1' }, head, tablist, scroll, ...(o.foot ? [o.foot] : []));
    if (o.width) el.style.setProperty('--idc-w', o.width + 'px');
    el.addEventListener('pointerdown', () => raise(), true);
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !isTyping(e.target)) { e.preventDefault(); o.onClose(); } });
    const fixedHeight = () => head.offsetHeight + (st.min ? 0 : tablist.offsetHeight + (o.foot?.offsetHeight || 0) + 96);
    makeDraggable(head, () => el, st, place, save, fixedHeight);

    function raise() {
      for (const p of livePanels) if (p !== api) { const z = p.el.classList.contains('idc-docked') ? '' : '9998'; if (p.el.style.zIndex !== z) p.el.style.zIndex = z; }
      const z = el.classList.contains('idc-docked') ? '' : '9999';
      if (el.style.zIndex !== z) el.style.zIndex = z;
    }
    function setTab(id) {
      if (!panes[id]) id = order[0];
      st.tab = id; save();
      for (const k of order) {
        const on = k === id, v = String(on), ti = on ? 0 : -1;
        if (tabBtns[k].getAttribute('aria-selected') !== v) tabBtns[k].setAttribute('aria-selected', v);
        if (tabBtns[k].tabIndex !== ti) tabBtns[k].tabIndex = ti;
        if (panes[k].hidden !== !on) panes[k].hidden = !on;
      }
      o.onTab?.(id);
    }
    function setMin(v, instant) {
      const from = !instant && el.isConnected && motionOK() ? el.offsetHeight : 0;
      st.min = !!v; save();
      if (el.classList.contains('min') !== st.min) el.classList.toggle('min', st.min);
      place();
      if (from && el.offsetHeight !== from) el.animate({ height: [from + 'px', el.offsetHeight + 'px'], overflow: ['hidden', 'hidden'] }, { duration: 220, easing: EASE });
      if (!st.min) o.onTab?.(st.tab);
      o.onMin?.(st.min);
    }
    function place(cachedFixed) {
      const dock = !st.min && !!document.querySelector('.shell');
      if (el.classList.contains('idc-docked') !== dock) el.classList.toggle('idc-docked', dock);
      if (dock) {
        Object.assign(el.style, { left: '', right: '', top: '', bottom: '', maxHeight: '', zIndex: '' });
        for (const p of livePanels) if (p !== api && p.el.classList.contains('idc-docked')) p.setMin(true);
        updateBodyClasses();
        return;
      }
      updateBodyClasses();
      if (st.x == null) {
        const d = o.defaultPlace?.() || { right: 20 };
        Object.assign(el.style, { left: d.left != null ? d.left + 'px' : 'auto', right: d.right != null ? d.right + 'px' : 'auto', top: 'auto', bottom: 'var(--idc-bottom,20px)', maxHeight: 'calc(100vh - 40px)' });
        return;
      }
      const fixed = cachedFixed ?? fixedHeight();
      const x = Math.min(Math.max(8, st.x), innerWidth - 80);
      const y = Math.max(8, Math.min(st.y, innerHeight - Math.max(40, fixed) - 8));
      Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto', maxHeight: Math.max(160, innerHeight - y - 8) + 'px' });
    }
    function avoidOverlap() {
      if (st.x != null || st.min || el.classList.contains('idc-docked')) return;
      const a = el.getBoundingClientRect();
      for (const p of livePanels) {
        if (p === api || p.state.x != null || p.state.min) continue;
        const b = p.el.getBoundingClientRect();
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) p.setMin(true);
      }
    }
    const badgeCache = new Map();
    const api = {
      el, dot, state: st, setTab, setMin, place,
      reveal() { if (st.min) setMin(false); raise(); el.focus({ preventScroll: true }); },
      setTabBadge(id, text, warn = false) {
        const b = tabBtns[id]?._badge; if (!b) return;
        const key = (text || '') + '|' + !!warn;
        if (badgeCache.get(id) === key) return;
        badgeCache.set(id, key);
        b.hidden = !text; b.title = text || ''; b.classList.toggle('warn', warn);
        const btn = tabBtns[id], label = o.tabs.find((t) => t.id === id).label;
        if (text) btn.setAttribute('aria-label', label + ', ' + text); else btn.removeAttribute('aria-label');
      },
      mount({ focus = false } = {}) {
        ensureStyle();
        if (!el.isConnected) document.body.append(el);
        livePanels.add(api); watchDock();
        setTab(st.tab); setMin(st.min, true); raise();
        if (focus) { avoidOverlap(); el.focus({ preventScroll: true }); }
      },
      close() { o.onClose(); },
      unmount() {
        const had = el.contains(document.activeElement);
        const ghost = motionOK() && el.isConnected ? el.cloneNode(true) : null;
        el.remove(); livePanels.delete(api);
        updateBodyClasses();
        if (!livePanels.size) { dockOff?.(); dockOff = null; }
        if (ghost) fadeOut(ghost);
        if (had) o.opener?.()?.focus?.();
      },
    };
    return api;
  }

  function closeOthers(except) { for (const p of [...livePanels]) if (p !== except) p.close(); }
  function togglePanel(p, st, show) {
    const live = !!p?.el.isConnected;
    if (live && st.min) { closeOthers(p); p.reveal(); return; }
    if (!live) closeOthers(p);
    show(!live, { focus: true });
  }

  function createChrome(o) {
    let navEl = null, chipEl = null, pillEl = null, chipDot = null, chipText = null, observer = null, dead = false;
    const view = { pill: { text: '', tone: '', hidden: true }, chip: { text: o.label, tone: '', title: o.label }, open: false };
    const painted = { pillCls: '', pillHidden: null, pillText: null, dotCls: '', chipText: null, chipTitle: null, open: null };
    const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
    function paint() {
      if (pillEl) {
        const cls = 'idc-pill' + (view.pill.tone === 'run' ? '' : ' wait');
        if (painted.pillHidden !== view.pill.hidden) { pillEl.hidden = view.pill.hidden; painted.pillHidden = view.pill.hidden; }
        if (painted.pillCls !== cls) { pillEl.className = cls; painted.pillCls = cls; }
        if (painted.pillText !== view.pill.text) { setText(pillEl, view.pill.text); painted.pillText = view.pill.text; }
      }
      if (chipEl) {
        const dotCls = 'idc-dot ' + view.chip.tone;
        if (painted.dotCls !== dotCls) { chipDot.className = dotCls; painted.dotCls = dotCls; }
        if (painted.chipText !== view.chip.text) { setText(chipText, view.chip.text); painted.chipText = view.chip.text; }
        if (painted.chipTitle !== view.chip.title) { chipEl.title = view.chip.title; painted.chipTitle = view.chip.title; }
      }
      const openStr = String(view.open);
      if (painted.open !== openStr && (navEl || chipEl)) {
        navEl?.setAttribute('aria-expanded', openStr);
        chipEl?.setAttribute('aria-expanded', openStr);
        painted.open = openStr;
      }
    }
    function ensure() {
      if (state.unloaded || dead) return;
      if (navEl?.isConnected && chipEl?.isConnected) return;
      if (!navEl?.isConnected) {
        const nav = document.querySelector('.primary-navigation');
        if (nav) {
          pillEl = h('span', { class: 'idc-pill', hidden: true });
          navEl = h('button', { class: 'page-tab idc-tab ' + o.navClass, title: o.navTitle, onclick: () => o.onToggle() });
          navEl.innerHTML = o.icon;
          navEl.append(h('span', { class: 'nav-text' }, o.label), pillEl);
          (o.navInsert || ((n, e) => n.append(e)))(nav, navEl);
          painted.pillCls = ''; painted.pillHidden = null; painted.pillText = null; painted.open = null;
          paint();
        }
      }
      if (!chipEl?.isConnected) {
        const tools = document.querySelector('.topbar-tools');
        if (tools) {
          chipDot = h('span', { class: 'idc-dot' }); chipText = h('span');
          chipEl = h('button', { class: 'idc-chip ' + o.chipClass, onclick: () => o.onToggle() }, chipDot, chipText);
          (o.chipInsert || ((t, e) => t.append(e)))(tools, chipEl);
          painted.dotCls = ''; painted.chipText = null; painted.chipTitle = null; painted.open = null;
          paint();
        }
      }
    }
    return {
      get opener() { return chipEl?.isConnected ? chipEl : navEl; },
      mount() { dead = false; ensureStyle(); ensure(); observer?.(); observer = onDom(ensure); },
      unmount() { dead = true; observer?.(); observer = null; navEl?.remove(); chipEl?.remove(); navEl = chipEl = pillEl = chipDot = chipText = null; },
      setPill(text, tone, hidden) { view.pill = { text, tone, hidden }; paint(); },
      setChip(text, tone, title) { view.chip = { text, tone, title }; paint(); },
      setOpen(b) { view.open = !!b; paint(); },
    };
  }

  function createLogView({ limit = 60, mod = null } = {}) {
    let filter = 'all', seenAt = Date.now();
    let lastSig = '', unseenRev = -1, unseenSeenAt = -1, unseenCount = 0;
    const list = h('div', { class: 'idc-led' });
    const FILTERS = [['all', 'All'], ['actions', 'Actions'], ['problems', 'Problems']];
    const chips = FILTERS.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(id === filter), onclick: () => { filter = id; render(); } }, label));
    const bar = h('div', { class: 'idc-quicks', role: 'group', 'aria-label': 'Filter log' }, ...chips);
    const bad = (e) => e.kind === 'fail' || e.kind === 'alert';
    const mine = (e) => !mod || e.mod === mod;
    const money = (e) => (e.dMoney != null ? ' (' + (e.dMoney < 0 ? '−' : '+') + '$' + Math.abs(e.dMoney).toLocaleString('en-US') + ')' : '');
    function render() {
      const sig = filter + '|' + ledgerApi.rev();
      if (sig === lastSig) return;
      lastSig = sig;
      chips.forEach((b, i) => { const v = String(FILTERS[i][0] === filter); if (b.getAttribute('aria-pressed') !== v) b.setAttribute('aria-pressed', v); });
      const all = ledgerApi.list().filter((e) => mine(e) && (filter === 'all' || (filter === 'actions' ? e.kind === 'action' : bad(e))));
      const rows = all.slice(-limit).reverse().map((e) => h('div', { class: 'idc-ll k-' + e.kind },
        h('time', { title: new Date(e.t).toLocaleString() }, new Date(e.t).toLocaleTimeString()),
        h('span', { class: 'idc-tag' }, e.mod),
        h('span', {}, e.text + money(e))));
      list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'idc-empty' }, filter === 'all' ? 'Nothing logged yet.' : 'Nothing here.')]));
    }
    return {
      el: h('div', { class: 'idc-group' }, bar, list), render,
      unseen() {
        const rev = ledgerApi.rev();
        if (rev === unseenRev && seenAt === unseenSeenAt) return unseenCount;
        unseenRev = rev; unseenSeenAt = seenAt;
        unseenCount = ledgerApi.list().filter((e) => mine(e) && e.t > seenAt && bad(e)).length;
        return unseenCount;
      },
      markSeen() { seenAt = Date.now(); unseenSeenAt = -1; },
    };
  }

  function cleanup() {
    if (hasDom) {
      document.removeEventListener?.('visibilitychange', onVis);
      document.documentElement?.classList?.remove?.('idc-hidden');
      document.body?.classList?.remove?.('idc-has-shell', 'idc-has-dock');
      uiStyleEl?.remove(); uiStyleEl = null;
      domObs?.disconnect(); domObs = null;
      domSubs.clear(); visSubs.clear(); dockOff = null;
    }
  }

  return { ensureStyle, h, makeDraggable, ICONS, group, field, row, inputBox, setModified, seg, confirmBtn, createPanel, togglePanel, createChrome, createLogView, onDom, isHidden, onVisibility, uiLoop, cleanup };
}
