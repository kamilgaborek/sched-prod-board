import { fetchIncidents, ack } from './api.js';

const REFRESH_MS = 2000; // R4

const board = document.querySelector('[data-testid="board"]');
const list = document.querySelector('[data-testid="incident-list"]');
const loader = document.querySelector('[data-testid="loader"]');
const empty = document.querySelector('[data-testid="empty"]');
const updated = document.querySelector('.updated');
const newBar = document.querySelector('[data-testid="new-bar"]');

// R5: viewer's local time zone and locale order (en-GB, de-DE, … → day before month).
const timeFormat = new Intl.DateTimeFormat(navigator.languages, {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const localTime = (iso) => timeFormat.format(new Date(iso));

const rows = new Map(); // incident id → <li>, kept across refreshes so acks and focus survive
const acked = new Map(); // incident id → ack reply

function rowFor(i) {
  const li = document.createElement('li');
  li.dataset.testid = 'incident-row';
  li.dataset.id = i.id;
  li.className = `row ${i.severity}`;
  li.innerHTML = `
    <span class="id"></span>
    <span class="sev"></span>
    <span class="what"></span>
    <time></time>
    <span class="act"><button type="button" data-testid="ack">Ack</button></span>`;
  li.querySelector('.id').textContent = i.id;
  li.querySelector('.sev').textContent = i.severity;
  li.querySelector('.what').textContent = `${i.service} · ${i.region} · ${i.summary}`;
  const time = li.querySelector('time');
  time.dateTime = i.openedAt; // full UTC value stays in the attribute
  time.textContent = localTime(i.openedAt);
  time.title = i.openedAt;
  li.querySelector('[data-testid="ack"]').addEventListener('click', () => onAck(i.id, li));
  return li;
}

function markAcked(li, reply) {
  const act = li.querySelector('.act');
  act.innerHTML = '<span data-testid="acked" class="acked">✓ acked</span>';
  act.firstChild.title = `acked ${reply.ackedAt}`;
  li.classList.add('is-acked');
}

async function onAck(id, li) {
  const btn = li.querySelector('[data-testid="ack"]');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Acking…';
  try {
    const reply = await ack(id); // R2
    acked.set(id, reply);
    markAcked(li, reply);
  } catch (err) {
    console.error(err);
    btn.disabled = false;
    btn.textContent = 'Ack';
    li.classList.add('ack-failed');
  }
}

// R1 (as product decided after step 1): the list holds still while it is on screen. Incidents that
// arrive after the first load wait in `pending`; the "N new" bar brings them in on top, newest first,
// when on-call clicks it. Rows are never moved or taken off by a refresh, so Ack stays on the row aimed at.
const pending = new Map(); // incident id → incident, not on the board yet
const byNewest = (a, b) => b.openedAt.localeCompare(a.openedAt);

function prepend(incidents) {
  const first = list.firstChild;
  for (const i of [...incidents].sort(byNewest)) {
    const li = rowFor(i);
    rows.set(i.id, li);
    list.insertBefore(li, first);
  }
}

function showBar() {
  const n = pending.size;
  newBar.hidden = n === 0;
  newBar.textContent = n === 1 ? '1 new incident · show' : `${n} new incidents · show`;
}

function render(incidents) {
  const fresh = incidents.filter((i) => !rows.has(i.id) && !pending.has(i.id));
  if (rows.size === 0) prepend(fresh); // nothing on screen to hold still yet
  else for (const i of fresh) pending.set(i.id, i);
  showBar();
  empty.hidden = rows.size > 0;
}

newBar.addEventListener('click', () => {
  prepend(pending.values());
  pending.clear();
  showBar();
  empty.hidden = rows.size > 0;
});

function loaded() {
  loader.remove(); // R3: gone once incidents load
  list.hidden = false;
  board.setAttribute('aria-busy', 'false');
}

async function refresh() {
  try {
    const page = await fetchIncidents();
    render(page.incidents);
    updated.textContent = `updated ${new Date(page.updatedAt).toLocaleTimeString(navigator.languages)}`;
    if (loader.isConnected) loaded();
  } catch (err) {
    console.error(err);
    updated.textContent = 'update failed, retrying…';
  } finally {
    setTimeout(refresh, REFRESH_MS); // R4: every 2 s while open
  }
}

refresh();
