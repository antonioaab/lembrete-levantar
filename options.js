import { IDLE_MAX, IDLE_MIN, INTERVAL_MAX, INTERVAL_MIN, mergeSettings, parseHHMM, sendMessage } from './shared.js';

const $ = (id) => document.getElementById(id);
const DAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

let settings = null;
let savedTimer = null;

async function save(patch) {
  settings = mergeSettings({ ...settings, ...patch });
  await chrome.storage.local.set({ settings });
  const el = $('saved');
  el.classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => el.classList.remove('show'), 1200);
}

function renderDays() {
  const box = $('days');
  box.replaceChildren(
    ...WEEK_ORDER.map((day) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = String(day);
      input.checked = settings.workHours.days.includes(day);
      input.addEventListener('change', onWorkHoursChange);
      label.append(input, DAY_LABELS[day]);
      return label;
    }),
  );
}

function renderWorkHoursEnabled() {
  const enabled = $('whEnabled').checked;
  $('whFields').querySelectorAll('input').forEach((i) => (i.disabled = !enabled));
  $('whFields').style.opacity = enabled ? '1' : '0.5';
}

function onWorkHoursChange() {
  renderWorkHoursEnabled();
  const enabled = $('whEnabled').checked;
  const days = [...$('days').querySelectorAll('input:checked')].map((i) => Number(i.value));
  const start = $('whStart').value;
  const end = $('whEnd').value;

  let error = '';
  if (enabled && days.length === 0) error = 'Marque pelo menos um dia.';
  else if (!start || !end) error = 'Informe início e fim.';
  else if (parseHHMM(end) <= parseHHMM(start)) error = 'O fim precisa ser depois do início.';
  $('whError').textContent = error;
  if (error) return;

  save({ workHours: { enabled, days, start, end } });
}

function onIntervalChange() {
  const value = Number($('interval').value);
  if (!Number.isInteger(value) || value < INTERVAL_MIN || value > INTERVAL_MAX) {
    $('intervalError').textContent = `Use um número inteiro entre ${INTERVAL_MIN} e ${INTERVAL_MAX}.`;
    return;
  }
  $('intervalError').textContent = '';
  if (value !== settings.intervalMin) save({ intervalMin: value });
}

function onIdleChange() {
  const value = Number($('idle').value);
  if (!Number.isInteger(value) || value < IDLE_MIN || value > IDLE_MAX) {
    $('idleError').textContent = `Use um número inteiro entre ${IDLE_MIN} e ${IDLE_MAX}.`;
    return;
  }
  $('idleError').textContent = '';
  if (value !== settings.idleThresholdMin) save({ idleThresholdMin: value });
}

async function init() {
  const stored = await chrome.storage.local.get('settings');
  settings = mergeSettings(stored.settings);

  $('interval').value = settings.intervalMin;
  $('idle').value = settings.idleThresholdMin;
  $('volume').value = settings.volume;
  $('volumeLabel').textContent = `${settings.volume}%`;
  $('whEnabled').checked = settings.workHours.enabled;
  $('whStart').value = settings.workHours.start;
  $('whEnd').value = settings.workHours.end;
  renderDays();
  renderWorkHoursEnabled();

  $('interval').addEventListener('change', onIntervalChange);
  $('idle').addEventListener('change', onIdleChange);
  $('volume').addEventListener('input', () => {
    $('volumeLabel').textContent = `${$('volume').value}%`;
  });
  $('volume').addEventListener('change', () => save({ volume: Number($('volume').value) }));
  $('test').addEventListener('click', () => sendMessage('testSound', { volume: Number($('volume').value) }));
  $('whEnabled').addEventListener('change', onWorkHoursChange);
  $('whStart').addEventListener('change', onWorkHoursChange);
  $('whEnd').addEventListener('change', onWorkHoursChange);
}

init();
