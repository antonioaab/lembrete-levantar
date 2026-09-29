// Constantes e funções puras compartilhadas entre o service worker e as páginas.

export const DEFAULT_SETTINGS = {
  intervalMin: 40,
  volume: 100,
  idleThresholdMin: 1,
  workHours: {
    enabled: false,
    days: [1, 2, 3, 4, 5], // 0 = domingo … 6 = sábado
    start: '08:00',
    end: '18:00',
  },
};

export const INTERVAL_MIN = 1;
export const INTERVAL_MAX = 180;
export const IDLE_MIN = 1;
export const IDLE_MAX = 30;
export const REMINDER_MS = 30_000; // janela aberta esperando resposta
export const ALARM_MS = 10_000; // alarme em loop, dentro da janela
export const SNOOZE_OPTIONS = [5, 10, 15];

export function mergeSettings(saved) {
  return {
    ...DEFAULT_SETTINGS,
    ...(saved || {}),
    workHours: { ...DEFAULT_SETTINGS.workHours, ...(saved?.workHours || {}) },
  };
}

// Estado do chrome.idle: 'idle' (sem teclado/mouse além do limite) ou 'locked' (tela bloqueada).
export function isAway(idleState) {
  return idleState === 'idle' || idleState === 'locked';
}

export function parseHHMM(value) {
  const [h, m] = String(value).split(':').map(Number);
  return h * 60 + m;
}

export function inWorkHours(workHours, date) {
  if (!workHours.enabled) return true;
  if (!workHours.days.includes(date.getDay())) return false;
  const minutes = date.getHours() * 60 + date.getMinutes();
  return minutes >= parseHHMM(workHours.start) && minutes < parseHHMM(workHours.end);
}

// Próximo início de expediente estritamente depois de `fromMs`.
// Com horário de trabalho desligado, usa o horário de início em qualquer dia.
export function nextWorkStart(workHours, fromMs) {
  const startMin = parseHHMM(workHours.start);
  for (let i = 0; i <= 7; i++) {
    const d = new Date(fromMs);
    d.setDate(d.getDate() + i);
    d.setHours(Math.floor(startMin / 60), startMin % 60, 0, 0);
    if (d.getTime() <= fromMs) continue;
    if (workHours.enabled && !workHours.days.includes(d.getDay())) continue;
    return d.getTime();
  }
  return null;
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function formatTime(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDateTime(ms) {
  const d = new Date(ms);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  let day;
  if (sameDay(d, today)) day = 'hoje';
  else if (sameDay(d, tomorrow)) day = 'amanhã';
  else day = `${WEEKDAYS[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${day} às ${formatTime(ms)}`;
}

export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function sendMessage(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload });
}
