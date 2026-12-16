// Annual budget schedules and accounts payable registers answer different
// questions. Never join them by dollars or add their totals together.
import assert from "node:assert/strict";

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const cents = (s: string) => {
  assert(/^-?(?:\d{1,3}(?:,\d{3})*)?\.\d{2}$/.test(s), "Malformed currency");
  const n = Number(s.replace(/[,.]/g, ""));
  assert(Number.isSafeInteger(n));
  return n;
};
const whole = (s: string) => {
  if (s === "-") return 0;
  assert(/^(?:\d{1,3}(?:,\d{3})*|\(\d{1,3}(?:,\d{3})*\))$/.test(s), "Malformed annual amount");
  const n = Number(s.replace(/[,()]/g, "")) * (s.startsWith("(") ? -1 : 1);
  assert(Number.isSafeInteger(n));
  return n;
};
export function sum<T>(entries: T[], field: (x: T) => number) {
  const n = entries.reduce((acc, x) => acc + field(x), 0);
  assert(Number.isSafeInteger(n));
  return n;
}
function dayOf(raw: string) {
  assert(/^\d\d\/\d\d\/\d{4}$/.test(raw));
  const [month, day, year] = raw.split("/");
  const iso = [year, month, day].join("-");
  assert.equal(new Date(iso).toISOString().slice(0, 10), iso);
  return iso;
}
const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export function billPeriod(text: string) {
  const period = text.match(/period of ([A-Z][a-z]+ \d{1,2}, \d{4}),? through ([A-Z][a-z]+ \d{1,2}, \d{4})\./);
  assert(period);
  const [start, end] = period.slice(1).map(label => {
    const iso = new Date(label + " UTC").toISOString().slice(0, 10);
    assert.equal(dateLabel(iso), label);
    return iso;
  });
  assert(start <= end);
  return { start, end };
}
const registerTitle = "City of Carson City AP CHECK RECONCILIATION REGISTER";
export type Check = { id: string; issued: string; type: string; vendor: string; name: string; amountCents: number;
  cleared: string | null; page: number; reportDay: string };

export function readCheck(line: string, page: number, reportDay: string): Check {
  const hit = line.match(/^(\d+) (\d\d\/\d\d\/\d{4}) (WIRE|PRINTED|MANUAL|VOID) (\d{6}) (.+?) (-?[\d,]*\.\d\d)(?: \d+ (\d\d\/\d\d\/\d{4}))?$/);
  assert(hit, "Unrecognized check layout on page " + page);
  const [, id, issued, type, vendor, name, amount, clearDate] = hit;
  assert(!/[\d,]+\.\d\d\b|\d\d\/\d\d\/\d{4}/.test(name) && !(clearDate && type === "VOID"), "Ambiguous check on page " + page);
  return { id, issued: dayOf(issued), type, vendor, name, amountCents: cents(amount),
    cleared: clearDate ? dayOf(clearDate) : null, page, reportDay };
}

export function reconcileChecks(checks: Check[], period: {start: string; end: string}, generated: string) {
  assert(new Set(checks.map(r => r.id)).size === checks.length, "Repeated check number");
  assert(checks.every(r => r.issued >= period.start && r.issued <= period.end && (!r.cleared || r.cleared <= generated)),
    "Check outside register scope");
  const voids = checks.filter(r => r.type === "VOID");
  const live = checks.filter(r => r.type !== "VOID");
  const chronological = checks.filter(r => r.cleared && r.cleared < r.issued);
  const future = checks.filter(r => r.issued > generated);
  const value = (r: Check) => r.amountCents;
  const clearedCents = sum(live.filter(r => r.cleared), value);
  const outstandingCents = sum(live.filter(r => !r.cleared), value);
  const voidCents = sum(voids, value);
  // Printed registers count VOID rows in UNCLEARED. Retain the source
  // arithmetic separately from outstanding non-void instruments.
  return { count: checks.length, clearedCents, outstandingCents, voidCents, voidCount: voids.length,
    issuedCents: clearedCents + outstandingCents, totalCents: clearedCents + outstandingCents + voidCents,
    earlyClearCount: chronological.length, earlyClearPages: [...new Set(chronological.map(r => r.page))],
    postdatedCount: future.length, postdatedPages: [...new Set(future.map(r => r.page))],
    voidPages: [...new Set(voids.map(r => r.page))] };
}

