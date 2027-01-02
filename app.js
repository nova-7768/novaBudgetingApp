/* Monthly Budget App — V0.3 BETA (Depleting fuel-gauge spending bars) */
const DEFAULT_SETTINGS = {
  baselineNet: 3500,
  weeklyFoodTarget: 110,
  funMoneyMonthly: 200,
  savingsTargetMonthly: 0,
  showNotices: true
};

const DEFAULT_MONTHLY_BILLS = [
  { id: "mortgage", name: "Mortgage", amount: 1150, day: 1 },
  { id: "council", name: "Council tax", amount: 185, day: 1 },
  { id: "water", name: "Water", amount: 45, day: 10 },
  { id: "fuel", name: "Fuel / energy", amount: 140, day: 15 }
];

const DEFAULT_YEARLY_BILLS = [
  { id: "car_ins", name: "Car insurance", amount: 660, month: 9, day: 12 },
  { id: "servicing", name: "Car servicing & MOT", amount: 360, month: 6, day: 18 },
  { id: "home_ins", name: "Home insurance", amount: 240, month: 4, day: 5 }
];

const DEFAULT_SAVINGS_GOALS = [
  { id: "efund", name: "Emergency fund", balance: 0, target: 5000 },
  { id: "holiday", name: "Holiday", balance: 0, target: 1500 }
];

let state = {
  settings: Object.assign({}, DEFAULT_SETTINGS, storeGet("settings", {})),
  monthlyBills: storeGet("monthlyBills", DEFAULT_MONTHLY_BILLS),
  yearlyBills: storeGet("yearlyBills", DEFAULT_YEARLY_BILLS),
  savingsGoals: storeGet("savingsGoals", DEFAULT_SAVINGS_GOALS),
  payslips: storeGet("payslips", {}),
  spends: storeGet("spends", {}),
  impulsePark: storeGet("impulsePark", []),
  dismissed: storeGet("dismissed", {})
};

const todayIso = ukTodayIso();
const [initY, initM] = todayIso.split("-").map(Number);
let viewYear = initY;
let viewMonth = initM - 1;
let pickTaxYearStart = taxYearFor(viewYear, viewMonth).startYear;
let selectedDayIso = null;
let holdTimer = null;
let holdFired = false;
let expandedYtdRow = null;
let confirmTimer = null;
let pendingDangerAction = null;

function saveAll() {
  storeSet("settings", state.settings);
  storeSet("monthlyBills", state.monthlyBills);
  storeSet("yearlyBills", state.yearlyBills);
  storeSet("savingsGoals", state.savingsGoals);
  storeSet("payslips", state.payslips);
  storeSet("spends", state.spends);
  storeSet("impulsePark", state.impulsePark);
  storeSet("dismissed", state.dismissed);
}

function getPayslipForMonth(key) {
  const raw = state.payslips[key];
  if (raw == null) return null;
  if (typeof raw === "number") return { net: raw, cycle: 4 };
  return { net: Number(raw.net) || 0, cycle: Number(raw.cycle) === 5 ? 5 : 4 };
}

function monthlyBillsTotal() {
  return state.monthlyBills.reduce((s, b) => s + (Number(b.amount) || 0), 0);
}

function yearlyBillsTotal() {
  return state.yearlyBills.reduce((s, b) => s + (Number(b.amount) || 0), 0);
}

function sinkingPerMonth() {
  return yearlyBillsTotal() / 12;
}

