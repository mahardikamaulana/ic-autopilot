// Chrome may run timers in a tab hidden 5+ minutes only once a minute, but socket messages (2 ticks/s) still
// arrive, so every message also fires the timers that are due. after() is setTimeout with that rescue.
export function createTimers() {
  const due = new Set();
  function after(ms, fn) {
    const d = { at: Date.now() + ms, fn: () => { clearTimeout(t); due.delete(d); fn(); } };
    const t = setTimeout(d.fn, ms);
    due.add(d);
    return () => { clearTimeout(t); due.delete(d); };
  }
  function runDue() {
    const now = Date.now();
    for (const d of [...due]) if (due.has(d) && now >= d.at) { try { d.fn(); } catch (e) { console.error('[idleCore]', e); } }
  }
  const sleep = (ms) => new Promise((r) => after(ms, r));
  // setInterval with the same rescue; returns a stop function.
  function every(ms, fn) {
    let stop = null;
    const run = () => { stop = after(ms, run); fn(); };
    stop = after(ms, run);
    return () => stop();
  }
  return { after, runDue, sleep, every };
}