export function readBills(pages: string[], row: { day: string; number: string; text: string }) {
  const region = pages.map(tidy);
  const prefix = "Agenda Item No: " + row.number + " STAFF REPORT Report To: Board of Supervisors Meeting Date: " + dateLabel(row.day);
  const staff = region.findIndex(x => x.startsWith(prefix));
  const first = staff + 2;
  const last = region.findIndex((x, i) => i > first && x.startsWith(registerTitle) && x.includes("FINAL TOTAL"));
  const stop = region.findIndex((x, i) => i > last && x.startsWith("Agenda Item No:"));
  assert(staff > 0 && region.filter(x => x.startsWith(prefix)).length === 1 && last > first && stop > last);
  const period = billPeriod(row.text);
  assert.deepEqual(period, billPeriod(region[staff]));
  const statement = region[staff].match(/Accounts Payable & Wire Transfers \$([\d,.]+) Payroll Checks and Direct Deposits \$([\d,.]+)/);
  assert(statement && period.end < row.day);
  const end = region[last].match(/UNCLEARED CLEARED (\d+) CHECKS FINAL TOTAL ([\d,.]+) ([\d,.]+) \*\* END OF REPORT .*?Report generated: (\S+)/);
  assert(end);
  const generated = dayOf(end[4]);
  assert(generated <= row.day && region[last - 1].includes(end[1] + " CHECKS CASH ACCOUNT TOTAL " + end[2] + " " + end[3]));
  const checks: Check[] = [];
  for (let i = first; i <= last; i++) {
    const s = region[i];
    assert(s.startsWith(registerTitle) && s.includes("Report generated: " + end[4]) &&
      new RegExp("\\bPage " + (i - first + 1) + "\\b").test(s), "Unverified AP page " + (i + 1));
    if (i === last) break;
    assert(s.includes("FOR CASH ACCOUNT: 999 101000 FOR:") &&
      s.includes("CHECK # CHECK DATE TYPE VENDOR NAME UNCLEARED CLEARED BATCH CLEAR DATE"));
    const lines = pages[i].split("\n").map(tidy);
    const from = lines.findIndex(x => x.startsWith("CHECK # CHECK DATE"));
    const to = lines.findIndex(x => x.startsWith("Report generated:"));
    assert(from > 0 && to > from);
    for (const line of lines.slice(from + 1, to).filter(Boolean)) {
      if (i === last - 1 && line.includes(" CHECKS CASH ACCOUNT TOTAL ")) continue;
      checks.push(readCheck(line, i + 1, row.day));
    }
  }
  const summary = reconcileChecks(checks, period, generated);
  assert.equal(summary.count, Number(end[1]));
  assert.equal(summary.clearedCents, cents(end[3]));
  assert.equal(summary.outstandingCents + summary.voidCents, cents(end[2]));
  const statedCents = cents(statement[1]);
  // Keep only warrant totals. Employee names, pay and deduction rows have
  // no place in a policy review or in the generated dashboard.
  const payroll: { date: string; warrant: string; kind: string; amountCents: number; page: number }[] = [];
  for (let i = last + 1; i < stop; i++) {
    const s = region[i];
    const header = s.match(/^City of Carson City (CURRENT CHECK REGISTER -|DEDUCTIONS REPORT BY TYPE:) BIWEEKLY WARRANT: (\d+) .*?CHECK DATE: (\S+)/);
    assert(header, "Unexpected payroll section on page " + (i + 1));
    const deposit = header[1].startsWith("DEDUCTIONS");
    if (deposit) assert(/DEDUCTION: (?:99\d\d DIRDEP|9999 DIRECT DEP)/.test(s));
    const total = s.match(deposit ? /\bGRAND TOTAL ([\d,.]+) 0\.00\b/ : /\*\* TOTAL CHECK\(S\) ([\d,.]+)/);
    if (total) payroll.push({ date: dayOf(header[3]), warrant: header[2], kind: deposit ? "deposits" : "checks",
      amountCents: cents(total[1]), page: i + 1 });
  }
  assert(payroll.length > 0);
  for (const group of Map.groupBy(payroll, w => w.warrant).values()) {
    assert(group.length === 2 && group[0].kind !== group[1].kind && group[0].date === group[1].date, "Check payroll totals");
  }
  const payrollRaw = statement[2];
  const payrollStatedCents = /^\d{1,3}(?:,\d{3})*\.\d\d$/.test(payrollRaw) ? cents(payrollRaw) : null;
  return { checks, report: { ...period, ...summary, day: row.day, staff: staff + 1, first: first + 1, last: last + 1, generated,
    statedCents, payrollRaw, payrollStatedCents, payrollCents: sum(payroll, w => w.amountCents), payroll,
    outside: [...new Set(payroll.map(w => w.date).filter(d => d < period.start || d > period.end))] } };
}

