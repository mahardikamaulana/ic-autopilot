// ---- AUTO TRANSFER DOM UI --------------------------------------------------
export function createAutoTransferUi({ core, hasDom, store, jobsApi, onOpenState }) {
  const { h, REGION_NAMES, regionName, toInt } = core;
  const K = core.ui;
  const { jobs, conf, state, num, itemOf, nameOf, loadOf, stockOf, regionOpen, inFlightTo, read, activeRules, start, stop, pause, setPriorityPreset, applyPlanRoutes, activeCount } = jobsApi;
  const UI_KEY = 'autoTransfer.ui';
  const ui = (() => { try { return { open: false, x: null, y: null, tab: 'routes', ...JSON.parse(store?.getItem(UI_KEY) || '{}') }; } catch { return { open: false, x: null, y: null, tab: 'routes' }; } })();
  const saveUi = () => { try { store?.setItem(UI_KEY, JSON.stringify(ui)); } catch {} };

  const ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h11M12 4l3 3-3 3"/><path d="M16 13H5M8 10l-3 3 3 3" style="stroke:var(--nav-accent)"/></svg>';
  const CSS = '.at-panel{--kind:#3bb5a3}.at-card{display:grid;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--border,rgba(255,255,255,.09));background:var(--surface-2,#1d1d20)}' +
    '.at-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.at-title{font-weight:600;font-size:13px}' +
    '.at-meta{font-size:12px;color:var(--ink-2,#b6b6ba);font-variant-numeric:tabular-nums}.at-status{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}' +
    '.at-pill{padding:1px 7px;border-radius:999px;font-size:11px;background:var(--surface-3,#27272a);color:var(--ink-2,#b6b6ba)}' +
    '.at-pill.good{background:rgba(34,181,115,.14);color:var(--status-good,#22b573)}.at-pill.warn{background:rgba(242,169,59,.14);color:var(--status-warn,#f2a93b)}';

  const QUICK_ITEMS = ['Fuel', 'Iron Frame', 'Concrete', 'Glass'];
  const setText = K.setText ?? ((el, t) => { if (el.textContent !== t) el.textContent = t; });
  const setClass = K.setClass ?? ((el, c) => { if (el.className !== c) el.className = c; });
  const setProp = (el, k, v) => { if (el[k] !== v) el[k] = v; };
  let P = null, chrome = null, styleEl = null, timer = null, editingKey = null, cardsSig = '', resizeRaf = 0;
  const refs = {};

  function resolveItemId(catalog, val) {
    const s = String(val ?? '').trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) {
      const it = itemOf(catalog, +s);
      return it ? it.id : null;
    }
    const low = s.toLowerCase();
    const hit = (catalog?.items ?? []).find((it) => String(it.name).toLowerCase() === low);
    return hit ? hit.id : null;
  }

  function populateRegions(sel, st, selected) {
    const cur = String(selected ?? sel.value ?? 0);
    const sig = REGION_NAMES.map((n, i) => i + ':' + (regionOpen(st, i) ? 1 : 0)).join(',');
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      sel.replaceChildren(...REGION_NAMES.map((name, i) => h('option', { value: String(i) }, name + (regionOpen(st, i) ? '' : ' (locked)'))));
    }
    if (sel.value !== cur) sel.value = cur;
  }

  function populateItems(catalog) {
    const items = (catalog?.items ?? []).filter((it) => it.id > 0).slice().sort((a, b) => a.name.localeCompare(b.name));
    const sig = String(items.length);
    if (refs.datalist.dataset.sig === sig) return;
    refs.datalist.dataset.sig = sig;
    refs.datalist.replaceChildren(...items.map((it) => h('option', { value: it.name })));
  }

  function loadEditor(j) {
    const r = read();
    editingKey = j ? jobsApi.keyOf(j.from, j.to, j.item) : null;
    refs.from.value = String(j?.from ?? 0);
    refs.to.value = String(j?.to ?? 1);
    refs.itemIn.value = j ? nameOf(r, j.item) : 'Fuel';
    refs.minIn.value = String(j?.minDest ?? 100);
    refs.targetIn.value = String(j?.targetDest ?? 300);
    refs.reserveIn.value = String(j?.reserve ?? 100);
    refs.prioIn.value = j?.priority == null ? '' : String(j.priority);
    refs.fullIn.checked = !!j?.fullLoads;
    refs.saveBtn.textContent = editingKey ? 'Update route' : 'Add route';
    refs.cancelBtn.hidden = !editingKey;
    renderPreview();
  }

  function renderPreview(rArg) {
    const r = rArg ?? read();
    if (!r) { setText(refs.preview, 'Waiting for game state…'); return; }
    const from = toInt(refs.from.value, 0, 3, 0);
    const to = toInt(refs.to.value, 0, 3, 1);
    const itemId = resolveItemId(r.catalog, refs.itemIn.value);
    if (itemId == null) { setText(refs.preview, 'Pick a valid item name or ID.'); return; }
    if (from === to) { setText(refs.preview, 'Source and destination regions must differ.'); return; }
    const it = itemOf(r.catalog, itemId);
    const src = stockOf(r.st, from, itemId);
    const dst = stockOf(r.st, to, itemId);
    const fly = inFlightTo(r.st, to, itemId);
    const load = loadOf(it, r.st);
    setText(refs.preview, `${regionName(from)}: ${num(src)} · ${regionName(to)}: ${num(dst)}${fly ? ' (+' + num(fly) + ' in transit)' : ''} · Load: ${num(load)}/trip`);
  }

  function onSaveRoute(e) {
    e?.preventDefault();
    const r = read();
    if (!r) { core.toast('Game state not loaded yet', 'error'); return; }
    const from = toInt(refs.from.value, 0, 3, 0);
    const to = toInt(refs.to.value, 0, 3, 1);
    const item = resolveItemId(r.catalog, refs.itemIn.value);
    if (item == null) { core.toast('Unknown item: ' + refs.itemIn.value, 'error'); return; }
    if (from === to) { core.toast('Source and destination must be different regions', 'error'); return; }
    const minDest = toInt(refs.minIn.value, 1, 1e12, 100);
    const targetDest = Math.max(minDest, toInt(refs.targetIn.value || minDest, 1, 1e12, minDest));
    const reserve = toInt(refs.reserveIn.value, 0, 1e12, 0);
    const rawPrio = refs.prioIn.value.trim();
    const priority = rawPrio === '' ? null : toInt(rawPrio, -1e6, 1e6, null);
    const fullLoads = !!refs.fullIn.checked;
    const nextKey = jobsApi.keyOf(from, to, item);
    if (editingKey && editingKey !== nextKey) stop(editingKey);
    start({ from, to, item, minDest, targetDest, reserve, fullLoads, priority });
    loadEditor(null);
    render();
  }

  function buildPanel() {
    refs.badge = h('span', { class: 'idc-badge' });
    const planLabel = () => core.plans?.current?.()?.label ?? 'Active plan';
    const prioOpts = [
      { id: 'plan', label: 'Follow active plan (' + planLabel() + ')' },
      { id: 'balanced', label: 'Balanced' },
      { id: 'fuelFirst', label: 'Fuel first' },
      { id: 'kitFirst', label: 'Kit parts first' },
      { id: 'starvationFirst', label: 'Starvation first' },
    ];
    refs.prioSel = h('select', { class: 'idc-sel', 'aria-label': 'Priority rules', onchange: () => setPriorityPreset(refs.prioSel.value) },
      ...prioOpts.map((o) => h('option', { value: o.id }, o.label)));
    refs.applyPlanBtn = h('button', {
      type: 'button',
      onclick: () => {
        try {
          const res = applyPlanRoutes();
          core.toast(res.count ? `Applied ${res.count} route${res.count > 1 ? 's' : ''} from plan` : 'No unlocked charter routes to apply', res.count ? 'success' : 'info');
          render();
        } catch (err) { core.toast(err.message, 'error'); }
      },
    }, 'Apply plan routes');
    refs.policyDesc = h('div', { class: 'idc-desc' });
    const prioGroup = K.group('Priority & plan',
      K.field('Priority rules', refs.prioSel, refs.policyDesc),
      h('div', { class: 'idc-tools' }, refs.applyPlanBtn));

    refs.from = h('select', { class: 'idc-sel', 'aria-label': 'From region', onchange: () => renderPreview() });
    refs.to = h('select', { class: 'idc-sel', 'aria-label': 'To region', onchange: () => renderPreview() });
    refs.datalist = h('datalist', { id: 'at-items-list' });
    refs.itemIn = h('input', { type: 'text', list: 'at-items-list', placeholder: 'Item name or ID', 'aria-label': 'Item', oninput: () => renderPreview() });
    refs.quickBar = h('div', { class: 'idc-quicks' }, ...QUICK_ITEMS.map((name) => h('button', {
      type: 'button',
      onclick: () => { refs.itemIn.value = name; renderPreview(); },
    }, name)));
    refs.minIn = h('input', { type: 'number', min: '1', value: '100', 'aria-label': 'Min destination stock' });
    refs.targetIn = h('input', { type: 'number', min: '1', value: '300', 'aria-label': 'Target destination stock' });
    refs.reserveIn = h('input', { type: 'number', min: '0', value: '100', 'aria-label': 'Source reserve' });
    refs.prioIn = h('input', { type: 'number', placeholder: 'Auto', 'aria-label': 'Route priority override' });
    refs.fullIn = h('input', { type: 'checkbox' });
    refs.preview = h('div', { class: 'idc-desc' });
    refs.saveBtn = h('button', { type: 'submit', class: 'primary' }, 'Add route');
    refs.cancelBtn = h('button', { type: 'button', hidden: true, onclick: () => loadEditor(null) }, 'Cancel');

    const form = h('form', { onsubmit: onSaveRoute, class: 'idc-group' },
      refs.datalist,
      h('div', { class: 'idc-two' },
        K.field('From', refs.from),
        K.field('To', refs.to)),
      K.field('Item', h('div', { class: 'idc-inp' }, refs.itemIn), refs.quickBar),
      h('div', { class: 'idc-two' },
        K.field('Min dest', h('div', { class: 'idc-inp' }, refs.minIn)),
        K.field('Target dest', h('div', { class: 'idc-inp' }, refs.targetIn))),
      h('div', { class: 'idc-two' },
        K.field('Source reserve', h('div', { class: 'idc-inp' }, refs.reserveIn)),
        K.field('Priority (opt.)', h('div', { class: 'idc-inp' }, refs.prioIn))),
      h('label', { class: 'idc-check' }, refs.fullIn, h('span', {}, 'Full courier loads only', h('small', {}, 'Wait until a full load (or full deficit) is ready in source stock'))),
      refs.preview,
      h('div', { class: 'idc-tools' }, refs.saveBtn, refs.cancelBtn));

    refs.routesList = h('div', { class: 'idc-group' });
    const routesPane = [prioGroup, K.group('Add / edit route', form), K.group('Active routes', refs.routesList)];
    const logt = K.logTab({ mod: 'AT', clearable: false });
    refs.logv = logt.logv;

    P = K.createPanel({
      id: 'at', title: 'Auto transfer', cls: 'at-panel', state: ui, save: saveUi, headExtra: [refs.badge],
      tabs: [{ id: 'routes', label: 'Routes', content: routesPane }, { id: 'log', label: 'Log', content: logt.content }],
      onClose: () => panel(false), onTab: () => (timer?.trigger ? timer.trigger() : render()), onMin: () => timer?.trigger?.(), opener: () => chrome?.opener,
      defaultPlace: () => ({ right: 20 }),
    });
    cardsSig = '';
    loadEditor(null);
  }

  function renderRoutes(r) {
    const active = activeCount();
    setText(refs.badge, active ? `${active} active` : 'Idle');
    setClass(refs.badge, 'idc-badge' + (active ? ' live' : ''));
    if ((ui.tab || 'routes') !== 'routes') return;

    const plan = core.plans?.current?.();
    const planOpt = refs.prioSel.querySelector('option[value="plan"]');
    if (planOpt) setText(planOpt, 'Follow active plan (' + (plan?.label ?? 'default') + ')');
    if (refs.prioSel.value !== conf.priorityMode) refs.prioSel.value = conf.priorityMode;
    const pol = core.courier?.effectivePolicy?.();
    setText(refs.policyDesc, pol ? `Courier queue: ${pol.order.join(' → ')} (max ${pol.maxConsecutive} in a row)` : '');
    setProp(refs.applyPlanBtn, 'disabled', !r || !(plan?.transfers?.routes?.length));

    if (r) {
      populateRegions(refs.from, r.st, refs.from.value || '0');
      populateRegions(refs.to, r.st, refs.to.value || '1');
      populateItems(r.catalog);
    }
    renderPreview(r);

    if (!jobs.size) {
      if (cardsSig !== '__empty__') {
        cardsSig = '__empty__';
        refs.routesList.replaceChildren(h('div', { class: 'idc-desc' }, 'No cross-region routes yet. Add one above or apply routes from the active plan.'));
      }
      return;
    }

    const rules = activeRules();
    const rows = [...jobs.entries()].map(([key, j]) => {
      const src = r ? stockOf(r.st, j.from, j.item) : 0;
      const dst = r ? stockOf(r.st, j.to, j.item) : 0;
      const fly = r ? inFlightTo(r.st, j.to, j.item) : 0;
      const reason = core.courier?.explainJob ? core.courier.explainJob({ job: j, destStock: dst, inFlight: fly, destEff: dst + fly }, rules, { catalog: r?.catalog }) : '';
      return { key, j, src, dst, fly, reason };
    });
    const nextSig = rows.map(({ key, j, src, dst, fly, reason }) => `${key}|${src}|${dst}|${fly}|${j.status}|${j.tone}|${j.moved}|${j.paused}|${j.minDest}|${j.targetDest}|${j.reserve}|${reason}`).join('\n');
    if (nextSig === cardsSig) return;
    cardsSig = nextSig;

    const cards = rows.map(({ key, j, src, dst, fly, reason }) => {
      const pillCls = 'at-pill' + (j.tone === 'good' ? ' good' : j.tone === 'warn' ? ' warn' : '');
      return h('div', { class: 'at-card', 'data-route': key },
        h('div', { class: 'at-head' },
          h('span', { class: 'at-title' }, `${nameOf(r, j.item)} · ${regionName(j.from)} → ${regionName(j.to)}`),
          h('span', { class: pillCls }, j.status || 'Idle')),
        h('div', { class: 'at-meta' }, `${num(src)} → ${num(dst)}${fly ? ' (+' + num(fly) + ' in transit)' : ''} · min ${num(j.minDest)} / target ${num(j.targetDest)} · keep ${num(j.reserve)}`),
        h('div', { class: 'at-status' },
          h('span', { class: 'idc-desc' }, `${reason ? reason + ' · ' : ''}${num(j.moved)} moved`),
          h('div', { class: 'idc-tools' },
            h('button', { type: 'button', onclick: () => pause(key) }, j.paused ? 'Resume' : 'Pause'),
            h('button', { type: 'button', onclick: () => loadEditor(j) }, 'Edit'),
            h('button', { type: 'button', onclick: () => stop(key) }, 'Stop'))));
    });
    refs.routesList.replaceChildren(...cards);
  }

  function render() {
    if (!hasDom || state.unloaded) return;
    const open = !!P?.el.isConnected, expanded = open && !ui.min;
    const active = activeCount();
    const tone = active ? 'run' : '';
    chrome?.setPill(active ? String(active) : '', tone, !active);
    chrome?.setChip(active ? `Transfers ${active}` : 'Transfers', tone, active ? `${active} active transfer route${active > 1 ? 's' : ''}` : 'Inter-region transfers');
    chrome?.setOpen(open);
    if (open) K.setTone(P.dot, tone);
    if (expanded) {
      const r = (ui.tab || 'routes') === 'routes' ? read() : null;
      renderRoutes(r);
      K.syncLog(P, ui, refs.logv);
    }
  }

  function panel(show = true, opts = {}) {
    if (!hasDom || state.unloaded) return;
    if (show) { if (!P) buildPanel(); P.mount(opts); } else P?.unmount();
    ui.open = !!show; saveUi();
    onOpenState?.(ui.open);
    if (timer?.trigger) timer.trigger(); else render();
  }

  const onResize = () => { if (!resizeRaf && P?.el.isConnected) resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; P?.place(); }); };

  function mountUi() {
    if (!styleEl) {
      styleEl = h('style', { id: 'at-style' }, CSS);
      document.head.append(styleEl);
    }
    chrome = K.createChrome({
      label: 'Transfers', navTitle: 'Inter-region stock balancer (Auto transfer)', icon: ICON, navClass: 'at-tab', chipClass: 'at-chip',
      onToggle: () => K.togglePanel(P, ui, panel),
      navInsert: (nav, el) => nav.insertBefore(el, nav.querySelector('.lab-tab')?.nextSibling ?? null),
      chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector('.tip-anchor') || null),
    });
    chrome.mount();
    timer = K.uiLoop ? K.uiLoop(render, { activeMs: 1000, idleMs: 4000, isActive: () => !!P?.el.isConnected && !ui.min }) : { t: setInterval(render, 1000), stop() { clearInterval(this.t); } };
    if (ui.open) panel(true); else render();
    addEventListener('resize', onResize);
  }

  function unmountUi() {
    timer?.stop?.(); timer = null;
    if (resizeRaf) { cancelAnimationFrame(resizeRaf); resizeRaf = 0; }
    P?.unmount(); chrome?.unmount();
    styleEl?.remove(); styleEl = null;
    P = chrome = null;
    removeEventListener('resize', onResize);
  }

  return { render, panel, mountUi, unmountUi };
}
