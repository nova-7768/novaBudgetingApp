/* Monthly Budget App (V0.1 BETA) */
const DEFAULT_SETTINGS = {
  baselineNet: 3500,
  weeklyFoodTarget: 110,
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

let state = {
  settings: Object.assign({}, DEFAULT_SETTINGS, storeGet("settings", {})),
  monthlyBills: storeGet("monthlyBills", DEFAULT_MONTHLY_BILLS),
  yearlyBills: storeGet("yearlyBills", DEFAULT_YEARLY_BILLS),
  payslips: storeGet("payslips", {}),      // { "YYYY-MM": netAmount }
  spends: storeGet("spends", {}),        // { "YYYY-MM-DD": [ { id, label, amount, bucket } ] }
  dismissed: storeGet("dismissed", {})
};

const todayIso = ukTodayIso();
const [initY, initM] = todayIso.split("-").map(Number);
let viewYear = initY;
let viewMonth = initM - 1;
let activeTab = "main";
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
  storeSet("payslips", state.payslips);
  storeSet("spends", state.spends);
  storeSet("dismissed", state.dismissed);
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

function monthSpendTotal(year, monthIndex) {
  return monthSpendsList(year, monthIndex).reduce((s, x) => s + (Number(x.amount) || 0), 0);
}

function daySpendTotal(iso) {
  return (state.spends[iso] || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
}

function billsOnDay(year, monthIndex, day) {
  const mBills = state.monthlyBills.filter(b => Number(b.day) === day).map(b => ({ name: b.name, amount: b.amount, kind: "Monthly" }));
  const yBills = state.yearlyBills.filter(b => Number(b.month) === (monthIndex + 1) && Number(b.day) === day)
    .map(b => ({ name: b.name, amount: b.amount, kind: "Yearly sinking" }));
  return mBills.concat(yBills);
}

function monthSummaryData(year, monthIndex) {
  const key = monthKey(year, monthIndex);
  const hasNet = Object.prototype.hasOwnProperty.call(state.payslips, key);
  const netPay = hasNet ? Number(state.payslips[key]) : Number(state.settings.baselineNet) || 0;
  const fixedBills = monthlyBillsTotal();
  const sinking = sinkingPerMonth();
  const spent = monthSpendTotal(year, monthIndex);
  const remaining = netPay - fixedBills - sinking - spent;
  const surplusVsBaseline = hasNet ? netPay - (Number(state.settings.baselineNet) || 0) : 0;
  return { key, hasNet, netPay, fixedBills, sinking, spent, remaining, surplusVsBaseline };
}

function renderHeadline() {
  const s = monthSummaryData(viewYear, viewMonth);
  document.getElementById("headLabel").textContent =
    s.hasNet ? "Left this month (actual net payslip)" : "Left this month (4-week baseline estimate)";
  const el = document.getElementById("headline");
  el.textContent = fmtMoney(s.remaining);
  el.style.color = s.remaining < 0 ? "#fda4af" : "var(--accent-2)";
}

function renderNotices() {
  const box = document.getElementById("notices");
  box.innerHTML = "";
  if (!state.settings.showNotices) return;
  const s = monthSummaryData(viewYear, viewMonth);
  const notices = [];
  if (!s.hasNet) {
    notices.push({
      id: "no_pay_" + s.key,
      text: `No payslip net pay entered for ${MONTHS_SHORT[viewMonth]} ${viewYear} yet. Using ${fmtMoney(s.netPay)} baseline in Monthly summary.`
    });
  } else if (s.surplusVsBaseline >= 300) {
    notices.push({
      id: "surplus_" + s.key,
      text: `Extra ${fmtMoney(s.surplusVsBaseline)} above your ${fmtMoney(state.settings.baselineNet)} baseline — consider ring-fencing it for sinking funds or moving costs.`
    });
  }
  if (s.remaining < 0) {
    notices.push({
      id: "over_" + s.key,
      text: `Outgoings and spending are ${fmtMoney(Math.abs(s.remaining))} over this month's net figure.`
    });
  }
  for (const n of notices) {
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
      renderNotices();
    });
    div.append(span, btn);
    box.appendChild(div);
  }
}

function renderCalendar(animClass) {
  document.getElementById("monthName").textContent = `${MONTHS_LONG[viewMonth]} ${viewYear} ▾`;
  const paydayIso = paydayIsoForMonth(viewYear, viewMonth);
  const firstDow = (new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay() + 6) % 7; // Mon=0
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
      const hasYearly = bills.some(b => b.kind === "Yearly sinking");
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
  if (!isPay && !bills.length && spent === 0) lines.push("Nothing scheduled or logged");

  const pop = document.getElementById("dayPop");
  pop.innerHTML = lines.join("<br>");
  pop.hidden = false;
  const left = Math.min(window.innerWidth - 220, Math.max(8, (x || 120) - 70));
  const top = Math.max(8, (y || 140) - 96);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
}

function hideDayPop() {
  document.getElementById("dayPop").hidden = true;
}

