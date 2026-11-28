// ---- reserves: what each spending module keeps back, shared by CD Farm Auto ----
export function createReserves() {
  const reserveProviders = new Map();
  return {
    register(name, p) { reserveProviders.set(String(name), p); return () => { if (reserveProviders.get(String(name)) === p) reserveProviders.delete(String(name)); }; },
    unregister(name) { reserveProviders.delete(String(name)); },
    names: () => [...reserveProviders.keys()],
    anyBusy() { for (const p of reserveProviders.values()) { try { if (p.busy?.()) return true; } catch (e) { console.error(e); } } return false; },
    merged() {
      let any = false, moneyFloor = 0, nextTech = null, phase = null;
      const items = {}, by = {};
      for (const [name, p] of reserveProviders) {
        let r = null;
        try { r = p.reserve?.() ?? null; } catch (e) { console.error(e); }
        if (!r) continue;
        any = true; by[name] = r;
        moneyFloor = Math.max(moneyFloor, r.moneyFloor ?? 0);
        for (const [i, n] of Object.entries(r.items ?? {})) items[i] = (items[i] ?? 0) + n;
        nextTech ||= r.nextTech ?? null;
        if (phase == null && r.phase != null) phase = r.phase;
      }
      return any ? { moneyFloor, items, nextTech, phase, by } : null;
    },
    async holdAll(who, except) { await Promise.all([...reserveProviders].filter(([n]) => n !== except).map(async ([, p]) => { try { await p.hold?.(who); } catch (e) { console.error(e); } })); },
    releaseAll(who, except) { for (const [n, p] of reserveProviders) { if (n === except) continue; try { p.release?.(who); } catch (e) { console.error(e); } } },
  };
}
