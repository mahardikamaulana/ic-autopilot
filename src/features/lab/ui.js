// ---- LAB RUNNER UI ---------------------------------------------------------
import { DEFAULTS, FOCUS, LIST_MAX, TIERS, index, labsIn, pick, produced, regionIds, slotOf } from './decide.js';

export function createLabUi({ core, hasDom, store, api }) {
  const { cfg, mem, state, read, save, start, stop, exportCfg, importCfg, resetCfg, summary, successInfo, tone, stateText } = api;
  const UI_KEY = 'labRunner.ui';
  const ui = (() => { try { return { open: false, x: null, y: null, ...JSON.parse(store?.getItem(UI_KEY) || '{}') }; } catch { return { open: false, x: null, y: null }; } })();
  const saveUi = () => { try { store?.setItem(UI_KEY, JSON.stringify(ui)); } catch {} };

  const ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h4"></path><path d="M9 3v5.2L4.7 15.3a1.5 1.5 0 0 0 1.3 2.2h8a1.5 1.5 0 0 0 1.3-2.2L11 8.2V3"></path><path d="M6.6 13h6.8" style="stroke:var(--nav-accent)"></path></svg>';
  const svg16 = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const ARROWS = { up: svg16('<path d="M4 10l4-4 4 4"/>'), down: svg16('<path d="M4 6l4 4 4-4"/>') };

  const h = core.h;
  const K = core.ui;
  const fmt = K.fmt;
  let P = null, chrome = null, timer = null, settingsDirty = true, resizeRaf = 0;
  const setText = K.setText ?? ((el, t) => { if (el.textContent !== t) el.textContent = t; });
  const setClass = K.setClass ?? ((el, c) => { if (el.className !== c) el.className = c; });
  const setHidden = K.setHidden ?? ((el, v) => { const b = !!v; if (el.hidden !== b) el.hidden = b; });
  const setProp = (el, k, v) => { if (el[k] !== v) el[k] = v; };
  const refs = {};
  let confirmUntil = 0;

  function chipSummary(r) {
    if (!r) return null;
    let total = 0, busy = 0;
    for (const id of regionIds(r.st)) {
      const n = labsIn(r.st, id);
      if (n > 0) { total++; if (slotOf(r.st, id)) busy++; }
    }
    return { total, busy };
  }

  const MODES = [
    { id: 'process', label: 'Process study', desc: 'Process study on products your groups make: the one studied least so far, the pricier one on a tie.' },
    { id: 'modules', label: 'Modules', desc: 'Module fabrication (5 points less likely to succeed). Products picked the same way; if none of yours qualifies, the most valuable one.' },
    { id: 'list', label: 'Custom list', desc: 'Your own list, in order, round and round. Entries that are not Lab products are skipped.' },
  ];
  const MODE_OPTS = MODES.map((m) => (m.id === 'modules' ? { ...m, full: 'Module fabrication' } : m));
  const TIER_OPTS = [{ id: 'best', label: 'Best', full: 'Best value' }, { id: 1, label: 'I', full: 'Tier I' }, { id: 2, label: 'II', full: 'Tier II' }, { id: 3, label: 'III', full: 'Tier III' }];
  const TIER_DESC = {
    best: 'Best value: Tier I (1,000 MD), which gives the most results per MD. Tier II (10,000 MD + 5 RD) or III (100,000 MD + a Catalyst in that region) only when the MD left above the reserve after paying is at least 10 times its cost. The reserve stays untouched.',
    1: 'Tier I only (1,000 MD). Waits when it can\'t pay; never moves to another tier.',
    2: 'Tier II only (10,000 MD + 5 RD). Waits when it can\'t pay; never moves to another tier.',
    3: 'Tier III only (100,000 MD + a Catalyst in that region). Waits when it can\'t pay; never moves to another tier.',
  };
  const RESERVE_CHIPS = [0, 1000, 5000, 20000, 100000];
  const RESERVE_ITEMS = RESERVE_CHIPS.map((v) => [v, K.short(v)]);
  const FIELDS = { mdReserve: { label: 'MD reserve', min: 0, max: 1e9 } };
  function parseField(key, text) {
    const f = FIELDS[key], s = text.trim();
    if (s === '') return { err: 'Required.' };
    const v = K.parseAmount(s);
    if (v == null) return { err: 'Use a number like 5000, 5k or 50,000.' };
    if (v < f.min) return { err: `Must be at least ${fmt(f.min)}.` };
    if (v > f.max) return { err: `Must be at most ${fmt(f.max)}.` };
    return { v };
  }
  function setCfg(key, v) { cfg[key] = v; confirmUntil = 0; settingsDirty = true; save(); render(); }

  const listSig = (r) => (r ? index(r.catalog).products.size : 0) + '|' + JSON.stringify(cfg.list);
  function setList(list, rebuild = true) {
    cfg.list = list; confirmUntil = 0; save();
    if (!rebuild) refs.listSig = listSig(read());
    render();
  }
  function editEntry(i, patch) {
    if (!cfg.list[i]) return;
    setList(cfg.list.map((e, j) => (j === i ? { ...e, ...patch } : e)), false);
  }
  function moveEntry(i, d) {
    const j = i + d;
    if (j < 0 || j >= cfg.list.length) return;
    const l = cfg.list.slice();
    [l[i], l[j]] = [l[j], l[i]];
    refs.focusRow = [j, d < 0 ? 'up' : 'down'];
    setList(l);
  }
  function removeEntry(i) {
    refs.focusRow = [Math.min(i, cfg.list.length - 2), 'del'];
    setList(cfg.list.filter((_, j) => j !== i));
  }
  function addEntry() {
    const r = read();
    if (!r || cfg.list.length >= LIST_MAX) return;
    const ix = index(r.catalog);
    const made = [...produced(r.st, ix).keys()].map((id) => ix.products.get(id));
    const best = (made.length ? made : [...ix.products.values()]).sort((a, b) => b.base_value - a.base_value || a.id - b.id)[0];
    if (!best) return;
    refs.focusRow = [cfg.list.length, 'del'];
    setList([...cfg.list, { product: best.id, focus: 0, tier: 'default' }]);
  }
  function rowBtn(icon, label, act, onclick, disabled) {
    const b = h('button', { type: 'button', class: 'idc-ib', title: label, 'aria-label': label, onclick, disabled });
    b.setAttribute('data-act', act);
    b.innerHTML = icon;
    return b;
  }
  function listRow(ix, e, i, n) {
    const known = ix.products.has(e.product);
    const prod = h('select', { class: 'idc-sel', 'aria-label': `Product, entry ${i + 1}`, onchange: () => editEntry(i, { product: +prod.value }) },
      ...(known ? [] : [h('option', { value: String(e.product) }, `Not a Lab product (#${e.product})`)]),
      ...ix.byName.map((it) => h('option', { value: String(it.id) }, it.name)));
    prod.value = String(e.product);
    const foc = h('select', { class: 'idc-sel', 'aria-label': `Focus, entry ${i + 1}`, onchange: () => editEntry(i, { focus: +foc.value }) },
      ...FOCUS.map((f, k) => h('option', { value: String(k) }, f)));
    foc.value = String(e.focus);
    const tier = h('select', { class: 'idc-sel', 'aria-label': `Tier, entry ${i + 1}`, onchange: () => editEntry(i, { tier: tier.value === 'default' ? 'default' : +tier.value }) },
      h('option', { value: 'default' }, 'Default tier'), ...TIERS.map((k, t) => h('option', { value: String(t + 1) }, 'Tier ' + k.name)));
    tier.value = String(e.tier);
    return h('div', { class: 'idc-lrow' + (known ? '' : ' skip'), title: known ? '' : 'Skipped: not a product the Lab accepts' },
      h('div', { class: 'idc-lctl' }, prod,
        rowBtn(ARROWS.up, 'Move up', 'up', () => moveEntry(i, -1), i === 0),
        rowBtn(ARROWS.down, 'Move down', 'down', () => moveEntry(i, 1), i === n - 1),
        rowBtn(K.ICONS.close, 'Remove entry', 'del', () => removeEntry(i))),
      h('div', { class: 'idc-two' }, foc, tier));
  }
  function renderList(r) {
    const sig = listSig(r);
    if (sig !== refs.listSig) {
      refs.listSig = sig;
      const ix = r ? index(r.catalog) : null;
      refs.list.replaceChildren(...(ix ? cfg.list.map((e, i) => listRow(ix, e, i, cfg.list.length)) : []));
      if (refs.focusRow) {
        const [j, act] = refs.focusRow;
        const row = refs.list.children[j];
        (row?.querySelector(`[data-act="${act}"]:not(:disabled)`) ?? row?.querySelector('select') ?? refs.addBtn).focus();
      }
    }
    refs.focusRow = null;
    const n = cfg.list.length;
    refs.addBtn.disabled = !r || n >= LIST_MAX;
    refs.listNote.textContent = !n ? 'The list is empty: nothing starts until you add an entry.'
      : `Cycles in order. Next up: #${(Number.isInteger(mem.next) ? mem.next % n : 0) + 1}.`;
  }

  const viewDry = () => !!cfg.dryRun;
  function onMain() {
    if (state.running) return stop();
    if (viewDry()) return start();
    if (Date.now() < confirmUntil) { confirmUntil = 0; return start({ dryRun: false }); }
    confirmUntil = Date.now() + 6000;
    render();
    setTimeout(render, 6100);
  }

  function buildPanel() {
    refs.badge = h('span', { class: 'idc-badge' });
    refs.hero = K.hero('Lab slots busy');
    refs.rows = K.rowList();
    refs.successNote = h('div', { class: 'idc-desc' });
    refs.state = K.stateLine();
    const status = [refs.hero.el, refs.rows.el, refs.successNote, refs.state.el];

    refs.mode = K.segField('Research focus', MODE_OPTS, { get: () => cfg.mode, set: (id) => setCfg('mode', id), def: DEFAULTS.mode, describe: (v) => MODES.find((m) => m.id === v)?.desc || '' });
    refs.tier = K.segField('Tier', TIER_OPTS, { get: () => cfg.tierMode, set: (id) => setCfg('tierMode', id), def: DEFAULTS.tierMode, describe: (v) => TIER_DESC[v] || '' });
    refs.reserveChips = K.quickPicks((v) => setCfg('mdReserve', v));
    refs.reserve = K.amountField({
      label: FIELDS.mdReserve.label, suffix: 'MD', extra: [refs.reserveChips.el],
      parse: (t) => parseField('mdReserve', t), format: (v) => fmt(v), get: () => cfg.mdReserve, set: (v) => setCfg('mdReserve', v), def: DEFAULTS.mdReserve, redraw: render,
    });
    refs.autoClaim = K.toggleField('Claim finished results', 'Claims the oldest waiting result first, one per check.', { get: () => cfg.autoClaim, set: (v) => setCfg('autoClaim', v), def: DEFAULTS.autoClaim });
    refs.keepLive = K.toggleField('Stay Live after a reload', 'A Live run that is still going when the page reloads starts Live again (the same checks as Start live). Off: it stays stopped.', { get: () => cfg.keepLive, set: (v) => setCfg('keepLive', v), def: DEFAULTS.keepLive });
    refs.list = h('div', { class: 'idc-group' });
    refs.addBtn = h('button', { type: 'button', onclick: addEntry }, 'Add entry');
    refs.listNote = h('div', { class: 'idc-desc' });
    refs.listBox = K.group('Custom list', refs.list, h('div', { class: 'idc-tools' }, refs.addBtn), refs.listNote);
    refs.dryRunSwitch = K.toggleField('Dry run switch', 'Shows the Dry run / Live switch in the footer. Dry run works out every step and sends nothing.', { get: () => !!ui.dryRunSwitch, set: (v) => { ui.dryRunSwitch = v; saveUi(); if (!state.running && !state.active) cfg.dryRun = v; render(); }, def: false });
    const settings = K.settingsTab({
      lockText: 'Stop the live run to change settings.',
      tail: [K.group('Experimental', refs.dryRunSwitch.el)],
      groups: [K.group('Research', refs.mode.el, refs.tier.el), refs.listBox, K.group('Spending', refs.reserve.el), K.group('Automation', refs.autoClaim.el, refs.keepLive.el)],
      backup: { onExport: () => core.exportFile(), onImport: () => core.importFile(), onReset: () => K.resetSettings('Lab', { snapshot: exportCfg, reset: resetCfg, restore: importCfg }) },
    });
    refs.settings = settings;

    const logt = K.logTab({ mod: 'LAB', clearable: false });
    refs.logv = logt.logv;

    refs.run = K.runModeSeg(() => !!cfg.dryRun, (id) => { cfg.dryRun = id; confirmUntil = 0; render(); });
    refs.alt = h('button', { onclick: () => { confirmUntil = 0; render(); } }, 'Cancel');
    refs.main = h('button', { class: 'primary', onclick: onMain });
    const foot = K.footer({ top: [refs.run.el], main: refs.main, alt: refs.alt });
    refs.plan = foot.plan;

    P = K.createPanel({
      id: 'lab', title: 'Lab', cls: 'lab-panel', state: ui, save: saveUi, headExtra: [refs.badge], foot: foot.el,
      tabs: [{ id: 'status', label: 'Status', content: status }, { id: 'settings', label: 'Settings', content: settings.content }, { id: 'log', label: 'Log', content: logt.content }],
      onClose: () => panel(false), onTab: () => (timer?.trigger ? timer.trigger() : render()), onMin: () => timer?.trigger?.(), opener: () => chrome?.opener,
      defaultPlace: () => ({ right: 20 }),
    });
    settingsDirty = true;
  }

  function renderForm(r) {
    const locked = state.running && !cfg.dryRun;
    const tab = ui.tab || 'status';
    if (tab === 'settings' || settingsDirty) {
      settingsDirty = false;
      refs.settings.sync(locked);
      setHidden(refs.listBox, cfg.mode !== 'list');
      refs.reserveChips.sync(RESERVE_ITEMS, cfg.mdReserve);
      if (cfg.mode === 'list') renderList(r);

      let changed = 0;
      for (const m of [refs.mode.sync(), refs.tier.sync(), refs.reserve.sync(), refs.autoClaim.sync(), refs.keepLive.sync()]) if (m) changed++;
      P.setTabBadge('settings', changed ? changed + ' setting' + (changed > 1 ? 's' : '') + ' changed from the defaults' : '');
    } else {
      let changed = 0;
      for (const k of ['mode', 'tierMode', 'mdReserve', 'autoClaim', 'keepLive']) if (!Object.is(cfg[k], DEFAULTS[k])) changed++;
      P.setTabBadge('settings', changed ? changed + ' setting' + (changed > 1 ? 's' : '') + ' changed from the defaults' : '');
    }

    setHidden(refs.run.el, !ui.dryRunSwitch);
    setProp(refs.dryRunSwitch.input, 'disabled', state.running || state.active);
    refs.run.sync();
    const runDis = state.running || state.active;
    refs.run.btns.forEach((b) => setProp(b, 'disabled', runDis));

    const confirming = !state.running && !viewDry() && Date.now() < confirmUntil;
    refs.plan.set(viewDry()
      ? 'Dry run: works out every step and writes "would send …" to the log, but sends nothing.'
      : `Live: starts research and claims results for you, one confirmed step at a time, keeping ${fmt(cfg.mdReserve)} MD.${confirming ? ' Click Confirm start to go.' : ''}`,
    { hidden: state.running, hot: confirming });
    setText(refs.main, state.running ? 'Stop' : state.active ? 'Stopping…' : viewDry() ? 'Start dry run' : confirming ? 'Confirm start' : 'Start live');
    setProp(refs.main, 'disabled', !state.running && (state.active || !r));
    setHidden(refs.alt, !confirming);
  }

  const onResize = () => { if (!resizeRaf && P?.el.isConnected) resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; P?.place(); }); };

  function renderPanel(r, sum, t) {
    setText(refs.badge, viewDry() ? 'Dry run' : 'Live');
    setClass(refs.badge, 'idc-badge' + (viewDry() ? '' : ' live'));
    if ((ui.tab || 'status') === 'status') {
      if (!sum) {
        refs.hero.set('—', '', 0); refs.rows.set([]); setText(refs.successNote, '');
        refs.state.set(t, 'Waiting for the game to load…');
      } else {
        const info = successInfo(r, sum), d = sum.d;
        refs.hero.set(sum.total ? `${sum.busy} of ${sum.total}` : '—', sum.total ? (sum.total === 1 ? 'Lab' : 'Labs') : 'no Lab built yet', sum.total ? (sum.busy / sum.total) * 100 : 0);
        refs.rows.set([
          ...(sum.total ? sum.rows.map((x) => [x.name, x.text]) : [['Labs', 'none built yet']]),
          ['Results waiting', d.pending + (cfg.autoClaim ? '' : ' (auto-claim off)')],
          ['MD', `${fmt(d.md)} · keeps ${fmt(cfg.mdReserve)}`],
          ['RD', fmt(d.rd)],
          ['Catalyst', sum.total ? sum.rows.map((x) => `${x.name} ${fmt(x.catalyst)}`).join(' · ') : '—'],
          ['Success', info.text],
          ['This run', `${state.sess.started} started · ${state.sess.claimed} claimed`],
        ]);
        setText(refs.successNote, info.note);
        refs.state.set(t, stateText(sum));
      }
    }
    renderForm(r);
    K.syncLog(P, ui, refs.logv);
  }

  function render() {
    if (!hasDom || state.unloaded) return;
    const open = !!P?.el.isConnected, expanded = open && !ui.min;
    const r = read();
    const t = tone();
    const sum = expanded && r && ((ui.tab || 'status') === 'status' || state.running) ? summary(r) : null;
    const chip = sum ?? chipSummary(r);
    chrome?.setPill(viewDry() ? 'Dry run' : 'Live', t, !state.running);
    chrome?.setChip(chip?.total ? `Lab ${chip.busy}/${chip.total}` : 'Lab', t, `Lab · ${sum ? stateText(sum) : state.running ? (cfg.dryRun ? 'Dry run' : 'Running') : stateText(null)}`);
    chrome?.setOpen(open);
    if (open) K.setTone(P.dot, t);
    if (expanded) renderPanel(r, sum, t);
  }

  function panel(show = true, opts = {}) {
    if (!hasDom || state.unloaded) return;
    if (show) { if (!P) buildPanel(); P.mount(opts); } else P?.unmount();
    ui.open = !!show; saveUi();
    if (timer?.trigger) timer.trigger(); else render();
  }

  function mountUi() {
    chrome = K.createChrome({
      label: 'Lab', navTitle: 'Keep the Manufacturing Lab researching', icon: ICON, navClass: 'lab-tab', chipClass: 'lab-chip',
      onToggle: () => K.togglePanel(P, ui, panel),
      navInsert: (nav, el) => nav.insertBefore(el, nav.querySelector('.cdf-tab')?.nextSibling ?? null),
      chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector('.tip-anchor') || null),
    });
    if (!ui.dryRunSwitch && !state.running && !state.active) cfg.dryRun = false;
    chrome.mount();
    timer = K.uiLoop ? K.uiLoop(render, { activeMs: 1000, idleMs: 4000, isActive: () => !!P?.el.isConnected && !ui.min }) : { t: setInterval(render, 1000), stop() { clearInterval(this.t); } };
    if (ui.open) panel(true); else render();
    addEventListener('resize', onResize);
  }
  function unmountUi() {
    timer?.stop?.(); timer = null;
    if (resizeRaf) { cancelAnimationFrame(resizeRaf); resizeRaf = 0; }
    P?.unmount(); chrome?.unmount();
    P = chrome = null;
    removeEventListener('resize', onResize);
  }

  return { render, panel, mountUi, unmountUi };
}
