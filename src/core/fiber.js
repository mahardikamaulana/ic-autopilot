// ---- game state: one walk of the React fiber tree --------------------------
// Fibers are double-buffered and the state object is replaced on every update, so nothing
// from the tree is kept: the result is only reused for WALK_TTL ms. Anything that sends a
// command, or waits for the server to apply one, passes fresh = true.
export function createFiberWalk({ hasDom, onAttach }) {
  const WALK_TTL = 120;
  let walkOut = null, walkAt = 0;
  // Contracts are a prop of the page router: unreadable while a Corporation profile is open, so the last look is kept (null: never seen).
  let lastContracts = null;
  let containerKey = null, hintFibers = [], lastFullAt = 0, lastPath = '', hadEngine = false;

  const reaches = (x, rootNode) => {
    let cur = x, hops = 0;
    while (cur && hops < 128) {
      if (cur === rootNode) return true;
      cur = cur.return;
      hops++;
    }
    return false;
  };
  const resolveHint = (f, rootNode) => (reaches(f, rootNode) ? f : f?.alternate && reaches(f.alternate, rootNode) ? f.alternate : null);

  function scanFiber(f, out) {
    let hit = false;
    let h = f.memoizedState, n = 0, hasWs = false, map = null;
    while (h && n < 50) {
      const v = h.memoizedState;
      if (v && v.current instanceof WebSocket) { out.ws = v.current; hasWs = true; hit = true; }
      if (v && v.current instanceof Map) map = v.current;
      if (v && typeof v === 'object' && v.groups && v.stock && v.ssi) { out.st = v; hit = true; }
      if (Array.isArray(v) && v[0] && v[0].side) {
        if (v[0].price !== undefined && v[0].poster === undefined) { out.deals = v; hit = true; }
        else if (v[0].unit_price !== undefined && v[0].poster !== undefined) { out.orders = v; hit = true; }
      }
      h = h.next; n++;
    }
    if (hasWs && map) { out.boardFilters = map; hit = true; }   // the game's board filters (re-sent on every reconnect), a ref next to the socket's
    const p = f.memoizedProps;
    if (p && p.value?.setBoardFilter && p.value.deliveries && !out.board) { out.board = p.value; hit = true; }   // { truncated, deliveries } per board
    if (p && p.catalog?.techs && !out.catalog) { out.catalog = p.catalog; hit = true; }
    if (p && p.engine && typeof p.engine.evaluateLayout === 'function' && !out.engine) { out.engine = p.engine; hit = true; }
    if (p && Array.isArray(p.contracts) && !out.contracts) { out.contracts = p.contracts; hit = true; }
    return hit;
  }

  return function walk(fresh = false) {
    const now = Date.now();
    if (!fresh && walkOut && now - walkAt < WALK_TTL) return walkOut;
    const out = { ws: null, st: null, catalog: null, deals: null, orders: null, engine: null, contracts: null, boardFilters: null, board: null };
    if (!hasDom) return out;
    const root = document.getElementById('root');
    if (!root) return out;
    if (!containerKey || !(containerKey in root)) containerKey = Object.keys(root).find((k) => k.startsWith('__reactContainer')) || null;
    if (!containerKey) return out;
    const rawRoot = root[containerKey];
    const committedRoot = rawRoot?.stateNode?.current?.tag != null ? rawRoot.stateNode.current : rawRoot;
    const isRealReact = !!(committedRoot && rawRoot?.stateNode?.current === committedRoot);
    const curPath = typeof location !== 'undefined' ? (location.pathname ?? '') : '';

    if (isRealReact && hintFibers.length && curPath === lastPath) {
      const nextHints = [];
      for (let i = 0; i < hintFibers.length; i++) {
        const live = resolveHint(hintFibers[i], committedRoot);
        if (live && scanFiber(live, out)) nextHints.push(live);
      }
      const all9 = out.ws && out.st && out.catalog && out.deals && out.orders && out.engine && out.contracts && out.boardFilters && out.board;
      if (out.ws && out.st && out.catalog && (!hadEngine || out.engine) && (now - lastFullAt < 5000 || all9)) {
        hintFibers = nextHints;
        if (out.contracts) lastContracts = out.contracts; else out.contracts = lastContracts;
        walkOut = out; walkAt = now;
        if (out.ws?.readyState === 1) onAttach(out.ws, out);
        return out;
      }
      for (const k of Object.keys(out)) out[k] = null;
    }

    const seen = new Set(), stack = [committedRoot], nextHints = [];
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      if (scanFiber(f, out)) nextHints.push(f);
      if (out.ws && out.st && out.catalog && out.deals && out.orders && out.engine && out.contracts && out.boardFilters && out.board) break;
      if (f.child) stack.push(f.child);
      if (f.sibling) stack.push(f.sibling);
    }
    if (isRealReact) {
      hintFibers = nextHints;
      lastFullAt = now;
      lastPath = curPath;
      if (out.engine) hadEngine = true;
    }
    if (out.contracts) lastContracts = out.contracts; else out.contracts = lastContracts;
    walkOut = out; walkAt = now;
    if (out.ws?.readyState === 1) onAttach(out.ws, out);
    return out;
  };
}
