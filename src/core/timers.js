// Chrome may run timers in a tab hidden 5+ minutes only once a minute, but socket messages (2 ticks/s) still
// arrive, so every message also fires the timers that are due. after() is setTimeout with that rescue.
export function createTimers() {
  const due = new Set();
  let nextAt = Infinity;
  function after(ms, fn) {
    const at = Date.now() + ms;
    if (at < nextAt) nextAt = at;
    const d = { at, fn: () => { clearTimeout(t); due.delete(d); fn(); } };
    const t = setTimeout(d.fn, ms);
    due.add(d);
    return () => { clearTimeout(t); due.delete(d); };
  }
  function runDue() {
    if (!due.size) return;
    const now = Date.now();
    if (now < nextAt) return;
    const ready = [];
    let minNext = Infinity;
    for (const d of due) {
      if (now >= d.at) ready.push(d);
      else if (d.at < minNext) minNext = d.at;
    }
    nextAt = minNext;
    for (const d of ready) if (due.has(d)) { try { d.fn(); } catch (e) { console.error('[idleCore]', e); } }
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