function openDayDialog(iso, day) {
  selectedDayIso = iso;
  const bills = billsOnDay(viewYear, viewMonth, day);
  const items = state.spends[iso] || [];
  const isPay = iso === paydayIsoForMonth(viewYear, viewMonth);

  document.getElementById("dayTitle").textContent = `${iso}${isPay ? " · Payday" : ""}`;
  const info = document.getElementById("dayInfo");
  const parts = [];
  if (isPay) parts.push("Payday (last working day; 23 Dec in December).");
  if (bills.length) parts.push("Bills due: " + bills.map(b => `${b.name} ${fmtMoney(b.amount)}`).join(", "));
  info.textContent = parts.join(" ") || "No bills due on this day.";

  const list = document.getElementById("daySpends");
  list.innerHTML = "";
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span>${escapeHtml(item.label)} <small>(${escapeHtml(item.bucket)})</small> <strong>${fmtMoney(item.amount)}</strong></span>`;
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

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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
    const s = monthSummaryData(y, m);
    netSum += s.netPay;
    fixedSum += s.fixedBills;
    sinkSum += s.sinking;
    spendSum += s.spent;
    return { y, m, s };
  });

  const tbody = document.getElementById("ytd");
  tbody.innerHTML = "";
  const summaryRows = [
    { key: "net", label: "Net pay (actual / baseline)", total: netSum, lines: rows.map(r => `${MONTHS_SHORT[r.m]} ${r.y}: ${fmtMoney(r.s.netPay)}${r.s.hasNet ? "" : " (est)"}`) },
    { key: "fixed", label: "Monthly bills", total: fixedSum, lines: state.monthlyBills.map(b => `${b.name} (day ${b.day}): ${fmtMoney(b.amount)}/mo`) },
    { key: "sink", label: "Yearly sinking slice", total: sinkSum, lines: state.yearlyBills.map(b => `${b.name}: ${fmtMoney(b.amount)}/yr (${fmtMoney(b.amount / 12)}/mo)`) },
    { key: "spend", label: "Logged spending", total: spendSum, lines: rows.filter(r => r.s.spent > 0).map(r => `${MONTHS_SHORT[r.m]} ${r.y}: ${fmtMoney(r.s.spent)}`) }
  ];

  for (const r of summaryRows) {
    const tr = document.createElement("tr");
    tr.className = "expands";
    const expanded = expandedYtdRow === r.key;
    tr.setAttribute("aria-expanded", String(expanded));
    tr.innerHTML = `<td>${r.label}</td><td class="total">${fmtMoney(r.total)}</td>`;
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

function renderLog() {
  const list = document.getElementById("log");
  list.innerHTML = "";
  const items = monthSpendsList(viewYear, viewMonth);
  if (!items.length) {
    list.innerHTML = '<p class="soft">No spending logged for this month yet.</p>';
    return;
  }
  for (const item of items.slice(0, 20)) {
    const row = document.createElement("div");
    row.className = "listRow";
    row.innerHTML = `<span><strong>${item.date}</strong> · ${escapeHtml(item.label)} <small>(${escapeHtml(item.bucket)})</small></span><strong>${fmtMoney(item.amount)}</strong>`;
    list.appendChild(row);
  }
}

function renderSettings() {
  const bEl = document.getElementById("setBaseline");
  const wEl = document.getElementById("setWeeklyFood");
  const nEl = document.getElementById("setNotices");
  bEl.value = state.settings.baselineNet;
  wEl.value = state.settings.weeklyFoodTarget;
  nEl.checked = Boolean(state.settings.showNotices);
  for (const el of [bEl, wEl, nEl]) el.classList.remove("changed");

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
      renderSettings();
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
      renderSettings();
      renderAll();
    });
    row.appendChild(del);
    yBox.appendChild(row);
  });
}

function setMsg(text) {
  document.getElementById("msg").textContent = text;
}

function renderAll(animClass) {
  renderHeadline();
  renderNotices();
  renderCalendar(animClass);
  renderYtd();
  renderLog();
  renderSettings();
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

function openMonthSummary() {
  const s = monthSummaryData(viewYear, viewMonth);
  document.getElementById("monthDlgTitle").textContent = `${MONTHS_LONG[viewMonth]} ${viewYear} summary`;
  document.getElementById("payslipNetInput").value = s.hasNet ? s.netPay : "";
  document.getElementById("payslipNote").value = "";
  const weeklySpend = s.spent / 4;
  const rows = [
    ["Net pay used", `${fmtMoney(s.netPay)}${s.hasNet ? " (payslip)" : " (baseline)"}`],
    ["4-week baseline", fmtMoney(state.settings.baselineNet)],
    ["Monthly bills", fmtMoney(s.fixedBills)],
    ["Yearly sinking / mo", fmtMoney(s.sinking)],
    ["Logged spending", fmtMoney(s.spent)],
    ["Avg weekly spend (÷4)", fmtMoney(weeklySpend)],
    ["Weekly food target", fmtMoney(state.settings.weeklyFoodTarget)],
    ["Remaining", fmtMoney(s.remaining)]
  ];
  document.getElementById("summaryTable").innerHTML =
    rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  document.getElementById("monthDlg").showModal();
}

function openQueryReport() {
  const s = monthSummaryData(viewYear, viewMonth);
  const items = monthSpendsList(viewYear, viewMonth);
  const rowsHtml = items.length
    ? items.map(i => `<tr><td>${i.date}</td><td>${escapeHtml(i.label)}</td><td>${escapeHtml(i.bucket)}</td><td>${fmtMoney(i.amount)}</td></tr>`).join("")
    : '<tr><td colspan="4">No spending logged this month.</td></tr>';
  document.getElementById("reportBody").innerHTML = `
    <h2>Budget report — ${MONTHS_LONG[viewMonth]} ${viewYear}</h2>
    <p>Expected payday: <strong>${paydayIsoForMonth(viewYear, viewMonth)}</strong></p>
    <p>Net pay used: <strong>${fmtMoney(s.netPay)}</strong> · Monthly bills: <strong>${fmtMoney(s.fixedBills)}</strong> · Sinking/mo: <strong>${fmtMoney(s.sinking)}</strong> · Spent: <strong>${fmtMoney(s.spent)}</strong> · Remaining: <strong>${fmtMoney(s.remaining)}</strong></p>
    <h3>Logged spending</h3>
    <table><thead><tr><th>Date</th><th>Item</th><th>Bucket</th><th>Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table>
  `;
  document.body.classList.add("reporting");
  document.getElementById("reportView").hidden = false;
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

function bindEvents() {
  document.getElementById("tabMain").addEventListener("click", () => {
    activeTab = "main";
    document.getElementById("mainView").hidden = false;
    document.getElementById("settingsView").hidden = true;
    document.getElementById("tabMain").setAttribute("aria-current", "true");
    document.getElementById("tabSettings").removeAttribute("aria-current");
  });
  document.getElementById("tabSettings").addEventListener("click", () => {
    activeTab = "settings";
    document.getElementById("mainView").hidden = true;
    document.getElementById("settingsView").hidden = false;
    document.getElementById("tabSettings").setAttribute("aria-current", "true");
    document.getElementById("tabMain").removeAttribute("aria-current");
  });

  document.getElementById("primaryAddBtn").addEventListener("click", () => {
    const iso = (viewYear === initY && viewMonth === initM - 1) ? todayIso : toIsoDate(viewYear, viewMonth, 1);
    openDayDialog(iso, Number(iso.slice(-2)));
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

  document.getElementById("openSummaryBtn").addEventListener("click", openMonthSummary);
  document.getElementById("openReportBtn").addEventListener("click", openQueryReport);
  document.getElementById("closeReportBtn").addEventListener("click", () => {
    document.body.classList.remove("reporting");
    document.getElementById("reportView").hidden = true;
  });
  document.getElementById("printReportBtn").addEventListener("click", () => window.print());
  document.getElementById("copyReportBtn").addEventListener("click", () => {
    copyText(document.getElementById("reportBody").innerText, () => setMsg("Report copied."));
  });

  document.getElementById("savePayslipBtn").addEventListener("click", () => {
    const raw = document.getElementById("payslipNetInput").value.trim();
    const key = monthKey(viewYear, viewMonth);
    if (raw === "") {
      delete state.payslips[key];
    } else {
      const val = Number(raw);
      if (!Number.isFinite(val) || val < 0) { setMsg("Enter a valid net pay amount."); return; }
      state.payslips[key] = val;
    }
    saveAll();
    document.getElementById("monthDlg").close();
    renderAll();
    setMsg("Saved payslip net pay.");
  });
  document.getElementById("copySummaryBtn").addEventListener("click", () => {
    copyText(document.getElementById("summaryTable").innerText, () => setMsg("Summary copied."));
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

  for (const id of ["setBaseline", "setWeeklyFood", "setNotices"]) {
    document.getElementById(id).addEventListener("input", (e) => e.target.classList.add("changed"));
    document.getElementById(id).addEventListener("change", (e) => e.target.classList.add("changed"));
  }
  document.getElementById("saveSettingsBtn").addEventListener("click", () => {
    state.settings.baselineNet = Number(document.getElementById("setBaseline").value) || 3500;
    state.settings.weeklyFoodTarget = Number(document.getElementById("setWeeklyFood").value) || 110;
    state.settings.showNotices = document.getElementById("setNotices").checked;
    saveAll();
    renderSettings();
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
    renderSettings();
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
    renderSettings();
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
        payslips: {},
        spends: {},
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
        payslips: {},
        spends: {},
        dismissed: {}
      };
      saveAll();
      renderAll();
      setMsg("Reset to defaults.");
    }, "Reset all bills, payslips and logged spending back to defaults?");
  });

  document.getElementById("confirmDangerBtn").addEventListener("click", () => {
    if (pendingDangerAction) pendingDangerAction();
    pendingDangerAction = null;
    document.getElementById("confirmDlg").close();
  });

  setupSwipe();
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

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  renderAll();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=0.1").then(reg => {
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
