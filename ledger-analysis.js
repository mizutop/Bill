/* Read-only reporting. Ledger's integer-cent settlement rules live in ledger-web.js. */
const LedgerAnalysis = (() => {
  const ledger = typeof module === 'undefined' ? Ledger : require('./ledger-web.js');
  const fx = typeof module === 'undefined' ? LedgerFx : require('./ledger-fx.js');
  const almanac = typeof module === 'undefined' ? null : require('./ledger-calendar.js');
  function previousMonth(month) {
    const [year, number] = month.split('-').map(Number);
    return number === 1 ? (year - 1) + '-12' : year + '-' + String(number - 1).padStart(2, '0');
  }

  function daysInMonth(month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 0)).getUTCDate();
  }

  function dateIndex(date, month) {
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])-\d{2}$/.test(date) || date.slice(0, 7) !== month) return 0;
    const day = Number(date.slice(8));
    return day >= 1 && day <= daysInMonth(month) ? day : 0;
  }

  function expenseDate(expense) {
    return expense.date ?? (/^\d{4}-\d{2}-\d{2}(?:[ T]|$)/.test(expense.time) ? expense.time.slice(0, 10) : '');
  }

  function calendarDay(expense, month) {
    const date = expenseDate(expense);
    return dateIndex(date, month) ? date : '';
  }

  function calendar(rec, month) {
    const [year, number] = month.split('-').map(Number);
    const offset = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
    const days = Array.from({length: daysInMonth(month)}, (_, index) => ({
      date: month + '-' + String(index + 1).padStart(2, '0'), count: 0, spent: 0, due: 0,
    }));
    let undatedCount = 0;
    let spent = 0;
    for (const expense of rec.expenses) {
      spent += expense.amount;
      const date = calendarDay(expense, month);
      if (!date) {
        undatedCount++;
        continue;
      }
      const day = days[Number(date.slice(8)) - 1];
      day.count++;
      day.spent += expense.amount;
      day.due += ledger.advanceDue(expense.purchase);
    }
    return {offset, days, undatedCount, spent};
  }

  function cashIncomeByDay(book) {
    const currencies = new Map(book.accounts.map(account => [account.id, account.currency]));
    const totals = new Map();
    for (const entry of book.cashEntries) {
      if (entry.kind !== 'income') continue;
      const currency = currencies.get(entry.accountId);
      const quote = currency === 'CNY' ? null : fx.reference(currency,'CNY');
      if (currency !== 'CNY' && !quote) continue;
      const date = entry.time.slice(0,10);
      const day = totals.get(date) ?? {count:0, amount:0, estimated:false};
      day.count++;
      day.amount += quote ? fx.received(entry.amount, quote.rate, 2) : entry.amount;
      day.estimated ||= Boolean(quote);
      totals.set(date,day);
    }
    return totals;
  }

  function periodIncome(byDay, period) {
    const result = {count:0, amount:0, estimated:false};
    for (const [date, day] of byDay) {
      if (!date.startsWith(period + '-')) continue;
      result.count += day.count;
      result.amount += day.amount;
      result.estimated ||= day.estimated;
    }
    return result;
  }

  function daily(rec, month, cutoff) {
    const days = Array.from({length: cutoff + 1}, () => 0);
    let unplotted = 0;
    let undatedCount = 0;
    let datedCount = 0;
    for (const expense of rec.expenses) {
      const day = dateIndex(expenseDate(expense), month);
      if (day && day <= cutoff) {
        days[day] += expense.amount;
        datedCount++;
      } else if (expense.amount > 0) {
        unplotted += expense.amount;
        undatedCount++;
      }
    }
    const cumulative = [];
    let sum = 0;
    for (const value of days) {
      sum += value;
      cumulative.push(sum);
    }
    return {days, cumulative, unplotted, undatedCount, datedCount, total: sum};
  }

  function fortnight(book, month, requestedEnd, today) {
    const calendar = almanac ?? LedgerCalendar;
    const earliestEnd = '1000-01-14';
    const end = requestedEnd < earliestEnd ? earliestEnd : requestedEnd > today ? today : requestedEnd;
    const periodDays = 14;
    const dates = ['', ...Array.from({length:periodDays}, (_, index) => calendar.shiftDay(end, index - 13))];
    const priorEnd = calendar.shiftDay(end, -periodDays);
    const priorDates = priorEnd
      ? ['', ...Array.from({length:periodDays}, (_, index) => calendar.shiftDay(priorEnd, index - 13))]
      : [];
    const validPrior = priorDates.length && priorDates[1] &&
      priorDates.slice(1).some(date => Object.prototype.hasOwnProperty.call(book.months, date.slice(0,7)));
    function series(bucket) {
      const months = new Map();
      const days = [0];
      const cumulative = [0];
      let total = 0;
      for (const date of bucket.slice(1)) {
        const key = date.slice(0,7);
        if (!months.has(key)) months.set(key, calendarTotals(key));
        const amount = months.get(key).get(date) ?? 0;
        days.push(amount);
        total += amount;
        cumulative.push(total);
      }
      return {days, cumulative, total};
    }
    function calendarTotals(key) {
      const totals = new Map();
      for (const expense of book.months[key]?.expenses ?? []) {
        const day = calendarDay(expense, key);
        if (day) totals.set(day, (totals.get(day) ?? 0) + expense.amount);
      }
      return totals;
    }
    const trend = series(dates);
    const comparable = validPrior ? series(priorDates) : null;
    const relevant = new Set([...dates, ...(validPrior ? priorDates : [])].filter(Boolean).map(date => date.slice(0,7)));
    const comparisonSafe = Boolean(comparable && [...relevant].every(key =>
      (book.months[key]?.expenses ?? []).every(expense => !expense.amount || calendarDay(expense, key))));
    const target = book.months[month]?.target ?? 0;
    const targetPace = target && dates.slice(1).every(date => date.startsWith(month + '-'))
      ? dates.map((_, index) => Math.round(target * index / daysInMonth(month))) : null;
    return {dates, end, periodDays, cutoff:periodDays, trend, comparable, matchDays:periodDays, comparisonSafe,
      delta:comparable ? trend.total - comparable.total : 0, targetPace};
  }

  function outstanding(book) {
    return Object.entries(book.months).sort(([a], [b]) => a.localeCompare(b)).flatMap(([month, rec]) =>
      rec.expenses.flatMap((expense, index) => {
        const due = ledger.advanceDue(expense.purchase);
        return due > 0 ? [{month, index, expense, due}] : [];
      }));
  }

  function advanceComposition(advances) {
    const months = new Map();
    for (const {month, expense, due} of advances) {
      if (!months.has(month)) months.set(month, {month, recovered: 0, due: 0, count: 0});
      const group = months.get(month);
      group.recovered += ledger.advanceReceived(expense.purchase);
      group.due += due;
      group.count++;
    }
    return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
  }

  function expenseScope(book, month, {yearly = false, date = ''} = {}) {
    const year = month.slice(0, 4);
    const records = yearly
      ? Object.entries(book.months).filter(([key]) => key.startsWith(year + '-'))
      : [[month, book.months[month]]];
    const all = records.flatMap(([key, record]) => (record?.expenses ?? []).map((expense, index) =>
      ({expense, index, month: key})));
    const chosenDate = yearly ? '' : date;
    const items = chosenDate ? all.filter(({expense}) => {
      const day = calendarDay(expense, month);
      return chosenDate === 'undated' ? !day : day === chosenDate;
    }) : all;
    const key = yearly ? year : chosenDate === 'undated' ? month + '-未归日' : chosenDate || month;
    const monthLabel = year + ' 年 ' + Number(month.slice(5)) + ' 月';
    const label = yearly ? year + ' 年' : chosenDate === 'undated' ? monthLabel + ' · 未归日'
      : chosenDate ? monthLabel + ' ' + Number(chosenDate.slice(8)) + ' 日' : monthLabel;
    return {key, label, all, items};
  }

  function matchesTimeline(day, {start, today, history = false, from = '', to = ''}) {
    if (!day) return history && !from && !to;
    if (!history) return day >= start && day <= today;
    return day < start && (!from || day >= from) && (!to || day <= to);
  }

  function timelineExpenses(book, window) {
    const {start, today, history, from, to} = window;
    const firstMonth = (history ? from || '' : start).slice(0, 7);
    const lastMonth = (history ? to || start : today).slice(0, 7);
    const datedOnly = !history || from || to;
    const items = [];
    for (const [month, record] of Object.entries(book.months)) {
      // Undated legacy entries remain discoverable in the unfiltered archive.
      if (datedOnly && (month < firstMonth || month > lastMonth)) continue;
      record.expenses.forEach((expense, index) => {
        const day = calendarDay(expense, month);
        if (matchesTimeline(day, window)) items.push({expense, index, month, day});
      });
    }
    return items;
  }

  function expenseGroup(expense) {
    const category = expense.category || '其他';
    return {key:category, name:category};
  }

  function categoryTotals(expenses) {
    const byCategory = new Map();
    for (const expense of expenses) {
      const {key, name} = expenseGroup(expense);
      if (!byCategory.has(key)) byCategory.set(key, {name, count:0, amount:0});
      const group = byCategory.get(key);
      group.count++;
      group.amount += expense.amount;
    }
    return [...byCategory.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'zh-CN'));
  }

  function spendingCategories(expenses) {
    return categoryTotals(expenses).filter(({amount}) => amount > 0).map(({name, amount}) => [name, amount]);
  }

  function report(book, month, today) {
    const rec = book.months[month] ?? {expenses: [], target: 0};
    const periodDays = daysInMonth(month);
    const todayMonth = today.slice(0, 7);
    const cutoff = month === todayMonth ? dateIndex(today, month) : month < todayMonth ? periodDays : 0;
    const trend = daily(rec, month, cutoff);
    const priorMonth = previousMonth(month);
    const priorMonthRecord = book.months[priorMonth];
    const matchDays = Math.min(cutoff, daysInMonth(priorMonth));
    const candidate = priorMonthRecord && matchDays > 0 ? daily(priorMonthRecord, priorMonth, matchDays) : null;
    // Do not count correctly dated later records as missing from the previous comparable period.
    const priorFull = candidate ? daily(priorMonthRecord, priorMonth, daysInMonth(priorMonth)) : null;
    const priorUnavailable = Boolean(priorFull?.unplotted && !priorFull.total);
    const comparable = priorUnavailable ? null : candidate;
    const categories = spendingCategories(rec.expenses);
    const advances = outstanding(book);
    const totalOutstanding = advances.reduce((sum, {due}) => sum + due, 0);
    return {
      cutoff, periodDays, trend, categories, matchDays, comparable, totalOutstanding,
      priorUnavailable,
      comparisonSafe: Boolean(comparable && !trend.undatedCount && !priorFull.undatedCount),
      delta: comparable ? trend.cumulative[matchDays] - comparable.total : 0,
      targetPace: rec.target ? Array.from({length: periodDays + 1}, (_, i) => Math.round(rec.target * i / periodDays)) : null,
    };
  }

  return {report, fortnight, expenseScope, matchesTimeline, timelineExpenses, expenseGroup, categoryTotals, spendingCategories, outstanding, advanceComposition, daysInMonth, dateIndex, expenseDate, previousMonth, calendarDay, calendar, cashIncomeByDay, periodIncome};
})();

if (typeof module !== 'undefined') module.exports = LedgerAnalysis;
