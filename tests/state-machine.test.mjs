import assert from 'node:assert/strict';
let T = new Date('2026-09-28T10:00:00').getTime(); // segunda 10h
const RealDate = Date;
Date.now = () => T;
const ev = () => { const ls = []; return { addListener: f => ls.push(f), fire: (...a) => ls.map(f => f(...a)), ls }; };
const store = { local: {}, session: {} };
const alarms = new Map();
const windows = new Map(); let winSeq = 1;
const sound = [];
const badge = {};
const onChanged = ev(), onAlarm = ev(), onRemoved = ev(), onMessage = ev(), onInstalled = ev(), onStartup = ev();
let offscreenOpen = false;
const area = (name) => ({
  async get(keys) { keys = typeof keys === 'string' ? [keys] : keys; const o = {}; for (const k of keys) if (k in store[name]) o[k] = structuredClone(store[name][k]); return o; },
  async set(obj) { const changes = {}; for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: store[name][k], newValue: structuredClone(v) }; store[name][k] = structuredClone(v); } if (name === 'local') onChanged.fire(changes, 'local'); },
});
globalThis.chrome = {
  storage: { local: area('local'), session: area('session'), onChanged },
  alarms: { async create(n, { when }) { alarms.set(n, when); }, async clear(n) { alarms.delete(n); }, onAlarm },
  windows: {
    async create(o) { const id = winSeq++; windows.set(id, o); return { id }; },
    async update(id) { if (!windows.has(id)) throw new Error('no window'); },
    async remove(id) { if (!windows.has(id)) throw new Error('no window'); windows.delete(id); setImmediate(() => onRemoved.fire(id)); },
    async getLastFocused() { return { left: 0, top: 0, width: 1600, height: 900, state: 'normal' }; },
    onRemoved,
  },
  runtime: {
    onMessage, onInstalled, onStartup,
    async getContexts() { return offscreenOpen ? [{}] : []; },
    async sendMessage(m) { if (m.target === 'offscreen') sound.push(m.type); },
  },
  offscreen: { async createDocument() { offscreenOpen = true; } },
  action: { async setBadgeText({ text }) { badge.text = text; }, async setBadgeBackgroundColor() {}, async setBadgeTextColor() {}, async setTitle({ title }) { badge.title = title; } },
};
await import('../background.js');
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r)); };
const msg = (type, p = {}) => new Promise(res => { onMessage.ls[0]({ type, ...p }, {}, res); });
async function advance(ms) {
  const target = T + ms;
  for (;;) {
    let next = null;
    for (const [n, w] of alarms) if (w <= target && (!next || w < next[1])) next = [n, w];
    if (!next) break;
    T = Math.max(T, next[1]); alarms.delete(next[0]); onAlarm.fire({ name: next[0] }); await settle();
  }
  T = target; await settle();
}
const st = async () => (await msg('getStatus')).status;
const MIN = 60000;
let s;

// 1. instalação
onInstalled.fire({ reason: 'install' }); await settle();
s = await st();
assert.equal(s.phase, 'counting'); assert.equal(s.dueAt - T, 40 * MIN); assert.equal(badge.text, '40');
await advance(1 * MIN + 1000); assert.equal(badge.text, '39', 'badge decrementa');
console.log('ok 1 instala e conta 40, badge decrementa');

// 2. dispara lembrete
await advance(39 * MIN - 1000); s = await st();
assert.equal(s.phase, 'reminding'); assert.equal(windows.size, 1); assert.equal(sound.at(-1), 'play'); assert.equal(badge.text, '!');
console.log('ok 2 lembrete dispara com janela + som');

// 3. adiar 5
await msg('snooze', { minutes: 5 }); await settle(); s = await st();
assert.equal(s.phase, 'snoozed'); assert.equal(windows.size, 0); assert.equal(sound.at(-1), 'stop'); assert.equal(badge.text, '5');
await advance(5 * MIN); s = await st(); assert.equal(s.phase, 'reminding');
console.log('ok 3 adiar 5 min e volta');

// 4. timeout 30s
await advance(30000); s = await st();
assert.equal(s.phase, 'counting'); assert.equal(windows.size, 0); assert.equal(s.dueAt - T, 40 * MIN); assert.equal(sound.at(-1), 'stop');
console.log('ok 4 timeout de 30 s reinicia o ciclo');

