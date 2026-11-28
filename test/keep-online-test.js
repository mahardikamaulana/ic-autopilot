// Keep online: the module is loaded from the built userscript and run against a stub document and a stub core.
//   bun test/keep-online-test.js
const assert = require('assert');
const { createKeepOnline } = require('../src/features/keep-online.js');

let failed = 0;
function t(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join('\n     ')); }
}

// A document that natively reports hidden, the way a background tab does.
function setup({ storedOn } = {}) {
  class FakeDoc extends EventTarget { }
  const proto = Object.create(FakeDoc.prototype);
  Object.defineProperty(proto, 'hidden', { get: () => true, configurable: true });
  Object.defineProperty(proto, 'visibilityState', { get: () => 'hidden', configurable: true });
  const doc = new FakeDoc();
  Object.setPrototypeOf(doc, proto);
  doc.body = {};
  globalThis.Document = function() { };
  Document.prototype = proto;
  globalThis.document = doc;
  const disk = {};
  if (storedOn !== undefined) disk['idc.keepOnline'] = JSON.stringify({ on: storedOn });
  globalThis.localStorage = { getItem: (k) => disk[k] ?? null, setItem: (k, v) => { disk[k] = String(v); }, removeItem: (k) => { delete disk[k]; } };
  globalThis.idleCore = {
    settings: (k) => ({ load: () => JSON.parse(disk[k] ?? 'null'), save: (v) => { disk[k] = JSON.stringify(v); } }),
    sock: { textMsgs: 0, ws: null },
    every: () => () => { },
    link: () => ({ state: 'open' }),
    realHidden: () => Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get.call(document),
    ledger: { add: () => { } },
  };
  const seen = [];
  doc.addEventListener('visibilitychange', () => seen.push(doc.visibilityState));
  return { doc, disk, seen };
}
function load() { createKeepOnline(globalThis.idleCore); }
function unload() { globalThis.keepOnline?._unload(); delete globalThis.keepOnline; }

t('always on on load: the game reads the tab as visible, the real state stays hidden', () => {
  const { doc, seen } = setup();
  load();
  assert.strictEqual(doc.hidden, false);
  assert.strictEqual(doc.visibilityState, 'visible');
  assert.strictEqual(idleCore.realHidden(), true, 'the core still sees the real state');
  assert.deepStrictEqual(seen, ['visible'], 'one visibilitychange goes out after install');
  assert.strictEqual(keepOnline.on, true);
  unload();
});

t('legacy saved off is ignored on load: still spoofs visible and stays on', () => {
  const { doc, seen } = setup({ storedOn: false });
  load();
  assert.strictEqual(doc.hidden, false);
  assert.strictEqual(doc.visibilityState, 'visible');
  assert.deepStrictEqual(seen, ['visible']);
  assert.strictEqual(keepOnline.on, true);
  unload();
});

t('_unload() restores the native hidden and visibilityState properties', () => {
  const { doc } = setup();
  load();
  assert.strictEqual(doc.hidden, false);
  unload();
  assert.strictEqual(doc.hidden, true);
  assert.strictEqual(doc.visibilityState, 'hidden');
});

t('status() reports always-on state and connection metrics', () => {
  setup();
  load();
  assert.deepStrictEqual(keepOnline.status(), {
    on: true,
    realHidden: true,
    link: 'open',
    longestGapMs: 0,
    reconnects: 0,
  });
  unload();
});

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
