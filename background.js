// Service worker: máquina de estados do lembrete.
//
// O Chrome suspende o service worker quando ocioso, então nada vive em memória:
// todo evento carrega o estado do chrome.storage, aplica a ação, reavalia
// (suspensões, prazos vencidos, alarmes, badge) e grava de volta. Os eventos
// são serializados numa fila para que dois handlers nunca se atropelem.
//
// state = {
//   phase: 'counting' | 'snoozed' | 'reminding' | 'suspended' | null,
//   dueAt, reminderEndsAt, reminderWindowId,
//   reminderMode: 'loud' (alarme em loop, 30 s) | 'waiting' (ausente: um bip, espera fechar),
//   suspended: 'paused' | 'stopped' | 'offhours' | null,
//   paused, pausedRemainingMs, pausedPhase,
//   stopUntil,
// }

import {
  mergeSettings,
  inWorkHours,
  nextWorkStart,
  formatTime,
  formatDateTime,
  isAway,
  REMINDER_MS,
  ALARM_MS,
  SNOOZE_OPTIONS,
} from './shared.js';

const ALARM_DUE = 'due';
const ALARM_REMINDER_TIMEOUT = 'reminder-timeout';
const ALARM_RESUME = 'resume';
const ALARM_TICK = 'tick';

const COLORS = {
  counting: '#1a73e8',
  snoozed: '#e37400',
  reminding: '#d93025',
  suspended: '#80868b',
};

// ---------------------------------------------------------------------------
// Fila de eventos

let queue = Promise.resolve();

function job(fn) {
  const run = queue.then(async () => {
    const ctx = await load();
    await ensureSession(ctx);
    const result = await fn(ctx);
    await evaluate(ctx);
    await chrome.storage.local.set({ state: ctx.state });
    return { ...(result || {}), status: buildStatus(ctx) };
  });
  queue = run.catch((err) => console.error('[lembrete]', err));
  return run;
}

async function load() {
  const { settings, state } = await chrome.storage.local.get(['settings', 'state']);
  return { settings: mergeSettings(settings), state: state || {} };
}

// chrome.storage.session é zerado quando o Chrome reinicia ou a extensão é
// recarregada: é o sinal de "sessão nova", que começa um ciclo do zero.
// Não depender só de onStartup evita que um alarme antigo dispare antes dele.
async function ensureSession(ctx) {
  const { booted } = await chrome.storage.session.get('booted');
  if (booted) return;
  const { state } = ctx;
  state.phase = null;
  state.suspended = null;
  state.dueAt = null;
  state.reminderEndsAt = null;
  state.reminderWindowId = null;
  state.reminderMode = null;
  state.pausedRemainingMs = null;
  await chrome.storage.session.set({ booted: true });
}

// ---------------------------------------------------------------------------
// Núcleo

function intervalMs(settings) {
  return settings.intervalMin * 60_000;
}

function suspensionReason(settings, state, now) {
  if (state.paused) return 'paused';
  if (state.stopUntil && now < state.stopUntil) return 'stopped';
  if (!inWorkHours(settings.workHours, new Date(now))) return 'offhours';
  return null;
}

function startCycle(ctx, ms = intervalMs(ctx.settings), phase = 'counting') {
  ctx.state.phase = phase;
  ctx.state.dueAt = Date.now() + ms;
  ctx.state.reminderEndsAt = null;
  ctx.state.reminderMode = null;
}

async function evaluate(ctx) {
  const { settings, state } = ctx;
  const now = Date.now();

  if (state.stopUntil && now >= state.stopUntil) state.stopUntil = null;
  chrome.idle.setDetectionInterval(settings.idleThresholdMin * 60);

  const reason = suspensionReason(settings, state, now);
  if (reason) {
    if (state.phase === 'reminding') await dismissReminder(ctx);
    if (reason !== 'paused') state.pausedRemainingMs = null;
    state.suspended = reason;
    state.phase = 'suspended';
    state.dueAt = null;
  } else if (state.suspended || !state.phase || state.phase === 'suspended') {
    // Saindo de uma suspensão (ou sessão nova). Só a pausa manual preserva
    // o tempo restante; as demais começam um ciclo do zero.
    const resumeMs = state.suspended === 'paused' ? state.pausedRemainingMs : null;
    const resumePhase = state.suspended === 'paused' ? state.pausedPhase : null;
    state.suspended = null;
    state.pausedRemainingMs = null;
    state.pausedPhase = null;
    if (resumeMs != null) startCycle(ctx, resumeMs, resumePhase || 'counting');
    else startCycle(ctx);
  }

  // Prazos vencidos (fallback caso algum alarme tenha atrasado ou se perdido).
  if ((state.phase === 'counting' || state.phase === 'snoozed') && state.dueAt <= now) {
    await startReminder(ctx);
  } else if (state.phase === 'reminding' && state.reminderMode === 'loud' && state.reminderEndsAt <= now) {
    await dismissReminder(ctx);
    startCycle(ctx);
  }

  await scheduleAlarms(state, now);
  await updateBadge(ctx, now);
}

