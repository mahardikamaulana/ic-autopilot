// Module sockets, shared by Auto modules and Core plan. A socket holds a module id (a number, possibly 0) or an object with an id.
export const modId = (m) => (m != null && typeof m === 'object' ? m.id : m);
export const usedCells = (g) => Object.entries(g?.modules ?? {}).filter(([, m]) => modId(m) != null);

// Free modules: defined, in no group's sockets (any region) and not in a fleet socket.
export function freeModules(st) {
  const f = st.fleet_modules;
  const used = new Set((f == null ? [] : Array.isArray(f) ? f : Object.values(f)).map(modId).filter((x) => x != null).map(String));
  for (const g of Object.values(st.groups ?? {})) for (const [, m] of usedCells(g)) used.add(String(modId(m)));
  return Object.values(st.module_defs ?? {}).filter((d) => d?.id != null && !used.has(String(d.id))).sort((a, b) => a.id - b.id);
}
