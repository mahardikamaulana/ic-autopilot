// Module sockets, shared by Auto modules and Core plan. A socket holds a module id (a number, possibly 0) or an object with an id.
export const modId = (m) => (m != null && typeof m === 'object' ? m.id : m);
export const usedCells = (g) => Object.entries(g?.modules ?? {}).filter(([, m]) => modId(m) != null);

export function fleetCells(st) {
  const f = st?.fleet_modules;
  if (f == null) return [];
  const list = Array.isArray(f) ? f.map((m, i) => [String(i), m]) : Object.entries(f);
  return list
    .map(([slot, m]) => [String(slot), modId(m)])
    .filter(([, id]) => id != null && Number(id) >= 0 && Number(id) < 4294967295);
}

// Free modules: defined, in no group's sockets (any region) and not in a fleet socket.
export function freeModules(st) {
  const used = new Set(fleetCells(st).map(([, id]) => String(id)));
  for (const g of Object.values(st.groups ?? {})) for (const [, m] of usedCells(g)) used.add(String(modId(m)));
  return Object.values(st.module_defs ?? {}).filter((d) => d?.id != null && !used.has(String(d.id))).sort((a, b) => a.id - b.id);
}