async function scheduleAlarms(state, now) {
  if (state.phase === 'counting' || state.phase === 'snoozed') {
    await chrome.alarms.create(ALARM_DUE, { when: state.dueAt });
  } else {
    await chrome.alarms.clear(ALARM_DUE);
  }

  if (state.phase === 'reminding' && state.reminderMode === 'loud') {
    await chrome.alarms.create(ALARM_REMINDER_TIMEOUT, { when: state.reminderEndsAt });
  } else {
    await chrome.alarms.clear(ALARM_REMINDER_TIMEOUT);
  }

  if (state.stopUntil) {
    await chrome.alarms.create(ALARM_RESUME, { when: state.stopUntil });
  } else {
    await chrome.alarms.clear(ALARM_RESUME);
  }

  // Tick alinhado à próxima troca do número no badge; suspenso ou em lembrete,
  // alinhado ao próximo minuto do relógio (limites do expediente caem nele).
  let when;
  if (state.phase === 'counting' || state.phase === 'snoozed') {
    const remaining = state.dueAt - now;
    when = now + (remaining % 60_000 || 60_000) + 250;
  } else {
    when = Math.ceil((now + 1) / 60_000) * 60_000 + 250;
  }
  await chrome.alarms.create(ALARM_TICK, { when });
}

// ---------------------------------------------------------------------------
// Lembrete (janela + som)

// Presente: alarme em loop por 10 s, janela aberta por 30 s e, sem resposta, ciclo novo.
// Ausente (tela bloqueada ou sem uso do teclado/mouse): um bip só, e a janela
// espera ser fechada, sem timeout, para não apitar sem ninguém por perto.
async function startReminder(ctx) {
  const { state, settings } = ctx;
  state.phase = 'reminding';
  state.dueAt = null;
  const idleState = await chrome.idle.queryState(settings.idleThresholdMin * 60);
  if (isAway(idleState)) {
    state.reminderMode = 'waiting';
    state.reminderEndsAt = null;
    await playSound(settings.volume, { once: true });
  } else {
    state.reminderMode = 'loud';
    state.reminderEndsAt = Date.now() + REMINDER_MS;
    await playSound(settings.volume, { durationMs: ALARM_MS });
  }
  try {
    state.reminderWindowId = await openReminderWindow(state.reminderWindowId);
  } catch (err) {
    // Sem janela: no modo alto, o timeout de 30 s reinicia o ciclo; no modo
    // ausente, o badge "!" fica até um "Levantei" pelo popup.
    console.error('[lembrete] falha ao abrir a janela', err);
    state.reminderWindowId = null;
  }
}

async function openReminderWindow(existingId) {
  if (existingId != null) {
    try {
      await chrome.windows.update(existingId, { focused: true, drawAttention: true });
      return existingId;
    } catch {
      // Janela não existe mais; cria outra.
    }
  }

  const width = 400;
  const height = 360;
  const opts = { url: 'reminder.html', type: 'popup', width, height, focused: true };
  try {
    const ref = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    if (ref && ref.width && ref.state !== 'minimized') {
      opts.left = Math.round(ref.left + (ref.width - width) / 2);
      opts.top = Math.round(ref.top + (ref.height - height) / 2);
    }
  } catch {
    // Sem janela de referência: o Chrome escolhe a posição.
  }

  const win = await chrome.windows.create(opts);
  try {
    await chrome.windows.update(win.id, { focused: true, drawAttention: true });
  } catch {
    // Melhor esforço.
  }
  return win.id;
}

async function dismissReminder(ctx) {
  const { state } = ctx;
  const id = state.reminderWindowId;
  state.reminderWindowId = null;
  state.reminderEndsAt = null;
  state.reminderMode = null;
  await stopSound();
  if (id != null) {
    try {
      await chrome.windows.remove(id);
    } catch {
      // Já fechada.
    }
  }
}

// ---------------------------------------------------------------------------
// Som (documento offscreen)

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['AUDIO_PLAYBACK'],
    justification: 'Tocar o alarme do lembrete de levantar.',
  });
}

async function playSound(volume, { durationMs = null, once = false } = {}) {
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'play', volume, durationMs, once });
  } catch (err) {
    console.error('[lembrete] falha ao tocar o som', err);
  }
}

async function stopSound() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length === 0) return;
  try {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop' });
  } catch {
    // Documento fechando; nada a parar.
  }
}

// ---------------------------------------------------------------------------
// Badge e status

async function updateBadge({ state }, now) {
  let text;
  let color;
  let title;

  switch (state.phase) {
    case 'reminding':
      text = '!';
      color = COLORS.reminding;
      title = state.reminderMode === 'waiting' ? 'Hora de levantar! (aguardando você voltar)' : 'Hora de levantar!';
      break;
    case 'counting':
    case 'snoozed': {
      const remaining = state.dueAt - now;
      text = remaining <= 60_000 ? '<1' : String(Math.ceil(remaining / 60_000));
      color = state.phase === 'snoozed' ? COLORS.snoozed : COLORS.counting;
      title = `${state.phase === 'snoozed' ? 'Adiado — próximo' : 'Próximo'} lembrete às ${formatTime(state.dueAt)}`;
      break;
    }
    default:
      text = 'II';
      color = COLORS.suspended;
      title =
        state.suspended === 'paused'
          ? 'Pausado'
          : state.suspended === 'stopped'
            ? `Parado até ${formatDateTime(state.stopUntil)}`
            : 'Fora do horário de trabalho';
  }

  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setTitle({ title: `Lembrete de Levantar — ${title}` });
}

