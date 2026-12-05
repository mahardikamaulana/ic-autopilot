const UI_KEY = 'earlyGame.ui';
const ICON = '<svg class="nav-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16h4v-4h4V8h4V4"></path><circle cx="15" cy="4" r="1.6" fill="currentColor" style="stroke:var(--nav-accent)"></circle></svg>';

export const FIELDS = {
  workshops: { kind: 'count', label: 'Frame Timber Workshops', min: 0, max: 50 },
  sawmills: { kind: 'count', label: 'Sawmills (at least)', min: 0, max: 200 },
  ironMines: { kind: 'count', label: 'Iron Mines (at least)', min: 0, max: 100 },
  coalMines: { kind: 'count', label: 'Coal Mines (at least)', min: 0, max: 100 },
  goldMines: { kind: 'count', label: 'Gold Mines', min: 0, optional: true, empty: 'Auto' },
  ironFrameWorkshops: { kind: 'count', label: 'Iron Frame Workshops', min: 0, max: 50 },
  landPaybackHours: { kind: 'count', label: 'Land pays back within', min: 0, max: 1000, unit: 'h' },
  maxAcrePriceEarly: { kind: 'money', label: 'Land wall, early', min: 0 },
  maxAcrePrice: { kind: 'money', label: 'Land wall, later', min: 0 },
  boosterBatch: { kind: 'count', label: 'Booster batch', min: 1, max: 100 },
  boosterMinCash: { kind: 'money', label: 'Booster starts above', min: 0 },
  boosterKeepCash: { kind: 'money', label: 'Booster keeps', min: 0 },
  quarries: { kind: 'count', label: 'Limestone Quarries', min: 0, max: 50 },
  smelters: { kind: 'count', label: 'Smelters', min: 0, max: 50 },
  maxAcrePriceCritical: { kind: 'money', label: 'Land wall, plan buildings', min: 0 },
  landCashShare: { kind: 'pct', label: 'Land: share of cash', min: 0, max: 1, unit: '%' },
  boosterAcres: { kind: 'count', label: 'Booster acres kept free', min: 0, max: 100 },
  woodReserve: { kind: 'count', label: 'Wood never sold below', min: 0, max: 1000000 },
  sellKeepMinutes: { kind: 'count', label: 'Keep minutes of use', min: 0, max: 1440, unit: 'min' },
  maxBuyPrice: { kind: 'mult', label: 'Max buy price (× base)', min: 0.1, max: 100, unit: '×' },
  floorBuyMult: { kind: 'mult', label: 'Floor parts, max × base', min: 0, max: 100, unit: '×' },
  buyOrderMult: { kind: 'mult', label: 'Buy order price (× base)', min: 0.1, max: 100, unit: '×' },
  orderHoldHours: { kind: 'count', label: 'Order hold', min: 0, max: 720, unit: 'h' },
  maxActionsPerMin: { kind: 'count', label: 'Max actions per minute', min: 1, max: 60 },
  intervalMs: { kind: 'count', label: 'Check every', min: 500, max: 60000, unit: 'ms' },
  maxIdleMs: { kind: 'count', label: 'Slowest idle check', min: 500, max: 120000, unit: 'ms' },
  stallMinutes: { kind: 'count', label: 'Stall alert after', min: 0, max: 600, unit: 'min' },
};
const ADV_FIELDS = ['quarries', 'smelters', 'maxAcrePriceCritical', 'landCashShare', 'boosterAcres', 'woodReserve', 'sellKeepMinutes', 'maxBuyPrice', 'floorBuyMult', 'buyOrderMult', 'orderHoldHours', 'maxActionsPerMin', 'intervalMs', 'maxIdleMs', 'stallMinutes'];
const CHECKS = [
  ['sellAll', 'Sell spare full courier loads'],
  ['cdBooster', 'CD booster (build + demolish)'],
  ['floorUpgrades', 'Apply better floorplans'],
  ['buyKits', 'Buy kit parts the corp can\'t make'],
  ['postBuyOrders', 'Post buy orders when no one sells'],
  ['dispatchOffice', 'Also unlock the Dispatch Office'],
  ['autoResume', 'Resume Live after reload'],
];
const ADV_CHECKS = [
  ['liveResume', 'Live resume: after a reload in this tab, resume Live automatically'],
  ['autoShipCotton', 'Auto-ship Cotton'],
  ['saveForCritical', 'Save for a ready plan building before buying camps/farms'],
  ['resumePaused', 'Resume groups paused by an unpaid bill'],
];