// 5. fechar no X = levantei
await advance(40 * MIN); s = await st(); assert.equal(s.phase, 'reminding');
await advance(5000); await chrome.windows.remove(s.reminderWindowId); await settle(); s = await st();
assert.equal(s.phase, 'counting'); assert.equal(s.dueAt - T, 40 * MIN); assert.equal(sound.at(-1), 'stop');
console.log('ok 5 fechar no X reinicia');

// 6. levantei
await advance(40 * MIN); await msg('stood'); await settle(); s = await st(); assert.equal(s.phase, 'counting'); assert.equal(windows.size, 0);
console.log('ok 6 levantei');

// 7. mudar intervalo
await advance(10 * MIN);
await chrome.storage.local.set({ settings: { ...store.local.settings, intervalMin: 25 } }); await settle(); s = await st();
assert.equal(s.dueAt - T, 25 * MIN); assert.equal(badge.text, '25');
console.log('ok 7 mudar intervalo reinicia com 25');

// 8. pausa e retoma de onde parou
await advance(5 * MIN); await msg('pause'); s = await st();
assert.equal(s.suspended, 'paused'); assert.equal(badge.text, 'II'); assert.equal(s.pausedRemainingMs, 20 * MIN);
await advance(60 * MIN); s = await st(); assert.equal(s.phase, 'suspended'); assert.equal(windows.size, 0);
await msg('resume'); s = await st(); assert.equal(s.phase, 'counting'); assert.equal(s.dueAt - T, 20 * MIN);
console.log('ok 8 pausa/retoma preserva restante');

// 9. parar até +2 min -> ciclo novo
await advance(3 * MIN); await msg('stopUntil', { until: T + 2 * MIN }); s = await st();
assert.equal(s.suspended, 'stopped'); assert.equal(badge.text, 'II');
await advance(2 * MIN + 1000); s = await st(); assert.equal(s.phase, 'counting'); assert.equal(s.stopUntil, null);
assert.ok(Math.abs(s.dueAt - T - 25 * MIN) < 2000, 'ciclo novo');
const r = await msg('stopUntil', { until: T - 1000 }); assert.ok(r.error);
console.log('ok 9 parar até + rejeita passado');

// 10. horário de trabalho
await chrome.storage.local.set({ settings: { ...store.local.settings, intervalMin: 40, workHours: { enabled: true, days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' } } }); await settle();
T = new Date('2026-09-28T17:30:00').getTime(); await msg('stood'); s = await st(); assert.equal(s.phase, 'counting');
await advance(31 * MIN); s = await st(); assert.equal(s.suspended, 'offhours'); assert.equal(windows.size, 0);
assert.equal(new RealDate(s.nextWorkStart).toString(), new RealDate('2026-09-29T08:00:00').toString());
T = new Date('2026-09-29T07:59:30').getTime(); await advance(40000); s = await st();
assert.equal(s.phase, 'counting'); assert.ok(Math.abs(s.dueAt - T - 40 * MIN) < 15000);
T = new Date('2026-10-02T18:00:30').getTime(); await advance(30000); s = await st();
assert.equal(s.suspended, 'offhours'); assert.equal(new RealDate(s.nextWorkStart).getDay(), 1);
console.log('ok 10 horário de trabalho suspende e retoma do zero');

// 11. reinício do Chrome
T = new Date('2026-10-05T09:00:00').getTime(); await advance(1000);
await msg('stopUntil', { until: T + 3 * 60 * MIN });
store.session = {};
T += 30 * MIN; onStartup.fire(); await settle(); s = await st();
assert.equal(s.suspended, 'stopped'); assert.ok(store.local.settings.workHours.enabled);
await msg('cancelStop'); s = await st(); assert.equal(s.phase, 'counting'); assert.equal(s.dueAt - T, 40 * MIN);
await advance(40 * MIN); s = await st(); assert.equal(s.phase, 'reminding');
store.session = {}; windows.clear(); T += 10 * MIN; onStartup.fire(); await settle(); s = await st();
assert.equal(s.phase, 'counting'); assert.equal(s.dueAt - T, 40 * MIN);
console.log('ok 11 reinício do Chrome preserva config/parada e começa ciclo novo');

// 12. pausa durante lembrete -> ao retomar, ciclo cheio
await advance(40 * MIN); s = await st(); assert.equal(s.phase, 'reminding');
await msg('pause'); s = await st(); assert.equal(windows.size, 0); assert.equal(s.pausedRemainingMs, 40 * MIN);
await msg('resume'); s = await st(); assert.equal(s.dueAt - T, 40 * MIN);
console.log('ok 12 pausa durante lembrete');
console.log('TODOS OS TESTES PASSARAM');
