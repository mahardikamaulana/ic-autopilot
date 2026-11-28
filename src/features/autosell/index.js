// ---- AUTO SHIP (window.autoSell) -------------------------------------------
import { createAutoSellJobs } from './jobs.js';
import { createAutoSellUi } from './ui.js';

export function createAutoSell(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const store = (() => { try { return W.localStorage ?? null; } catch { return null; } })();
  if (W.autoSell?._unload) W.autoSell._unload();

  let ui = null;
  const jobsApi = createAutoSellJobs({
    core,
    store,
    getRenderAll: () => ui?.renderAll ?? (() => {}),
    onMoveJob: (old, next) => ui?.onBidGone(old, next),
  });
  ui = createAutoSellUi({ core, hasDom: HAS_DOM, jobsApi });

  W.autoSell = {
    start: jobsApi.start,
    stop: jobsApi.stop,
    jobs: jobsApi.listJobs,
    status: jobsApi.status,
    items: jobsApi.items,
    open: ui.openMenu,
    cfg: jobsApi.cfg,
    get running() { return jobsApi.jobs.size > 0; },
    _decide: jobsApi.decide,
    _unitCost: jobsApi.unitCost,
    _order: jobsApi.jobOrder,
    _unload() {
      jobsApi.state.unloaded = true;
      jobsApi.jobs.clear();
      jobsApi.wakeUp();
      ui.unmountUi();
    },
  };

  jobsApi.restore();
  if (HAS_DOM) (async () => {
    while (!document.querySelector('.primary-navigation') || !jobsApi.read()) {
      if (jobsApi.state.unloaded) return;
      await core.sleep(500);
    }
    if (jobsApi.state.unloaded) return;
    ui.mountUi();
    if (jobsApi.jobs.size) {
      core.ledger.add('AS', 'info', 'resumed ' + jobsApi.jobs.size + ' auto ship job' + (jobsApi.jobs.size > 1 ? 's' : '') + ' from the last session');
      jobsApi.loop();
    }
    console.log('[autoSell] ready: "Auto ship" button on every bid in the Market table, or autoSell.start({ deal, total, keep })');
  })();
  return W.autoSell;
}