export function createUi(core, cfg, DEFAULTS, state, { W, store, HAS_DOM, S, D, A }) {
  const { planOf, PLAN, read, usd, moneyFloor, powerText, acrePrice } = S;
  const ui = (() => { try { return { open: true, x: null, y: null, ...JSON.parse(store?.getItem(UI_KEY) || '{}') }; } catch { return { open: true, x: null, y: null }; } })();
  const saveUi = () => { try { store?.setItem(UI_KEY, JSON.stringify(ui)); } catch {} };

  const mk = core.h, K = core.ui;
  const setText = K.setText ?? ((el, t) => { if (el.textContent !== t) el.textContent = t; });
  const setClass = K.setClass ?? ((el, c) => { if (el.className !== c) el.className = c; });
  const setHidden = K.setHidden ?? ((el, v) => { const b = !!v; if (el.hidden !== b) el.hidden = b; });
  const setProp = (el, k, v) => { if (el[k] !== v) el[k] = v; };
  let P = null, chrome = null, uiTimer = null, confirmUntil = 0, settingsDirty = true, lastLogSig = '', resizeRaf = 0;
  const refs = {};
  let Rn = null;
  const setRunner = (r) => { Rn = r; };

  function setCfg(key, v) { cfg[key] = v; confirmUntil = 0; settingsDirty = true; state.save(); render(); }
  const shownOf = (key, v) => (Number.isFinite(v) ? K.fmt(FIELDS[key]?.kind === 'pct' ? v * 100 : v) : '');

  function parseField(key, text) {
    const f = FIELDS[key];
    const str = text.trim();
    if (str === '') return f.optional ? { v: Infinity } : { err: 'Required.' };
    const decimal = f.kind === 'usd' || f.kind === 'mult' || f.kind === 'pct';
    let v;
    if (decimal) {
      v = /^[$]?\d*\.?\d+[%×x]?$/i.test(str.replace(/[,\s_]/g, '')) ? Number(str.replace(/[$,%×x\s_]/gi, '')) : null;
      if (v != null && f.kind === 'pct') v /= 100;
    } else v = K.parseAmount(str);
    if (v == null) return { err: decimal ? 'Use a number like 1 or 0.5.' : f.kind === 'money' ? 'Use an amount like 500, 20k or 1.5m.' : 'Use a whole number.' };
    const disp = (x) => K.fmt(f.kind === 'pct' ? x * 100 : x);
    if (f.min != null && v < f.min) return { err: `At least ${disp(f.min)}.` };
    if (f.max != null && v > f.max) return { err: `At most ${disp(f.max)}.` };
    return { v };
  }

  const signed = (c) => (c < 0 ? '−' : '+') + usd(Math.abs(c));
  function amountOf(key) {
    const f = FIELDS[key];
    return K.amountField({
      label: f.label, prefix: f.kind === 'money' || f.kind === 'usd' ? '$' : '', suffix: f.unit, placeholder: f.empty || '',
      parse: (t) => parseField(key, t), format: (v) => shownOf(key, v),
      get: () => cfg[key], set: (v) => setCfg(key, v), def: DEFAULTS[key], redraw: render,
    });
  }

  function buildPanel() {
    refs.badge = mk('span', { class: 'idc-badge' });
    refs.fields = {};
    const amount = (...keys) => keys.map((k) => (refs.fields[k] = amountOf(k)).el);
    refs.toggles = {};
    for (const [key, label] of [...CHECKS, ...ADV_CHECKS]) refs.toggles[key] = K.toggleField(label, '', { get: () => cfg[key], set: (v) => setCfg(key, v), def: DEFAULTS[key] });
    const tog = (key) => refs.toggles[key].el;

    refs.hero = K.hero(planOf(cfg.plan).label);
    refs.rows = K.rowList();
    refs.state = K.stateLine();
    refs.cdNote = K.banner(() => W.cdFarm?.panel?.(true), 'Open CD Farm');
    refs.live = K.banner(() => { Rn.clearCountdown(); W.corePlan?.cancelResume?.(); render(); }, 'Cancel: resume as a dry run');
    refs.stall = K.banner(() => { Rn.snoozeStall(); render(); }, 'Snooze');
    refs.check = K.rowList();
    refs.log = mk('div', { class: 'idc-recent', 'aria-live': 'polite' });
    const checkSec = K.disclosure('Checklist', [refs.check.el], { open: !!ui.checkOpen, onToggle: (o) => { ui.checkOpen = o; saveUi(); } });
    const status = [refs.hero.el, refs.rows.el, refs.state.el, refs.cdNote.el, refs.live.el, refs.stall.el, refs.log, checkSec];

    refs.hours = K.inputBox({ label: 'Hours offline', suffix: 'h' });
    refs.hours.input.value = '8';
    refs.billNow = mk('div', { class: 'idc-desc' });
    const offBtn = mk('button', { type: 'button', onclick: () => { const hrs = Number(refs.hours.input.value); if (hrs > 0) { Rn.offline(hrs); render(); } } }, 'Keep bills');
    refs.dryRunSwitch = K.toggleField('Dry run switch', 'Shows the Dry run / Live switch in the footer. Dry run works out every step and sends nothing.', { get: () => !!ui.dryRunSwitch, set: (v) => { ui.dryRunSwitch = v; saveUi(); if (!state.running && !state.active) cfg.dryRun = v; render(); }, def: false });
    refs.planSel = K.selectField('Plan preset', core.plans.list().map((p) => ({ id: p.id, label: p.label })), { get: () => cfg.plan, set: (id) => setCfg('plan', id), def: DEFAULTS.plan, describe: (id) => planOf(id).desc });
    refs.settings = K.settingsTab({
      lockText: 'Stop the live run to change settings.',
      tail: [K.group('Experimental', refs.dryRunSwitch.el)],
      groups: [
        K.group('Plan', refs.planSel.el),
        K.group('Build targets', mk('div', { class: 'idc-two' }, ...amount('workshops', 'sawmills', 'ironMines', 'coalMines', 'goldMines', 'ironFrameWorkshops'))),
        K.group('Land price limits', mk('div', { class: 'idc-two' }, ...amount('landPaybackHours', 'maxAcrePriceEarly', 'maxAcrePrice')),
          mk('div', { class: 'idc-desc' }, 'Camps, farms and Gold Mines get land while it and the building pay back from their own income within this time; with no bid for what they make, the walls (most per acre, early on and later) apply.')),
        K.group('CD booster', mk('div', { class: 'idc-two' }, ...amount('boosterBatch', 'boosterMinCash', 'boosterKeepCash')), tog('cdBooster')),
        K.group('Automation', ...['sellAll', 'floorUpgrades', 'buyKits', 'postBuyOrders', 'dispatchOffice', 'autoResume'].map(tog)),
        K.group('Power bills', K.field('Going offline: keep power bills for', mk('div', { class: 'idc-inline' }, refs.hours.box, offBtn), refs.billNow)),
      ],
      advanced: K.disclosure('Advanced', [K.group(null, mk('div', { class: 'idc-two' }, ...amount(...ADV_FIELDS)), ...ADV_CHECKS.map(([key]) => tog(key)))],
        { open: !!ui.advOpen, onToggle: (o) => { ui.advOpen = o; saveUi(); } }),
      backup: { onExport: () => core.exportFile(), onImport: () => core.importFile(), onReset: () => K.resetSettings('Autopilot', { snapshot: Rn.exportCfg, reset: Rn.resetCfg, restore: Rn.importCfg }) },
    });

    refs.alertBtn = mk('button', { type: 'button', title: 'Notify me when Autopilot stops, stalls or changes phase while this tab is in the background', onclick: async () => { await core.askNotify(); render(); } }, 'Enable alerts');
    const logt = K.logTab({ extra: [refs.alertBtn] });
    refs.logv = logt.logv;

    refs.mode = K.runModeSeg(() => !!cfg.dryRun, (id) => { cfg.dryRun = id; confirmUntil = 0; render(); });
    refs.alt = mk('button', { onclick: () => { confirmUntil = 0; render(); } }, 'Cancel');
    refs.main = mk('button', { class: 'primary', onclick: onMain });
    const foot = K.footer({ top: [refs.mode.el], main: refs.main, alt: refs.alt });
    refs.plan = foot.plan;

    P = K.createPanel({
      id: 'ap', title: 'Autopilot', cls: 'egp-panel', state: ui, save: saveUi, headExtra: [refs.badge], foot: foot.el,
      tabs: [{ id: 'status', label: 'Status', content: status }, { id: 'settings', label: 'Settings', content: refs.settings.content }, { id: 'log', label: 'Log', content: logt.content }],
      onClose: () => panel(false), onTab: () => (uiTimer?.trigger ? uiTimer.trigger() : render()), onMin: () => uiTimer?.trigger?.(), opener: () => chrome?.opener,
      defaultPlace: () => { const side = document.querySelector('.primary-navigation')?.getBoundingClientRect(); return { left: side && side.right < innerWidth / 2 ? Math.round(side.right + 16) : 20 }; },
    });
    settingsDirty = true;
    lastLogSig = '';
  }

  const viewDry = () => !!cfg.dryRun;
  function cpOf(s) {
    let c = null; try { c = W.corePlan?.status?.() ?? null; } catch {}
    if (!c) return null;
    const p = s ? D.phaseOf(s) : null;
    c.handedOff &&= p === 'done' || p >= 4;
    return c.running || c.resumeIn > 0 || c.handedOff || p === 'done' ? c : null;
  }
  const coreView = (cp) => !!cp && (cp.running || cp.handedOff);
  const stages = () => planOf(cfg.plan).core.stages.map((x) => [x.id, x.name]);
  const lastStage = () => { const st = stages(); return st[st.length - 1][0]; };
  const endName = (id) => planOf(cfg.plan).core.end.find((e) => e.id === id)?.name;
  const lgStages = () => (planOf(cfg.plan).core.lategame?.stages ?? []).map((x) => [x.id, x.name]);
  const lgName = (id) => planOf(cfg.plan).core.lategame?.conditions?.find((c) => c.id === id)?.name;
  const lgStageName = (id) => lgStages().find(([k]) => k === id)?.[1];
  const phaseCount = () => { const ps = PLAN().phases; return ps[ps.length - 1].phase + 1; };

  function cpProgress(cp) {
    if (cp.stage === 'END' && cp.lategameStage) {
      const LG = lgStages(), j = LG.findIndex(([k]) => k === cp.lategameStage);
      if (j >= 0 && LG.length) return ((j + 1) / LG.length) * 100;
    }
    const STAGES = stages(), i = STAGES.findIndex(([k]) => k === cp.stage);
    if (cp.stage === 'END') return 100;
    if (i < 0) return 100 / (STAGES.length + 1);
    const ok = cp.end.filter((e) => / ok:/.test(e)).length;
    return ((1 + i + (cp.stage === lastStage() && cp.end.length ? ok / cp.end.length : 0)) / (STAGES.length + 1)) * 100;
  }
  function cpChecklist(cp) {
    const STAGES = stages(), i = cp.stage === 'END' ? STAGES.length : STAGES.findIndex(([k]) => k === cp.stage);
    const LG = cp.stage === 'END' && cp.lategameStage ? lgStages() : [];
    const li = LG.findIndex(([k]) => k === cp.lategameStage);
    return [
      ...STAGES.map(([k, what], j) => ['Stage ' + k + ' · ' + what, j < i ? '✓' : j === i ? 'now' : '·']),
      ...cp.end.map((e) => { const m = /^(E\d) (ok|NO):/.exec(e); return m ? [m[1] + ' · ' + (endName(m[1]) ?? ''), m[2] === 'ok' ? '✓' : '·'] : [e, '']; }),
      ...LG.map(([k, what], j) => ['Stage ' + k + ' · ' + what, j < li ? '✓' : j === li ? 'now' : '·']),
      ...(cp.stage === 'END' && cp.lategameStage ? (cp.lategame ?? []).map((e) => { const m = /^(L\d) (ok|NO):/.exec(e); return m ? [m[1] + ' · ' + (lgName(m[1]) ?? ''), m[2] === 'ok' ? '✓' : '·'] : [e, '']; }) : []),
      ...(cp.stage === 'END' && cp.achievements?.total > 0 ? [['Achievements', cp.achievements.unlocked + ' / ' + cp.achievements.total]] : []),
    ];
  }
  const cpMode = (c) => (c.resumeIn ? 'resuming Live in ' + c.resumeIn + ' s' : c.running ? (c.dryRun ? 'dry run' : 'live') : 'stopped');

  function onMain() {
    const s = read(), cp = cpOf(s);
    if (state.running || cp?.running) { if (cp?.running) W.corePlan.stop(); if (state.running) Rn.stop(); else render(); return; }
    const go = (dry) => { if (cp?.handedOff) { W.corePlan.start({ dryRun: dry }); render(); } else if (dry) Rn.start(); else Rn.start({ dryRun: false }); };
    if (viewDry()) return go(true);
    if (Date.now() < confirmUntil) { confirmUntil = 0; return go(false); }
    confirmUntil = Date.now() + 6000;
    render();
    setTimeout(render, 6100);
  }

  function tone(cp) {
    if (state.running && Rn.stalled) return 'err';
    if (coreView(cp)) return cp.running ? (cp.dryRun ? 'wait' : 'run') : cp.stopReason ? 'err' : '';
    if (state.running) return state.heldReason() || cfg.dryRun ? 'wait' : 'run';
    if (cp?.running) return cp.dryRun || cp.holds.length ? 'wait' : 'run';
    if (cp?.stopReason) return 'err';
    if (Rn.stopReason && Rn.stopReason !== 'stopped by you') return 'err';
    return '';
  }

  function cdFarmNote(cv) {
    const mine = [...state.holds].filter((w) => w !== 'corePlan' && w !== 'CD Farm');
    const fi = state.farmInfo();
    if (cv) {
      if (fi?.resumable) return { text: 'CD Farm has an interrupted run. Resume or discard it in CD Farm so it can farm CD for Core plan again.', btn: true };
      return mine.length ? { text: `Autopilot's selling and bill chores are paused from the console (${mine.join(', ')}). Run earlyGame.release() there to go on.`, btn: false } : null;
    }
    if (fi?.busy) return { text: `CD Farm is running${fi.f.stats?.by ? ` (${fi.f.stats.by})` : ''}. Autopilot waits until it stops.`, btn: true };
    if (fi?.resumable) return { text: 'CD Farm has an interrupted run. Its leftover camps are left alone, and no camps, farms or booster run until you resume or discard it there.', btn: true };
    if (mine.length) return { text: `Autopilot is paused from the console (${mine.join(', ')}). Run earlyGame.release() there to go on.`, btn: false };
    return null;
  }

  function countChangedCfg() {
    let n = !Object.is(cfg.plan, DEFAULTS.plan) ? 1 : 0;
    for (const k of Object.keys(FIELDS)) if (!Object.is(cfg[k], DEFAULTS[k])) n++;
    for (const [k] of [...CHECKS, ...ADV_CHECKS]) if (!!cfg[k] !== !!DEFAULTS[k]) n++;
    return n;
  }

  function renderPanel(s, ph, cp, t) {
    const on = state.running || !!cp?.running, dry = state.running || !cp?.running ? viewDry() : cp.dryRun;
    setText(refs.badge, dry ? 'Dry run' : 'Live');
    setClass(refs.badge, 'idc-badge' + (dry ? '' : ' live'));
    const tab = ui.tab || 'status';
    const cv = coreView(cp);

    if (tab === 'status') {
      if (!s) {
        refs.hero.set('—', '', 0); refs.rows.set([]); refs.check.set([]);
        refs.state.set(t, 'Waiting for the game to load…');
      } else {
        const list = !cv ? Rn.checklist(s) : null;
        const marks = list ? list.filter(([, v]) => /^(✓|·|researching|queued)/.test(v)) : [];
        const plan = planOf(cfg.plan).label;
        if (cv) refs.hero.set(cp.stage === 'END' ? (cp.lategameStage ? 'Stage ' + cp.lategameStage : 'Done') : cp.stage ? 'Stage ' + cp.stage : 'Starting', cp.stage === 'END' ? (cp.lategameStage ? 'lategame · ' + (lgStageName(cp.lategameStage) ?? '') : 'end conditions met') : cp.stage ? 'of ' + lastStage() + ' · core game' : 'core game', cpProgress(cp), plan);
        else refs.hero.set(ph === 'done' ? 'Early game done' : `Phase ${ph}`, ph === 'done' ? 'core game next' : 'of ' + phaseCount() + ' · early game',
          (ph === 'done' ? 100 : marks.length ? (marks.filter(([, v]) => v.startsWith('✓')).length / marks.length) * 100 : 0) / (stages().length + 1), plan);
        const cr = Rn.cashRate();
        refs.rows.set([
          ...(cv ? [['Early game', '✓ done']] : cp ? [['Core game', (cp.stage ? 'stage ' + cp.stage + ' · ' : '') + cpMode(cp)]] : []),
          ...(cv && cp.resumeIn ? [['Core game', cpMode(cp)]] : []),
          ...(cv && state.running ? [['Autopilot chores', cfg.dryRun ? 'dry run, sends nothing' : s.autoPower ? 'selling, bill resume' : 'until Auto power is on']] : []),
          ['Money', cv ? usd(s.money) : `${usd(s.money)} · floor ${usd(moneyFloor(s))}`],
          ['CD', K.fmt(s.cd)],
          ['Acres', `${s.acresUsed} / ${s.acresOwned} · next ${usd(acrePrice(s.landBought))}`],
          ...(cv ? [] : [['Power', powerText(s)]]),
          ['Courier', s.courierFree ? 'free' : `busy, ${A.courierEta(s)}`],
          ...(cv ? [] : [['Actions', `${Rn.actionsCount} sent this session`]]),
          ...(cr ? [['Cash change', `${signed(cr.perHour)}/h (last ${cr.mins} min)`]] : []),
          ...(Rn.rateScale < 1 ? [['Pace', `${Math.round(Rn.rateScale * 100)}% after an action the server did not apply`]] : []),
        ]);
        const skip = new Set(['Phase', 'Money', 'CD', 'Acres', 'Power', 'Courier']);
        refs.check.set(cv ? [['Early game · Phases 1-' + phaseCount(), '✓'], ...cpChecklist(cp)]
          : [...list.filter(([k]) => !skip.has(k)).map(([k, v]) => [k, String(v)]), ...stages().map(([k, what]) => ['Stage ' + k + ' · ' + what, '·'])]);
        const held = state.running && state.heldReason();
        let next = '';
        if (!cv) {
          try { const d = D.decide(s); next = d.wait ? 'Waiting: ' + d.wait : 'Next: ' + d.reason; } catch (e) { next = 'error: ' + e.message; }
        }
        const cpLine = cp && (cp.running || cp.resumeIn || !state.running) ? (cp.running ? (cp.dryRun ? 'Dry run. ' : '') + 'Core plan ' + (cp.next ? 'next: ' + cp.next : cp.waits[0] ? 'waiting: ' + cp.waits[0] : 'is reading the game…')
          : cp.resumeIn ? `Core plan resuming Live in ${cp.resumeIn} s.`
          : 'Core plan stopped' + (cp.stopReason ? ': ' + cp.stopReason : '') + '.') : '';
        refs.state.set(t, cv ? cpLine || 'Core plan stopped.'
          : held ? `Paused: ${held}`
            : cpLine ? cpLine
              : state.running ? (cfg.dryRun ? 'Dry run. ' : '') + next
                : (Rn.stopReason ? `Stopped: ${Rn.stopReason}. ` : 'Stopped. ') + next);
      }
      const n = cdFarmNote(cv);
      refs.cdNote.set(n?.text ?? '', !!n?.btn && !!W.cdFarm?.panel);
      const recent = cv ? core.ledger.list().filter((e) => e.mod === 'CP').slice(-6).reverse().map((e) => new Date(e.t).toLocaleTimeString() + ' ' + e.text) : Rn.log;
      const rSig = recent.join('\n');
      if (rSig !== lastLogSig) { lastLogSig = rSig; refs.log.replaceChildren(...recent.map((l) => mk('div', {}, l))); }
      if (Rn.liveCountdownUntil) {
        const sLeft = Math.max(0, Math.ceil((Rn.liveCountdownUntil - Date.now()) / 1000));
        refs.live.set(
          `Resuming Live after the reload in ${sLeft} s. ${ui.dryRunSwitch ? 'Cancel to resume as a dry run instead.' : 'Cancel to stay stopped.'}`,
          true,
          ui.dryRunSwitch ? 'Cancel: resume as a dry run' : 'Cancel',
        );
      } else if (cp?.resumeIn) {
        const keepDry = cp.running && cp.dryRun;
        refs.live.set(
          `Core plan resumes Live after the reload in ${cp.resumeIn} s. ${keepDry ? 'Cancel to keep it a dry run.' : 'Cancel to stay stopped.'}`,
          true,
          keepDry ? 'Cancel: keep dry run' : 'Cancel',
        );
      } else refs.live.set('');
      refs.stall.set(Rn.stalled ? `Looks stalled: ${Rn.stalled}. Autopilot keeps running; check the log below.` : '');
    }

    K.syncLog(P, ui, refs.logv);
    if (tab === 'log') setHidden(refs.alertBtn, core.notifyPerm() !== 'default');

    if (tab === 'settings' || settingsDirty) {
      settingsDirty = false;
      refs.settings.sync(state.running && !cfg.dryRun);
      let changed = refs.planSel.sync() ? 1 : 0;
      for (const f of Object.values(refs.fields)) if (f.sync()) changed++;
      for (const k of Object.keys(refs.toggles)) if (refs.toggles[k].sync()) changed++;
      P.setTabBadge('settings', changed ? changed + ' setting' + (changed > 1 ? 's' : '') + ' changed from the defaults' : '');
      setText(refs.billNow, `Now ${cfg.billHours} h${s ? ` = ${usd(moneyFloor(s))} kept` : ''}. Back to 1 h on reload.`);
    } else {
      const changed = countChangedCfg();
      P.setTabBadge('settings', changed ? changed + ' setting' + (changed > 1 ? 's' : '') + ' changed from the defaults' : '');
    }

    setHidden(refs.mode.el, !ui.dryRunSwitch);
    setProp(refs.dryRunSwitch.input, 'disabled', state.running || state.active);
    refs.mode.sync();
    const modeDis = on || state.active;
    refs.mode.btns.forEach((b) => setProp(b, 'disabled', modeDis));
    const owner = !on ? Rn.lockOwner() : null;
    const other = owner && owner !== state.TAB && !state.running;
    const confirming = !on && !viewDry() && Date.now() < confirmUntil;
    refs.plan.set(viewDry()
      ? 'Dry run: works out every step and writes it to the log, but sends nothing.'
      : `Live: sends actions to the game, one confirmed step at a time, and never spends below the power-bill floor${s ? ` (${usd(moneyFloor(s))})` : ''}.${confirming ? ' Click Confirm start to go.' : ''}`,
      { hidden: on, hot: confirming });
    setText(refs.main, on ? 'Stop' : other ? 'Running in another tab' : state.active ? 'Stopping…' : viewDry() ? 'Start dry run' : confirming ? 'Confirm start' : 'Start live');
    setProp(refs.main, 'disabled', !on && (other || state.active || !s));
    setHidden(refs.alt, !confirming);
  }

  const onResize = () => { if (!resizeRaf && P?.el.isConnected) resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; P?.place(); }); };

  function render() {
    if (!HAS_DOM || state.unloaded) return;
    const s = read();
    const cp = cpOf(s);
    const t = tone(cp);
    const ph = s ? (cp?.handedOff ? 'done' : D.phaseOf(s)) : null;
    const dry = state.running || !cp?.running ? viewDry() : cp.dryRun, stage = cp?.running && cp.stage;
    chrome?.setPill(!coreView(cp) && state.heldReason() ? 'Held' : dry ? 'Dry run' : ph === 'done' ? (stage ? 'Core ' + stage : 'P' + phaseCount() + ' done') : `P${ph ?? '?'}`, t, !(state.running || cp?.running));
    chrome?.setChip(ph == null ? 'Autopilot' : ph === 'done' ? (stage ? 'Stage ' + stage : 'Early game done') : `Phase ${ph}`, t,
      `Autopilot · ${state.running ? (state.heldReason() ? 'paused' : cfg.dryRun ? 'dry run' : 'live') : 'stopped'}` + (cp ? ' · Core plan · ' + cpMode(cp) : ''));
    const open = !!P?.el.isConnected, expanded = open && !ui.min;
    chrome?.setOpen(open);
    if (open) K.setTone(P.dot, t);
    if (expanded) renderPanel(s, ph, cp, t);
  }

  function panel(show = true, opts = {}) {
    if (!HAS_DOM || state.unloaded) return;
    if (show) { if (!P) buildPanel(); P.mount(opts); } else P?.unmount();
    ui.open = !!show; saveUi();
    if (uiTimer?.trigger) uiTimer.trigger(); else render();
  }

  function mountUi() {
    chrome = K.createChrome({
      label: 'Autopilot', navTitle: 'Autopilot: ' + planOf(cfg.plan).label, icon: ICON, navClass: 'egp-tab', chipClass: 'egp-chip',
      onToggle: () => K.togglePanel(P, ui, panel),
      navInsert: (nav, el) => nav.insertBefore(el, nav.querySelector('.cdf-tab')),
      chipInsert: (tools, el) => tools.insertBefore(el, tools.querySelector('.cdf-chip') || tools.querySelector('.tip-anchor') || null),
    });
    if (!ui.dryRunSwitch && !state.running && !state.active) cfg.dryRun = false;
    chrome.mount();
    uiTimer = K.uiLoop ? K.uiLoop(render, { activeMs: 1000, idleMs: 4000, isActive: () => !!P?.el.isConnected && !ui.min }) : { t: setInterval(render, 1000), stop() { clearInterval(this.t); } };
    if (ui.open) panel(true); else render();
    addEventListener('resize', onResize);
  }

  function unmountUi() {
    uiTimer?.stop?.(); uiTimer = null;
    if (resizeRaf) { cancelAnimationFrame(resizeRaf); resizeRaf = 0; }
    P?.unmount(); chrome?.unmount();
    P = chrome = null;
    if (typeof removeEventListener === 'function') removeEventListener('resize', onResize);
  }

  return { FIELDS, ui, render, panel, mountUi, unmountUi, setRunner };
}
