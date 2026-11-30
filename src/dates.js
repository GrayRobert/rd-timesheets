// Date helpers on plain 'YYYY-MM-DD' strings. No timezone surprises: all math is UTC on the date parts.

const pad = (n) => String(n).padStart(2, '0');

export function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

export function isValidDate(s) { return parseDate(s) !== null; }

export function fmtDate(d) { return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }

export function addDays(s, n) {
  const d = parseDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmtDate(d);
}

export function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }

// 0 = Sunday ... 6 = Saturday
export function weekday(s) { return parseDate(s).getUTCDay(); }
export function isWeekend(s) { const w = weekday(s); return w === 0 || w === 6; }
export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function monthOf(s) { return s.slice(0, 7); }

export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const from = `${y}-${pad(m)}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from, to: `${y}-${pad(m)}-${pad(last)}` };
}

export function shiftMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export function eachDay(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function isTime(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''); }
export function toMinutes(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
export function fromMinutes(n) { return `${pad(Math.floor(n / 60))}:${pad(n % 60)}`; }

export function fmtHours(minutes) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h}h ${pad(m)}m` : `${h}h`;
}

export function hoursDecimal(minutes) { return Math.round((minutes / 60) * 100) / 100; }

export function todayLocal(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export function timeLocal(now = new Date()) { return `${pad(now.getHours())}:${pad(now.getMinutes())}`; }
