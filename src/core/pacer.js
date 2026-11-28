// ---- pacer and measure (idleCore.pacer, idleCore.measure) ----
const clock = () => globalThis.performance?.now?.() ?? Date.now();
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const MAX_SLOPE_POINTS = 60;
export function slope(points) {
  if (!points || points.length < 3) return null;
  if (points.length > MAX_SLOPE_POINTS) {
    const step = (points.length - 1) / (MAX_SLOPE_POINTS - 1);
    points = Array.from({ length: MAX_SLOPE_POINTS }, (_, i) => points[Math.round(i * step)]);
  }
  const ts = points.map((p) => p.t);
  if (Math.max(...ts) - Math.min(...ts) < 60000) return null;
  const out = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dt = points[j].t - points[i].t;
      if (dt !== 0) out.push(((points[j].v - points[i].v) / dt) * 3600000);
    }
  }
  return median(out);
}

export function createMeasure() {
  const all = new Map();
  function series(name, { window = 40 } = {}) {
    if (all.has(name)) return all.get(name);
    let vals = [];
    const s = {
      add(x) { if (Number.isFinite(x)) { vals.push(x); if (vals.length > window) vals.shift(); } },
      get n() { return vals.length; },
      get median() { return median(vals); },
      get mad() { const m = median(vals); return m === null ? null : median(vals.map((v) => Math.abs(v - m))); },
      get p90() { if (!vals.length) return null; return [...vals].sort((a, b) => a - b)[Math.ceil(0.9 * vals.length) - 1]; },
      get mean() { return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null; },
      get last() { return vals.length ? vals[vals.length - 1] : null; },
      values: () => [...vals],
      toJSON: () => ({ window, values: [...vals] }),
      load(json) { vals = (json?.values ?? []).filter(Number.isFinite).slice(-window); },
    };
    all.set(name, s);
    return s;
  }

  function estimate(name, prior, minN = 8) {
    const s = series(name);
    return s.n >= minN ? { value: s.median, n: s.n, source: 'measured' } : { value: prior, n: s.n, source: 'prior' };
  }

  const rttStart = (tag) => ({ tag, t: clock() });
  function rttEnd(token, ok = true) {
    const rtt = clock() - token.t;
    if (ok) {
      series('rtt').add(rtt);
      if (token.tag) series('rtt:' + token.tag).add(rtt);
    }
    return rtt;
  }

  return {
    series, get: (name) => series(name), slope, estimate, rttStart, rttEnd,
    snapshot: () => Object.fromEntries([...all].map(([k, s]) => [k, { n: s.n, median: s.median, p90: s.p90, mad: s.mad, last: s.last }])),
    save: () => Object.fromEntries([...all].map(([k, s]) => [k, s.toJSON()])),
    restore(obj) { for (const [k, json] of Object.entries(obj ?? {})) series(k, { window: json?.window ?? 40 }).load(json); },
  };
}

const DRIFT_STEP = 0.02;
const POLL_SIGMA = 0.25;
const THINK_P = 1 / 22;
const WINDOW_MS = 60000;
const SHORT_MS = 0.25;

export function createPacerFactory(measure) {
  function createPacer(opts = {}) {
    const now = opts.now ?? clock;
    const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    const rng = opts.rng ?? Math.random;
    const cmdsPerMin = opts.cmdsPerMin ?? 20;
    const medianMs = { before: 500, step: 400, cycle: 600, poll: 3000, reconnect: 1000, ...opts.medianMs };
    const sigma = opts.sigma ?? 0.55, minMs = opts.minMs ?? 120, maxMs = opts.maxMs ?? 12000, thinkP = opts.thinkP ?? THINK_P;

    let drift = 1, debt = 0, factor = 1, okRun = 0, trips = 0;
    const cmds = [];
    let fails = 0, recent = [], tripped = null;

    const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

    function draw(kind) {
      const base = medianMs[kind];
      if (!(base > 0)) throw new Error('unknown pacer kind: ' + kind);
      drift = clamp(drift + (rng() * 2 - 1) * DRIFT_STEP, 0.75, 1.25);
      const sig = kind === 'poll' ? POLL_SIGMA : sigma;
      const centre = base * drift * factor * (kind === 'poll' ? Math.exp(-sig * sig / 2) : 1);
      const hi = maxMs * factor;
      let v;
      for (let i = 0; i < 16; i++) { v = centre * Math.exp(sig * gauss()); if (v >= minMs && v <= hi) break; }
      v = clamp(v, minMs, hi);
      if (kind === 'cycle' && rng() < thinkP) v += 4000 + rng() * 16000;
      return v;
    }

    async function wait(kind) {
      const drawn = draw(kind);
      const target = Math.max(0, drawn - debt);
      const t0 = now();
      await sleep(Math.floor(target));
      let actual = now() - t0;
      if (target - actual > SHORT_MS) { await sleep(target - actual); actual = now() - t0; }
      debt = clamp(actual - drawn, -5, 5);
      measure.get('own-wait').add(actual);
      return { drawn, actual };
    }

    function prune(t) { while (cmds.length && t - cmds[0] >= WINDOW_MS) cmds.shift(); }

    async function beforeCommand() {
      const start = now();
      for (;;) {
        const t = now();
        prune(t);
        if (cmds.length < cmdsPerMin) { cmds.push(t); return t - start; }
        await sleep(cmds[0] + WINDOW_MS - t + 1);
      }
    }

    function noteResult(ok) {
      if (!ok) { factor = Math.min(8, factor * 1.5); okRun = 0; return; }
      if (++okRun >= 20) { factor = Math.max(1, factor / 1.5); okRun = 0; }
    }

    function noteConfirm({ ok, rtt }) {
      if (ok) { fails = 0; if (Number.isFinite(rtt)) { recent.push(rtt); if (recent.length > 40) recent.shift(); } } else fails++;
      if (tripped) return;
      if (fails >= 3) tripped = fails + ' unconfirmed commands in a row';
      else if (recent.length >= 8) {
        const lastFive = median(recent.slice(-5)), base = median(recent.slice(0, -5));
        if (lastFive > 5 * base) tripped = 'rtt median ' + Math.round(lastFive) + ' ms is over 5x its baseline ' + Math.round(base) + ' ms';
      }
      if (tripped) trips++;
    }

    function resetBreaker() { fails = 0; recent = []; tripped = null; }
    function clearTrips() { trips = 0; }

    function load(s) {
      factor = clamp(Number(s?.factor) || 1, 1, 8);
      drift = clamp(Number(s?.drift) || 1, 0.75, 1.25);
      debt = clamp(Number(s?.debt) || 0, -5, 5);
      trips = Number(s?.trips) | 0;
    }

    return {
      draw, wait, beforeCommand, noteResult, noteConfirm, resetBreaker, clearTrips, load,
      cmdsInLastMinute() { prune(now()); return cmds.length; },
      breaker: () => ({ open: !!tripped, reason: tripped }),
      state: () => ({ factor, drift, debt, trips }),
      get factor() { return factor; },
      get tripCount() { return trips; },
    };
  }

  return Object.assign(createPacer, { default: createPacer() });
}
