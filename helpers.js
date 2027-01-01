/* Shared helpers for Monthly Budget (V0.1 BETA) — UK time & localStorage */
const BUDGET_PREFIX = "budget_v01_";
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

function storeGet(key, fallback) {
  try {
    const raw = localStorage.getItem(BUDGET_PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function storeSet(key, value) {
  try {
    localStorage.setItem(BUDGET_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in private browsing
  }
}

function fmtMoney(n) {
  const num = Number(n) || 0;
  const sign = num < 0 ? "-" : "";
  return sign + "£" + Math.abs(num).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function toIsoDate(year, monthIndex, day) {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function ukTodayIso() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function isWeekend(year, monthIndex, day) {
  const dow = new Date(Date.UTC(year, monthIndex, day)).getUTCDay();
  return dow === 0 || dow === 6;
}

/* Last working day of the month; December uses 23 Dec (moved back if weekend). */
function paydayIsoForMonth(year, monthIndex) {
  if (monthIndex === 11) {
    let d = 23;
    while (d > 1 && isWeekend(year, 11, d)) d--;
    return toIsoDate(year, 11, d);
  }
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  let d = lastDay;
  while (d > 1 && isWeekend(year, monthIndex, d)) d--;
  return toIsoDate(year, monthIndex, d);
}

/* UK tax year starts 6 April. Returns { startYear, label }. */
function taxYearFor(year, monthIndex) {
  const afterApr5 = monthIndex > 3 || (monthIndex === 3 && true);
  const startYear = monthIndex >= 3 ? year : year - 1;
  if (monthIndex === 2) {
    // March is before 6 April
    return { startYear: year - 1, label: `${year - 1}/${String(year).slice(-2)}` };
  }
  return { startYear, label: `${startYear}/${String(startYear + 1).slice(-2)}` };
}

function monthKey(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

function copyText(text, onDone) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(onDone, () => fallbackCopy(text, onDone));
  } else {
    fallbackCopy(text, onDone);
  }
}

function fallbackCopy(text, onDone) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch {}
  document.body.removeChild(ta);
  if (onDone) onDone();
}
