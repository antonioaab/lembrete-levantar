import { formatDateTime, formatRemaining, formatTime, sendMessage } from './shared.js';

const $ = (id) => document.getElementById(id);

let status = null;
let fetchedAt = 0;

function toLocalInputValue(ms) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

function render() {
  if (!status) return;
  // Avança o relógio localmente entre as consultas ao background.
  const now = status.now + (Date.now() - fetchedAt);
  const { phase, suspended } = status;

  let label;
  let big;
  let detail = '';
  switch (phase) {
    case 'reminding':
      label = 'Lembrete ativo';
      big = 'Levante!';
      if (status.reminderMode === 'waiting') detail = 'Aguardando você fechar o lembrete';
      break;
    case 'counting':
    case 'snoozed':
      label = phase === 'snoozed' ? 'Adiado' : 'Contando';
      big = formatRemaining(status.dueAt - now);
      detail = `Próximo lembrete às ${formatTime(status.dueAt)}`;
      break;
    default:
      big = 'Suspenso';
      if (suspended === 'paused') {
        label = 'Pausado';
        detail =
          status.pausedRemainingMs != null
            ? `Ao retomar, faltam ${formatRemaining(status.pausedRemainingMs)}`
            : 'Ao retomar, ciclo novo';
      } else if (suspended === 'stopped') {
        label = 'Parado';
        detail = `Volta ${formatDateTime(status.stopUntil)}`;
      } else {
        label = 'Fora do horário de trabalho';
        detail = status.nextWorkStart ? `Volta ${formatDateTime(status.nextWorkStart)}` : '';
      }
  }

  $('label').textContent = label;
  $('big').textContent = big;
  $('detail').textContent = detail;

  $('stood').disabled = !!suspended;
  $('pause').hidden = status.paused;
  $('resume').hidden = !status.paused;
  $('stopToggle').hidden = !!status.stopUntil;
  $('cancelStop').hidden = !status.stopUntil;
  $('stopNext').title = status.nextWorkStart ? `Até ${formatDateTime(status.nextWorkStart)}` : '';
  $('interval').textContent = `Intervalo: ${status.intervalMin} min`;
}

async function refresh() {
  const res = await sendMessage('getStatus');
  status = res.status;
  fetchedAt = Date.now();
  render();
}

async function act(type, payload) {
  const res = await sendMessage(type, payload);
  if (res?.error) {
    $('stopError').textContent = res.error;
    return false;
  }
  status = res.status;
  fetchedAt = Date.now();
  $('stopError').textContent = '';
  render();
  return true;
}

async function stopUntil(until) {
  if (await act('stopUntil', { until })) $('stopPanel').hidden = true;
}

$('stood').addEventListener('click', () => act('stood'));
$('pause').addEventListener('click', () => act('pause'));
$('resume').addEventListener('click', () => act('resume'));
$('cancelStop').addEventListener('click', () => act('cancelStop'));
$('stopToggle').addEventListener('click', () => {
  const panel = $('stopPanel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden && !$('stopAt').value) {
    $('stopAt').value = toLocalInputValue(status?.nextWorkStart || Date.now() + 3_600_000);
  }
});
$('stop1h').addEventListener('click', () => stopUntil(Date.now() + 3_600_000));
$('stopNext').addEventListener('click', () => {
  if (status?.nextWorkStart) stopUntil(status.nextWorkStart);
});
$('stopCustom').addEventListener('click', () => {
  const value = $('stopAt').value;
  if (!value) {
    $('stopError').textContent = 'Escolha data e hora.';
    return;
  }
  stopUntil(new Date(value).getTime());
});
$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());

refresh();
setInterval(render, 250);
setInterval(refresh, 5000);
