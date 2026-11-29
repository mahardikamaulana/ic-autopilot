// ---- AUTO TRANSFER (window.autoTransfer) ------------------------------------
import { createAutoTransferJobs } from './jobs.js';
import { createAutoTransferUi } from './ui.js';

export function createAutoTransfer(core) {
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (!core) throw new Error('the shared core did not load');
  const HAS_DOM = typeof document !== 'undefined' && !!document.body;
  const store = (() => { try { return W.localStorage ?? null; } catch { return null; } })();
  if (W.autoTransfer?._unload) W.autoTransfer._unload();

  let ui = null;
  const jobsApi = createAutoTransferJobs({
    core,
    getRenderAll: () => ui?.render ?? (() => {}),
  });
  ui = createAutoTransferUi({ core, hasDom: HAS_DOM, store, jobsApi });

  W.autoTransfer = {
    start: jobsApi.start,
    stop: jobsApi.stop,
    pause: jobsApi.pause,
    applyPlanRoutes: jobsApi.applyPlanRoutes,
    setPriorityPreset: jobsApi.setPriorityPreset,
    jobs: jobsApi.listJobs,
    status: jobsApi.status,
    open: (show = true, opts) => ui.panel(show, opts),
    cfg: jobsApi.cfg,
    conf: jobsApi.conf,
    exportCfg: jobsApi.exportCfg,
    importCfg: jobsApi.importCfg,
    get running() { return jobsApi.activeCount() > 0; },
    _decide: jobsApi.decide,
    _rank: jobsApi.rankCandidates,
    _activeRules: jobsApi.activeRules,
    _unload() {
      jobsApi.state.unloaded = true;
      jobsApi.jobs.clear();
      jobsApi.wakeUp();
      core.courier?.clearWaiting?.('autoTransfer');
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
    if (jobsApi.activeCount() > 0) {
      core.ledger.add('AT', 'info', 'resumed ' + jobsApi.activeCount() + ' auto transfer route' + (jobsApi.activeCount() > 1 ? 's' : ''));
      jobsApi.loop();
    }
  })();
  return W.autoTransfer;
}