type Amounts = { budget: number; actual: number; variance: number };
const numbers = (s: string) => s.split(" ").map(whole);
function figures(budget: number, actual: number, variance: number) {
  assert.equal(budget - actual, variance, "Annual variance does not reconcile");
  return { budget, actual, variance };
}
function breakdown(text: string, control: Amounts) {
  const rows = text.split("Expenditures:\n")[1].split("Total Expenditures ")[0].split("\n").filter(x => x && !x.endsWith(":"));
  const lines = rows.map(line => {
    const match = line.match(/^([a-z ]+) ([\d,() -]+)$/i);
    assert(match);
    const amounts = numbers(match[2]);
    assert.equal(amounts.length, 5);
    const [original, final, change, actual, variance] = amounts;
    assert.equal(final - original, change);
    return { label: match[1], original, ...figures(final, actual, variance) };
  });
  const total = text.match(/\nTotal Expenditures ([\d,() -]+)\n/);
  assert(total);
  const original = sum(lines, l => l.original);
  assert.deepEqual(numbers(total[1]), [original, control.budget, control.budget - original, control.actual, control.variance]);
  assert.equal(sum(lines, l => l.budget), control.budget);
  assert.equal(sum(lines, l => l.actual), control.actual);
  return { original, lines };
}

// FY26. Single-fund schedules only. Exclude comparative FY25, transfers,
// subtotal/combining statements and the separate proprietary fund basis.
const amendments = new Map<number, [number, string]>([
  [363, [1577, "GENERAL FUND"]], [414, [1578, "CAPITAL PROJECTS"]], [395, [1579, "REGIONAL TRANSPORTATION"]],
  [404, [1580, "QUALITY OF LIFE"]], [396, [1581, "STREETS MAINTENANCE"]], [367, [1582, "GRANT FUND"]], [400, [1583, "COMMISSARY FUND"]],
]);
export function yearEnd(annual: string[], june: string[]) {
  const schedules = [363,367,385,386,387,388,389,390,391,392,393,395,396,398,399,400,401,402,403,404,410,412,414,420,421,422,423];
  const funds = schedules.map(page => {
    const text = annual[page - 1].trim();
    const name = text.split("\n")[1];
    assert(text.startsWith("CARSON CITY\n") && text.includes("BUDGET AND ACTUAL") &&
      text.includes("FOR THE YEAR ENDED JUNE 30, 2026") && text.includes("BUDGET ACTUAL VARIANCE 2025"), "Check schedule p." + page);
    const totals = page === 402 && name === "CAMPO FUND"
      ? text.match(/Expenditures:\nPublic works:\nServices and supplies ([\d,() -]+)\nExcess/i)
      : text.match(/\nTotal Expenditures ([\d,() -]+)\n/i);
    assert(totals, "Check totals p." + page);
    const columns = numbers(totals[1]);
    assert.equal(columns.length, 4);
    const control = figures(columns[0], columns[1], columns[2]);
    const detail = page === 363 ? 346 : page === 367 ? 347 : null;
    const functions = detail ? breakdown(annual[detail - 1], control) : undefined;
    const ref = amendments.get(page);
    let amendment;
    if (ref) {
      const schedule = june[ref[0] - 1];
      assert(tidy(schedule).slice(0, 130).includes(ref[1]) && schedule.includes("FY 25-26"));
      const values = schedule.match(/\nTotal Expenditures ([\d,() -]+)\n/);
      assert(values);
      const cols = numbers(values[1]);
      assert.equal(cols.length, 5);
      assert.equal(sum(cols.slice(0, 4), n => n), cols[4]);
      amendment = { page: ref[0], budget: cols[4], difference: control.budget - cols[4] };
    }
    return { name, page, ...control, detail, ...functions, amendment };
  });
  assert.equal(new Set(funds.map(f => f.name)).size, funds.length);
  const statement = annual[283];
  assert(statement.includes("GOVERNMENTAL FUNDS\nFOR THE YEAR ENDED JUNE 30, 2026"));
  const total = statement.match(/\nTotal Expenditures ([\d, -]+)\n/);
  assert(total);
  const actual = sum(funds, x => x.actual);
  const budget = sum(funds, x => x.budget);
  const major = [363, 367, 414].map(page => funds.find(f => f.page === page)!.actual);
  assert.deepEqual(numbers(total[1]), [...major, actual - sum(major, n => n), actual]);
  // Enterprise/internal service operating expenses include noncash costs.
  // Cash paid for capital assets has its own schedule and never gets added.
  const services = [427,431,441,445,449,453,464,466,469,473].map(page => {
    const text = annual[page - 1].trim(), flow = annual[page].trim();
    const name = text.split("\n")[1];
    for (const source of [text, flow]) {
      assert(source.split("\n")[1] === name && source.includes("BUDGET ACTUAL VARIANCE 2025") &&
        source.includes("FOR THE YEAR ENDED JUNE 30, 2026"));
    }
    const operating = text.match(/\nTotal Operating Expenses ([\d,() -]+)\n/);
    assert(operating && flow.includes("CASH FLOWS - BUDGET AND ACTUAL"));
    const amounts = numbers(operating[1]);
    assert.equal(amounts.length, 4);
    const purchases = flow.match(/\nAcquisition of capital assets ([\d,() -]+)\n/);
    let capital;
    if (purchases) {
      const values = numbers(purchases[1]);
      assert(values.length === 4 && values[0] <= 0 && values[1] <= 0);
      capital = figures(Math.abs(values[0]), Math.abs(values[1]), values[2]);
    } else assert(page === 464 || page === 466);
    const ref = new Map<number, [number,string]>([
      [464,[1586,"GROUP MEDICAL"]],[466,[1588,"WORKERS COMPENSATION"]],
      [469,[1590,"INSURANCE"]],[473,[1584,"FLEET MANAGEMENT"]],
    ]).get(page);
    let amendment;
    if (ref) {
      const previous = june[ref[0] - 1];
      assert(tidy(previous).slice(0, 160).includes(ref[1]));
      const row = previous.match(/\nTotal Operating Expense ([\d,() -]+)\n/);
      assert(row);
      const cols = numbers(row[1]);
      assert.equal(cols.length, 4);
      assert.equal(sum(cols.slice(0, 3), n => n), cols[3]);
      amendment = { page: ref[0], budget: cols[3], difference: amounts[0] - cols[3] };
    }
    return { name, page, ...figures(amounts[0], amounts[1], amounts[2]), capital, amendment,
      basis: page < 464 ? "Enterprise" : "Internal service" };
  });
  return { funds, services, actual, budget, variance: budget - actual };
}
