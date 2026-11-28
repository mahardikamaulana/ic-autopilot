// ---- ledger: what the modules did, kept across reloads ------------------------------
export function createLedger({ store, getToast }) {
  const LEDGER_KEY = 'idleCore.ledger.v1', LEDGER_MAX = 300;
  let ledger = [];
  try { const l = JSON.parse(store?.getItem(LEDGER_KEY) || '[]'); if (Array.isArray(l)) ledger = l.slice(-LEDGER_MAX); } catch { }
  let ledgerTimer = 0, ledgerRev = 0;
  const flushLedger = () => { ledgerTimer = 0; try { store?.setItem(LEDGER_KEY, JSON.stringify(ledger)); } catch { } };
  const ledgerApi = {
    add(mod, kind, text, extra = {}) {
      ledgerRev++;
      ledger.push({ t: Date.now(), mod, kind, text: String(text).slice(0, 240), ...extra });
      if (ledger.length > LEDGER_MAX) ledger.splice(0, ledger.length - LEDGER_MAX);
      if (!ledgerTimer) ledgerTimer = setTimeout(flushLedger, 2000);
    },
    list: () => ledger.slice(),
    clear() { ledgerRev++; ledger = []; flushLedger(); },
    restore(list) { ledgerRev++; ledger = list.concat(ledger).slice(-LEDGER_MAX); flushLedger(); },
    rev: () => ledgerRev,
    text: () => ledger.map((e) => new Date(e.t).toISOString() + ' ' + e.mod + ' ' + e.kind + ' ' + e.text + (e.dMoney != null ? ' (' + (e.dMoney >= 0 ? '+$' : '-$') + Math.abs(e.dMoney).toLocaleString('en-US') + ')' : '')).join('\n'),
    async copy() {
      const t = ledgerApi.text();
      const toast = getToast();
      try { await navigator.clipboard.writeText(t); toast('Copied ' + ledger.length + ' log lines', 'success'); return true; }
      catch { console.log(t); toast('Clipboard blocked: the log is in the console', 'error'); return false; }
    },
  };
  return { ledgerApi, flushLedger };
}
