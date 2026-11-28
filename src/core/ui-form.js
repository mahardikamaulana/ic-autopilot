// ---- shared panel parts ------------------------------------------------------------------------------------------
export const REGION_NAMES = ['Heartland', 'Industrial Basin', 'Coastal Cities', 'Frontier'];
export const regionName = (r) => REGION_NAMES[r] ?? 'Region ' + r;
export const toInt = (v, min, max, dflt) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
export const fmt = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const num = (n) => Math.round(n).toLocaleString('en-US');
export const short = (x) => (x >= 1e6 ? `${+(x / 1e6).toFixed(2)}M` : x >= 1e3 ? `${+(x / 1e3).toFixed(1)}k` : String(Math.round(x)));
export function parseAmount(s) {
  const m = String(s).trim().replace(/[$,\s_]/g, '').match(/^(\d*\.?\d+)([kmb])?$/i);
  if (!m) return null;
  return Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]?.toLowerCase()] || 1));
}

export function createUiForm({ shell, ledgerApi, toast, state }) {
  const { h, ICONS, group, field, row, inputBox, setModified, seg, confirmBtn, ensureStyle, createPanel, createChrome, createLogView, togglePanel, onDom } = shell;
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const setOn = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
  function setMsg(el, m) { el.hidden = !m; el.className = 'idc-msg ' + (m?.level || ''); el.textContent = m?.text || ''; }
  const setTone = (el, tone) => { el.className = 'idc-dot ' + tone; };

  function hero(label) {
    const big = h('span', { class: 'idc-big' }), sub = h('span', { class: 'idc-label' }), bar = h('i'), lab = h('div', { class: 'idc-label' }, label);
    return {
      el: h('div', {}, lab, h('div', { class: 'idc-hero' }, big, sub), h('div', { class: 'idc-bar' }, bar)),
      set(b, s, pct, l = label) { setText(lab, l); setText(big, b); setText(sub, s); bar.style.width = pct + '%'; },
    };
  }
  function rowList() {
    const el = h('div', { class: 'idc-rows' });
    return { el, set(pairs) { el.replaceChildren(...pairs.map(([k, v]) => row(k, v))); } };
  }
  function stateLine() {
    const dot = h('span', { class: 'idc-dot' }), text = h('span');
    return { el: h('div', { class: 'idc-state' }, dot, text), set(tone, msg) { setTone(dot, tone); setText(text, msg); } };
  }
  function banner(onButton, label = '') {
    const text = h('span');
    const btn = h('button', { type: 'button', onclick: () => onButton?.() }, label);
    const el = h('div', { class: 'idc-note', hidden: true }, text, btn);
    return { el, set(msg, showBtn = !!onButton, btnLabel) { el.hidden = !msg; setText(text, msg || ''); btn.hidden = !showBtn; if (btnLabel != null) setText(btn, btnLabel); } };
  }
  function disclosure(title, kids, opts = {}) {
    const { open = false, onToggle = null } = /** @type {{ open?: boolean, onToggle?: ((open: boolean) => void) | null }} */ (opts);
    const d = h('details', { class: 'idc-sec', open }, h('summary', {}, title), ...kids);
    if (onToggle) d.addEventListener('toggle', () => onToggle(d.open));
    return d;
  }

  function amountField({ label, prefix = '', suffix, placeholder = '', extra = [], parse, format, get, set, def, redraw }) {
    const { input, box } = inputBox({ label, prefix, suffix, placeholder });
    const msg = h('div', { class: 'idc-msg', hidden: true });
    const el = field(label, box, ...extra, msg);
    let typed = '';
    const revert = () => { typed = ''; input.value = format(get()); };
    input.addEventListener('input', () => {
      const p = parse(input.value);
      if (p.err) { typed = p.err; redraw(); } else { typed = ''; set(p.v); }
    });
    input.addEventListener('blur', () => { revert(); redraw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') { revert(); input.blur(); }
    });
    return {
      el, input, box, msg,
      get error() { return typed; },
      sync(issue) {
        const m = typed ? { level: 'error', text: typed } : issue || null;
        setMsg(msg, m); box.classList.toggle('bad', m?.level === 'error');
        if (document.activeElement !== input) input.value = format(get());
        const modified = !Object.is(get(), def);
        setModified(el, modified, 'Reset to the default (' + (format(def) || placeholder || 'none') + ')', () => { typed = ''; set(def); });
        return modified;
      },
    };
  }
  function toggleField(text, hint, { get, set, def }) {
    const input = h('input', { type: 'checkbox', onchange: () => set(input.checked) });
    const small = h('small', {}, hint || '');
    const el = h('label', { class: 'idc-check' }, input, h('span', {}, text, ...(hint ? [small] : [])));
    return {
      el, input, small,
      sync() {
        input.checked = !!get();
        const m = !!get() !== !!def;
        el.classList.toggle('mod', m); el.title = m ? 'Changed from the default' : '';
        return m;
      },
    };
  }
  function segField(label, opts, o) {
    const { get, set, def, describe = (/** @type {any} */ _id) => '' } = o;
    const sg = seg(opts, get, set, label);
    const desc = h('div', { class: 'idc-desc' });
    const el = field(label, sg.el, desc);
    const defLabel = opts.find((o) => Object.is(o.id, def))?.label ?? '';
    return {
      el, seg: sg, desc,
      sync(text) {
        sg.sync();
        setText(desc, text ?? describe(get()) ?? '');
        const m = !Object.is(get(), def);
        setModified(el, m, 'Reset to ' + defLabel, () => set(def));
        return m;
      },
    };
  }
  function selectField(label, opts, o) {
    const { get, set, def, describe = (/** @type {any} */ _id) => '' } = o;
    const select = h('select', {
      class: 'idc-sel',
      'aria-label': label,
      onchange: () => {
        const pick = opts.find((opt) => String(opt.id) === select.value);
        set(pick ? pick.id : select.value);
      },
    }, ...opts.map((opt) => h('option', { value: String(opt.id) }, opt.label)));
    const desc = h('div', { class: 'idc-desc' });
    const el = field(label, select, desc);
    const defLabel = opts.find((opt) => Object.is(opt.id, def))?.label ?? '';
    return {
      el, select, desc,
      sync(text) {
        const cur = String(get() ?? '');
        if (select.value !== cur) select.value = cur;
        setText(desc, text ?? describe(get()) ?? '');
        const m = !Object.is(get(), def);
        setModified(el, m, 'Reset to ' + defLabel, () => set(def));
        return m;
      },
    };
  }
  function quickPicks(onPick) {
    const el = h('div', { class: 'idc-quicks' });
    let key = '', btns = [];
    return {
      el,
      sync(items, current) {
        const k = items.map(([v, label]) => v + '=' + label).join('|');
        if (k !== key) { key = k; btns = items.map(([v, label]) => h('button', { type: 'button', onclick: () => onPick(v) }, label)); el.replaceChildren(...btns); }
        items.forEach(([v], i) => setOn(btns[i], Object.is(current, v)));
      },
    };
  }
  const runModeSeg = (get, set) => seg([{ id: true, label: 'Dry run' }, { id: false, label: 'Live' }], get, set, 'Run mode');

  function backupGroup({ onExport, onImport, onReset }) {
    const importBtn = h('button', { type: 'button', onclick: () => onImport() }, 'Import settings');
    const resetBtn = confirmBtn('Reset settings', onReset, 'Click again to reset');
    return {
      el: group('Backup', h('div', { class: 'idc-tools' }, h('button', { type: 'button', onclick: () => onExport() }, 'Export settings'), importBtn, resetBtn)),
      sync(locked) { importBtn.disabled = resetBtn.disabled = locked; },
    };
  }
  function settingsTab({ groups, advanced = null, tail = [], backup, lockText }) {
    const lockIcon = h('span', { 'aria-hidden': 'true' });
    lockIcon.innerHTML = ICONS.lock;
    const lock = h('div', { class: 'idc-lock', hidden: true }, lockIcon, lockText);
    const fs = h('fieldset', { class: 'idc-form' }, ...groups, ...(advanced ? [advanced] : []), ...tail);
    const bk = backupGroup(backup);
    return {
      content: [lock, fs, bk.el],
      sync(locked) { lock.hidden = !locked; fs.disabled = locked; bk.sync(locked); },
    };
  }
  function planLine() {
    const el = h('div', { class: 'idc-plan' });
    return {
      el,
      set(text, { hidden = false, hot = false, bad = false } = {}) {
        el.hidden = hidden; el.classList.toggle('hot', hot); el.classList.toggle('bad', bad); setText(el, text);
      },
    };
  }
  function footer({ top = [], main, alt }) {
    const plan = planLine();
    return { el: h('div', { class: 'idc-foot' }, ...top, plan.el, h('div', { class: 'idc-btns' }, alt, main)), plan };
  }
  function logTab({ mod = null, extra = [], clearable = true }) {
    const logv = createLogView({ mod });
    const clear = h('button', {
      type: 'button', class: 'danger', onclick: () => {
        const snap = ledgerApi.list();
        ledgerApi.clear(); logv.render();
        toast('Log cleared', { undo: () => { if (state.unloaded) return; ledgerApi.restore(snap); logv.render(); } });
      }
    }, 'Clear log');
    const note = (mod ? 'Shows this panel\'s lines only; Copy log copies every module\'s lines. ' : '') + 'Alt+Shift+X stops Autopilot, CD Farm and the Lab runner from anywhere on the page.';
    const tools = [h('button', { type: 'button', onclick: () => ledgerApi.copy() }, 'Copy log'), ...(clearable ? [clear] : []), ...extra];
    return {
      content: [logv.el, h('div', { class: 'idc-tools' }, ...tools), h('div', { class: 'idc-desc' }, note)],
      logv,
    };
  }
  function syncLog(P, st, logv) {
    if (st.tab === 'log' && !st.min) { logv.render(); logv.markSeen(); }
    const unseen = st.tab === 'log' ? 0 : logv.unseen();
    P.setTabBadge('log', unseen ? unseen + ' new problem' + (unseen > 1 ? 's' : '') : '', true);
  }
  function resetSettings(name, { snapshot, reset, restore }) {
    try {
      const snap = snapshot();
      reset();
      toast(name + ' settings are back to their defaults', { undo: () => { if (state.unloaded) return; try { restore(snap); } catch (e) { toast(e.message, 'error'); } } });
    } catch (e) { toast(e.message, 'error'); }
  }

  return {
    ensureStyle, ICONS, group, field, inputBox, createPanel, createChrome, createLogView, togglePanel, onDom,
    fmt, num, short, parseAmount, setOn, setMsg, setTone,
    hero, rowList, stateLine, banner, disclosure,
    amountField, toggleField, segField, selectField, quickPicks, runModeSeg,
    settingsTab, planLine, footer, logTab, syncLog, resetSettings,
  };
}
