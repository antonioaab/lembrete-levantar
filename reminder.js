import { REMINDER_MS, sendMessage } from './shared.js';

const bar = document.getElementById('bar');
const countdown = document.getElementById('countdown');
const buttons = document.querySelectorAll('button');

let endsAt = null;
let timeoutSent = false;

function disableAll() {
  buttons.forEach((b) => (b.disabled = true));
}

async function act(type, payload) {
  disableAll();
  // O background fecha esta janela; se algo falhar, fecha por conta própria.
  await sendMessage(type, payload).catch(() => {});
  window.close();
}

document.getElementById('stood').addEventListener('click', () => act('stood'));
document.querySelectorAll('[data-snooze]').forEach((btn) => {
  btn.addEventListener('click', () => act('snooze', { minutes: Number(btn.dataset.snooze) }));
});

function render() {
  if (endsAt == null) return;
  const remaining = Math.max(0, endsAt - Date.now());
  bar.style.width = `${(remaining / REMINDER_MS) * 100}%`;
  countdown.textContent = `Sem resposta, reinicia o contador em ${Math.ceil(remaining / 1000)} s`;
  if (remaining === 0 && !timeoutSent) {
    timeoutSent = true;
    act('reminderTimeout');
  }
}

async function init() {
  const { status } = await sendMessage('getStatus');
  const me = await chrome.windows.getCurrent();
  // Janela restaurada pela sessão do Chrome ou lembrete já encerrado.
  if (status.phase !== 'reminding' || status.reminderWindowId !== me.id) {
    window.close();
    return;
  }
  endsAt = status.reminderEndsAt;
  render();
  setInterval(render, 200);
}

init();
