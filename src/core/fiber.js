// ---- game state: one walk of the React fiber tree --------------------------
// Fibers are double-buffered and the state object is replaced on every update, so nothing
// from the tree is kept: the result is only reused for WALK_TTL ms. Anything that sends a
// command, or waits for the server to apply one, passes fresh = true.
export function createFiberWalk({ hasDom, onAttach }) {
  const WALK_TTL = 120;
  let walkOut = null, walkAt = 0;
  // Contracts are a prop of the page router: unreadable while a Corporation profile is open, so the last look is kept (null: never seen).
  let lastContracts = null;

  return function walk(fresh = false) {
    const now = Date.now();
    if (!fresh && walkOut && now - walkAt < WALK_TTL) return walkOut;
    const out = { ws: null, st: null, catalog: null, deals: null, orders: null, engine: null, contracts: null, boardFilters: null, board: null };
    if (!hasDom) return out;
    const root = document.getElementById('root');
    const key = root && Object.keys(root).find((k) => k.startsWith('__reactContainer'));
    if (!key) return out;
    const seen = new Set(), stack = [root[key]];
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      let h = f.memoizedState, n = 0, hasWs = false, map = null;
      while (h && n < 50) {
        const v = h.memoizedState;
        if (v && v.current instanceof WebSocket) { out.ws = v.current; hasWs = true; }
        if (v && v.current instanceof Map) map = v.current;
        if (v && typeof v === 'object' && v.groups && v.stock && v.ssi) out.st = v;
        if (Array.isArray(v) && v[0] && v[0].side) {
          if (v[0].price !== undefined && v[0].poster === undefined) out.deals = v;
          else if (v[0].unit_price !== undefined && v[0].poster !== undefined) out.orders = v;
        }
        h = h.next; n++;
      }
      if (hasWs && map) out.boardFilters = map;   // the game's board filters (re-sent on every reconnect), a ref next to the socket's
      const p = f.memoizedProps;
      if (p && p.value?.setBoardFilter && p.value.deliveries && !out.board) out.board = p.value;   // { truncated, deliveries } per board
      if (p && p.catalog?.techs && !out.catalog) out.catalog = p.catalog;
      if (p && p.engine && typeof p.engine.evaluateLayout === 'function' && !out.engine) out.engine = p.engine;
      if (p && Array.isArray(p.contracts) && !out.contracts) out.contracts = p.contracts;
      if (f.child) stack.push(f.child);
      if (f.sibling) stack.push(f.sibling);
    }
    if (out.contracts) lastContracts = out.contracts; else out.contracts = lastContracts;
    walkOut = out; walkAt = now;
    if (out.ws?.readyState === 1) onAttach(out.ws, out);
    return out;
  };
}