function buildStatus({ settings, state }) {
  const now = Date.now();
  return {
    now,
    phase: state.phase,
    suspended: state.suspended,
    dueAt: state.dueAt,
    reminderEndsAt: state.reminderEndsAt,
    reminderWindowId: state.reminderWindowId,
    reminderMode: state.reminderMode ?? null,
    stopUntil: state.stopUntil,
    paused: !!state.paused,
    pausedRemainingMs: state.pausedRemainingMs ?? null,
    intervalMin: settings.intervalMin,
    volume: settings.volume,
    workHours: settings.workHours,
    nextWorkStart: nextWorkStart(settings.workHours, now),
  };
}

// ---------------------------------------------------------------------------
// Ações

const handlers = {
  getStatus() {},

  async stood(ctx) {
    if (ctx.state.suspended) return;
    if (ctx.state.phase === 'reminding') await dismissReminder(ctx);
    startCycle(ctx);
  },

  async snooze(ctx, { minutes }) {
    if (!SNOOZE_OPTIONS.includes(minutes)) return { error: 'Adiamento inválido.' };
    if (ctx.state.phase !== 'reminding') return;
    await dismissReminder(ctx);
    startCycle(ctx, minutes * 60_000, 'snoozed');
  },

  // Enviado pela janela do lembrete quando a contagem de 30 s zera. O alarme
  // do background faz o mesmo; o que chegar primeiro vence.
  async reminderTimeout(ctx) {
    const { state } = ctx;
    if (state.phase !== 'reminding' || state.reminderMode !== 'loud') return;
    if (Date.now() < state.reminderEndsAt - 1500) return;
    await dismissReminder(ctx);
    startCycle(ctx);
  },

  async pause(ctx) {
    const { state, settings } = ctx;
    if (state.paused) return;
    const now = Date.now();
    if ((state.phase === 'counting' || state.phase === 'snoozed') && state.dueAt) {
      state.pausedRemainingMs = Math.max(0, state.dueAt - now);
      state.pausedPhase = state.phase;
    } else {
      if (state.phase === 'reminding') await dismissReminder(ctx);
      state.pausedRemainingMs = intervalMs(settings);
      state.pausedPhase = 'counting';
    }
    state.paused = true;
  },

  resume(ctx) {
    ctx.state.paused = false;
  },

  stopUntil(ctx, { until }) {
    if (typeof until !== 'number' || until <= Date.now()) {
      return { error: 'Escolha uma data e hora no futuro.' };
    }
    ctx.state.stopUntil = until;
  },

  cancelStop(ctx) {
    ctx.state.stopUntil = null;
  },

  async testSound(ctx, { volume }) {
    await playSound(Number.isFinite(volume) ? volume : ctx.settings.volume, { durationMs: 3000 });
  },
};

// ---------------------------------------------------------------------------
// Listeners (registrados no topo, como exige o MV3)

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) await chrome.storage.local.set({ settings: mergeSettings(null) });
  job(() => {});
});

chrome.runtime.onStartup.addListener(() => job(() => {}));

chrome.alarms.onAlarm.addListener(() => job(() => {}));

chrome.windows.onRemoved.addListener((windowId) => {
  job(async (ctx) => {
    const { state } = ctx;
    // Fechar o lembrete no "X" equivale a "Levantei".
    if (state.phase === 'reminding' && state.reminderWindowId === windowId) {
      state.reminderWindowId = null;
      await dismissReminder(ctx);
      startCycle(ctx);
    }
  });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = mergeSettings(changes.settings.oldValue);
  const after = mergeSettings(changes.settings.newValue);
  job((ctx) => {
    if (before.intervalMin === after.intervalMin) return;
    const { state } = ctx;
    if (state.phase === 'counting' || state.phase === 'snoozed') startCycle(ctx);
    if (state.paused) {
      state.pausedRemainingMs = intervalMs(ctx.settings);
      state.pausedPhase = 'counting';
    }
  });
});

// Ficou ausente durante o alarme em loop: para o som e passa a esperar a volta.
chrome.idle.onStateChanged.addListener((idleState) => {
  if (!isAway(idleState)) return;
  job(async ({ state }) => {
    if (state.phase !== 'reminding' || state.reminderMode !== 'loud') return;
    state.reminderMode = 'waiting';
    state.reminderEndsAt = null;
    await stopSound();
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return;
  const handler = handlers[msg.type];
  if (!handler) return;
  job((ctx) => handler(ctx, msg)).then(sendResponse, (err) => sendResponse({ error: String(err?.message || err) }));
  return true;
});
