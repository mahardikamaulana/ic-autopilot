// ---- config export / import, settings helper, stop-all hotkey ----
export function missingFields(obj, paths) {
  return paths.filter((p) => { let v = obj; for (const k of p.split('.')) { v = v?.[k]; if (v === undefined || v === null) return true; } return false; });
}

export function createConfig({ store, hasDom, W, ledgerApi, toast, h }) {
  function stopAll(why = 'stop-all') {
    const live = [];
    try { if (W.earlyGame?.running) { W.earlyGame.stop(); live.push('Autopilot'); } } catch (e) { console.error(e); }
    try { if (W.cdFarm?.running) { W.cdFarm.stop(); live.push('CD Farm'); } else if (W.cdFarm?.pauseAuto?.()) live.push('CD Farm Auto'); } catch (e) { console.error(e); }
    try { if (W.corePlan?.running) { W.corePlan.stop(); live.push('Core plan'); } } catch (e) { console.error(e); }
    try { if (W.labRunner?.running) { W.labRunner.stop(); live.push('Lab'); } } catch (e) { console.error(e); }
    try { if (W.autoSell?.running) { W.autoSell.stop(); live.push('Auto ship'); } } catch (e) { console.error(e); }
    try { if (W.autoWithdraw?.running) { W.autoWithdraw.stop(); live.push('Auto withdraw'); } } catch (e) { console.error(e); }
    try { if (W.autoTransfer?.running) { W.autoTransfer.stop(); live.push('Auto transfer'); } } catch (e) { console.error(e); }
    try { if (W.autoUtil?.running) { W.autoUtil.stop(); live.push('Auto utilities'); } } catch (e) { console.error(e); }
    try { if (W.autoModules?.running) { W.autoModules.stop(); live.push('Auto modules'); } } catch (e) { console.error(e); }
    try { if (W.autoCourier?.running) { W.autoCourier.stop(); live.push('Auto courier'); } } catch (e) { console.error(e); }
    try { if (W.autoHq?.running) { W.autoHq.stop(); live.push('Auto HQ'); } } catch (e) { console.error(e); }
    ledgerApi.add('--', 'info', 'stop all (' + why + '): ' + (live.join(' + ') || 'nothing was running'));
    toast(live.length ? 'Stopped ' + live.join(' + ') + ' (' + why + ')' : 'Nothing was running');
    return live;
  }

  const onKey = (e) => { if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyX') { e.preventDefault(); stopAll('Alt+Shift+X'); } };
  if (hasDom) addEventListener('keydown', onKey, true);

  const rep = (_k, v) => (v === Infinity ? 'Infinity' : v);
  const rev = (_k, v) => (v === 'Infinity' ? Infinity : v);
  const MODS = ['earlyGame', 'cdFarm', 'labRunner', 'autoUtil', 'autoTransfer', 'corePlan', 'moduleWatch', 'autoModules', 'autoCourier', 'autoHq'];

  function exportConfig() {
    const out = { app: 'idlecorp-toolkit', format: 1, exportedAt: new Date().toISOString() };
    for (const m of MODS) out[m] = W[m]?.exportCfg?.() ?? null;
    return JSON.stringify(out, rep, 2);
  }
  function importConfig(text) {
    let o;
    try { o = JSON.parse(text, rev); } catch { throw new Error('not valid JSON'); }
    if (!o || o.app !== 'idlecorp-toolkit' || o.format !== 1) throw new Error('not an IdleCorp Toolkit export');
    const report = [];
    for (const m of MODS) {
      if (!o[m]) continue;
      if (!W[m]?.importCfg) { report.push(m + ': module not loaded, skipped'); continue; }
      const r = W[m].importCfg(o[m]);
      report.push(m + ': ' + r.applied.length + ' applied' + (r.skipped.length ? ', skipped ' + r.skipped.join(', ') : ''));
    }
    return report.join(' · ');
  }
  function download(name, text) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function exportFile() { download('idlecorp-toolkit-' + new Date().toISOString().slice(0, 10) + '.json', exportConfig()); toast('Exported settings', 'success'); }
  function importFile() {
    const input = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    input.addEventListener('change', async () => {
      try { toast('Imported — ' + importConfig(await input.files[0].text()), 'success'); }
      catch (e) { toast('Import failed: ' + e.message, 'error'); }
      input.remove();
    });
    document.body.append(input); input.click();
  }

  const settings = (key) => ({
    load: () => { try { return JSON.parse(store?.getItem(key) || 'null'); } catch { return null; } },
    save: (v) => { try { store?.setItem(key, JSON.stringify(v)); } catch { } },
  });

  function cleanup() {
    if (hasDom) removeEventListener('keydown', onKey, true);
  }

  return { stopAll, exportConfig, importConfig, exportFile, importFile, missingFields, settings, cleanup };
}