function monthSpendsList(year, monthIndex) {
  const prefix = monthKey(year, monthIndex) + "-";
  const out = [];
  for (const [iso, items] of Object.entries(state.spends)) {
    if (iso.startsWith(prefix)) {
      for (const item of items) out.push(Object.assign({ date: iso }, item));
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

function monthBucketTotal(year, monthIndex, bucketName) {
  return monthSpendsList(year, monthIndex)
    .filter(x => x.bucket === bucketName)
    .reduce((s, x) => s + (Number(x.amount) || 0), 0);
}

function monthSpendTotal(year, monthIndex) {
  return monthSpendsList(year, monthIndex).reduce((s, x) => s + (Number(x.amount) || 0), 0);
}

function daySpendTotal(iso) {
  return (state.spends[iso] || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
}

function billsOnDay(year, monthIndex, day) {
  const mBills = state.monthlyBills.filter(b => Number(b.day) === day)
    .map(b => ({ name: b.name, amount: b.amount, kind: "Monthly" }));
  const yBills = state.yearlyBills.filter(b => Number(b.month) === (monthIndex + 1) && Number(b.day) === day)
    .map(b => ({ name: b.name, amount: b.amount, kind: "Yearly servicing" }));
  return mBills.concat(yBills);
}

function calcMonth(year, monthIndex) {
  const key = monthKey(year, monthIndex);
  const slip = getPayslipForMonth(key);
  const hasNet = slip !== null;
  const cycle = hasNet ? slip.cycle : 4;
  const netPay = hasNet ? slip.net : Number(state.settings.baselineNet) || 0;
  const fixedBills = monthlyBillsTotal();
  const sinking = sinkingPerMonth();
  const foodTarget = (Number(state.settings.weeklyFoodTarget) || 0) * cycle;
  const funAllowance = Number(state.settings.funMoneyMonthly) || 0;
  const foodSpent = monthBucketTotal(year, monthIndex, "Food");
  const funSpent = monthBucketTotal(year, monthIndex, "Fun");
  const otherSpent = monthSpendTotal(year, monthIndex) - foodSpent - funSpent;
  const totalSpent = foodSpent + funSpent + otherSpent;

  const leftAfterCommitted = netPay - fixedBills - sinking;
  const safeToSpend = leftAfterCommitted - totalSpent;
  const leftToSave = leftAfterCommitted - foodTarget - funAllowance - otherSpent;
  const extraWeek = cycle === 5 ? Math.max(0, netPay - (Number(state.settings.baselineNet) || 0)) : 0;

  return {
    key, hasNet, cycle, netPay, fixedBills, sinking,
    foodTarget, funAllowance, foodSpent, funSpent, otherSpent, totalSpent,
    leftAfterCommitted, safeToSpend, leftToSave, extraWeek
  };
}

function renderHome() {
  const c = calcMonth(viewYear, viewMonth);
  document.getElementById("homeMonthHeading").textContent = `${MONTHS_LONG[viewMonth]} ${viewYear}`;
  document.getElementById("headLabel").textContent =
    c.hasNet ? `Safe to spend (${c.cycle}-week payslip)` : "Safe to spend (4-week baseline)";
  const el = document.getElementById("headline");
  el.textContent = fmtMoney(c.safeToSpend);

  const pill = document.getElementById("statusPill");
  pill.classList.remove("ok", "warn", "bad");
  if (c.safeToSpend < 0) {
    pill.textContent = "Red · Over budget";
    pill.classList.add("bad");
  } else if (c.safeToSpend < 250) {
    pill.textContent = "Amber · Keep it tight";
    pill.classList.add("warn");
  } else {
    pill.textContent = "Green · Safe to spend";
    pill.classList.add("ok");
  }

  document.getElementById("payslipSummaryText").innerHTML = c.hasNet
    ? `<strong>${fmtMoney(c.netPay)}</strong> <small>(${c.cycle}-wk payslip)</small>`
    : `<strong>${fmtMoney(c.netPay)}</strong> <small>(4-wk baseline)</small>`;

  const rows = [
    ["Net pay", fmtMoney(c.netPay), ""],
    ["Monthly bills", "-" + fmtMoney(c.fixedBills), ""],
    ["Yearly servicing slice", "-" + fmtMoney(c.sinking), ""],
    ["Spending logged so far", "-" + fmtMoney(c.totalSpent), ""],
    ["Left to save (after food & fun)", fmtMoney(Math.max(0, c.leftToSave)), "highlight"]
  ];
  document.getElementById("homeBreakdown").innerHTML = rows.map(([k, v, cls]) =>
    `<tr class="${cls}"><td>${k}</td><td>${v}</td></tr>`
  ).join("");

  renderSpendingBar("foodBar", "Food & living", c.foodSpent, c.foodTarget);
  renderSpendingBar("funBar", "Guilt-free fun money", c.funSpent, c.funAllowance);

  renderNotices(c);
  renderImpulseList();
  renderRecentLog();
}

/* Depleting "fuel gauge" bar for spending budgets:
   Starts 100% green and drains down to 0%:
   > 50% left = green ("ok"), 20–50% left = amber ("warn"), < 20% or over = red ("bad"). */
function renderSpendingBar(id, title, spent, target) {
  const wrap = document.getElementById(id);
  const safeTarget = Math.max(0, Number(target) || 0);
  const left = safeTarget - spent;
  const pctLeft = safeTarget > 0 ? Math.max(0, Math.min(100, Math.round((left / safeTarget) * 100))) : 0;

  let cls = "ok";
  let cueText = "OK";
  if (left <= 0 || pctLeft < 20) {
    cls = "bad";
    cueText = left < 0 ? "Over" : "Low";
  } else if (pctLeft <= 50) {
    cls = "warn";
    cueText = "Tight";
  }

  const labelRight = left >= 0
    ? `<strong>${fmtMoney(left)} left</strong> <small>of ${fmtMoney(safeTarget)}</small>`
    : `<strong>${fmtMoney(Math.abs(left))} over</strong> <small>of ${fmtMoney(safeTarget)}</small>`;

  const ariaLabel = `${title}: ${left >= 0 ? fmtMoney(left) + " remaining" : fmtMoney(Math.abs(left)) + " over budget"} out of ${fmtMoney(safeTarget)} (${pctLeft}% left, status ${cueText})`;

  wrap.innerHTML = `
    <div class="barHead">
      <span>${title}<span class="barCue ${cls}">${cueText}</span></span>
      <span>${labelRight}</span>
    </div>
    <div class="barTrack" role="progressbar" aria-label="${escapeHtml(ariaLabel)}" aria-valuemin="0" aria-valuemax="${safeTarget}" aria-valuenow="${Math.max(0, left)}">
      <div class="barFill ${cls}" style="width:${pctLeft}%"></div>
    </div>
  `;
}

function renderNotices(c) {
  const box = document.getElementById("notices");
  box.innerHTML = "";
  if (!state.settings.showNotices) return;
  const list = [];
  if (!c.hasNet) {
    list.push({
      id: "nopay_" + c.key,
      text: `Add your ${MONTHS_SHORT[viewMonth]} payslip above to replace the ${fmtMoney(state.settings.baselineNet)} baseline.`
    });
  }
  if (c.cycle === 5 && c.extraWeek > 0) {
    list.push({
      id: "extra5_" + c.key,
      text: `5-week month! Extra ${fmtMoney(c.extraWeek)} above baseline — move it straight to your Emergency fund or Holiday pot.`
    });
  }
  for (const n of list) {
    if (state.dismissed[n.id]) continue;
    const div = document.createElement("div");
    div.className = "notice";
    const span = document.createElement("span");
    span.textContent = n.text;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Hide";
    btn.addEventListener("click", () => {
      state.dismissed[n.id] = true;
      saveAll();
      renderNotices(c);
    });
    div.append(span, btn);
    box.appendChild(div);
  }
}

function renderImpulseList() {
  const box = document.getElementById("impulseList");
  box.innerHTML = "";
  if (!state.impulsePark.length) {
    box.innerHTML = '<p class="soft" style="margin:4px 0;">Nothing parked. Pause non-urgent buys here for 72 hours.</p>';
    return;
  }
  const now = Date.now();
  state.impulsePark.forEach((item, idx) => {
    const hrs = Math.floor((now - item.addedAtMs) / 3600000);
    const left = Math.max(0, 72 - hrs);
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span>${escapeHtml(item.label)} <strong>${fmtMoney(item.amount)}</strong><span class="miniTag">${left === 0 ? "Ready to decide" : left + "h left"}</span></span>`;
    const btns = document.createElement("span");
    btns.style.display = "flex";
    btns.style.gap = "4px";
    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.textContent = "Skip";
    skipBtn.addEventListener("click", () => {
      state.impulsePark.splice(idx, 1);
      saveAll();
      renderImpulseList();
      setMsg("Skipped! Kept that money safe.");
    });
    const buyBtn = document.createElement("button");
    buyBtn.type = "button";
    buyBtn.textContent = "Log";
    buyBtn.addEventListener("click", () => {
      if (!state.spends[todayIso]) state.spends[todayIso] = [];
      state.spends[todayIso].push({ id: String(Date.now()), label: item.label, amount: item.amount, bucket: "Fun" });
      state.impulsePark.splice(idx, 1);
      saveAll();
      renderAll();
      setMsg("Moved to Fun money log.");
    });
    btns.append(skipBtn, buyBtn);
    row.appendChild(btns);
    box.appendChild(row);
  });
}

function renderRecentLog() {
  const list = document.getElementById("log");
  list.innerHTML = "";
  const items = monthSpendsList(viewYear, viewMonth);
  if (!items.length) {
    list.innerHTML = '<p class="soft">No spending logged this month yet.</p>';
    return;
  }
  for (const item of items.slice(0, 12)) {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span><strong>${item.date.slice(-2)} ${MONTHS_SHORT[viewMonth]}</strong> · ${escapeHtml(item.label)} <span class="miniTag">${escapeHtml(item.bucket)}</span></span><strong>${fmtMoney(item.amount)}</strong>`;
    list.appendChild(row);
  }
}

function renderCalendar(animClass) {
  document.getElementById("monthName").textContent = `${MONTHS_LONG[viewMonth]} ${viewYear} ▾`;
  const paydayIso = paydayIsoForMonth(viewYear, viewMonth);
  const firstDow = (new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

  const table = document.createElement("table");
  table.className = "cal";
  if (animClass) table.classList.add(animClass);

  const thead = document.createElement("thead");
  const hRow = document.createElement("tr");
  for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    const th = document.createElement("th");
    th.textContent = d;
    hRow.appendChild(th);
  }
  thead.appendChild(hRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  let day = 1;
  for (let r = 0; r < 6; r++) {
    if (day > daysInMonth) break;
    const tr = document.createElement("tr");
    for (let c = 0; c < 7; c++) {
      const td = document.createElement("td");
      if ((r === 0 && c < firstDow) || day > daysInMonth) {
        tr.appendChild(td);
        continue;
      }
      const iso = toIsoDate(viewYear, viewMonth, day);
      const bills = billsOnDay(viewYear, viewMonth, day);
      const spent = daySpendTotal(iso);
      const isPay = iso === paydayIso;
      const hasYearly = bills.some(b => b.kind === "Yearly servicing");
      const hasMonthly = bills.some(b => b.kind === "Monthly");

      if (iso === todayIso) td.classList.add("today");
      if (isPay) td.classList.add("payday");
      else if (hasYearly) td.classList.add("sinking");
      else if (hasMonthly) td.classList.add("bill");
      else if (spent > 0) td.classList.add("spend");

      const num = document.createElement("div");
      num.textContent = String(day);
      td.appendChild(num);

      if (isPay) {
        const sm = document.createElement("small");
        sm.textContent = "Pay";
        td.appendChild(sm);
      } else if (spent > 0) {
        const sm = document.createElement("small");
        sm.textContent = "£" + Math.round(spent);
        td.appendChild(sm);
      } else if (bills.length > 0) {
        const sm = document.createElement("small");
        sm.textContent = "Bill";
        td.appendChild(sm);
      }

      const currentIso = iso;
      const currentDay = day;
      td.addEventListener("pointerdown", (ev) => {
        holdFired = false;
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
          holdFired = true;
          showDayPop(currentIso, currentDay, ev.clientX, ev.clientY);
        }, 450);
      });
      td.addEventListener("pointerup", () => clearTimeout(holdTimer));
      td.addEventListener("pointercancel", () => clearTimeout(holdTimer));
      td.addEventListener("pointerleave", () => {
        clearTimeout(holdTimer);
        hideDayPop();
      });
      td.addEventListener("click", () => {
        if (holdFired) { holdFired = false; return; }
        hideDayPop();
        openDayDialog(currentIso, currentDay);
      });

      tr.appendChild(td);
      day++;
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  const swipe = document.getElementById("swipe");
  swipe.innerHTML = "";
  swipe.appendChild(table);
}

function showDayPop(iso, day, x, y) {
  const bills = billsOnDay(viewYear, viewMonth, day);
  const spent = daySpendTotal(iso);
  const isPay = iso === paydayIsoForMonth(viewYear, viewMonth);
  const lines = [`<strong>${iso}</strong>`];
  if (isPay) lines.push("Expected payday");
  if (bills.length) lines.push("Bills: " + bills.map(b => `${b.name} (${fmtMoney(b.amount)})`).join(", "));
  if (spent > 0) lines.push(`Logged spend: ${fmtMoney(spent)}`);
  if (!isPay && !bills.length && spent === 0) lines.push("Nothing scheduled");

  const pop = document.getElementById("dayPop");
  pop.innerHTML = lines.join("<br>");
  pop.hidden = false;
  pop.style.left = Math.min(window.innerWidth - 220, Math.max(8, (x || 120) - 70)) + "px";
  pop.style.top = Math.max(8, (y || 140) - 96) + "px";
}

function hideDayPop() {
  document.getElementById("dayPop").hidden = true;
}

function renderSavingsGoals() {
  const box = document.getElementById("savingsGoalsHome");
  box.innerHTML = "";
  state.savingsGoals.forEach((g, idx) => {
    const pct = g.target > 0 ? Math.min(100, Math.round((g.balance / g.target) * 100)) : 0;
    const div = document.createElement("div");
    div.className = "barWrap";
    div.innerHTML = `
      <div class="barHead">
        <span><strong>${escapeHtml(g.name)}</strong></span>
        <span>${fmtMoney(g.balance)} / ${fmtMoney(g.target)} (${pct}%)</span>
      </div>
      <div class="barTrack" role="progressbar" aria-label="${escapeHtml(g.name)}: ${fmtMoney(g.balance)} saved of ${fmtMoney(g.target)} (${pct}%)" aria-valuemin="0" aria-valuemax="${g.target}" aria-valuenow="${g.balance}">
        <div class="barFill" style="width:${pct}%"></div>
      </div>
    `;
    const row = document.createElement("div");
    row.className = "rowBtns";
    row.style.marginTop = "4px";
    const add50 = document.createElement("button");
    add50.type = "button";
    add50.textContent = "+£50";
    add50.addEventListener("click", () => {
      state.savingsGoals[idx].balance = (Number(g.balance) || 0) + 50;
      saveAll();
      renderSavingsGoals();
      renderSettings();
    });
    const add200 = document.createElement("button");
    add200.type = "button";
    add200.textContent = "+£200";
    add200.addEventListener("click", () => {
      state.savingsGoals[idx].balance = (Number(g.balance) || 0) + 200;
      saveAll();
      renderSavingsGoals();
      renderSettings();
    });
    row.append(add50, add200);
    div.appendChild(row);
    box.appendChild(div);
  });
}

function renderYtd() {
  const ty = taxYearFor(viewYear, viewMonth);
  document.getElementById("ytdTitle").textContent = `Tax year ${ty.label} totals`;
  const months = [
    [ty.startYear, 3], [ty.startYear, 4], [ty.startYear, 5], [ty.startYear, 6],
    [ty.startYear, 7], [ty.startYear, 8], [ty.startYear, 9], [ty.startYear, 10],
    [ty.startYear, 11], [ty.startYear + 1, 0], [ty.startYear + 1, 1], [ty.startYear + 1, 2]
  ];
  let netSum = 0, fixedSum = 0, sinkSum = 0, spendSum = 0;
  const rows = months.map(([y, m]) => {
    const c = calcMonth(y, m);
    netSum += c.netPay;
    fixedSum += c.fixedBills;
    sinkSum += c.sinking;
    spendSum += c.totalSpent;
    return { y, m, c };
  });

  const tbody = document.getElementById("ytd");
  tbody.innerHTML = "";
  const summaryRows = [
    { key: "net", label: "Net pay", total: netSum, lines: rows.map(r => `${MONTHS_SHORT[r.m]} ${r.y}: ${fmtMoney(r.c.netPay)}${r.c.hasNet ? "" : " (baseline)"}`) },
    { key: "fixed", label: "Monthly bills", total: fixedSum, lines: state.monthlyBills.map(b => `${b.name} (day ${b.day}): ${fmtMoney(b.amount)}/mo`) },
    { key: "sink", label: "Yearly servicing slice", total: sinkSum, lines: state.yearlyBills.map(b => `${b.name}: ${fmtMoney(b.amount)}/yr (${fmtMoney(b.amount / 12)}/mo)`) },
    { key: "spend", label: "Logged spending", total: spendSum, lines: rows.filter(r => r.c.totalSpent > 0).map(r => `${MONTHS_SHORT[r.m]} ${r.y}: ${fmtMoney(r.c.totalSpent)}`) }
  ];

  for (const r of summaryRows) {
    const tr = document.createElement("tr");
    tr.className = "expands";
    const expanded = expandedYtdRow === r.key;
    tr.setAttribute("aria-expanded", String(expanded));
    tr.innerHTML = `<td>${r.label}</td><td style="text-align:right;font-weight:700;color:var(--accent-2);">${fmtMoney(r.total)}</td>`;
    tr.addEventListener("click", () => {
      expandedYtdRow = expandedYtdRow === r.key ? null : r.key;
      renderYtd();
    });
    tbody.appendChild(tr);

    if (expanded) {
      const det = document.createElement("tr");
      det.className = "detail";
      const td = document.createElement("td");
      td.colSpan = 2;
      const text = r.lines.length ? r.lines.join("\n") : "No items yet.";
      const div = document.createElement("div");
      div.className = "opening";
      div.style.whiteSpace = "pre-line";
      div.textContent = text;
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "copy";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyText(`${r.label}: ${fmtMoney(r.total)}\n${text}`, () => setMsg("Copied breakdown."));
      });
      td.append(div, copyBtn);
      det.appendChild(td);
      tbody.appendChild(det);
    }
  }
}

function renderSettings() {
  const bEl = document.getElementById("setBaseline");
  const wEl = document.getElementById("setWeeklyFood");
  const fEl = document.getElementById("setFunMoney");
  const nEl = document.getElementById("setNotices");
  bEl.value = state.settings.baselineNet;
  wEl.value = state.settings.weeklyFoodTarget;
  fEl.value = state.settings.funMoneyMonthly;
  nEl.checked = Boolean(state.settings.showNotices);
  for (const el of [bEl, wEl, fEl, nEl]) el.classList.remove("changed");

  const mBox = document.getElementById("monthlyBillsList");
  mBox.innerHTML = "";
  state.monthlyBills.forEach((b, idx) => {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span>${escapeHtml(b.name)} (day ${b.day}) · <strong>${fmtMoney(b.amount)}</strong></span>`;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "Remove";
    del.addEventListener("click", () => {
      state.monthlyBills.splice(idx, 1);
      saveAll();
      renderAll();
    });
    row.appendChild(del);
    mBox.appendChild(row);
  });

  const yBox = document.getElementById("yearlyBillsList");
  yBox.innerHTML = "";
  state.yearlyBills.forEach((b, idx) => {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span>${escapeHtml(b.name)} (${MONTHS_SHORT[(b.month || 1) - 1]} ${b.day}) · <strong>${fmtMoney(b.amount)}/yr</strong></span>`;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "Remove";
    del.addEventListener("click", () => {
      state.yearlyBills.splice(idx, 1);
      saveAll();
      renderAll();
    });
    row.appendChild(del);
    yBox.appendChild(row);
  });

  const sBox = document.getElementById("savingsGoalsList");
  sBox.innerHTML = "";
  state.savingsGoals.forEach((g, idx) => {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span>${escapeHtml(g.name)} · <strong>${fmtMoney(g.balance)}</strong> / ${fmtMoney(g.target)}</span>`;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "Remove";
    del.addEventListener("click", () => {
      state.savingsGoals.splice(idx, 1);
      saveAll();
      renderAll();
    });
    row.appendChild(del);
    sBox.appendChild(row);
  });
}

function openDayDialog(iso, day) {
  selectedDayIso = iso;
  const bills = billsOnDay(viewYear, viewMonth, day);
  const items = state.spends[iso] || [];
  const isPay = iso === paydayIsoForMonth(viewYear, viewMonth);

  document.getElementById("dayTitle").textContent = `${iso}${isPay ? " · Payday" : ""}`;
  const parts = [];
  if (isPay) parts.push("Expected payday (last working day; 23 Dec in December).");
  if (bills.length) parts.push("Bills due: " + bills.map(b => `${b.name} ${fmtMoney(b.amount)}`).join(", "));
  document.getElementById("dayInfo").textContent = parts.join(" ") || "No bills due on this day.";

  const list = document.getElementById("daySpends");
  list.innerHTML = "";
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span>${escapeHtml(item.label)} <span class="miniTag">${escapeHtml(item.bucket)}</span> <strong>${fmtMoney(item.amount)}</strong></span>`;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "Remove";
    del.addEventListener("click", () => {
      state.spends[iso] = (state.spends[iso] || []).filter(x => x.id !== item.id);
      if (!state.spends[iso].length) delete state.spends[iso];
      saveAll();
      openDayDialog(iso, day);
      renderAll();
    });
    row.appendChild(del);
    list.appendChild(row);
  }

  document.getElementById("dayLabel").value = "";
  document.getElementById("dayAmount").value = "";
  document.getElementById("dayDlg").showModal();
}

function openPayslipDialog() {
  const key = monthKey(viewYear, viewMonth);
  const slip = getPayslipForMonth(key);
  document.getElementById("payslipDlgTitle").textContent = `Payslip · ${MONTHS_LONG[viewMonth]} ${viewYear}`;
  document.getElementById("payslipNetInput").value = slip ? slip.net : "";
  document.getElementById("payslipCycle").value = slip ? String(slip.cycle) : "4";
  document.getElementById("payslipDlg").showModal();
}

function openQueryReport() {
  const c = calcMonth(viewYear, viewMonth);
  const items = monthSpendsList(viewYear, viewMonth);
  const rowsHtml = items.length
    ? items.map(i => `<tr><td>${i.date}</td><td>${escapeHtml(i.label)}</td><td>${escapeHtml(i.bucket)}</td><td>${fmtMoney(i.amount)}</td></tr>`).join("")
    : '<tr><td colspan="4">No spending logged this month.</td></tr>';
  document.getElementById("reportBody").innerHTML = `
    <h2>Budget report — ${MONTHS_LONG[viewMonth]} ${viewYear}</h2>
    <p>Expected payday: <strong>${paydayIsoForMonth(viewYear, viewMonth)}</strong> (${c.cycle}-week pay cycle)</p>
    <p>Net pay: <strong>${fmtMoney(c.netPay)}</strong> · Monthly bills: <strong>${fmtMoney(c.fixedBills)}</strong> · Yearly servicing/mo: <strong>${fmtMoney(c.sinking)}</strong> · Spent: <strong>${fmtMoney(c.totalSpent)}</strong> · Safe to spend: <strong>${fmtMoney(c.safeToSpend)}</strong></p>
    <h3>Logged spending</h3>
    <table><thead><tr><th>Date</th><th>Item</th><th>Bucket</th><th>Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table>
  `;
  document.body.classList.add("reporting");
  document.getElementById("reportView").hidden = false;
}

function switchTab(tabName) {
  document.getElementById("homeView").hidden = tabName !== "home";
  document.getElementById("plannedView").hidden = tabName !== "planned";
  document.getElementById("settingsView").hidden = tabName !== "settings";
  for (const [id, name] of [["tabHome", "home"], ["tabPlanned", "planned"], ["tabSettings", "settings"]]) {
    const btn = document.getElementById(id);
    if (name === tabName) btn.setAttribute("aria-current", "true");
    else btn.removeAttribute("aria-current");
  }
}

function setMsg(text) {
  document.getElementById("msg").textContent = text;
}

function changeMonth(delta) {
  const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
  viewYear = d.getUTCFullYear();
  viewMonth = d.getUTCMonth();
  renderAll(delta > 0 ? "fromRight" : "fromLeft");
}

function setupSwipe() {
  const swipe = document.getElementById("swipe");
  let startX = 0, dx = 0, tracking = false;
  swipe.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.buttons !== 1) return;
    startX = e.clientX; dx = 0; tracking = true;
    swipe.style.transition = "none";
  });
  swipe.addEventListener("pointermove", (e) => {
    if (!tracking) return;
    dx = e.clientX - startX;
    if (Math.abs(dx) > 8) clearTimeout(holdTimer);
    swipe.style.transform = `translateX(${dx * 0.65}px)`;
  });
  const finish = () => {
    if (!tracking) return;
    tracking = false;
    const threshold = swipe.clientWidth * 0.3;
    swipe.style.transition = "transform 0.2s ease-out";
    swipe.style.transform = "";
    if (dx < -threshold) changeMonth(1);
    else if (dx > threshold) changeMonth(-1);
  };
  swipe.addEventListener("pointerup", finish);
  swipe.addEventListener("pointercancel", finish);
}

function renderMonthPicker() {
  document.getElementById("taxYearLabel").textContent =
    `Tax year ${pickTaxYearStart}/${String(pickTaxYearStart + 1).slice(-2)}`;
  const grid = document.getElementById("pickGrid");
  grid.innerHTML = "";
  const seq = [
    [pickTaxYearStart, 3], [pickTaxYearStart, 4], [pickTaxYearStart, 5], [pickTaxYearStart, 6],
    [pickTaxYearStart, 7], [pickTaxYearStart, 8], [pickTaxYearStart, 9], [pickTaxYearStart, 10],
    [pickTaxYearStart, 11], [pickTaxYearStart + 1, 0], [pickTaxYearStart + 1, 1], [pickTaxYearStart + 1, 2]
  ];
  for (const [y, m] of seq) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = `${MONTHS_SHORT[m]} ${String(y).slice(-2)}`;
    if (y === viewYear && m === viewMonth) btn.setAttribute("aria-pressed", "true");
    btn.addEventListener("click", () => {
      viewYear = y;
      viewMonth = m;
      document.getElementById("pickDlg").close();
      renderAll();
    });
    grid.appendChild(btn);
  }
}

function armDanger(action, label) {
  pendingDangerAction = action;
  const btn = document.getElementById("confirmDangerBtn");
  btn.disabled = true;
  btn.textContent = "Wait 3s…";
  document.getElementById("confirmText").textContent = label;
  document.getElementById("confirmDlg").showModal();
  clearTimeout(confirmTimer);
  let left = 3;
  confirmTimer = setInterval(() => {
    left--;
    if (left <= 0) {
      clearInterval(confirmTimer);
      btn.disabled = false;
      btn.textContent = "Confirm";
    } else {
      btn.textContent = `Wait ${left}s…`;
    }
  }, 1000);
}

function renderAll(animClass) {
  renderHome();
  renderSavingsGoals();
  renderCalendar(animClass);
  renderYtd();
  renderSettings();
}

function bindEvents() {
  document.getElementById("tabHome").addEventListener("click", () => switchTab("home"));
  document.getElementById("tabPlanned").addEventListener("click", () => switchTab("planned"));
  document.getElementById("tabSettings").addEventListener("click", () => switchTab("settings"));

  document.getElementById("primaryAddBtn").addEventListener("click", () => {
    const iso = (viewYear === initY && viewMonth === initM - 1) ? todayIso : toIsoDate(viewYear, viewMonth, 1);
    openDayDialog(iso, Number(iso.slice(-2)));
  });

  document.getElementById("openPayslipBtn").addEventListener("click", openPayslipDialog);
  document.getElementById("savePayslipBtn").addEventListener("click", () => {
    const raw = document.getElementById("payslipNetInput").value.trim();
    const cycle = Number(document.getElementById("payslipCycle").value) === 5 ? 5 : 4;
    const key = monthKey(viewYear, viewMonth);
    if (raw === "") {
      delete state.payslips[key];
    } else {
      const val = Number(raw);
      if (!Number.isFinite(val) || val < 0) { setMsg("Enter a valid net pay figure."); return; }
      state.payslips[key] = { net: val, cycle };
    }
    saveAll();
    document.getElementById("payslipDlg").close();
    renderAll();
    setMsg("Saved payslip.");
  });

  document.getElementById("addImpulseBtn").addEventListener("click", () => {
    const label = document.getElementById("impulseLabel").value.trim();
    const amount = Number(document.getElementById("impulseAmount").value);
    if (!label || !Number.isFinite(amount) || amount <= 0) return;
    state.impulsePark.push({ id: String(Date.now()), label, amount, addedAtMs: Date.now() });
    document.getElementById("impulseLabel").value = "";
    document.getElementById("impulseAmount").value = "";
    saveAll();
    renderImpulseList();
    setMsg("Parked for 72 hours.");
  });

  document.getElementById("addSpendBtn").addEventListener("click", () => {
    const label = document.getElementById("dayLabel").value.trim() || "Spending";
    const amount = Number(document.getElementById("dayAmount").value);
    const bucket = document.getElementById("dayBucket").value;
    if (!Number.isFinite(amount) || amount <= 0) { setMsg("Enter a positive amount."); return; }
    if (!state.spends[selectedDayIso]) state.spends[selectedDayIso] = [];
    state.spends[selectedDayIso].push({ id: String(Date.now()) + Math.random().toString(36).slice(2, 6), label, amount, bucket });
    saveAll();
    document.getElementById("dayDlg").close();
    renderAll();
    setMsg("Logged spending.");
  });

  document.getElementById("prevMonth").addEventListener("click", () => changeMonth(-1));
  document.getElementById("nextMonth").addEventListener("click", () => changeMonth(1));
  document.getElementById("monthName").addEventListener("click", () => {
    pickTaxYearStart = taxYearFor(viewYear, viewMonth).startYear;
    renderMonthPicker();
    document.getElementById("pickDlg").showModal();
  });
  document.getElementById("prevTaxYear").addEventListener("click", () => { pickTaxYearStart--; renderMonthPicker(); });
  document.getElementById("nextTaxYear").addEventListener("click", () => { pickTaxYearStart++; renderMonthPicker(); });

  document.getElementById("openReportBtn").addEventListener("click", openQueryReport);
  document.getElementById("closeReportBtn").addEventListener("click", () => {
    document.body.classList.remove("reporting");
    document.getElementById("reportView").hidden = true;
  });
  document.getElementById("printReportBtn").addEventListener("click", () => window.print());
  document.getElementById("copyReportBtn").addEventListener("click", () => {
    copyText(document.getElementById("reportBody").innerText, () => setMsg("Report copied."));
  });

  for (const id of ["setBaseline", "setWeeklyFood", "setFunMoney", "setNotices"]) {
    document.getElementById(id).addEventListener("input", (e) => e.target.classList.add("changed"));
    document.getElementById(id).addEventListener("change", (e) => e.target.classList.add("changed"));
  }
  document.getElementById("saveSettingsBtn").addEventListener("click", () => {
    state.settings.baselineNet = Number(document.getElementById("setBaseline").value) || 3500;
    state.settings.weeklyFoodTarget = Number(document.getElementById("setWeeklyFood").value) || 110;
    state.settings.funMoneyMonthly = Number(document.getElementById("setFunMoney").value) || 0;
    state.settings.showNotices = document.getElementById("setNotices").checked;
    saveAll();
    renderAll();
    setMsg("Settings saved.");
  });

  document.getElementById("addMonthlyBillBtn").addEventListener("click", () => {
    const name = document.getElementById("mBillName").value.trim();
    const amount = Number(document.getElementById("mBillAmount").value);
    const day = Math.min(28, Math.max(1, Number(document.getElementById("mBillDay").value) || 1));
    if (!name || !Number.isFinite(amount) || amount <= 0) return;
    state.monthlyBills.push({ id: String(Date.now()), name, amount, day });
    document.getElementById("mBillName").value = "";
    document.getElementById("mBillAmount").value = "";
    saveAll();
    renderAll();
  });

  document.getElementById("addYearlyBillBtn").addEventListener("click", () => {
    const name = document.getElementById("yBillName").value.trim();
    const amount = Number(document.getElementById("yBillAmount").value);
    const month = Math.min(12, Math.max(1, Number(document.getElementById("yBillMonth").value) || 4));
    const day = Math.min(28, Math.max(1, Number(document.getElementById("yBillDay").value) || 1));
    if (!name || !Number.isFinite(amount) || amount <= 0) return;
    state.yearlyBills.push({ id: String(Date.now()), name, amount, month, day });
    document.getElementById("yBillName").value = "";
    document.getElementById("yBillAmount").value = "";
    saveAll();
    renderAll();
  });

  document.getElementById("addGoalBtn").addEventListener("click", () => {
    const name = document.getElementById("gName").value.trim();
    const target = Number(document.getElementById("gTarget").value);
    const balance = Number(document.getElementById("gBalance").value) || 0;
    if (!name || !Number.isFinite(target) || target <= 0) return;
    state.savingsGoals.push({ id: String(Date.now()), name, target, balance });
    document.getElementById("gName").value = "";
    document.getElementById("gTarget").value = "";
    document.getElementById("gBalance").value = "";
    saveAll();
    renderAll();
  });

  document.getElementById("exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `budget-backup-${todayIso}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.getElementById("importFile").addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      state = Object.assign({
        settings: DEFAULT_SETTINGS,
        monthlyBills: DEFAULT_MONTHLY_BILLS,
        yearlyBills: DEFAULT_YEARLY_BILLS,
        savingsGoals: DEFAULT_SAVINGS_GOALS,
        payslips: {},
        spends: {},
        impulsePark: [],
        dismissed: {}
      }, parsed);
      saveAll();
      renderAll();
      setMsg("Backup restored.");
    } catch {
      setMsg("Could not read that backup file.");
    }
    e.target.value = "";
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    armDanger(() => {
      state = {
        settings: Object.assign({}, DEFAULT_SETTINGS),
        monthlyBills: DEFAULT_MONTHLY_BILLS.slice(),
        yearlyBills: DEFAULT_YEARLY_BILLS.slice(),
        savingsGoals: DEFAULT_SAVINGS_GOALS.slice(),
        payslips: {},
        spends: {},
        impulsePark: [],
        dismissed: {}
      };
      saveAll();
      renderAll();
      setMsg("Reset to defaults.");
    }, "Reset all bills, savings goals, payslips and spending back to defaults?");
  });

  document.getElementById("confirmDangerBtn").addEventListener("click", () => {
    if (pendingDangerAction) pendingDangerAction();
    pendingDangerAction = null;
    document.getElementById("confirmDlg").close();
  });

  setupSwipe();
}

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  renderAll();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=0.3").then(reg => {
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            document.getElementById("updateBanner").hidden = false;
          }
        });
      });
    }).catch(() => {});
  }
  document.getElementById("reloadAppBtn").addEventListener("click", () => location.reload());
});
