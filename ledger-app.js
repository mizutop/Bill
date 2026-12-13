const {t, date: formatDate, clockDateTime, number: formatNumber, currency: formatCurrency, locale, language,
  languageFamily, displayName, regionTerms, symbol, normalizeDecimal, amountInput} = LedgerI18n;
const presetBook = Ledger.fresh('normal', '2000-01');
const presetCategories = new Map(presetBook.categories.map(({name, subs}) => [name, new Set(subs)]));
const presetIncomeCategories = new Map(Ledger.incomeCategories.map(({name, subs}) => [name, new Set(subs)]));
const presetTags = new Map(presetBook.tags.map(({id, name}) => [id, name]));
const categoryName = name => presetCategories.has(name) || presetIncomeCategories.has(name) ? t(name) : name;
const subcategoryName = (category, name) => name === '未细分' || presetCategories.get(category)?.has(name) || presetIncomeCategories.get(category)?.has(name) ? t(name) : name;
const classificationPath = (category, sub) => [categoryName(category), subcategoryName(category, sub)].filter(Boolean).join(' / ');
const incomePath = entry => classificationPath(entry.category,entry.sub || '未细分');
const tagName = tag => presetTags.get(tag.id) === tag.name ? t(tag.name) : tag.name;
const matchesText = (query, ...labels) => labels.some(label => label?.toLocaleLowerCase(locale()).includes(query));
const localMonth = month => formatDate(month, {year:'numeric', month:'long'});
const shortMonth = month => formatDate(month, {month:'short'});
const localYear = year => formatDate(String(year), {year:'numeric'});
const localDate = day => formatDate(day, {year:'numeric', month:'short', day:'numeric'});
const localTime = time => formatDate(time, {hour:'numeric', minute:'2-digit'});
const displayTime = stamp => {
  if (!stamp || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(stamp)) return localDate(stamp);
  return localDate(stamp.slice(0, 10)) + ' ' + localTime(stamp);
};
const localPercent = percent => formatNumber(percent / 100, {style:'percent', maximumFractionDigits:1});
const countEntries = count => t('{0} 笔', count);
const errorText = error => error.ledgerCurrency ? t('请输入整数金额（{0}）。', error.ledgerCurrency) : t(error.message);
const parseAmount = (value, allowZero) => Ledger.parseAmount(normalizeDecimal(value), allowZero);
const shortCalendarNames = {
  冬至:'Solstice', 夏至:'Solstice', 惊蛰:'Insects stir', 清明:'Qingming',
  元旦节:'New Year', 春节:'Lunar New Year', 端午节:'Dragon Boat', 中秋节:'Mid-Autumn',
  圣诞节:'Xmas', 平安夜:'Xmas Eve', 万圣节:'Halloween', 万圣节前夜:'Halloween Eve',
  除夕:'Lunar NY Eve', 元宵节:'Lantern Fest.',
};

function localizedAlmanac(date) {
  const almanac = LedgerCalendar.almanac(date);
  if (!almanac || language() === 'zh-CN') return almanac;
  const {lunarMonth, lunarDay, term, festivals} = almanac;
  const month = Math.abs(lunarMonth);
  const names = festivals.map(name => t(name));
  const event = term || festivals[0];
  const caption = event ? (languageFamily() === 'en' ? shortCalendarNames[event] ?? t(event) : t(event))
    : lunarDay === 1 ? t(lunarMonth < 0 ? '农历闰{0}月' : '农历第{0}月', month) : t('农历第{0}日', lunarDay);
  return {...almanac,
    lunar:t(lunarMonth < 0 ? '农历闰{0}月{1}日' : '农历{0}月{1}日', month, lunarDay),
    term: t(term), festivals: names, caption,
  };
}

const $ = id => document.getElementById(id);
const paymentLabels = {self: '自费', aa: 'AA', 'proxy-pay': '替人垫付', 'proxy-buy': '请人代购'};
const goalLabels = {unset: '未设置', easy: '从容', watch: '留意', near: '接近目标', full: '目标已用完', over: '超出目标'};
const bookKey = 'heng-ledger-v1-normal';
const money = cents => formatCurrency(cents, 'CNY');
const ratio = (part, whole) => whole > 0 ? Math.max(0, Math.min(1, part / whole)) : Number(part > 0);
const clone = Ledger.cloneBook;
function recordId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
const dialog = $('dialog');
const dialogBody = $('dialog-body');
const entrySheet = $('entry-sheet');
const budgetPane = document.querySelector('.goal-panel');
const expenseForm = $('expense-form');
const androidFiles = globalThis.BillFiles;
let activeView = 'ledger';
let trendView = 'cumulative';
let trendCompare = false;
let trendEnd = '';
let trendWindowKey = '';
let trendMonth = '';
let trendDay = 0;
let trendReport;
let reportCategory = '';
let toastTimer;
let observedDay = '';
const themeKey = 'heng-ledger-theme';
const customThemeKey = 'heng-ledger-custom-theme';
let customTheme;
let book;
let selectedMonth;
let calendarSelection = '';
let calendarEntryDate = '';
let jumpYear = 0;
let calendarPeriod = 'month';
let expenseSort = 'time';
let expenseSortAscending = false;
let sortChosen = false;
let ledgerDisplay = 'calendar';
let rawBook;
let memoryOnly = false;
let badBook = false;
let editing = null;
let editSignature = '';
let pickedTags = new Set();
let memory = null;
const drafts = new Map();
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const runningMotion = new WeakMap();
const viewOrder = ['ledger', 'summary', 'accounts', 'settings'];
const viewRegions = {ledger: ['ledger-period', 'ledger-spread'], summary: ['summary-view', 'ledger-spread'], accounts: ['accounts-view'], settings: ['settings-view']};
const accountIcons = {cash:'cash', bank:'bank', wallet:'wallet', credit:'card', other:'wallet'};
const currencyNames = {CNY:'人民币', USD:'美元', EUR:'欧元', JPY:'日元', HKD:'港币'};
const recentDays = 14;
const recentBillLimit = 6;
const expensePager = {id:'expense-pages', size:20, page:0, items:[]};
const activityPager = {id:'activity-pages', size:4, page:0, items:[]};
const incomePager = {id:'income-pages', size:10, page:0, items:[]};
let expenseHistory = null;
let activityHistory = null;
let expenseOrder;
let expensePageKey;
let expenseScopeCache;
let incomeQuery;
let accountActivityData;
let calendarIncomeCache;
let wheelScope;
let entryKind = 'expense';
let incomeCategory = '';
let incomeSubcategory = '';
let overviewScope = 'book';
const entryFields = ['amount', 'note', 'category', 'subcategory', 'expense-date', 'reference',
  'discount', 'discount-value', 'method', 'people', 'share'];

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function pageItems(pager, items = pager.items) {
  pager.items = items;
  const last = Math.max(0, Math.ceil(items.length / pager.size) - 1);
  pager.page = Math.max(0, Math.min(pager.page, last));
  const start = pager.page * pager.size;
  const end = Math.min(start + pager.size, items.length);
  const controls = $(pager.id);
  controls.hidden = last === 0;
  controls.querySelector('[role="status"]').textContent = last ? t('{0}–{1} / {2} 条', start + 1, end, items.length) : '';
  controls.querySelector('[data-page-label]').textContent = t('跳转页码（共 {0} 页）', last + 1);
  controls.querySelector('[data-page-number]').value = String(pager.page + 1);
  controls.querySelector('[data-page-count]').textContent = '/ ' + formatNumber(last + 1);
  controls.querySelector('[data-page-step="-1"]').disabled = pager.page === 0;
  controls.querySelector('[data-page-step="1"]').disabled = pager.page === last;
  return items.slice(start, end);
}

function bindPager(pager, renderPage) {
  const controls = $(pager.id);
  controls.append($('list-page-controls').content.cloneNode(true));
  const input = controls.querySelector('[data-page-number]');
  function jump() {
    const value = input.value.trim();
    if (/^\d+$/.test(value)) pager.page = Number(value) - 1;
    renderPage();
  }
  input.addEventListener('change', jump);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      jump();
      input.select();
    }
  });
  for (const control of controls.querySelectorAll('[data-page-step]')) {
    control.addEventListener('click', () => {
      const step = Number(control.dataset.pageStep);
      pager.page += step;
      renderPage();
      if (control.disabled && !controls.hidden) controls.querySelector(`[data-page-step="${-step}"]`).focus({preventScroll:true});
    });
  }
}

function timelineWindow(history = null) {
  return {start:LedgerCalendar.shiftDay(observedDay, 1 - recentDays), today:observedDay, history:Boolean(history), ...history};
}

function renderHistory(prefix, history, inSummary = false) {
  const panel = $(prefix + '-history');
  const toggle = $(prefix + '-more');
  panel.hidden = !history || inSummary;
  toggle.textContent = history && !inSummary ? t('返回近期') : prefix === 'expense' ? t('历史账单') : t('查看更多');
  toggle.setAttribute('aria-expanded', String(!panel.hidden));
  if (panel.hidden) return;
  const latest = LedgerCalendar.shiftDay(observedDay, -recentDays);
  for (const input of panel.querySelectorAll('input')) input.max = latest;
}

function bindHistory(prefix, onQuery) {
  const panel = $(prefix + '-history');
  panel.append($('history-filters').content.cloneNode(true));
  const form = panel.querySelector('form');
  const from = form.elements.namedItem('from');
  const to = form.elements.namedItem('to');
  form.addEventListener('input', () => to.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (from.value && to.value && from.value > to.value) {
      to.setCustomValidity(t('结束日期须晚于或等于起始日期。'));
      to.reportValidity();
      return;
    }
    onQuery({from:from.value, to:to.value});
  });
  form.addEventListener('reset', () => {
    to.setCustomValidity('');
    if (!panel.hidden) onQuery({from:'', to:''});
  });
}

function focusHistory(prefix) {
  const panel = $(prefix + '-history');
  const inputs = panel.querySelectorAll('input');
  for (const input of inputs) {
    input.value = '';
    input.setCustomValidity('');
  }
  inputs[0].focus({preventScroll:true});
  panel.scrollIntoView({block:'nearest'});
}

function button(text, func, className = 'text-button') {
  const el = node('button', text, className);
  el.type = 'button';
  el.addEventListener('click', func);
  return el;
}

function iconGraphic(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  icon.append(use);
  return icon;
}

function categoryIcon(name) {
  return Object.entries({bolt:/水电|通信/,suitcase:/旅行|旅游/,sport:/运动|健身/,paw:/宠物/,gift:/人情|礼物/,
    repeat:/订阅|会员/,shield:/保险/,food:/餐|饭|食|饮/,train:/交通|出行|通勤/,bag:/购物|衣|日用/,
    home:/住房|家居|家庭/,game:/娱乐|游戏/,health:/医疗|健康/,book:/学习|教育/,wallet:/收入|工资|奖金|退款|兼职|礼金/})
    .find(([, pattern]) => pattern.test(name))?.[0] ?? 'tags';
}

function animateChange(element, frames, duration, name) {
  runningMotion.get(element)?.cancel();
  if (motionPreference.matches || !element.getClientRects().length || typeof element.animate !== 'function') return undefined;
  const animation = element.animate(frames, {duration, easing: 'cubic-bezier(.22,1,.36,1)'});
  animation.id = name;
  runningMotion.set(element, animation);
  const release = () => { if (runningMotion.get(element) === animation) runningMotion.delete(element); };
  if (animation.finished) animation.finished.then(release, release);
  else animation.onfinish = release;
  return animation;
}

function announceViewChange(previous) {
  if (previous === activeView) return;
  const travel = viewOrder.indexOf(previous) < viewOrder.indexOf(activeView) ? 5 : -5;
  for (const id of viewRegions[activeView]) {
    animateChange($(id), [{opacity:.72, transform:'translateX(' + travel + 'px)'}, {opacity:1, transform:'none'}], 165, 'ledger-view');
  }
}

function feedback(message = '', error = false) {
  $('feedback').textContent = message;
  $('feedback').dataset.error = String(error);
}

function notify(message) {
  const toast = $('toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = !message;
  if (!message) return;
  animateChange(toast, [{opacity:.3,transform:'translateY(8px)'},{opacity:1,transform:'none'}], 210, 'ledger-toast');
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

function custody() {
  const status = $('storage-status');
  status.textContent = badBook ? t('本机账本数据异常') : memoryOnly ? t('仅本次会话') : t('本机账本');
  status.dataset.error = String(memoryOnly || badBook);
  $('footer-note').dataset.error = status.dataset.error;
  $('footer-note').textContent = badBook ? t('本地数据读取失败。可导入有效备份以恢复。')
    : memoryOnly ? t('浏览器限制持久保存。关闭本页前请导出 JSON。')
    : t('本机保存');
  $('page-footer').hidden = !memoryOnly && !badBook;
}

// A file-origin reload can transiently expose an empty storage area. Remember
// only that a snapshot existed, never the user's data, in the tab marker.
const snapshotMarker = bookKey + '-present';
function markSnapshot() {
  try { sessionStorage.setItem(snapshotMarker, 'yes'); } catch { /* Optional tab marker. */ }
}

function missingSnapshot() {
  try {
    const marker = sessionStorage.getItem(snapshotMarker);
    if (!marker) return false;
    if (marker === 'yes') {
      sessionStorage.setItem(snapshotMarker, 'retry');
      document.documentElement.setAttribute('data-storage-retry', '');
      setTimeout(() => location.reload(), 400);
    }
    return true;
  } catch { return false; }
}

function load() {
  memoryOnly = false;
  badBook = false;
  try {
    rawBook = localStorage.getItem(bookKey);
  } catch {
    rawBook = null;
    memoryOnly = true;
  }
  if (rawBook !== null) markSnapshot();
  if (memory === null && rawBook === null && missingSnapshot()) {
    // Refuse normal writes even if the single retry could not recover the data.
    badBook = true;
    book = Ledger.fresh('normal');
    selectedMonth = book.current_month;
    custody();
    return;
  }
  try {
    book = memory !== null ? memory
      : rawBook ? Ledger.read(Ledger.decodeLocal(rawBook), 'normal', true) : Ledger.fresh('normal');
    if (memory !== null) memoryOnly = true;
  } catch {
    book = Ledger.fresh('normal');
    badBook = true;
  }
  selectedMonth = book.current_month;
  custody();
}

function persist(next, replaceBad = false) {
  if (badBook && !replaceBad) throw new Error(t('本地账本数据异常，请先导入有效备份或清空账本。'));
  let saved = false;
  if (!memoryOnly) {
    let latest = rawBook;
    try {
      latest = localStorage.getItem(bookKey);
    } catch {
      throw new Error(t('账本未保存。请检查可用空间并导出备份后重试。'));
    }
    if (latest !== rawBook) throw new Error(t('另一页面刚更新了账本，请刷新后重试。'));
    if (!memoryOnly) {
      const encoded = Ledger.encodeLocal(next);
      try {
        localStorage.setItem(bookKey, encoded);
        rawBook = encoded;
        markSnapshot();
        saved = true;
      } catch {
        // Do not acknowledge a failed write or replace the last durable snapshot.
        throw new Error(t('账本未保存。请检查可用空间并导出备份后重试。'));
      }
    }
  }
  memory = saved ? null : next;
  badBook = false;
  book = next;
  custody();
}

function isCurrent() {
  return selectedMonth === book.current_month;
}

function snapshotEntry() {
  return {values: Object.fromEntries(entryFields.map(id => [id, $(id).value])), kind:entryKind, incomeCategory, incomeSubcategory, account:$('entry-account').value,
    reimbursed: $('reimbursed').checked, tags: [...pickedTags].sort(),
    optionsOpen: $('expense-options').open, tagsOpen: $('entry-tags-group').open,
    timeOpen: $('entry-time').open};
}

function entrySignature() {
  const {values, reimbursed, tags, account} = snapshotEntry();
  return JSON.stringify({values, reimbursed, tags, account});
}

function draftKey() {
  return calendarEntryDate || selectedMonth;
}

function keepDraft() {
  if (!book || (!isCurrent() && !calendarEntryDate) || editing != null) return;
  drafts.set(draftKey(), snapshotEntry());
}

function forgetDraft() {
  drafts.delete(draftKey());
}

function restoreDraft() {
  if (!isCurrent() && !calendarEntryDate) return;
  const draft = drafts.get(draftKey());
  if (!draft) return;
  const {category, subcategory, ...values} = draft.values;
  for (const [id, value] of Object.entries(values)) $(id).value = value;
  categories(category, subcategory);
  entryKind = draft.kind ?? 'expense';
  selectIncomeCategory(draft.incomeCategory, draft.incomeSubcategory);
  renderEntryAccount(draft.account);
  $('reimbursed').checked = draft.reimbursed;
  pickedTags = new Set(draft.tags.filter(id => book.tags.some(tag => tag.id === id)));
  $('expense-options').open = draft.optionsOpen;
  $('entry-tags-group').open = draft.tagsOpen ?? Boolean(pickedTags.size);
  $('entry-time').open = draft.timeOpen;
  updatePurchase();
}

function leaveEdit(action) {
  if (editing == null || editSignature === entrySignature()) {
    action();
    return;
  }
  task(t('放弃修改？'), t('这笔账还有未保存的更改。'), t('放弃修改'), () => {
    action();
    return '';
  }, null, true);
}

function viewMonth(next, redraw = true) {
  if (next === selectedMonth) return;
  keepDraft();
  const sameYear = calendarPeriod === 'year' && next.slice(0, 4) === selectedMonth.slice(0, 4);
  selectedMonth = next;
  calendarSelection = '';
  reportCategory = '';
  if (!sameYear) {
    $('tag-filter').value = '';
    $('expense-search').value = '';
  }
  clearEntry();
  restoreDraft();
  if (redraw) render();
}

function initializeBook() {
  load();
  if (document.documentElement.hasAttribute('data-storage-retry')) {
    document.body.inert = true;
    return;
  }
  advanceCalendar();
  const today = Ledger.timestamp().slice(0, 10);
  calendarSelection = ledgerDisplay === 'calendar' && today.startsWith(selectedMonth + '-') ? today : '';
  clearEntry();
  restoreDraft();
  render();
}

function advanceCalendar(now = Ledger.timestamp()) {
  if (!book || badBook || book.current_month >= now.slice(0, 7)) return false;
  try {
    const previous = book.current_month;
    const next = Ledger.entryDraft(book);
    Ledger.advanceTo(next, now.slice(0, 7));
    persist(next);
    const oldKey = previous;
    const nextKey = next.current_month;
    if (drafts.has(oldKey) && !drafts.has(nextKey)) drafts.set(nextKey, drafts.get(oldKey));
    drafts.delete(oldKey);
    if (selectedMonth === previous) {
      selectedMonth = next.current_month;
      calendarSelection = calendarSelection ? now.slice(0, 10) : '';
    }
    return true;
  } catch (error) {
    notify(t('账期未能更新：{0}', errorText(error)));
    return false;
  }
}

let headerClockDay = '';

function lunarYearLabel(cycle, zodiac) {
  const family = languageFamily();
  if (family.startsWith('zh') || family === 'ja') return cycle + '（' + t(zodiac) + '）';
  const stems = ['Jiǎ','Yǐ','Bǐng','Dīng','Wù','Jǐ','Gēng','Xīn','Rén','Guǐ'];
  const branches = ['Zǐ','Chǒu','Yín','Mǎo','Chén','Sì','Wǔ','Wèi','Shēn','Yǒu','Xū','Hài'];
  const stem = stems['甲乙丙丁戊己庚辛壬癸'.indexOf(cycle[0])];
  const branch = branches['子丑寅卯辰巳午未申酉戌亥'.indexOf(cycle[1])];
  return (stem && branch ? stem + '-' + branch : cycle) + ' (' + t(zodiac) + ')';
}

function refreshHeaderClock(date = new Date(), now = Ledger.timestamp(date)) {
  if (document.hidden || activeView !== 'settings') return;
  const clock = $('header-time');
  const chinese = languageFamily().startsWith('zh');
  clock.dateTime = date.toISOString();
  clock.textContent = clockDateTime(date, {hour:'numeric', minute:'2-digit', second:'2-digit'});
  const day = now.slice(0, 10);
  const key = locale() + ':' + day;
  if (headerClockDay === key) return;
  headerClockDay = key;
  const weekday = $('header-weekday');
  weekday.hidden = !chinese;
  if (chinese) {
    const [year, month, dateNumber] = day.split('-');
    $('today-label').textContent = t('公历{0}', year + '年' + month + '月' + dateNumber + '日');
    weekday.textContent = clockDateTime(date, {weekday:'long'});
  } else {
    $('today-label').textContent = clockDateTime(date, {year:'numeric', month:'long', day:'numeric', weekday:'long'});
  }
  const almanac = LedgerCalendar.almanac(day);
  const details = $('header-almanac');
  details.hidden = !almanac;
  if (!almanac) return;
  const {lunarText, lunarMonth, lunarDay, yearCycle, zodiac, currentTerm, festivals} = almanac;
  const month = t(lunarMonth < 0 ? '闰月{0}' : '农历{0}月', Math.abs(lunarMonth));
  const lunarDate = chinese ? lunarText.replace(/闰/g, languageFamily() === 'zh-TW' ? '閏' : '闰') :
    month + (languageFamily() === 'ja' ? '' : ', ') + t('农历日{0}', lunarDay);
  const lunarLabel = t('农历{0}年{1}', lunarYearLabel(yearCycle, zodiac), lunarDate);
  const annotations = [lunarLabel, currentTerm && t('节气：{0}', t(currentTerm)),
    festivals.length && t('节日：{0}', festivals.map(name => t(name)).join(chinese ? '、' : ', '))];
  details.replaceChildren(...annotations.filter(Boolean).map(text => node('span', text)));
}

function refreshClock() {
  const date = new Date();
  const now = Ledger.timestamp(date);
  const day = now.slice(0, 10);
  refreshHeaderClock(date, now);
  const item = editing == null ? null : book?.months[selectedMonth]?.expenses[editing];
  const input = $('expense-date').value;
  const value = input ? input.replace('T', ' ') : item ? (item.date ?? item.time) : now;
  const clock = $('entry-clock');
  clock.textContent = value ? (value.startsWith(day + ' ') ? t('今天 {0}', localTime(value)) : displayTime(value)) : t('未记录时间');
  if (value) clock.dateTime = value.replace(' ', 'T');
  else clock.removeAttribute('datetime');
  return now;
}

function checkCalendar() {
  const now = refreshClock();
  if (entrySheet.open || dialog.open || document.hidden) return;
  const day = now.slice(0, 10);
  if (day === observedDay && book.current_month >= now.slice(0, 7)) return;
  keepDraft();
  const changed = advanceCalendar(now);
  if (changed) {
    clearEntry();
    restoreDraft();
  }
  render();
}

function optionList(select, values, preferred) {
  select.replaceChildren(...values.map(value => new Option(value, value)));
  if (values.includes(preferred)) select.value = preferred;
}

function ledgerMonths(include = book.current_month) {
  const incomeMonths = book.cashEntries.filter(entry => entry.kind === 'income').map(entry => entry.time.slice(0,7));
  return [...new Set([book.current_month, include, ...Object.keys(book.months), ...incomeMonths])].sort().reverse();
}

function categories(preferred = $('category').value, sub = $('subcategory').value, historic) {
  const names = book.categories.map(item => item.name);
  if (historic && !names.includes(historic.category)) names.push(historic.category);
  optionList($('category'), names, preferred);
  const active = $('category').value;
  const subs = [...(book.categories.find(item => item.name === active)?.subs ?? [])];
  if (historic?.category === active && !subs.includes(historic.sub)) subs.push(historic.sub);
  optionList($('subcategory'), subs, sub);
}

function selectIncomeCategory(preferred, sub) {
  const group = book.incomeCategories.find(category => category.name === preferred) ?? book.incomeCategories[0];
  incomeCategory = group.name;
  incomeSubcategory = group.subs.includes(sub) ? sub : group.subs[0];
}

function readDiscount() {
  const kind = $('discount').value;
  const raw = $('discount-value').value.trim();
  if (kind === 'half') return {kind};
  if (kind === 'minus') return {kind, value: parseAmount(raw)};
  if (kind === 'rate') {
    const value = parseAmount(raw);
    if (value > 1000) throw new Error(t('折扣应大于 0、最多 10，例如 8.5 折。'));
    return {kind, value};
  }
}

function readPriceOptions() {
  const raw = $('reference').value.trim();
  const result = raw ? {reference: parseAmount(raw)} : {};
  const discount = readDiscount();
  if (discount) result.discount = discount;
  return result;
}

function readPayment(paid) {
  const method = $('method').value;
  const purchase = {method, paid};
  let share;
  if (method === 'aa') {
    const rawPeople = $('people').value.trim();
    const rawShare = $('share').value.trim();
    if (rawPeople) {
      const people = Number(rawPeople);
      if (!/^\d{1,3}$/.test(rawPeople) || people < 2 || people > 999) throw new Error(t('AA 人数须为 2 到 999，含自己。'));
      purchase.people = people;
    }
    if (rawShare) {
      share = parseAmount(rawShare, true);
      purchase.manualShare = true;
    }
  }
  if (method === 'proxy-pay') purchase.reimbursed = $('reimbursed').checked;
  return {purchase, amount: Ledger.personalAmount(purchase, share)};
}

const canLinkPayment = method => method === 'self' || method === 'proxy-pay';

function entryAccount() {
  if (entryKind === 'expense' && !canLinkPayment($('method').value)) return null;
  return book.accounts.find(account => account.id === $('entry-account').value);
}

function expensePayment(existing) {
  const account = entryAccount();
  const currency = account?.currency ?? 'CNY';
  const {purchase:native, amount} = readPayment(parseAccountAmount($('amount').value, currency, true));
  const retained = existing?.foreignPayment;
  const existingCurrency = book.accounts.find(item => item.id === existing?.accountId)?.currency ?? 'CNY';
  const recovered = Ledger.advanceReceived(retained?.purchase ?? existing?.purchase);
  if (recovered > 0) {
    if (currency !== existingCurrency) throw new Error(t('请先清除已收回金额，再更改付款币种。'));
    if (native.method !== 'proxy-pay') throw new Error(t('这笔有已收回金额，请先更正收回记录，再更改付款方式。'));
    if (recovered > native.paid) throw new Error(t('垫付金额不能低于已收回金额，请先更正收回记录。'));
    native.recovered = recovered;
    native.reimbursed = recovered === native.paid;
  }
  Object.assign(native, readPriceOptions());
  if (currency === 'CNY') return {account, purchase:native, amount};
  const quote = existingCurrency === currency && retained || LedgerFx.reference(currency,'CNY');
  if (!quote) throw new Error(t('该币种组合暂无参考汇率。'));
  const {rate, date} = quote;
  const purchase = Ledger.convertPurchase(native, currency, rate);
  return {account, purchase, amount:Ledger.personalAmount(purchase), foreignPayment:{purchase:native, rate, date}};
}

function updatePurchase() {
  const method = $('method').value;
  const existing = editing == null ? null : book.months[selectedMonth]?.expenses[editing];
  const received = Ledger.advanceReceived(existing?.foreignPayment?.purchase ?? existing?.purchase);
  expenseForm.dataset.entryKind = entryKind;
  const kind = $('discount').value;
  for (const [id, activeChoice] of [['method-choices', method], ['discount-choices', kind]]) {
    for (const option of $(id).querySelectorAll('input')) option.checked = option.value === activeChoice;
  }
  $('discount-value-wrap').hidden = kind !== 'rate' && kind !== 'minus';
  $('discount-value-label').textContent = kind === 'rate' ? t('打几折') : t('立减金额（元）');
  $('discount-value').placeholder = kind === 'rate' ? t('例如 8.5') : t('例如 20');
  $('aa-fields').hidden = method !== 'aa';
  $('reimbursement').hidden = method !== 'proxy-pay' || received > 0;
  $('amount-label').textContent = method === 'aa' ? t('整单实付') : method === 'proxy-pay' ? t('垫付金额') : t('实付金额');
  renderEntryAccount();
  const currency = entryAccount()?.currency ?? 'CNY';
  const foreign = entryKind === 'expense' && currency !== 'CNY';
  const fxHint = $('entry-fx-hint');
  fxHint.hidden = !foreign;
  fxHint.textContent = foreign ? t('付款按 {0} 扣款，预算按参考汇率折算为人民币。', currency) : '';
  if (foreign && kind === 'minus') $('discount-value-label').textContent = t('立减金额（{0}）',currency);
  const hint = $('amount-hint');
  const budgetHint = $('entry-budget-hint');
  budgetHint.hidden = true;
  if (entryKind === 'income') {
    $('amount-label').textContent = t('收入金额');
    hint.hidden = true;
    return;
  }
  hint.hidden = method !== 'aa' && method !== 'proxy-pay';
  if (method === 'proxy-pay') hint.textContent = received ? t('已收回 {0}', accountMoney(received,currency)) : t('不计入我的支出');
  let personalAmount;
  if (method !== 'proxy-pay') {
    try {
      ({amount: personalAmount} = expensePayment(existing));
      if (foreign) {
        hint.hidden = false;
        hint.textContent = t('计入人民币支出 {0}',money(personalAmount));
      }
    } catch { /* Leave the budget preview hidden for an incomplete draft. */ }
  }
  if (method === 'aa') {
    hint.textContent = personalAmount == null ? t('填人数可自动平分，也可以手填自己承担的金额。')
      : t('记入我的支出 {0}', money(personalAmount));
  }
  if (personalAmount > 0) {
    const {month} = expenseDestination($('expense-date').value, existing, Ledger.timestamp());
    const record = book.months[month] ?? Ledger.record();
    const replaced = month === selectedMonth ? existing?.amount ?? 0 : 0;
    const overage = personalAmount - replaced - Ledger.stats(record).balance;
    if (overage > 0) {
      budgetHint.textContent = t('保存后预计超支 {0}，可照常记账。', money(overage));
      budgetHint.hidden = false;
    }
  }
  $('estimate-row').hidden = true;
  try {
    const {reference, discount} = readPriceOptions();
    if (reference == null) return;
    const rawEstimate = Ledger.estimate(reference, discount);
    const estimated = Ledger.currencyDigits(currency) === 0 ? Math.round(rawEstimate / 100) * 100 : rawEstimate;
    $('estimate').textContent = discount ? t('优惠后参考 {0}', accountMoney(estimated,currency)) : t('参考价 {0}', accountMoney(estimated,currency));
    const paid = $('amount').value.trim();
    $('use-estimate').textContent = paid && Math.round(Number(normalizeDecimal(paid)) * 100) !== estimated ? t('替换实付') : t('填入实付');
    $('estimate-row').hidden = false;
  } catch { /* Report validation on submit. */ }
}

function clearEntry() {
  editing = null;
  calendarEntryDate = '';
  editSignature = '';
  pickedTags = new Set();
  entryKind = 'expense';
  selectIncomeCategory();
  expenseForm.reset();
  $('entry-time').open = false;
  $('expense-options').open = $('entry-tags-group').open = false;
  $('entry-tag-search').value = '';
  categories('其他', 'a');
  feedback();
  updatePurchase();
}

function renderEntryAccount(preferred = $('entry-account').value) {
  const income = entryKind === 'income';
  const canLink = canLinkPayment($('method').value);
  const accounts = book.accounts;
  const select = $('entry-account');
  const label = $('entry-account-label');
  label.hidden = !income && (!canLink || !accounts.length);
  label.querySelector('span').textContent = income ? t('到账账户') : t('付款账户');
  const options = [[income ? t('选择到账账户') : t('不关联账户'), ''], ...accounts.map(account => [account.name + ' · ' + account.currency, account.id])];
  if (select.options.length !== options.length || options.some(([text,value], index) =>
    select.options[index].text !== text || select.options[index].value !== value)) {
    select.replaceChildren(...options.map(([text,value]) => new Option(text,value)));
  }
  if (accounts.some(account => account.id === preferred)) select.value = preferred;
  else if (income && accounts.length === 1) select.value = accounts[0].id;
  else select.value = '';
  const currency = entryAccount()?.currency ?? 'CNY';
  $('entry-currency').textContent = currencyLabel(currency);
  $('entry-currency-symbol').textContent = symbol(currency);
  const digits = Ledger.currencyDigits(currency);
  $('amount').inputMode = digits === 0 ? 'numeric' : 'decimal';
  $('amount').placeholder = amountInput(0, digits);
  $('entry-create-account').hidden = !income || accounts.length > 0;
}

function renderCategoryPicker(reveal = false) {
  const income = entryKind === 'income';
  $('entry-kind').hidden = editing != null;
  $('expense-options').hidden = income;
  $('entry-tags-group').hidden = income || editing == null || !book.months[selectedMonth]?.expenses[editing]?.tagIds?.length;
  for (const control of document.querySelectorAll('button[data-entry-kind]')) {
    control.setAttribute('aria-pressed', String(control.dataset.entryKind === entryKind));
  }
  const category = $('category');
  const subcategory = $('subcategory');
  $('entry-more-categories').hidden = false;
  if (income) selectIncomeCategory(incomeCategory,incomeSubcategory);
  const taxonomy = income ? book.incomeCategories : book.categories;
  const names = income ? taxonomy.map(group=>group.name) : [...category.options].map(option => option.value);
  const selected = income ? incomeCategory : category.value;
  const search = $('entry-category-search');
  const query = search.value.trim().toLocaleLowerCase(locale());
  search.closest('label').hidden = names.length <= 8 && !query;
  const shown = names.filter(name => {
    const children = taxonomy.find(item => item.name === name)?.subs ?? [];
    return !query || matchesText(query, name, categoryName(name), ...children.flatMap(sub => [sub, subcategoryName(name, sub)]));
  });
  const grid = $('entry-category-grid');
  const subs = $('entry-subcategories');
  grid.replaceChildren(...shown.map(name => {
    const control = button('', () => {
      if (income) selectIncomeCategory(name);
      else categories(name, null, book.months[selectedMonth]?.expenses[editing]);
      renderCategoryPicker(true);
      [...grid.children].find(item => item.getAttribute('aria-pressed') === 'true')?.focus({preventScroll:true});
    }, 'entry-category-choice');
    control.setAttribute('aria-pressed', String(name === selected));
    const tile = node('span', null, 'entry-category-icon');
    const icon = categoryIcon(name);
    tile.dataset.categoryIcon = icon;
    tile.append(iconGraphic(icon));
    control.append(tile, node('span', categoryName(name)));
    return control;
  }));
  if (!shown.length) grid.append(node('p', t('没有匹配的分类'), 'field-tip'));
  const children = income ? taxonomy.find(item => item.name === selected)?.subs ?? [] : [...subcategory.options].map(option=>option.value);
  subs.hidden = !shown.includes(selected);
  subs.replaceChildren(node('span',t('子类标签'),'entry-child-label'), ...children.map(name => {
    const control = button(subcategoryName(selected, name), () => {
      if (income) incomeSubcategory = name;
      else subcategory.value = name;
      for (const item of subs.querySelectorAll('[aria-pressed]')) item.setAttribute('aria-pressed', String(item === control));
    }, 'button entry-child-chip');
    applyChip(control, {color:Ledger.subcategoryColor(name)}, 'subcategory');
    control.setAttribute('aria-pressed', String(name === (income ? incomeSubcategory : subcategory.value)));
    return control;
  }));
  if (!subs.hidden) {
    const add = button(t('添加子分类'), () => {
      const field = node('label', t('子分类名称'));
      const input = node('input');
      input.required = true;
      input.maxLength = 48;
      field.append(input);
      task(t('为{0}添加子分类', categoryName(selected)), '', t('添加'), () => {
        const next = clone(book);
        const group = (income ? next.incomeCategories : next.categories).find(item => item.name === selected);
        const name = input.value.trim();
        if (!group || !name || group.subs.includes(name)) throw new Error(t('请输入未使用的子分类名称。'));
        group.subs.push(name);
        persist(next);
        if (income) selectIncomeCategory(selected,name);
        else categories(selected, name, book.months[selectedMonth]?.expenses[editing]);
        renderCategoryPicker();
        return t('已添加{0}', name);
      },field);
    }, 'button button-quiet subcategory-add');
    if (taxonomy.some(item => item.name === selected)) {
      add.replaceChildren(iconGraphic('plus'), node('span', t('添加子分类'), 'sr-only'));
      add.title = t('添加子分类');
      subs.append(add);
    }
    if (reveal === true) animateChange(subs, [{opacity:.45,transform:'translateY(-3px)'},{opacity:1,transform:'none'}], 190, 'ledger-subcategories');
  }
}

function openEntryCategories() {
  if (entryKind === 'income') {
    openCategories('income');
    return;
  }
  const missing = Ledger.normalCategories.filter(
    preset => !book.categories.some(category => category.name === preset.name));
  if (!missing.length) {
    openCategories();
    return;
  }
  const list = node('div', null, 'suggested-categories');
  const errorBox = node('p', '', 'form-error');
  errorBox.setAttribute('role', 'alert');
  for (const preset of missing) {
    const add = button(categoryName(preset.name), () => {
      try {
        const next = clone(book);
        if (next.categories.some(category => category.name === preset.name)) return;
        next.categories.push({name:preset.name, subs:[...preset.subs]});
        persist(next);
        categories(preset.name, preset.subs[0]);
        $('entry-category-search').value = '';
        renderCategoryPicker(true);
        dialog.close();
        $('entry-category-grid').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      } catch (error) { errorBox.textContent = errorText(error); }
    }, 'button button-outline');
    add.prepend(iconGraphic(categoryIcon(preset.name)));
    list.append(add);
  }
  list.append(errorBox, button(t('管理分类'), openCategories, 'text-button'));
  show(t('添加分类'), list);
}

function openReportLedger(date = '', category = '') {
  leaveEdit(() => {
    const previous = activeView;
    activeView = 'ledger';
    expenseHistory = null;
    if (date) viewMonth(date.slice(0, 7), false);
    calendarPeriod = 'month';
    calendarSelection = date;
    ledgerDisplay = 'list';
    reportCategory = category;
    $('expense-search').value = '';
    $('tag-filter').value = '';
    render();
    $('transactions-heading').focus({preventScroll: true});
    $('transactions-heading').scrollIntoView({block: 'nearest'});
    announceViewChange(previous);
  });
}

function shortDate(date) {
  return formatDate(date, {month:'short', day:'numeric'});
}

function showTrendDay(day, report) {
  if (!day || day < 1 || day > report.cutoff) return;
  const changed = day !== trendDay;
  trendDay = day;
  LedgerChart.selectDay($('budget-art'), day);
  const picker = $('trend-day-select');
  const dateLabel = shortDate(report.dates[day]);
  picker.querySelector('span').textContent = dateLabel;
  picker.setAttribute('aria-label', t('选择支出日期，当前 {0}', dateLabel));
  $('trend-previous-day').disabled = day === 1;
  $('trend-next-day').disabled = day === report.cutoff;
  const values = $('trend-day-values');
  values.replaceChildren(node('span', dateLabel, 'sr-only'));
  for (const [label, amount] of [[t('当日'), report.trend.days[day]], [t('区间累计'), report.trend.cumulative[day]]]) {
    const value = node('span', label + ' ');
    value.dataset.moneyRole = 'spend';
    value.append(node('strong', money(amount)));
    values.append(value);
  }
  if (trendCompare && day <= report.matchDays && report.comparable) {
    const prior = trendView === 'daily' ? report.comparable.days[day] : report.comparable.cumulative[day];
    const value = node('span', (trendView === 'daily' ? t('前段对应日') : t('前段累计')) + ' ');
    value.append(node('strong', money(prior)));
    values.append(value);
  }
  if (changed) animateChange(values, [{opacity:.45,transform:'translateY(3px)'},{opacity:1,transform:'none'}], 155, 'ledger-day-values');
}

function openTrendDate() {
  if (!trendReport?.cutoff) return;
  const report = trendReport;
  const picker = node('div', null, 'trend-date-slider');
  const reading = node('div', null, 'trend-slider-reading');
  const date = node('span');
  const spending = node('strong');
  reading.append(date, spending);
  const range = node('input');
  range.type = 'range';
  range.min = 1;
  range.max = report.cutoff;
  range.value = trendDay || report.cutoff;
  range.step = 1;
  range.disabled = report.cutoff === 1;
  range.setAttribute('aria-label', t('选择支出日期'));
  const limits = node('div', null, 'trend-slider-limits');
  limits.append(node('span',shortDate(report.dates[1])),node('span',shortDate(report.dates[report.cutoff])));
  function refresh() {
    const day = Number(range.value);
    const label = localDate(report.dates[day]);
    date.textContent = label;
    spending.textContent = money(report.trend.days[day]);
    range.setAttribute('aria-valuetext', label);
    showTrendDay(day,report);
  }
  range.addEventListener('input',refresh);
  picker.append(reading,range,limits);
  refresh();
  show(t('选择支出日期'), picker);
  if (!range.disabled) range.focus({preventScroll:true});
}

function renderTrendWindow() {
  const today = Ledger.timestamp().slice(0, 10);
  if (trendMonth !== selectedMonth) {
    trendMonth = selectedMonth;
    trendEnd = '';
  }
  const last = selectedMonth + '-' + LedgerAnalysis.daysInMonth(selectedMonth);
  renderTrend(LedgerAnalysis.fortnight(book, selectedMonth, trendEnd || (last < today ? last : today), today));
}

function openTrendWindow() {
  const fields = node('div', null, 'dialog-fields trend-window-form');
  const label = node('label', t('区间结束日期'));
  const input = node('input');
  input.type = 'date';
  input.min = '1000-01-14';
  input.max = Ledger.timestamp().slice(0, 10);
  input.value = trendReport.end;
  input.required = true;
  label.append(input);
  const preview = node('p', '', 'field-tip');
  function previewDates() {
    const start = LedgerCalendar.shiftDay(input.value, -13);
    preview.textContent = start ? t('{0} 至 {1}，共 14 天', localDate(start), localDate(input.value)) : '';
  }
  input.addEventListener('input', previewDates);
  previewDates();
  fields.append(label, preview);
  task(t('调整 14 天区间'), '', t('应用区间'), () => {
    if (!input.checkValidity() || !LedgerAnalysis.dateIndex(input.value, input.value.slice(0,7))) throw new Error(t('请选择有效区间结束日期。'));
    trendEnd = input.value;
    renderTrendWindow();
  }, fields);
}

function renderTrend(report) {
  trendReport = report;
  const compare = $('trend-compare');
  const showPrior = trendCompare && Boolean(report.comparable);
  compare.hidden = !report.comparable;
  compare.setAttribute('aria-pressed', String(showPrior));
  for (const control of document.querySelectorAll('[data-trend-view]')) {
    control.setAttribute('aria-pressed', String(control.dataset.trendView === trendView));
  }
  const range = $('trend-range');
  const first = report.dates[1];
  range.textContent = t('{0} — {1} · 14 天', first.slice(0,4) === report.end.slice(0,4) ? shortDate(first) : localDate(first), localDate(report.end));
  range.hidden = false;

  if (trendWindowKey !== report.end || trendDay < 1 || trendDay > report.cutoff) {
    trendWindowKey = report.end;
    trendDay = report.cutoff;
  }
  const plot = $('trend-plot');
  plot.hidden = false;
  const canvas = $('budget-art');
  const view = LedgerChart.render(canvas, report, {
    view: trendView, compare: showPrior, selectedDay: trendDay, formatMoney: money,
    onDay: day => showTrendDay(day, report),
  });
  plot.hidden = !view.drawn;
  $('trend-reading').hidden = !trendDay || !view.drawn;
  if (!$('trend-reading').hidden) showTrendDay(trendDay, report);

  const empty = $('chart-empty');
  empty.hidden = view.drawn;
  plot.closest('.trend-panel').classList.toggle('no-series', !view.drawn);
  if (!view.drawn) {
    empty.querySelector('strong').textContent = view.unavailable ? t('图表组件暂未加载') : t('本期暂无可绘制的支出');
    empty.querySelector('.empty-hint').textContent = view.unavailable ? t('可展开每日数据查看金额') :
      '';
  }
  $('chart-empty-add').hidden = view.drawn || !isCurrent();
  const legend = $('chart-legend');
  legend.hidden = !view.drawn || (view.series.length === 1 && view.series[0].label === t('本人支出'));
  legend.replaceChildren(...view.series.map(series => {
    const item = node('span', null, 'legend-item');
    const mark = node('i');
    mark.style.setProperty('--series-color', series.color);
    mark.dataset.pattern = series.pattern ?? (series.dashed ? 'dashed' : 'solid');
    item.append(mark, document.createTextNode(series.label));
    return item;
  }));

  const notes = [];
  if (showPrior) {
    if (!report.comparisonSafe) notes.push(t('对照仅统计日期有效的账单'));
    else if (report.delta === 0) notes.push(t('与前 14 天支出持平'));
    else notes.push(report.delta > 0 ? t('比前 14 天多 {0}', money(report.delta)) : t('比前 14 天少 {0}', money(-report.delta)));
  }
  const note = $('chart-note');
  note.hidden = notes.length === 0;
  note.textContent = notes.join(' · ');
  const dailyRows = $('daily-rows');
  dailyRows.closest('details').hidden = false;
  dailyRows.replaceChildren();
  if (!report.cutoff) {
    dailyRows.append(node('p', t('这个账期还没有可按日查看的数据'), 'field-tip'));
    return;
  }
  const table = node('table', null, 'daily-table');
  const header = table.createTHead().insertRow();
  const priorLabel = trendView === 'daily' ? t('前段对应日') : t('前段累计');
  const labels = [t('日期'), t('当日支出'), t('累计支出')];
  if (showPrior) labels.push(priorLabel);
  for (const label of labels) {
    const cell = node('th', label);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (let day = 1; day <= report.cutoff; day++) {
    const row = body.insertRow();
    const cell = node('td');
    const date = report.dates[day];
    const link = button(shortDate(date), () => openReportLedger(date));
    link.setAttribute('aria-label', t('查看 {0} 账单', localDate(date)));
    cell.append(link);
    row.append(cell, ...[report.trend.days[day], report.trend.cumulative[day]].map(amount => {
      const value = node('td', money(amount));
      value.dataset.moneyRole = 'spend';
      return value;
    }));
    if (showPrior) {
      const values = trendView === 'daily' ? report.comparable.days : report.comparable.cumulative;
      row.append(node('td', values[day] == null ? '—' : money(values[day])));
    }
  }
  dailyRows.append(table);
}

function renderComposition(categories, total) {
  const container = $('category-breakdown');
  if (!total || !categories.length) {
    container.replaceChildren(node('p', t('有个人支出后，按分类显示占比'), 'field-tip'));
    return;
  }
  const expanded = container.querySelector('details')?.open;
  const rows = categories.map(([name, amount, key = name], index) => {
    const row = button(null, () => openReportLedger('', key), 'composition-row');
    const label = node('span', null, 'composition-label');
    const title = node('span', categoryName(name));
    label.append(title, node('strong', money(amount)));
    const track = node('span', null, 'composition-track');
    const fill = node('span');
    fill.style.transform = 'scaleX(' + ratio(amount, total) + ')';
    track.append(fill);
    track.setAttribute('aria-hidden', 'true');
    const share = amount / total * 100;
    const part = node('small', share < 0.1 ? '<0.1%' : localPercent(share));
    row.setAttribute('aria-label', t('查看{0}账单，{1}，占比 {2}', categoryName(name), money(amount), part.textContent));
    if (index === 0) row.classList.add('is-leading');
    row.append(label, track, part);
    return row;
  });
  container.replaceChildren(...rows.slice(0, 4));
  if (rows.length > 4) {
    const remainder = node('details', null, 'composition-more');
    remainder.open = Boolean(expanded);
    remainder.append(node('summary', t('查看另外 {0} 类', rows.length - 4)), ...rows.slice(4));
    container.append(remainder);
  }
}

function openComposition() {
  const report = LedgerAnalysis.report(book, selectedMonth, observedDay);
  const total = report.categories.reduce((sum, [, amount]) => sum + amount, 0);
  if (!total) return;
  const theme = getComputedStyle(document.documentElement);
  const colors = [theme.getPropertyValue('--data-line').trim(),'#5673ad','#3a8878','#ac782f','#ac5279','#687486'];
  const groups = report.categories.slice(0, 5);
  if (report.categories.length > 5) groups.push([t('其余分类'), report.categories.slice(5).reduce((sum, [, amount]) => sum + amount, 0)]);
  const content = node('div', null, 'composition-detail');
  const figure = node('div', null, 'donut-figure');
  const canvas = node('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const center = node('div', null, 'donut-center');
  const centerLabel = node('span', t('本人支出'));
  const centerValue = node('strong', money(total));
  center.setAttribute('aria-live', 'polite');
  center.append(centerLabel, centerValue);
  figure.append(canvas, center);
  const list = node('div', null, 'donut-ranking');
  const go = button(t('查看该分类账单'), () => {
    if (selected < 0) return;
    dialog.close();
    const [name, , key = name] = report.categories[selected];
    openReportLedger('', key);
  }, 'button button-primary');
  go.hidden = true;
  let chart;
  let selected = -1;
  const rows = report.categories.map(([name, amount], index) => {
    const row = button('', () => choose(index), 'donut-row');
    row.setAttribute('aria-pressed', 'false');
    row.style.setProperty('--slice', colors[Math.min(index, 5)]);
    const media = node('span', null, 'item-icon');
    media.append(iconGraphic(categoryIcon(name)));
    const label = node('span', categoryName(name));
    const share = amount / total * 100;
    label.append(node('small', share < 0.1 ? '<0.1%' : localPercent(share)));
    row.append(media, label, node('strong', money(amount)));
    return row;
  });
  function choose(index) {
    const changed = index !== selected;
    selected = index;
    rows.forEach((row, rowIndex) => row.setAttribute('aria-pressed', String(rowIndex === selected)));
    centerLabel.textContent = index < 0 ? t('本人支出') : categoryName(report.categories[index][0]);
    centerValue.textContent = money(index < 0 ? total : report.categories[index][1]);
    if (changed) animateChange(center, [{opacity:.48,transform:'translateY(4px)'},{opacity:1,transform:'none'}], 170, 'ledger-category-value');
    go.hidden = index < 0;
    if (index >= 0) go.textContent = t('查看{0}账单', categoryName(report.categories[index][0]));
    if (chart) {
      chart.setActiveElements(index < 0 ? [] : [{datasetIndex:0,index:Math.min(index,5)}]);
      chart.update('none');
    }
  }
  list.append(...rows);
  content.append(node('p', t('{0} · 按本人支出计算', localMonth(selectedMonth)), 'field-tip'), figure, list, go);
  show(t('支出分类'), content);
  if (typeof Chart !== 'undefined') {
    chart = new Chart(canvas, {type:'doughnut', data:{labels:groups.map(([name]) => categoryName(name)), datasets:[{
      data:groups.map(([, amount]) => amount), backgroundColor:colors.slice(0,groups.length), borderWidth:2,
      borderColor:theme.getPropertyValue('--card').trim(), hoverOffset:7,
    }]}, options:{cutout:'73%',animation:false,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{enabled:false}},
      onClick(_event, elements) {
        const segment = elements[0]?.index;
        if (segment == null) return;
        if (groups.length === 6 && segment === 5) {
          choose(-1);
          centerLabel.textContent = t('其余分类');
          centerValue.textContent = money(groups[5][1]);
          rows[5].focus({preventScroll:true});
          chart.setActiveElements([{datasetIndex:0,index:5}]);
          chart.update('none');
          rows[5].scrollIntoView({block:'nearest'});
        } else choose(segment);
      }}});
    dialog.addEventListener('close', () => chart.destroy(), {once:true});
  } else figure.classList.add('donut-no-chart');
}

function accountMoney(amount, currency) {
  return formatCurrency(amount, currency, Ledger.currencyDigits(currency));
}

function setHeadlineAmount(element, value) {
  element.textContent = value;
  element.style.setProperty('--amount-length', value.length);
  return element;
}

function parseAccountAmount(input, currency, allowZero = false) {
  const value = input.trim();
  if (Ledger.currencyDigits(currency) === 0 && !/^\d+$/.test(value)) throw new Error(t('请输入整数金额（{0}）。', currency));
  return parseAmount(value, allowZero);
}

function currencyLabel(code) {
  return currencyNames[code] ? t(currencyNames[code]) : displayName(code, 'currency');
}

function currencyOptions() {
  return Ledger.currencies.map(code => ({
    key:code, label:currencyLabel(code), detail:code,
    terms:[displayName(code, 'currency', 'en'),
      ...Ledger.currencyRegions[code].flatMap(regionTerms),
      ...(code === 'GBP' ? ['UK','Britain'] : code === 'USD' ? ['USA','America'] : [])],
  }));
}

function getAccountActivityData() {
  if (accountActivityData?.book === book) return accountActivityData;
  accountActivityData = {book, balances:Ledger.accountBalances(book), byId:new Map(book.accounts.map(account => [account.id, account]))};
  return accountActivityData;
}

function activityRows(window) {
  const cache = getAccountActivityData();
  const key = JSON.stringify(window);
  if (cache.key === key) return cache.rows;
  const rows = [];
  for (const entry of book.cashEntries) {
    const day = entry.time.slice(0,10);
    if (LedgerAnalysis.matchesTimeline(day, window)) rows.push({time:entry.time, day, entry, accountId:entry.accountId, to:entry.toAccountId});
  }
  for (const [month, rec] of Object.entries(book.months)) {
    if (!window.history && (month < window.start.slice(0,7) || month > window.today.slice(0,7))) continue;
    rec.expenses.forEach((expense, index) => {
      if (!expense.accountId) return;
      const day = LedgerAnalysis.calendarDay(expense, month);
      if (LedgerAnalysis.matchesTimeline(day, window)) rows.push({time:expenseStamp(expense), day, expense, accountId:expense.accountId, month, index});
    });
  }
  rows.sort((a, b) => b.day.localeCompare(a.day) || b.time.localeCompare(a.time));
  cache.key = key;
  cache.rows = rows;
  return rows;
}

function renderAccounts() {
  const filter = $('account-currency');
  const preferred = filter.value;
  const currencies = [...new Set(book.accounts.map(account => account.currency))];
  filter.replaceChildren(new Option(t('全部币种'), ''), ...currencies.map(currency => new Option(currency, currency)));
  if (currencies.includes(preferred)) filter.value = preferred;
  filter.hidden = currencies.length < 2;
  const accounts = book.accounts.filter(account => !filter.value || account.currency === filter.value);
  const search = $('account-search');
  const hasAccounts = book.accounts.length > 0;
  search.closest('label').hidden = book.accounts.length < 6 && !search.value;
  $('account-filters').hidden = search.closest('label').hidden;
  $('add-transfer').hidden = !hasAccounts;
  $('account-activity').hidden = !hasAccounts;
  const term = search.value.trim().toLocaleLowerCase(locale());
  const visibleAccounts = accounts.filter(account => !term || account.name.toLocaleLowerCase(locale()).includes(term));
  const visibleIds = new Set(visibleAccounts.map(account => account.id));
  const {balances} = getAccountActivityData();
  $('add-transfer').disabled = book.accounts.length < 2;
  const totals = $('account-totals');
  totals.replaceChildren();
  const pools = new Map();
  for (const currency of new Set(accounts.map(account => account.currency))) {
    const values = accounts.filter(account => account.currency === currency).map(account => balances.get(account.id));
    const assets = values.reduce((sum, value) => sum + Math.max(0,value), 0);
    const debts = values.reduce((sum, value) => sum - Math.min(0,value), 0);
    pools.set(currency, {assets, debts, count:values.length});
    const card = node('section', null, 'account-total');
    card.dataset.moneyRole = assets < debts ? 'debt' : 'asset';
    const heading = node('div', null, 'account-total-heading');
    const badge = node('span', null, 'currency-badge');
    badge.append(iconGraphic(currency === 'CNY' ? 'yuan' : 'globe'), document.createTextNode(currencyLabel(currency) + ' · ' + currency));
    heading.append(node('h2', t('净资产')), badge);
    const notes = node('div', null, 'account-total-notes');
    const assetsLabel = node('span', t('资产 {0}', accountMoney(assets,currency)));
    assetsLabel.dataset.moneyRole = 'asset';
    const debtLabel = node('span', t('负债 {0}', accountMoney(debts,currency)));
    debtLabel.dataset.moneyRole = 'debt';
    notes.append(assetsLabel, debtLabel);
    card.append(heading, setHeadlineAmount(node('strong'), accountMoney(assets-debts,currency)), notes);
    totals.append(card);
  }
  if (!accounts.length) {
    const empty = node('div', null, 'account-empty');
    empty.append(node('strong', t('还没有账户')));
    totals.append(empty);
  }
  const groups = $('account-groups');
  groups.replaceChildren();
  for (const [kind, label] of Object.entries(Ledger.accountKinds)) {
    const members = visibleAccounts.filter(account => account.kind === kind);
    if (!members.length) continue;
    const section = node('section', null, 'account-group');
    section.dataset.accountKind = kind;
    section.setAttribute('aria-label', t(label));
    for (const account of members) {
      const row = button('', () => openAccount(account), 'account-row');
      const amount = node('span', null, 'account-row-amount');
      const balance = balances.get(account.id);
      if (currencies.length > 1 && !filter.value) amount.append(node('small', account.currency));
      amount.dataset.moneyRole = balance < 0 ? 'debt' : balance > 0 ? 'asset' : 'net';
      amount.append(node('strong',accountMoney(balance,account.currency)));
      const identity = node('span', null, 'account-identity');
      identity.append(iconGraphic(accountIcons[kind]), node('strong',account.name), node('small',t(label)));
      row.append(identity, amount, iconGraphic('chevron-right'));
      const pool = pools.get(account.currency);
      const total = pool.assets + pool.debts;
      if (total && balance && pool.count > 1) {
        const portion = Math.abs(balance) / total;
        const bar = node('i', null, 'account-share');
        bar.style.setProperty('--portion', portion);
        bar.setAttribute('aria-hidden','true');
        amount.append(bar);
      }
      section.append(row);
    }
    groups.append(section);
  }
  if (term && !visibleAccounts.length) groups.append(node('p',t('没有找到同名账户'),'field-tip'));
  const activityFilter = $('activity-account');
  const previousAccount = activityFilter.value;
  activityFilter.replaceChildren(new Option(t('全部账户'), ''),
    ...visibleAccounts.map(account => new Option(account.name + ' · ' + account.currency, account.id)));
  if (visibleIds.has(previousAccount)) activityFilter.value = previousAccount;
  activityFilter.hidden = visibleAccounts.length < 2;
  const scopeIds = activityFilter.value ? new Set([activityFilter.value]) : visibleIds;
  renderHistory('activity', activityHistory);
  $('activity-period').textContent = activityHistory ? t('历史明细') : t('最近 14 天');
  const window = timelineWindow(activityHistory);
  const matches = activityRows(window).filter(row => scopeIds.has(row.accountId) || scopeIds.has(row.to));
  renderAccountActivity(pageItems(activityPager, matches));
}

function renderAccountActivity(rows = pageItems(activityPager)) {
  const activity = $('cash-activity');
  const {byId} = getAccountActivityData();
  activity.replaceChildren();
  for (const row of rows) {
    const account = byId.get(row.accountId);
    const entry = row.entry;
    const description = entry?.kind === 'transfer' ? account.name + ' → ' + byId.get(row.to).name : account.name;
    const path = row.expense ? classificationPath(row.expense.category,row.expense.sub) :
      entry?.kind === 'income' ? incomePath(entry) : '';
    const note = row.expense?.note || entry?.note;
    const title = note || path || (entry ? t('转账') : t('支出'));
    const purchase = row.expense?.foreignPayment?.purchase ?? row.expense?.purchase;
    const paid = purchase?.paid ?? row.expense?.amount;
    const recovered = Ledger.advanceReceived(purchase);
    const amount = entry ? entry.amount : paid;
    const line = button('', () => {
      if (entry) openCashEntry(entry.kind, entry);
      else leaveEdit(() => {viewMonth(row.month,false); edit(row.index);});
    }, 'account-activity-row');
    const label = node('span',title);
    label.append(node('small', [note && path,displayTime(row.time) || t('未记录日期'),description].filter(Boolean).join(' · ')));
    const value = node('span', null, 'account-row-amount');
    const role = entry?.kind === 'income' ? 'income' : row.expense ? 'spend' : 'transfer';
    line.dataset.moneyRole = role;
    if (entry?.kind === 'transfer') {
      const destination = byId.get(entry.toAccountId);
      value.append(
        movementAmount('strong', amount, account.currency, 'spend', Boolean(entry.exchange)),
        movementAmount('strong', entry.exchange?.received ?? amount, destination.currency, 'income', Boolean(entry.exchange))
      );
    } else {
      value.append(movementAmount('strong', amount, account.currency, role));
    }
    if (recovered) {
      const repayment = node('small', t('已收回 {0}', '+' + accountMoney(recovered,account.currency)), 'money-movement');
      repayment.dataset.moneyRole = 'income';
      value.append(repayment);
    }
    line.append(iconGraphic(role === 'income' ? 'plus' : role === 'spend' ? 'cash' : 'transfer'),label,value);
    activity.append(line);
  }
  if (!activity.childElementCount) activity.append(node('p',t('此范围还没有关联账户的记录'),'field-tip'));
}

function optionField(labelText, options, value) {
  const label = node('label', labelText);
  const input = node('select');
  input.replaceChildren(...options.map(([key,label]) => new Option(label,key)));
  if (value != null) input.value = value;
  label.append(input);
  return {label,input};
}

function openPicker(trigger, title, placeholder, options, value, onSelect) {
  LedgerPicker.open({title, placeholder, options, value, onSelect,
    empty:t('没有匹配的选项'), close:t('关闭')}, trigger);
}

function openAccount(account) {
  const fields = node('div', null, 'dialog-fields account-form');
  const label = node('label', t('账户名称'));
  const name = node('input');
  name.maxLength = 48;
  name.required = true;
  name.placeholder = t('例如 工资卡、微信零钱');
  name.value = account?.name ?? '';
  label.append(name);
  const kind = optionField(t('账户类型'), Object.entries(Ledger.accountKinds).map(([kind, label]) => [kind, t(label)]), account?.kind);
  let currency = account?.currency ?? 'CNY';
  const currencyField = node('div', null, 'account-currency-picker');
  const currencyTitle = node('span', t('币种'));
  currencyTitle.id = 'account-currency-title';
  const currencyValue = node('span');
  currencyValue.id = 'account-currency-value';
  const trigger = button('', () => openPicker(trigger, t('选择币种'), t('搜索币种、代码或地区'),
    currencyOptions(), currency, selected => {
      currency = selected;
      refreshCurrency();
    }), 'picker-trigger');
  trigger.setAttribute('aria-labelledby', currencyTitle.id + ' ' + currencyValue.id);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'option-picker');
  trigger.disabled = Boolean(account);
  trigger.append(currencyValue, iconGraphic('chevron-down'));
  currencyField.append(currencyTitle, trigger);
  const opening = moneyField(t('期初余额'), Math.abs(account?.opening ?? 0), '0');
  if (account?.opening < 0) opening.input.value = '−' + opening.input.value;
  if (account?.opening && Ledger.currencyDigits(currency) === 0) opening.input.value = String(account.opening / 100);
  function refreshCurrency() {
    currencyValue.textContent = currencyLabel(currency) + ' · ' + currency;
    opening.input.inputMode = Ledger.currencyDigits(currency) === 0 ? 'numeric' : 'decimal';
  }
  refreshCurrency();
  const pair = node('div', null, 'account-form-pair');
  pair.append(kind.label,currencyField);
  fields.append(label,pair,opening.label,node('p',t('填写首笔记录前的余额。负余额可填负数。'),'field-tip'));
  task(account ? t('编辑账户') : t('添加账户'),'',account ? t('保存账户') : t('创建账户'),() => {
    const clean = name.value.trim();
    if (!clean) throw new Error(t('请输入账户名称。'));
    const raw = opening.input.value.trim().replace(/^−/,'-');
    const initial = raw ? (raw.startsWith('-') ? -1 : 1) * parseAccountAmount(raw.replace(/^-/,'').trim(),currency,true) : 0;
    const next = clone(book);
    const updated = {id:account?.id ?? recordId(),name:clean,kind:kind.input.value,currency,opening:initial};
    if (account) next.accounts[next.accounts.findIndex(item => item.id === account.id)] = updated;
    else next.accounts.push(updated);
    persist(next);
    render();
    if (entrySheet.open) renderEntryAccount(updated.id);
    return account ? t('已保存账户。') : t('已创建账户。');
  },fields);
}

function openCashEntry(kind, original) {
  const transfer = kind === 'transfer';
  const choices = book.accounts.map(account => [account.id,account.name + ' · ' + account.currency]);
  const from = optionField(transfer ? t('转出账户') : t('到账账户'), choices, original?.accountId);
  const to = optionField(t('转入账户'),[]);
  const groups = [...book.incomeCategories];
  if (!transfer && original?.category && !groups.some(group=>group.name===original.category)) {
    groups.push({name:original.category, subs:[original.sub || '未细分']});
  }
  const category = optionField(t('收入分类'),groups.map(({name}) => [name,categoryName(name)]),original?.category);
  const subcategory = optionField(t('子类标签'),[]);
  function updateIncomeChildren(preferred) {
    const group = groups.find(item=>item.name === category.input.value);
    const subs = [...(group?.subs ?? [])];
    if (preferred && !subs.includes(preferred)) subs.push(preferred);
    subcategory.input.replaceChildren(...subs.map(name=>new Option(subcategoryName(group.name,name),name)));
    if (preferred) subcategory.input.value = preferred;
  }
  if (!transfer) {
    updateIncomeChildren(original ? original.sub || '未细分' : undefined);
    category.input.addEventListener('change', () => updateIncomeChildren());
  }
  const amount = moneyField(t('金额'), original?.amount ?? 0, '0');
  if (original && Ledger.currencyDigits(book.accounts.find(account => account.id === original.accountId)?.currency) === 0) {
    amount.input.value = original.amount / 100;
  }
  const exchange = transfer ? exchangeField(amount, original) : null;
  const timeLabel = node('label',t('入账时间'));
  const time = node('input');
  time.type = 'datetime-local';
  time.required = true;
  time.value = (original?.time ?? Ledger.timestamp()).replace(' ','T');
  timeLabel.append(time);
  const noteLabel = node('label',t('备注（选填）'));
  const note = node('input');
  note.maxLength = 240;
  note.value = original?.note ?? '';
  noteLabel.append(note);
  const findAccount = id => book.accounts.find(account => account.id === id);
  function updateExchange() {
    exchange?.sync(findAccount(from.input.value)?.currency, findAccount(to.input.value)?.currency);
  }
  function updateDestination(preferred = to.input.value) {
    const account = findAccount(from.input.value);
    amount.input.inputMode = Ledger.currencyDigits(account?.currency) === 0 ? 'numeric' : 'decimal';
    if (!transfer) return;
    const options = book.accounts.filter(item => item.id !== account?.id);
    to.input.replaceChildren(...options.map(item => new Option(item.name + ' · ' + item.currency,item.id)));
    if (options.some(item => item.id === preferred)) to.input.value = preferred;
    updateExchange();
  }
  from.input.addEventListener('change',() => updateDestination());
  to.input.addEventListener('change', updateExchange);
  updateDestination(original?.toAccountId);
  const fields = node('div',null,'dialog-fields');
  fields.append(from.label, transfer ? to.label : category.label);
  if (!transfer) fields.append(subcategory.label);
  fields.append(amount.label);
  if (exchange) fields.append(exchange.panel);
  fields.append(timeLabel, noteLabel);
  if (original) fields.append(button(t('删除这笔记录'), () => task(t('删除收付款记录？'),t('相关账户余额将重新计算。'),t('删除记录'),() => {
    const next = clone(book);
    next.cashEntries = next.cashEntries.filter(entry => entry.id !== original.id);
    persist(next);
    render();
    return t('已删除记录。');
  },null,true),'text-button danger-text'));
  const form = task(original ? (transfer ? t('编辑转账') : t('编辑收入')) : t('账户转账'),'',transfer ? t('保存转账') : t('保存收入'),() => {
    const account = findAccount(from.input.value);
    const destination = findAccount(to.input.value);
    if (!account || (transfer && (!destination || destination.id === account.id))) throw new Error(t('请选择两个不同的账户。'));
    const date = time.value.replace(' ','T').slice(0,10);
    if (!LedgerAnalysis.dateIndex(date,date.slice(0,7)) || time.value > Ledger.timestamp().replace(' ','T')) throw new Error(t('请选择不晚于当前的入账时间。'));
    const next = clone(book);
    const sent = parseAccountAmount(amount.input.value,account.currency);
    const detail = transfer ? {toAccountId:destination.id, ...exchange.record(sent)} :
      {category:category.input.value,sub:subcategory.input.value};
    const entry = {id:original?.id ?? recordId(),kind,accountId:account.id,time:time.value.replace('T',' '),
      amount:sent,note:note.value.trim(),...detail};
    if (original) next.cashEntries[next.cashEntries.findIndex(item => item.id === original.id)] = entry;
    else next.cashEntries.push(entry);
    persist(next);
    render();
    return transfer ? t('已保存转账。') : t('已保存收入。');
  },fields);
  if (transfer) {
    const error = form.querySelector('.form-error');
    form.addEventListener('input', () => { error.hidden = true; });
  }
}

function movementAmount(tag, amount, currency, role, showCode = false) {
  const sign = amount === 0 ? '' : role === 'income' ? '+' : '−';
  const value = node(tag, sign + accountMoney(amount, currency) + (showCode ? ' ' + currency : ''), 'money-movement');
  value.dataset.moneyRole = amount === 0 ? 'net' : role;
  return value;
}

function exchangeField(amount, original) {
  const panel = node('section', null, 'exchange-field');
  const market = node('div', null, 'exchange-reference');
  const rateLabel = node('label');
  const rateTitle = node('span');
  const rateInput = node('input');
  rateInput.inputMode = 'decimal';
  rateInput.setAttribute('aria-describedby', 'exchange-limit');
  rateInput.maxLength = 19;
  rateLabel.append(rateTitle, rateInput);
  const limit = node('p', null, 'field-tip');
  limit.id = 'exchange-limit';
  const preview = node('div', null, 'exchange-result');
  const previewLabel = node('span');
  const previewValue = node('strong', '—', 'money-movement');
  previewValue.setAttribute('aria-live','polite');
  preview.append(previewLabel, previewValue);
  panel.append(market, rateLabel, limit, preview);

  const formatRate = value => formatNumber(value, LedgerFx.precisions);
  const adjustment = formatNumber(LedgerFx.allowedPercent / 100, {style:'percent'});
  const pairKey = (from,to) => from + '>' + to;
  const originalPair = original?.exchange && pairKey(
    book.accounts.find(account => account.id === original.accountId)?.currency,
    book.accounts.find(account => account.id === original.toAccountId)?.currency);
  let pair = '';
  let source, target, quote, minimum, maximum;

  function inputRate() {
    const value = normalizeDecimal(rateInput.value);
    return /^(?:\d{1,8}(?:\.\d{1,9})?|\.\d{1,9})$/.test(value) ? Number(value) : NaN;
  }

  function record(sent) {
    if (!pair) return {};
    if (!quote) throw new Error(t('该币种组合暂无参考汇率。'));
    const rate = inputRate();
    if (!LedgerFx.allows(rate, quote.rate)) throw new Error(t('汇率须在 {0} 至 {1} 之间。', formatRate(minimum), formatRate(maximum)));
    const received = LedgerFx.received(sent, rate, Ledger.currencyDigits(target));
    if (!received) throw new Error(t('兑换后的金额低于该币种的最小记账单位。'));
    if (received > Ledger.MAX) throw new Error(t('金额超出可记录范围。'));
    return {exchange:{received, rate, reference:quote}};
  }

  function showPreview() {
    let result = '—';
    const invalidRate = Boolean(quote && rateInput.value.trim() && !LedgerFx.allows(inputRate(), quote.rate));
    rateInput.setAttribute('aria-invalid', String(invalidRate));
    try {
      if (quote && !invalidRate && amount.input.value.trim()) {
        const {exchange} = record(parseAccountAmount(amount.input.value,source));
        result = '+' + accountMoney(exchange.received,target);
      }
    } catch { /* Keep the preview empty until both values are valid. */ }
    previewValue.textContent = result;
    previewValue.dataset.moneyRole = result === '—' ? 'net' : 'income';
  }

  function sync(from, to) {
    source = from;
    target = to;
    const nextPair = from && to && from !== to ? pairKey(from,to) : '';
    panel.hidden = !nextPair;
    amount.label.firstChild.data = nextPair ? t('转出金额（{0}）',from) : t('金额');
    if (!nextPair) {
      pair = '';
      quote = null;
      return;
    }
    if (pair !== nextPair) {
      pair = nextPair;
      const previous = pair === originalPair ? original.exchange : null;
      quote = previous?.reference ?? LedgerFx.reference(from,to);
      rateInput.value = quote ? formatRate(previous?.rate ?? quote.rate) : '';
    }
    rateInput.disabled = !quote;
    rateTitle.textContent = t('汇率（{0} → {1}）',from,to);
    previewLabel.textContent = t('预计到账（{0}）',to);
    if (quote) {
      ({minimum,maximum} = LedgerFx.bounds(quote.rate));
      market.replaceChildren(node('span',t('参考汇率')),
        node('strong','1 ' + from + ' = ' + formatRate(quote.rate) + ' ' + to),
        node('small',LedgerFx.source + ' · ' + localDate(quote.date)));
      limit.textContent = t('允许范围 {0}–{1}（±{2}）',formatRate(minimum),formatRate(maximum),adjustment);
    } else {
      market.textContent = t('该币种组合暂无参考汇率。');
      limit.textContent = '';
    }
    showPreview();
  }

  rateInput.addEventListener('input',showPreview);
  amount.input.addEventListener('input',showPreview);
  return {panel, sync, record};
}

function renderBudget(rec) {
  const st = Ledger.stats(rec);
  const goal = Ledger.goalPressure(rec.target, st.spent);
  const hasGoal = goal.state !== 'unset';
  if (activeView === 'summary') {
    renderOverviewMetrics(rec, st);
  }
  const targetAction = hasGoal ? t('调整目标') : t('设置目标');
  $('target-settings').querySelector('span').textContent = targetAction;
  $('budget-value').textContent = money(st.budget);
  $('settings-balance').textContent = money(st.balance);
  $('settings-net-metric').dataset.moneyRole = st.balance < 0 ? 'debt' : 'budget';
  $('surplus-value').textContent = money(rec.surplus);
  $('debt-value').textContent = money(rec.debt);
  $('penalty-value').textContent = money(rec.penalty);
  $('budget-breakdown').textContent = t('预算用于提示，超支仍可记账。已增加预算 {0}。', money(rec.extra));
  if (activeView !== 'summary') return;
  renderGoal(rec, st, goal, hasGoal, targetAction);
}

function renderOverviewMetrics(rec, st) {
  const report = LedgerAnalysis.report(book, selectedMonth, observedDay);
  const yuanAccounts = new Set(book.accounts.filter(account => account.currency === 'CNY').map(account => account.id));
  const income = book.cashEntries.reduce((total, entry) => total +
    (entry.kind === 'income' && entry.time.startsWith(selectedMonth + '-') && entry.time.slice(0,10) <= observedDay && yuanAccounts.has(entry.accountId) ? entry.amount : 0), 0);
  const cash = overviewScope === 'cash';
  $('trend-personal-total').hidden = !cash;
  const cashPaid = cash ? rec.expenses.reduce((sum, expense) => {
    const day = LedgerAnalysis.calendarDay(expense, selectedMonth);
    return yuanAccounts.has(expense.accountId) && day && day <= observedDay ? sum + (expense.purchase?.paid ?? expense.amount) : sum;
  }, 0) : 0;
  $('overview-spent-label').textContent = cash ? t('账户实付') : t('本人支出');
  $('overview-income-label').textContent = cash ? t('账户实收') : t('人民币收入');
  $('overview-net-label').textContent = cash ? t('实收实付差额') : t('收支差额');
  $('overview-cash-note').hidden = !cash;
  if (!cash) $('overview-cash-note').open = false;
  const net = income - (cash ? cashPaid : st.spent);
  const overviewValues = [['overview-spent', cash ? cashPaid : st.spent], ['overview-income', income],
    ['overview-net', net], ['overview-due-value', report.totalOutstanding]];
  const longestValue = Math.max(...overviewValues.map(([id, amount]) => {
    const text = money(amount);
    $(id).textContent = text;
    return text.length;
  }));
  document.querySelector('.overview-highlights').style.setProperty('--amount-length', longestValue);
  $('overview-net-metric').dataset.moneyRole = net < 0 ? 'debt' : net > 0 ? 'income' : 'net';
  budgetPane.closest('.insight-side').querySelector('.composition-panel').hidden = st.spent === 0;
  renderComposition(report.categories, st.spent);
  renderTrendWindow();
}

function renderGoal(rec, st, goal, hasGoal, targetAction) {
  budgetPane.dataset.goalState = goal.state;
  $('goal-state').textContent = t(goalLabels[goal.state]);
  $('spending-cap').hidden = $('goal-state').hidden = !hasGoal;
  $('set-target').textContent = targetAction;
  $('goal-caption').textContent = !hasGoal ? t('未设置') : goal.gap > 0 ? t('还剩 {0}', money(goal.gap)) :
    goal.gap === 0 ? t('已达到目标金额') : t('超出目标 {0}', money(-goal.gap));
  $('goal-caption').dataset.moneyRole = !hasGoal ? '' : goal.gap <= 0 ? 'debt' : 'budget';
  $('goal-caption').hidden = !hasGoal;
  $('balance').textContent = money(st.balance);
  const track = $('budget-track');
  track.hidden = st.budget <= 0;
  track.dataset.over = String(st.balance < 0);
  track.style.setProperty('--remaining', st.budget > 0 ? Math.max(0,Math.min(1,st.balance/st.budget)) : 0);
  $('spent').textContent = money(st.spent);
  const percent = displayPercent(goal.percent);
  $('usage').hidden = !hasGoal;
  $('usage').textContent = percent;
  $('map-scale').hidden = !hasGoal;
  $('goal-meter').setAttribute('aria-valuenow', Math.round(ratio(st.spent, rec.target) * 100));
  $('goal-meter').setAttribute('aria-valuetext', t('已用 {0}，目标 {1}，{2}', percent, money(rec.target), t(goalLabels[goal.state])));
  $('track-spent').style.transform = 'scaleX(' + ratio(st.spent, rec.target) + ')';
  $('spending-cap').textContent = hasGoal ? money(rec.target) : '—';
  $('budget-state').textContent = st.balance < 0 ? t('已超支，仍可记账') : rec.debt || rec.surplus ? t('含上期结转') : '';
  $('budget-state').hidden = !$('budget-state').textContent;
  $('balance').closest('.summary-balance').dataset.moneyRole = st.balance < 0 ? 'debt' : 'budget';
}

function displayPercent(percent) {
  return localPercent(Math.floor(percent * 10) / 10);
}

function expenseStamp(expense) {
  if (expense.date && !editableTime(expense)) return expense.date;
  return expense.time.replace(/^(\d{4}-\d{2}-\d{2})T/, '$1 ');
}

function sortedItems(items, sort, ascending, limit = 0) {
  const direction = ascending ? 1 : -1;
  const key = item => ({item, day:item.day ?? LedgerAnalysis.calendarDay(item.expense, item.month), stamp:expenseStamp(item.expense)});
  const compare = (a, b) => {
    const newest = b.day.localeCompare(a.day) || b.stamp.localeCompare(a.stamp) ||
      b.item.month.localeCompare(a.item.month) || b.item.index - a.item.index;
    if (sort === 'amount') return direction * (a.item.expense.amount - b.item.expense.amount) || newest;
    return a.day && b.day ? -direction * newest : newest;
  };
  if (!limit) return items.map(key).sort(compare).map(({item}) => item);
  const keyed = [];
  for (const item of items) {
    const candidate = key(item);
    if (keyed.length === limit && compare(candidate, keyed[keyed.length - 1]) >= 0) continue;
    keyed.push(candidate);
    keyed.sort(compare);
    if (keyed.length > limit) keyed.pop();
  }
  return keyed.map(({item}) => item);
}

function paymentNotes(expense) {
  const p = expense.purchase;
  if (!p) return [];
  const parts = [];
  const foreign = expense.foreignPayment;
  if (foreign) {
    const account = book.accounts.find(item => item.id === expense.accountId);
    if (account) parts.push(t('原币实付 {0}', accountMoney(foreign.purchase.paid,account.currency) + ' ' + account.currency));
  }
  if (p.method === 'aa') parts.push((p.people ? t('{0} 人 · ', p.people) : '') + t('整单 {0}', money(p.paid)));
  if (p.method === 'proxy-pay') {
    parts.push(t('垫付 {0}', money(p.paid)));
    if (Ledger.advanceReceived(p) > 0) parts.push(t('已收 {0}', money(Ledger.advanceReceived(p))));
  }
  if (p.reference != null) parts.push(t('参考 {0}', money(p.reference)));
  if (p.discount?.kind === 'half') parts.push(t('半价券'));
  if (p.discount?.kind === 'rate') parts.push(t('{0} 折', p.discount.value / 100, formatNumber((1000 - p.discount.value) / 1000, {style:'percent', maximumFractionDigits:1})));
  if (p.discount?.kind === 'minus') parts.push(t('减 {0}', money(p.discount.value)));
  return parts;
}

function expenseTags(expense) {
  if (!expense.tagIds?.length) return [];
  return book.tags.filter(tag => expense.tagIds.includes(tag.id));
}

function expenseStates(expense, rec) {
  const result = [];
  const p = expense.purchase;
  if (p?.method === 'aa') result.push({name: t('AA'), color: 'blue'});
  if (p?.method === 'proxy-pay') {
    const payment = expense.foreignPayment?.purchase ?? p;
    const due = Ledger.advanceDue(payment);
    result.push({name: due === 0 ? t('垫付已收回') : due < payment.paid ? t('垫付部分收回') : t('垫付待收回'),
      color: due === 0 ? 'jade' : 'amber', moneyRole: due === 0 ? 'income' : 'due'});
  }
  else if ((p?.paid ?? expense.amount) === 0) result.push({name: t('免单'), color: 'jade'});
  if (p?.method === 'proxy-buy') result.push({name: t('请人代购'), color: 'plum'});
  if (p?.reference != null) {
    const basis = p.reference;
    const label = t('参考价');
    if (p.paid !== basis) result.push({name:p.paid < basis ? t('低于{0}', label) : t('高于{0}', label), color:p.paid < basis ? 'jade' : 'amber'});
  }
  const large = Ledger.largeExpenseThreshold(book.largeExpense, rec.target);
  if (expense.amount >= large) result.push({name: t('大额'), color: 'clay'});
  return result;
}

function applyTagColor(el, color) {
  const normalized = Ledger.normalizeTagColor(color);
  el.dataset.color = normalized ?? 'gray';
  if (normalized?.startsWith('#')) el.style.setProperty('--tag-color', normalized);
  else el.style.removeProperty('--tag-color');
}

function applyChip(el, tag, kind = 'tag') {
  el.classList.add('tag-chip');
  applyTagColor(el, tag.color);
  el.dataset.kind = kind;
  if (tag.moneyRole) el.dataset.moneyRole = tag.moneyRole;
  return el;
}

function subcategoryChip(category, sub) {
  return applyChip(node('span', subcategoryName(category, sub)), {color:Ledger.subcategoryColor(sub)}, 'subcategory');
}

function showPickedCount() {
  const count = $('picked-count');
  count.hidden = pickedTags.size === 0;
  count.textContent = pickedTags.size ? t('已选 {0} 个', pickedTags.size) : '';
}

function renderEntryTags() {
  const list = $('entry-tags');
  const labels = book.tags.filter(tag => !tag.archived || pickedTags.has(tag.id));
  const query = $('entry-tag-search').value.trim().toLocaleLowerCase(locale());
  $('entry-tag-search-wrap').hidden = labels.length <= 8 && !query;
  const tags = labels.filter(tag => matchesText(query, tag.name, tagName(tag))).map(tag => {
    const btn = applyChip(button(tagName(tag), () => {
      if (pickedTags.has(tag.id)) pickedTags.delete(tag.id);
      else pickedTags.add(tag.id);
      btn.setAttribute('aria-pressed', String(pickedTags.has(tag.id)));
      showPickedCount();
    }, ''), tag);
    btn.setAttribute('aria-pressed', String(pickedTags.has(tag.id)));
    if (tag.archived) btn.title = t('已停用，可从本笔移除');
    return btn;
  });
  list.replaceChildren(...tags);
  if (!tags.length && query) list.append(node('p', t('没有匹配的标签'), 'field-tip'));
  showPickedCount();
}

function renderTagFilter(items) {
  const filter = $('tag-filter');
  const previous = filter.value;
  const used = new Set();
  if (book.tags.some(tag => tag.archived)) {
    for (const {expense} of items) for (const id of expense.tagIds ?? []) used.add(id);
  }
  const labels = book.tags.filter(tag => !tag.archived || used.has(tag.id));
  filter.replaceChildren(new Option(t('全部标签'), ''), ...labels.map(tag => new Option(tagName(tag), tag.id)));
  if (labels.some(tag => tag.id === previous)) filter.value = previous;
  filter.hidden = labels.length === 0;
  return filter.value;
}

function saveRecovery(index, month, recovered) {
  const status = $('transactions-status');
  const next = clone(book);
  const item = next.months[month]?.expenses[index];
  const payment = item?.foreignPayment;
  const purchase = payment?.purchase ?? item?.purchase;
  if (purchase?.method !== 'proxy-pay') throw new Error(t('这笔记录已变更，请刷新后重试。'));
  if (recovered > purchase.paid) throw new Error(t('累计已收金额不能超过原垫付款。'));
  purchase.recovered = recovered;
  purchase.reimbursed = recovered === purchase.paid;
  const currency = book.accounts.find(account=>account.id === item.accountId)?.currency ?? 'CNY';
  if (payment) item.purchase = Ledger.convertPurchase(purchase,currency,payment.rate);
  persist(next);
  if (month === selectedMonth && isCurrent() && editing === index) $('reimbursed').checked = purchase.reimbursed;
  render();
  if (activeView === 'ledger') {
    requestAnimationFrame(() => $('expenses-body').querySelector(
      '[data-reimbursement="' + index + '"][data-month="' + month + '"]')?.focus());
  }
  status.textContent = purchase.reimbursed ? t('垫付款已全部收回') : t('垫付款仍待收 {0}', accountMoney(Ledger.advanceDue(purchase),currency));
  notify(status.textContent);
}

function openRecovery(index, month = selectedMonth) {
  const item = book.months[month]?.expenses[index];
  const purchase = item?.foreignPayment?.purchase ?? item?.purchase;
  if (purchase?.method !== 'proxy-pay') return;
  const currency = book.accounts.find(account=>account.id === item.accountId)?.currency ?? 'CNY';
  const digits = Ledger.currencyDigits(currency);
  const field = moneyField(t('累计已收回（{0}）',currency), Ledger.advanceReceived(purchase), amountInput(0,digits));
  if (digits === 0) {
    field.input.inputMode = 'numeric';
    if (field.input.value) field.input.value = amountInput(Ledger.advanceReceived(purchase),digits);
  }
  field.input.id = 'recovery-amount';
  field.input.required = true;
  task(t('记录垫付款收回'), t('原垫付 {0}', accountMoney(purchase.paid,currency)),
    t('保存收回金额'), () => {
      saveRecovery(index, month, parseAccountAmount(field.input.value,currency,true));
      return '';
    }, field.label);
}

// Keep one search index, scoped to the current sort, book snapshot and locale.
function searchIndex(items) {
  const names = new Map();
  const format = new Intl.NumberFormat(locale(), {style:'currency', currency:'CNY', currencyDisplay:'narrowSymbol'}).format;
  return items.map(({expense:e}) => {
    const key = JSON.stringify([e.category,e.sub]);
    if (!names.has(key)) names.set(key, [e.category, e.sub, categoryName(e.category), subcategoryName(e.category,e.sub)].join('\n').toLowerCase());
    return [e.note?.toLowerCase() ?? '', names.get(key), format(e.amount/100)];
  });
}

function renderTable() {
  const recent = activeView === 'summary';
  const annual = !recent && calendarPeriod === 'year';
  const term = $('expense-search').value.trim().toLocaleLowerCase(locale());
  const selection = recent ? '' : ledgerDateFilter();
  const range = recent ? null : currentExpenseScope();
  const restrictRecent = !recent && isRecentLedgerScope();
  const query = JSON.stringify(recent ? ['recent', observedDay] : [range.key, expenseSort, expenseSortAscending,
    restrictRecent || expenseHistory ? observedDay : '']);
  if (expenseOrder?.book !== book || expenseOrder.query !== query) {
    let items = recent ? LedgerAnalysis.timelineExpenses(book, timelineWindow()) : range.items;
    if (restrictRecent) {
      const window = timelineWindow();
      items = items.filter(({expense, month}) => LedgerAnalysis.matchesTimeline(LedgerAnalysis.calendarDay(expense, month), window));
    }
    expenseOrder = {book, query, items:sortedItems(items, recent ? 'time' : expenseSort, !recent && expenseSortAscending, recent ? recentBillLimit : 0)};
  }
  const scoped = expenseOrder.items;
  const rebuildFilters = !recent && (expenseOrder.locale !== locale() || expenseOrder.category !== reportCategory);
  if (rebuildFilters) {
    expenseOrder.locale = locale();
    expenseOrder.category = reportCategory;
    expenseOrder.search = null;
    const groups = new Map();
    for (const {expense} of scoped) {
      const {key, name} = LedgerAnalysis.expenseGroup(expense);
      groups.set(key, name);
    }
    if (reportCategory && !groups.has(reportCategory)) groups.set(reportCategory, reportCategory);
    const options = [...groups].sort(([, a], [, b]) => categoryName(a).localeCompare(categoryName(b), locale()));
    const filter = $('category-filter');
    filter.replaceChildren(new Option(t('全部分类'), ''), ...options.map(([key, name]) => new Option(categoryName(name), key)));
    filter.value = reportCategory;
  }
  const tagId = recent ? '' : rebuildFilters ? renderTagFilter(range.all) : $('tag-filter').value;
  const tools = $('ledger-tools');
  const filterFocused = tools.contains(document.activeElement);
  const filtered = !recent && Boolean(reportCategory || term || tagId);
  const toggle = $('toggle-filters');
  const compact = !recent && !$('calendar-view').hidden;
  toggle.hidden = !compact || !scoped.length || filtered;
  tools.hidden = recent || (!filtered && (!scoped.length || (compact && toggle.getAttribute('aria-expanded') !== 'true')));
  if (tools.hidden && filterFocused) $('transactions-heading').focus({preventScroll:true});
  const textTags = term ? new Set(book.tags.filter(tag => matchesText(term, tag.name, tagName(tag))).map(tag => tag.id)) : null;
  if (term && !recent) expenseOrder.search ??= searchIndex(scoped);
  const matches = !filtered ? scoped : scoped.filter(({expense}, index) => {
    if (reportCategory && LedgerAnalysis.expenseGroup(expense).key !== reportCategory) return false;
    if (tagId && !expense.tagIds?.includes(tagId)) return false;
    return !term || expenseOrder.search[index].some(text => text.includes(term)) ||
      expense.tagIds?.some(id => textTags.has(id));
  });
  if (recent) {
    $('expense-pages').hidden = true;
    renderExpensePage(matches);
  } else {
    const pageKey = JSON.stringify([query, reportCategory, tagId, term]);
    if (pageKey !== expensePageKey) expensePager.page = 0;
    expensePageKey = pageKey;
    renderExpensePage(pageItems(expensePager, matches));
  }
  const byDay = selection && selection !== 'undated';
  $('empty-state').textContent = !recent && (reportCategory || tagId || term) ? t('没有找到符合条件的账单')
    : expenseHistory && !recent ? t('所选时间范围内没有历史账单') : recent || restrictRecent ? t('最近 14 天暂无账单')
    : byDay ? t('这天还没有记录') : annual ? t('这一年还没有记录') : t('本月还没有记录');
  const calendarReadout = compact && !annual && !restrictRecent;
  if (calendarReadout) {
    const pending = range.items.reduce((sum, {expense}) => sum + Ledger.advanceDue(expense.purchase), 0);
    const spent = range.items.reduce((sum, {expense}) => sum + expense.amount, 0);
    const income = selection ? calendarIncome().get(selection) : periodIncome(selectedMonth);
    const output = $('calendar-selection-meta');
    const count = range.items.length + (income?.count ?? 0);
    output.hidden = !count || filtered;
    showExpenseTotals(output, count, selection && spent ? spent : null, pending || null);
    if (selection && income?.count) {
      const flow = flowLabels(income, spent);
      const received = node('span', flow.income);
      received.dataset.moneyRole = 'income';
      const net = income.amount - spent;
      const netLabel = node('span', flow.net);
      netLabel.dataset.moneyRole = net < 0 ? 'spend' : net > 0 ? 'income' : 'net';
      output.append(document.createTextNode(' · '),received,document.createTextNode(' · '),netLabel);
      if (income.estimated) output.title = t('外币收入按内置参考汇率折算为人民币。');
      else output.removeAttribute('title');
    } else output.removeAttribute('title');
  }
  const summary = $('transaction-count');
  summary.hidden = recent || (!filtered && (calendarReadout || !matches.length));
  if (!summary.hidden) {
    const pending = matches.reduce((sum, {expense}) => sum + Ledger.advanceDue(expense.purchase), 0);
    const spent = matches.reduce((sum, {expense}) => sum + expense.amount, 0);
    const count = filtered ? matches.length + ' / ' + scoped.length : matches.length;
    showExpenseTotals(summary, count, filtered || expenseHistory ? spent : null, pending || null);
  } else summary.textContent = '';
}

function renderExpensePage(items = pageItems(expensePager)) {
  const rows = items.map(({expense, index, month}) => {
    const row = node('tr');
    const actions = node('td');
    const change = button(t('编辑'), () => leaveEdit(() => {
      viewMonth(month, false);
      edit(index);
    }), 'text-button edit-row');
    change.dataset.editIndex = String(index);
    change.dataset.month = month;
    change.setAttribute('aria-label', t('编辑 {0}', (expense.note || categoryName(expense.category)).slice(0, 32)));
    actions.append(change);
    const category = categoryName(expense.category);
    const detail = node('td', expense.note ||
      (expense.purchase?.method && expense.purchase.method !== 'self' ? t(paymentLabels[expense.purchase.method]) : category));
    const notes = paymentNotes(expense);
    if (category && detail.textContent !== category) notes.unshift(category);
    if (notes.length) detail.append(node('small', notes.join(' · '), 'expense-detail'));
    const stamp = expenseStamp(expense);
    if (stamp) detail.append(node('small', /^\d{4}-\d{2}-\d{2}/.test(stamp) ? shortDate(stamp.slice(0,10)) + (stamp.length > 10 ? ' ' + localTime(stamp) : '') : stamp, 'expense-mobile-time'));
    const chips = node('div', null, 'tag-list expense-chips');
    const tags = expenseTags(expense);
    if (expense.sub && !tags.some(tag => tag.name === expense.sub)) chips.append(subcategoryChip(expense.category, expense.sub));
    for (const tag of tags) chips.append(applyChip(node('span', tagName(tag)), tag));
    for (const state of expenseStates(expense, book.months[month])) {
      chips.append(applyChip(node('span', state.name), state, 'state'));
    }
    if (chips.childElementCount) detail.append(chips);
    if (expense.purchase?.method === 'proxy-pay') {
      const reimburse = button(Ledger.advanceDue(expense.foreignPayment?.purchase ?? expense.purchase) ? t('记录收回') : t('更正收回'),
        () => openRecovery(index, month), 'text-button reimburse-row');
      reimburse.dataset.reimbursement = String(index);
      reimburse.dataset.month = month;
      detail.append(reimburse);
    }
    const date = node('td', displayTime(stamp) || '—');
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(stamp)) {
      const time = node('time');
      time.dateTime = stamp.replace(' ', 'T');
      time.append(node('span', localDate(stamp.slice(0, 10))), document.createTextNode(' '), node('span', localTime(stamp)));
      date.replaceChildren(time);
    }
    const amount = movementAmount('td', expense.amount, 'CNY', 'spend');
    amount.classList.add('expense-amount');
    row.append(date, detail, amount, actions);
    return row;
  });
  $('expenses-body').replaceChildren(...rows);
  $('expenses-table').hidden = !items.length;
  $('empty-state').hidden = items.length > 0;
}

function showExpenseTotals(container, count, spent, due) {
  container.replaceChildren(document.createTextNode(countEntries(count)));
  for (const [label, amount, role] of [[t('我的支出'), spent, 'spend'], [t('待收'), due, 'due']]) {
    if (amount == null) continue;
    const value = node('span', label + ' ' + (container.id === 'calendar-selection-meta' && role === 'spend' ? '−' : '') + money(amount));
    value.dataset.moneyRole = role;
    container.append(document.createTextNode(' · '), value);
  }
}

const wheelColors = ['--wheel-1', '--wheel-2', '--wheel-3', '--wheel-4', '--wheel-5', '--wheel-tail'];

function renderLedgerWheel() {
  if ($('ledger-wheel').hidden) return;
  const scope = currentExpenseScope();
  const legend = $('ledger-wheel-legend');
  if (scope === wheelScope) {
    for (const row of legend.querySelectorAll('button')) row.setAttribute('aria-pressed', String(reportCategory === row.dataset.category));
    return;
  }
  wheelScope = scope;
  const categories = LedgerAnalysis.categoryTotals(scope.items.map(({expense}) => expense));
  const total = categories.reduce((sum, {amount}) => sum + amount, 0);
  const amounts = categories.filter(({amount}) => amount > 0).map(({amount}) => amount);
  const segments = amounts.slice(0, wheelColors.length - 1);
  if (amounts.length >= wheelColors.length) segments.push(total - segments.reduce((sum, amount) => sum + amount, 0));
  $('ledger-wheel-scope').textContent = scope.label;
  const totalLabel = $('ledger-wheel-total');
  const totalText = money(total);
  totalLabel.textContent = totalText;
  totalLabel.style.setProperty('--wheel-total-length', totalText.length);
  $('ledger-wheel-empty').hidden = Boolean(total);
  $('ledger-wheel-plot').toggleAttribute('data-empty', !total);
  $('export-image').setAttribute('aria-label', t('导出{0}支出占比图', scope.label));
  $('export-image').title = t('导出 PNG · {0}', scope.label);
  let start = 0;
  const stops = segments.map((amount, index) => {
    const end = index === segments.length - 1 ? 100 : start + amount / total * 100;
    const gap = segments.length > 1 ? Math.min(.55, (end - start) * .25) : 0;
    const color = `var(${wheelColors[index]})`;
    const stop = `${color} ${start}% ${end - gap}%` + (gap ? `, transparent ${end - gap}% ${end}%` : '');
    start = end;
    return stop;
  });
  $('ledger-wheel-plot').style.setProperty('--wheel-fill', stops.length ? 'conic-gradient(' + stops.join(',') + ')' : 'var(--field)');
  const focused = legend.contains(document.activeElement) ? document.activeElement.dataset.category : null;
  const scrollTop = legend.scrollTop;
  legend.replaceChildren(...categories.map(({name, amount, count, key = name}, index) => {
    const item = node('li');
    const row = button('', () => selectExpenseCategory(reportCategory === key ? '' : key), 'wheel-row');
    row.dataset.category = key;
    row.setAttribute('aria-pressed', String(reportCategory === key));
    const dot = node('i');
    dot.style.backgroundColor = amount ? `var(${wheelColors[Math.min(index, wheelColors.length - 1)]})` : 'var(--line)';
    dot.setAttribute('aria-hidden', 'true');
    const label = node('span', categoryName(name));
    label.append(node('small', countEntries(count), 'wheel-category-count'));
    const share = ratio(amount, total) * 100;
    row.append(dot, label, node('small', share > 0 && share < .1 ? '<0.1%' : localPercent(share)), node('strong', money(amount)));
    item.append(row);
    return item;
  }));
  legend.scrollTop = scrollTop;
  if (focused) [...legend.querySelectorAll('button')].find(row => row.dataset.category === focused)?.focus({preventScroll:true});
}

function calendarIncome() {
  const {cashEntries, accounts} = book;
  if (calendarIncomeCache?.cashEntries !== cashEntries || calendarIncomeCache.accounts !== accounts) {
    calendarIncomeCache = {cashEntries, accounts, values:LedgerAnalysis.cashIncomeByDay(book)};
  }
  return calendarIncomeCache.values;
}

function periodIncome(period) {
  const days = calendarIncome();
  const periods = calendarIncomeCache.periods ??= new Map();
  if (!periods.has(period)) periods.set(period, LedgerAnalysis.periodIncome(days, period));
  return periods.get(period);
}

function flowLabels(income, spent) {
  const net = income.amount - spent;
  const prefix = income.estimated ? '≈' : '';
  return {
    income:t('收入 {0}', prefix + (income.amount > 0 ? '+' : '') + money(income.amount)),
    net:t('净额 {0}', prefix + (net > 0 ? '+' : '') + money(net)),
  };
}

function calendarAmount(value, estimated = false) {
  const prefix = (estimated ? '≈' : '') + (value > 0 ? '+' : value < 0 ? '−' : '');
  const magnitude = Math.abs(value);
  const full = node('span', prefix + money(magnitude), 'calendar-money-full');
  const compact = formatNumber(magnitude / 100, {notation:'compact', style:'currency', currency:'CNY',
    currencyDisplay:'narrowSymbol', minimumFractionDigits:0, maximumFractionDigits:1});
  const short = node('span', prefix + compact, 'calendar-money-short');
  const amount = node('span', null, 'calendar-day-amount money-movement');
  amount.dataset.moneyRole = value > 0 ? 'income' : value < 0 ? 'spend' : 'net';
  amount.setAttribute('aria-hidden','true');
  amount.append(full,short);
  return amount;
}

function renderCalendar({offset, days, undatedCount}) {
  // LedgerAnalysis returns a Monday-based offset. Align labels and cells together.
  const first = LedgerI18n.firstWeekday();
  offset = (offset + 8 - first) % 7;
  const weekdays = ['日','一','二','三','四','五','六'];
  [...$('calendar-weekdays').children].forEach((el,index) => {
    el.textContent = t(weekdays[(index + first) % 7]);
  });
  const undated = $('calendar-undated');
  undated.hidden = !undatedCount;
  undated.textContent = t('未归日 {0}', countEntries(undatedCount));
  undated.setAttribute('aria-pressed', String(calendarSelection === 'undated'));

  const grid = $('calendar-days');
  const incoming = calendarIncome();
  const hasDue = days.some(day => day.due > 0);
  $('calendar-footer').hidden = !hasDue && !undatedCount;
  $('calendar-legend').hidden = !hasDue;
  if (hasDue) grid.setAttribute('aria-describedby', 'calendar-legend');
  else grid.removeAttribute('aria-describedby');
  const focusedDate = grid.contains(document.activeElement) ? document.activeElement.dataset.date : '';
  const trailing = (7 - (offset + days.length) % 7) % 7;
  const neighbor = date => ({date, outside:true, spent:0, count:0, due:0});
  const before = Array.from({length:offset}, (_, index) => neighbor(LedgerCalendar.shiftDay(days[0].date, index - offset)));
  const lastDate = days[days.length - 1].date;
  const after = Array.from({length:trailing}, (_, index) => neighbor(LedgerCalendar.shiftDay(lastDate, index + 1)));
  const calendarCells = [...before, ...days, ...after];
  const tabDate = [focusedDate, calendarSelection, observedDay].find(date => date && calendarCells.some(day => day.date === date)) ?? days[0].date;
  const adjacentDays = new Map();
  for (const day of [...before, ...after]) {
    if (day.date) adjacentDays.set(day.date, day);
  }
  for (const month of new Set([...adjacentDays.keys()].map(date => date.slice(0,7)))) {
    for (const expense of book.months[month]?.expenses ?? []) {
      const day = adjacentDays.get(LedgerAnalysis.calendarDay(expense, month));
      if (!day) continue;
      day.count++;
      day.spent += expense.amount;
      day.due += Ledger.advanceDue(expense.purchase);
    }
  }
  const netFor = day => (incoming.get(day.date)?.amount ?? 0) - day.spent;
  const peak = Math.max(...days.map(day => Math.abs(netFor(day))));
  const cells = calendarCells.map(day => {
    if (!day.date) {
      const gap = node('span', null, 'calendar-gap');
      gap.setAttribute('aria-hidden', 'true');
      return gap;
    }
    const cell = button(null, () => selectCalendar(day.date), 'calendar-day');
    const almanac = localizedAlmanac(day.date);
    cell.dataset.date = day.date;
    if (day.outside) cell.dataset.outsideMonth = '';
    else if (netFor(day)) {
      cell.dataset.flow = netFor(day) < 0 ? 'out' : 'in';
      cell.style.setProperty('--day-share', Math.abs(netFor(day)) / peak);
    }
    cell.tabIndex = day.date === tabDate ? 0 : -1;
    cell.setAttribute('aria-pressed', String(day.date === calendarSelection));
    if (day.date === observedDay) cell.setAttribute('aria-current', 'date');
    const income = incoming.get(day.date);
    const count = day.count + (income?.count ?? 0);
    const detail = count ? countEntries(count) : t('无账单');
    const labels = almanac ? [almanac.lunar, ...almanac.festivals, almanac.term].filter(Boolean) : [];
    if (labels.length) cell.title = labels.join(' · ');
    cell.setAttribute('aria-label', [formatDate(day.date, {year:'numeric', month:'long', day:'numeric', weekday:'long'}), day.outside ? t('相邻月份') : '', ...labels, detail,
      day.spent ? t('支出 {0}', money(day.spent)) : '',
      income ? t('收入 {0}', (income.estimated ? '≈' : '') + money(income.amount)) : '',
      day.due ? t('待收垫付 {0}', money(day.due)) : ''].filter(Boolean).join(language() === 'zh-CN' ? '，' : ', '));
    const header = node('span', null, 'calendar-day-top');
    header.append(node('span', String(Number(day.date.slice(8))), 'calendar-day-number'));
    if (day.due) header.append(node('span', null, 'calendar-due-dot'));
    cell.append(header);
    if (almanac) {
      const caption = node('span', language() === 'zh-CN' && almanac.term || almanac.caption, 'calendar-lunar');
      caption.dataset.kind = almanac.term ? 'term' : almanac.festivals.length ? 'festival' : 'lunar';
      cell.append(caption);
    }
    if (day.spent || income) {
      const values = node('span',null,'calendar-day-movements');
      values.append(calendarAmount(netFor(day), income?.estimated));
      cell.append(values);
    }
    return cell;
  });
  grid.replaceChildren(...cells);
  if (focusedDate) grid.querySelector('[data-date="' + tabDate + '"]')?.focus({preventScroll: true});
}

function selectCalendar(selection) {
  if (selection.length === 10 && !selection.startsWith(selectedMonth + '-')) {
    jumpCalendar(selection, 'month', true);
    focusCalendarDate(selection);
    return;
  }
  const changed = selection !== calendarSelection;
  calendarSelection = selection;
  // A day tap changes only the selection and details, not the month's cells.
  const grid = $('calendar-days');
  const cell = selection.length === 10 && grid.querySelector('[data-date="' + selection + '"]:not([data-outside-month])');
  if (cell && activeView === 'ledger' && !$('calendar-view').hidden && calendarPeriod === 'month') {
    for (const day of grid.querySelectorAll('button')) {
      if (day.tabIndex === 0 && day !== cell) day.tabIndex = -1;
      if (day !== cell && day.getAttribute('aria-pressed') === 'true') day.setAttribute('aria-pressed','false');
    }
    cell.tabIndex = 0;
    cell.setAttribute('aria-pressed','true');
    $('calendar-undated').setAttribute('aria-pressed','false');
    renderPeriodButtons(false);
    $('transactions-status').textContent = '';
    renderView();
    renderTable();
    renderLedgerIncome();
  } else render();
  if (changed) animateChange($('calendar-selection-meta'), [{opacity:.74}, {opacity:1}], 140, 'ledger-calendar-readout');
}

function focusCalendarDate(date) {
  const grid = $('calendar-days');
  const cell = grid.querySelector('[data-date="' + date + '"]');
  if (!cell) return;
  grid.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
  cell.tabIndex = 0;
  cell.focus({preventScroll:true});
}

function calendarDate() {
  if (calendarSelection.startsWith(selectedMonth + '-')) return calendarSelection;
  return observedDay.startsWith(selectedMonth + '-') ? observedDay : selectedMonth + '-01';
}

function ledgerDateFilter() {
  return calendarPeriod === 'month' ? calendarSelection : '';
}

function isRecentLedgerScope() {
  const length = calendarPeriod === 'year' ? 4 : 7;
  return !expenseHistory && !ledgerDateFilter() &&
    selectedMonth.slice(0, length) === observedDay.slice(0, length);
}

function currentExpenseScope() {
  const key = JSON.stringify(expenseHistory ? [observedDay, expenseHistory.from, expenseHistory.to] : [selectedMonth, calendarPeriod, ledgerDateFilter()]);
  if (expenseScopeCache?.book === book && expenseScopeCache.key === key) return expenseScopeCache.scope;
  let scope;
  if (expenseHistory) {
    const {from, to} = expenseHistory;
    const items = LedgerAnalysis.timelineExpenses(book, timelineWindow(expenseHistory));
    const label = from && to ? t('{0} 至 {1}', localDate(from), localDate(to)) : from ? t('{0} 起', localDate(from)) : to ? t('截至 {0}', localDate(to)) : t('全部历史');
    const rangeKey = '历史' + (from ? '-起-' + from : '') + (to ? '-止-' + to : '');
    const fileKey = [t('历史'), from && t('起') + '-' + from, to && t('止') + '-' + to].filter(Boolean).join('-');
    scope = {items, all:items, label, key:rangeKey, fileKey};
  } else {
    const yearly = calendarPeriod === 'year';
    const date = ledgerDateFilter();
    const label = yearly ? localYear(selectedMonth.slice(0,4)) : date === 'undated'
      ? localMonth(selectedMonth) + ' · ' + t('未归日') : date ? localDate(date) : localMonth(selectedMonth);
    scope = {...LedgerAnalysis.expenseScope(book, selectedMonth, {yearly, date}), label};
    scope.fileKey = date === 'undated' && !yearly ? selectedMonth + '-' + t('未归日') : scope.key;
  }
  expenseScopeCache = {book, key, scope};
  return scope;
}

function jumpCalendar(date, period = calendarPeriod, selectDate = false) {
  const month = date.slice(0, 7);
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) || !LedgerAnalysis.dateIndex(date, month)) return;
  viewMonth(month, false);
  calendarPeriod = period;
  if (period === 'year') reportCategory = '';
  calendarSelection = selectDate ? date : '';
  render();
}

function periodStep(step) {
  if (calendarPeriod === 'year') {
    const year = Number(selectedMonth.slice(0, 4)) + step;
    return year < 1000 || year > 9999 ? '' : year + selectedMonth.slice(4) + '-01';
  }
  if (step < 0) return selectedMonth === '1000-01' ? '' : LedgerAnalysis.previousMonth(selectedMonth) + '-01';
  return selectedMonth === '9999-12' ? '' : Ledger.nextMonth(selectedMonth) + '-01';
}

function renderPeriodButtons(annual) {
  for (const item of document.querySelectorAll('button[data-period]')) {
    const returnToMonth = item.dataset.period === 'month' && !annual && Boolean(calendarSelection);
    item.setAttribute('aria-pressed', String(item.dataset.period === calendarPeriod && !returnToMonth));
    if (item.dataset.period === 'month') {
      const label = returnToMonth ? t('月 · 返回整月账单') : t('月 · 整月账单');
      item.setAttribute('aria-label', label);
      item.title = label;
      item.toggleAttribute('data-return-to-month', returnToMonth);
    }
  }
}

function renderPeriod(rec) {
  const year = selectedMonth.slice(0, 4);
  const annual = calendarPeriod === 'year';
  const calendar = ledgerDisplay === 'calendar';
  const yearMonths = annual ? Array.from({length: 12}, (_, index) => {
    const value = year + '-' + String(index + 1).padStart(2, '0');
    const expenses = book.months[value]?.expenses ?? [];
    return {value, count: expenses.length, spent: expenses.reduce((sum, item) => sum + item.amount, 0)};
  }) : [];
  const calendarData = annual ? null : LedgerAnalysis.calendar(rec, selectedMonth);
  if (calendarSelection === 'undated' && calendarData && !calendarData.undatedCount) calendarSelection = '';
  const spent = annual ? yearMonths.reduce((sum, item) => sum + item.spent, 0) : calendarData.spent;
  const period = annual ? year : selectedMonth;
  const heading = $('calendar-month');
  const changed = heading.dataset.period && heading.dataset.period !== period;
  heading.dataset.period = period;
  heading.textContent = annual ? localYear(year) : localMonth(selectedMonth);
  const income = periodIncome(period);
  const flow = flowLabels(income, spent);
  $('period-income').textContent = flow.income;
  $('period-net').textContent = flow.net;
  $('period-flow').title = income.estimated ? t('外币收入按内置参考汇率折算为人民币。') : '';
  if (changed) animateChange(heading, [
    {opacity:.55, transform:'translateY(5px)'}, {opacity:1, transform:'none'},
  ], 200, 'ledger-period-change');
  $('period-spending-label').textContent = annual ? t('全年我的支出') : t('全月我的支出');
  $('calendar-month-summary').textContent = money(spent);
  $('jump-years').hidden = !annual;
  $('jump-trigger-label').textContent = annual ? t('选年份') : t('选月份');
  $('jump-quick').hidden = annual;
  $('jump-year').value = year;
  for (const [id, step, label] of [['calendar-prev', -1, annual ? t('上一年') : t('上个月')],
    ['calendar-next', 1, annual ? t('下一年') : t('下个月')]]) {
    $(id).disabled = !periodStep(step);
    $(id).setAttribute('aria-label', label);
  }
  renderPeriodButtons(annual);
  for (const item of document.querySelectorAll('button[data-display]')) {
    item.setAttribute('aria-pressed', String(item.dataset.display === ledgerDisplay));
  }

  $('calendar-year').hidden = !annual;
  for (const id of ['calendar-weekdays', 'calendar-days']) $(id).hidden = annual;
  $('calendar-footer').hidden = true;
  if (!calendar) return;
  if (annual) {
    const peak = Math.max(0, ...yearMonths.map(item => item.spent));
    const lead = peak ? yearMonths.findIndex(item => item.spent === peak) : -1;
    $('year-chart-peak').textContent = peak ? t('统一刻度 · {0} 为满高', money(peak)) : t('全年暂无个人支出');
    $('year-months').replaceChildren(...yearMonths.map((item, index) => {
      const entry = button(null, () => jumpCalendar(item.value + '-01', 'month'), 'calendar-year-month');
      entry.dataset.month = item.value;
      if (item.value === observedDay.slice(0, 7)) entry.setAttribute('aria-current', 'date');
      entry.classList.toggle('is-leading', index === lead);
      const status = item.count ? countEntries(item.count) : item.value > observedDay.slice(0, 7) ? t('未到月份') : t('无记录');
      const plot = node('span', null, 'year-month-plot');
      const bar = node('span', null, 'year-month-bar');
      bar.style.setProperty('--portion', (ratio(item.spent, peak) * 100) + '%');
      if (item.spent) bar.classList.add('has-value');
      plot.setAttribute('aria-hidden', 'true');
      plot.append(bar);
      entry.append(node('strong', money(item.spent), 'year-month-amount'), plot,
        node('span', shortMonth(item.value), 'year-month-label'), node('small', status, 'year-month-count'));
      entry.setAttribute('aria-label', t('查看 {0} 账单，我的支出 {1}，{2}', localMonth(item.value), money(item.spent), status));
      return entry;
    }));
  } else renderCalendar(calendarData);
}

function navigateView(view) {
  const previous = activeView;
  activeView = view;
  notify('');
  render();
  if (previous !== view) window.scrollTo(0, 0);
  announceViewChange(previous);
}

function renderView() {
  const summary = activeView === 'summary';
  const ledger = activeView === 'ledger';
  const accounts = activeView === 'accounts';
  const settings = activeView === 'settings';
  $('main').dataset.activeView = activeView;
  $('page-title').textContent = summary ? t('概览') : ledger ? t('流水') : accounts ? t('账户') : t('设置');
  $('page-footer').hidden = !memoryOnly && !badBook;
  const oneMonth = $('month-select').options.length === 1;
  $('month-select').hidden = ledger || accounts || oneMonth;
  $('month-label').hidden = ledger || accounts || !oneMonth;
  const periodFilter = $('period-filter');
  const periodParent = settings ? $('settings-budget-header') : document.querySelector('.period-controls');
  if (periodFilter.parentElement !== periodParent) periodParent.append(periodFilter);
  $('settings-clock').hidden = !settings;
  const monthLabel = $('month-label').querySelector('time');
  monthLabel.dateTime = selectedMonth;
  monthLabel.textContent = $('month-select').selectedOptions[0]?.textContent ?? '';
  $('summary-view').hidden = !summary;
  const showCalendar = ledger && !expenseHistory && ledgerDisplay === 'calendar';
  $('ledger-period').hidden = !ledger || Boolean(expenseHistory);
  $('calendar-view').hidden = !showCalendar;
  $('ledger-wheel').hidden = !ledger || showCalendar;
  $('ledger-spread').dataset.display = showCalendar ? 'calendar' : 'list';
  $('ledger-spread').dataset.period = calendarPeriod;
  $('transactions-view').hidden = !ledger && !summary;
  $('settings-view').hidden = !settings;
  $('accounts-view').hidden = !accounts;
  $('accounts-toolbar').hidden = !accounts;
  const selection = ledgerDateFilter();
  const daySelected = selection.startsWith(selectedMonth + '-');
  $('ledger-period').dataset.period = calendarPeriod;
  $('calendar-selection-meta').hidden = true;
  const annual = calendarPeriod === 'year';
  const ledgerTitle = ledger && isRecentLedgerScope() ? t('最近账单') : annual ? t('全年账单') : daySelected ? t('{0}账单', shortDate(selection))
    : selection === 'undated' ? t('未归日账单') : t('全月账单');
  $('transactions-heading').textContent = summary ? t('最近账单') : expenseHistory ? t('历史账单') : ledgerTitle;
  const almanac = ledger && !expenseHistory && daySelected && calendarPeriod === 'month' ? localizedAlmanac(selection) : null;
  $('day-detail').hidden = !almanac;
  $('day-detail').textContent = almanac ? [almanac.lunar, ...almanac.festivals, almanac.term].filter(Boolean).join(' · ') : '';
  const canBackdate = ledger && !expenseHistory && daySelected && selection < observedDay;
  $('calendar-add').hidden = !canBackdate;
  $('expense-period').hidden = !summary && !(ledger && isRecentLedgerScope());
  renderHistory('expense', expenseHistory, !ledger);
  $('category-settings-count').textContent = t('{0} 个支出大类 · {1} 个收入大类', book.categories.length, book.incomeCategories.length);
  $('open-all-expenses').hidden = !summary;
  for (const control of document.querySelectorAll('[data-view]')) {
    if (control.dataset.view === activeView) control.setAttribute('aria-current', 'page');
    else control.removeAttribute('aria-current');
  }
}

function render() {
  $('transactions-status').textContent = '';
  $('export-status').textContent = '';
  optionList($('month-select'), ledgerMonths(selectedMonth), selectedMonth);
  for (const option of $('month-select').options) {
    option.textContent = localMonth(option.value);
  }
  const rec = book.months[selectedMonth] ?? Ledger.record();
  const historic = rec.expenses[editing];
  const writable = isCurrent() || Boolean(calendarEntryDate);
  $('entry-heading').textContent = editing == null ? t('记一笔') : t('编辑支出');
  $('edit-actions').hidden = editing == null;
  $('submit-label').textContent = editing == null ? t('保存这笔') : t('保存修改');
  observedDay = refreshClock().slice(0, 10);
  categories($('category').value, $('subcategory').value, historic);
  renderEntryTags();
  renderEntryAccount();
  if (entrySheet.open) renderCategoryPicker();
  for (const control of expenseForm.querySelectorAll('input,select,button')) {
    control.disabled = !writable && editing == null;
  }
  $('add-budget').disabled = !isCurrent();
  if (activeView === 'ledger' && !expenseHistory) renderPeriod(rec);
  renderView();
  if (activeView === 'accounts') renderAccounts();
  if (activeView === 'ledger' || activeView === 'summary') renderTable();
  renderLedgerIncome();
  renderLedgerWheel();
  if (activeView === 'summary' || activeView === 'settings') renderBudget(rec);
}

function renderLedgerIncome() {
  const section = $('ledger-income');
  section.hidden = true;
  if (activeView !== 'ledger' || reportCategory) return;
  const range = calendarPeriod === 'year' ? selectedMonth.slice(0,4) : ledgerDateFilter() || selectedMonth;
  const window = expenseHistory || isRecentLedgerScope() ? timelineWindow(expenseHistory) : null;
  const key = JSON.stringify([range, window]);
  if (incomeQuery?.book !== book || incomeQuery.key !== key) {
    if (incomeQuery?.key !== key) incomePager.page = 0;
    const entries = book.cashEntries.filter(entry => entry.kind === 'income' && (expenseHistory || entry.time.startsWith(range)) &&
      (!window || LedgerAnalysis.matchesTimeline(entry.time.slice(0, 10), window))).sort((a,b) => b.time.localeCompare(a.time));
    incomeQuery = {book, key, entries};
  }
  if (!incomeQuery.entries.length) return;
  renderIncomePage(pageItems(incomePager, incomeQuery.entries));
  section.hidden = false;
  if (!$('expense-search').value.trim() && !$('tag-filter').value) $('empty-state').hidden = true;
}

function renderIncomePage(entries = pageItems(incomePager)) {
  const rows = $('ledger-income-rows');
  rows.replaceChildren(...entries.map(entry => {
    const account = book.accounts.find(account => account.id === entry.accountId);
    const row = button('', () => openCashEntry('income',entry), 'account-activity-row');
    row.dataset.moneyRole = 'income';
    const category = categoryName(entry.category);
    const name = node('span',entry.note || category);
    name.append(node('small', [entry.note && category,displayTime(entry.time),account.name].filter(Boolean).join(' · ')));
    const chips = node('span', null, 'tag-list expense-chips');
    chips.append(subcategoryChip(entry.category, entry.sub || '未细分'));
    name.append(chips);
    row.append(name,movementAmount('strong', entry.amount, account.currency, 'income'));
    return row;
  }));
}

function showEntry() {
  refreshClock();
  renderCategoryPicker();
  if (!entrySheet.open) entrySheet.showModal();
  expenseForm.querySelector('.entry-body').scrollTop = 0;
  if (matchMedia('(max-width:690px)').matches) {
    $('cancel-edit').focus({preventScroll:true});
  } else $('amount').focus();
}

function openCalendarEntry() {
  const date = ledgerDateFilter();
  if (!date.startsWith(selectedMonth + '-') || date > Ledger.timestamp().slice(0, 10)) return;
  keepDraft();
  clearEntry();
  calendarEntryDate = date;
  const now = Ledger.timestamp();
  $('expense-date').value = date + 'T' + (now.startsWith(date) ? now.slice(11) : '12:00');
  restoreDraft();
  render();
  showEntry();
}

function editableTime(item) {
  if (!item || item.date && !item.time.startsWith(item.date + ' ') && !item.time.startsWith(item.date + 'T')) return '';
  return item.time.match(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/)?.[0].replace(' ', 'T') ?? '';
}

function expenseDestination(entered, existing, now) {
  const changed = Boolean(entered && entered !== editableTime(existing));
  const time = changed ? entered.replace('T', ' ') : existing?.time ?? now;
  return {changed, time, month: existing && !changed ? selectedMonth : time.slice(0, 7)};
}

function closeEntry() {
  const index = editing;
  leaveEdit(() => {
    keepDraft();
    clearEntry();
    restoreDraft();
    render();
    entrySheet.close();
    checkCalendar();
    if (index != null) focusLedgerRow(index);
  });
}

function edit(index) {
  const item = book.months[selectedMonth]?.expenses[index];
  if (!item) return;
  keepDraft();
  clearEntry();
  editing = index;
  pickedTags = new Set(item.tagIds ?? []);
  const purchase = item.foreignPayment?.purchase ?? item.purchase;
  const currency = book.accounts.find(account => account.id === item.accountId)?.currency ?? 'CNY';
  const digits = Ledger.currencyDigits(currency);
  $('amount').value = amountInput(purchase?.paid ?? item.amount,digits);
  $('note').value = item.note;
  $('expense-date').value = editableTime(item);
  if (purchase) {
    $('method').value = purchase.method;
    $('people').value = purchase.people ?? '';
    const equalShare = purchase.people && Math.round(purchase.paid / purchase.people);
    if (purchase.method === 'aa' && (purchase.manualShare || item.amount !== equalShare)) $('share').value = amountInput(item.amount);
    $('reimbursed').checked = purchase.reimbursed === true;
    if (purchase.reference != null) {
      $('reference').value = amountInput(purchase.reference,digits);
    }
    if (purchase.discount) {
      $('discount').value = purchase.discount.kind;
      $('discount-value').value = purchase.discount.value == null ? '' : purchase.discount.value / 100;
    }
  }
  renderEntryAccount(item.accountId ?? '');
  $('expense-options').open = Boolean(purchase);
  $('entry-tags-group').open = Boolean(pickedTags.size);
  categories(item.category, item.sub, item);
  feedback();
  updatePurchase();
  render();
  editSignature = entrySignature();
  showEntry();
}

function show(title, content) {
  $('dialog-title').textContent = title;
  dialogBody.replaceChildren(content);
  if (!dialog.open) dialog.showModal();
}

function task(title, message, actionLabel, action, input, caution = false, returnTo) {
  const form = node('form');
  if (message) form.append(node('p', message));
  if (input) form.append(input);
  const errorBox = node('p', '', 'form-error');
  errorBox.setAttribute('role', 'alert');
  errorBox.hidden = true;
  const controls = node('div', null, 'dialog-actions');
  const confirm = node('button', actionLabel, 'button ' + (caution ? 'button-danger' : 'button-primary'));
  confirm.type = 'submit';
  const cancel = button(t('取消'), returnTo ?? (() => dialog.close()), 'button button-outline');
  cancel.autofocus = caution;
  controls.append(cancel, confirm);
  form.append(errorBox, controls);
  form.addEventListener('submit', event => {
    event.preventDefault();
    try {
      const result = action();
      if (returnTo) returnTo();
      else dialog.close();
      if (entrySheet.open) feedback(result || '');
      else if (result) notify(result);
    } catch (error) {
      errorBox.textContent = errorText(error);
      errorBox.hidden = false;
    }
  });
  show(title, form);
  if (caution) cancel.focus();
  return form;
}

function remove(index) {
  const original = book.months[selectedMonth]?.expenses[index];
  if (!original) return;
  const name = (original.note || categoryName(original.category)).slice(0, 48);
  task(t('删除这笔记录？'), t('「{0}」 · 我的支出 {1}。', name, money(original.amount)), t('确认删除'), () => {
    if (!book.months[selectedMonth]?.expenses[index]) throw new Error(t('记录已变更，请重新打开。'));
    const next = clone(book);
    next.months[selectedMonth].expenses.splice(index, 1);
    Ledger.refreshFrom(next, selectedMonth);
    persist(next);
    clearEntry();
    restoreDraft();
    render();
    entrySheet.close();
    requestAnimationFrame(() => $('transactions-heading').focus());
    return t('已删除支出。');
  }, null, true);
}

function moneyField(labelText, value, placeholder) {
  const label = node('label', labelText);
  const input = node('input');
  input.inputMode = 'decimal';
  input.maxLength = 15;
  input.value = value > 0 ? amountInput(value) : '';
  input.placeholder = placeholder === '0.00' ? amountInput(0) : placeholder;
  label.append(input);
  return {label, input};
}

function openTarget() {
  const month = selectedMonth;
  const current = isCurrent();
  const record = book.months[month] ?? Ledger.record();
  const spent = Ledger.stats(record).spent;
  const field = moneyField(t('目标金额'), record.target, '0.00');
  field.input.id = 'target-amount';
  field.input.setAttribute('aria-describedby', 'target-input-help');
  const amountBlock = node('div', null, 'target-amount-block');
  field.label.htmlFor = field.input.id;
  const amountHeading = node('div', null, 'target-amount-heading');
  const info = node('details', null, 'inline-info');
  const infoTrigger = node('summary');
  infoTrigger.setAttribute('aria-label', t('目标金额说明'));
  infoTrigger.append(iconGraphic('info'));
  const amountInput = node('div', null, 'target-amount-input');
  const currency = node('span', '¥');
  currency.setAttribute('aria-hidden', 'true');
  amountInput.append(currency, field.input);
  const help = node('p', t('留空可关闭本期目标。'));
  help.id = 'target-input-help';
  info.append(infoTrigger, help);
  amountHeading.append(field.label, info);
  const preview = node('div', null, 'target-preview');
  const totals = node('dl', null, 'target-preview-totals');
  const spending = node('div');
  spending.dataset.moneyRole = 'spend';
  spending.append(node('dt', t('本期已支出')), node('dd', money(spent)));
  const remainder = node('div', null, 'target-preview-caption');
  remainder.dataset.moneyRole = 'budget';
  remainder.setAttribute('aria-live', 'polite');
  const remainderLabel = node('dt', t('目标剩余'));
  const remainderAmount = node('dd', '—');
  remainder.append(remainderLabel, remainderAmount);
  totals.append(spending, remainder);
  const track = node('div', null, 'target-preview-track');
  track.setAttribute('aria-hidden', 'true');
  const fill = node('span');
  track.append(fill);
  preview.append(totals, track);
  amountBlock.append(amountHeading, amountInput);

  const large = moneyField(t('本模式提醒金额（元）'), book.largeExpense, t('自动计算'));
  large.input.id = 'large-amount';
  large.input.setAttribute('aria-describedby', 'large-amount-help');
  const largeStatus = node('span', null, 'target-rule-value');
  const largeHelp = node('p', t('留空时按目标的 25% 计算，未设目标时为 ¥300。'), 'field-tip');
  largeHelp.id = 'large-amount-help';

  function refreshPreview() {
    let amount;
    try {
      const value = field.input.value.trim();
      amount = value ? parseAmount(value, true) : 0;
    } catch { amount = 0; }
    const progress = Ledger.goalPressure(amount, spent);
    preview.dataset.goalState = progress.state;
    track.hidden = !amount;
    fill.style.transform = 'scaleX(' + ratio(spent, amount || 1) + ')';
    remainderLabel.textContent = progress.gap < 0 ? t('已超出目标') : t('目标剩余');
    remainderAmount.textContent = amount ? money(Math.abs(progress.gap)) : '—';
    remainder.dataset.moneyRole = progress.gap < 0 ? 'debt' : 'budget';
    const rawLarge = large.input.value.trim();
    try {
      largeStatus.textContent = rawLarge ? money(parseAmount(rawLarge)) : t('自动 · {0}', money(Ledger.largeExpenseThreshold(0, amount)));
    } catch { largeStatus.textContent = '—'; }
  }
  field.input.addEventListener('input', refreshPreview);
  large.input.addEventListener('input', refreshPreview);
  refreshPreview();

  const box = node('div', null, 'dialog-fields target-editor');
  const rules = node('div', null, 'target-rules');
  const carryLabel = node('label', null, 'target-carry-row');
  const carry = node('input');
  carry.type = 'checkbox';
  carry.id = 'target-carry';
  carry.setAttribute('role', 'switch');
  carry.checked = book.defaultTarget > 0;
  const carryText = node('span', t('以后新账期沿用'));
  carryLabel.append(carryText, carry);
  box.append(amountBlock, preview, rules);
  if (current) rules.append(carryLabel);
  const advanced = node('details', null, 'target-more');
  const advancedToggle = node('summary');
  advancedToggle.append(node('span', t('大额提醒')), largeStatus, iconGraphic('chevron-down'));
  advanced.append(advancedToggle, large.label, largeHelp);
  rules.append(advanced);
  task(t('{0}消费目标', localMonth(month)), '', t('保存目标'), () => {
    const input = field.input.value.trim();
    const amount = input ? parseAmount(input, true) : 0;
    const rawLarge = large.input.value.trim();
    const next = clone(book);
    const rec = next.months[month] ??= Ledger.record();
    rec.target = amount;
    next.largeExpense = rawLarge ? parseAmount(rawLarge) : 0;
    if (current) next.defaultTarget = carry.checked ? amount : 0;
    persist(next);
    render();
    return t('已保存消费目标。');
  }, box);
  if (matchMedia('(min-width:691px)').matches) field.input.focus();
}

function openTagEditor(id, selectOnSave = false, returnTo) {
  const tag = id ? book.tags.find(item => item.id === id) : null;
  if (id && !tag) return;
  const box = node('div', null, 'dialog-fields tag-editor');
  const nameLabel = node('label', t('标签名称'));
  const name = node('input');
  name.id = 'tag-name';
  name.maxLength = 24;
  name.required = true;
  name.value = tag ? tagName(tag) : '';
  nameLabel.append(name);
  const picker = node('fieldset', null, 'tag-color-picker');
  const currentColor = node('span', '', 'tag-editor-color-name');
  const legend = node('legend', t('颜色'));
  legend.append(currentColor);
  picker.append(legend);
  const choices = node('div', null, 'tag-color-choices');
  const storedColor = tag?.color ?? 'jade';
  let selectedColor = Ledger.legacyTagHex[storedColor] ?? storedColor;
  const preview = applyChip(node('span', tag && tagName(tag)), {color: selectedColor});
  const customLabel = node('label', t('自定义颜色'), 'tag-custom-field');
  const customInput = node('input');
  customInput.type = 'color';
  customInput.value = selectedColor.startsWith('#') ? selectedColor : '#38845e';
  customLabel.append(customInput);
  const customSwatch = node('span', null, 'tag-swatch tag-custom-swatch');
  customSwatch.setAttribute('aria-hidden', 'true');
  customSwatch.append(iconGraphic('plus'));

  function updatePreview() {
    preview.textContent = name.value.trim() || t('标签预览');
    applyTagColor(preview, selectedColor);
    applyTagColor(customSwatch, customInput.value);
    customLabel.hidden = !selectedColor.startsWith('#');
    currentColor.textContent = Ledger.tagColorNames[selectedColor] ? t(Ledger.tagColorNames[selectedColor]) : selectedColor.toUpperCase();
  }

  for (const color of ['custom', ...Ledger.tagPresetColors]) {
    const custom = color === 'custom';
    const choice = node('label', null, 'tag-color-choice');
    const radio = node('input');
    radio.type = 'radio';
    radio.name = 'tag-color';
    radio.value = color;
    radio.checked = custom ? selectedColor.startsWith('#') : color === selectedColor;
    radio.addEventListener('change', () => {
      selectedColor = custom ? customInput.value : radio.value;
      updatePreview();
    });
    const swatch = custom ? customSwatch : node('span', null, 'tag-swatch');
    if (!custom) applyTagColor(swatch, color);
    swatch.setAttribute('aria-hidden', 'true');
    if (custom) {
      choice.addEventListener('click', event => {
        if (event.target === radio || event.detail === 0) return;
        radio.checked = true;
        selectedColor = customInput.value;
        updatePreview();
        customInput.focus();
        try { customInput.showPicker(); } catch { /* The visible native input can open the picker. */ }
      });
    }
    choice.append(radio, swatch, node('span', custom ? t('自定义') : t(Ledger.tagColorNames[color]), 'sr-only'));
    choices.append(choice);
  }
  customInput.addEventListener('input', () => {
    selectedColor = customInput.value;
    updatePreview();
  });
  picker.append(choices);
  name.addEventListener('input', updatePreview);
  updatePreview();
  const previewRow = node('div', null, 'tag-editor-preview');
  previewRow.append(node('span', t('账单预览')), preview);
  box.append(nameLabel, picker, customLabel, previewRow);
  task(tag ? t('编辑消费标签') : t('新建消费标签'), '', tag ? t('保存标签') : t('创建标签'), () => {
    const cleanName = tag && name.value.trim() === tagName(tag) ? tag.name : name.value.trim();
    if (!cleanName) throw new Error(t('请填写标签名称。'));
    if (book.tags.some(item => item.id !== id && item.name === cleanName)) throw new Error(t('已有同名标签。可编辑原有标签或换一个名称。'));
    const next = clone(book);
    const color = Ledger.legacyTagHex[storedColor] === selectedColor ? storedColor : selectedColor;
    const change = {id: id ?? recordId(), name: cleanName, color: Ledger.normalizeTagColor(color), archived: tag?.archived ?? false};
    const index = next.tags.findIndex(item => item.id === id);
    if (index >= 0) next.tags[index] = change;
    else next.tags.push(change);
    persist(next);
    if (selectOnSave && (editing != null || isCurrent() || calendarEntryDate)) {
      $('entry-tag-search').value = '';
      pickedTags.add(change.id);
    }
    render();
    return '';
  }, box, false, returnTo);
  name.focus();
}

function openTagManager(archived = false, query = '', focusId = '', back = () => openCategories()) {
  const content = node('div', null, 'tag-manager');
  const toolbar = node('div', null, 'tag-manager-tools');
  const states = node('div', null, 'ledger-switch');
  states.setAttribute('role', 'group');
  states.setAttribute('aria-label', t('按标签状态查看'));
  const search = node('input');
  search.type = 'search';
  search.value = query;
  search.placeholder = t('搜索标签');
  search.setAttribute('aria-label', t('搜索标签'));
  const searchLabel = node('label', null, 'search-input');
  searchLabel.append(iconGraphic('search'), search);
  toolbar.append(states, button(t('管理分类'), back, 'text-button'), searchLabel);
  const workbench = node('div', null, 'tag-workbench');
  const error = node('p', '', 'form-error');
  error.setAttribute('role', 'alert');
  const list = node('ul', null, 'tag-manager-list');
  workbench.append(error, list);
  const filters = [false, true].map(state => button(state ? t('已停用') : t('使用中'), () => {
    archived = state;
    draw();
  }, ''));
  states.append(...filters);
  const usage = new Map();
  for (const record of Object.values(book.months)) {
    for (const expense of record.expenses) {
      for (const id of expense.tagIds ?? []) usage.set(id, (usage.get(id) ?? 0) + 1);
    }
  }

  function draw() {
    error.textContent = '';
    filters.forEach((control, index) => {
      const state = index === 1;
      control.textContent = (state ? t('已停用') : t('使用中')) + ' ' + book.tags.filter(tag => tag.archived === state).length;
      control.setAttribute('aria-pressed', String(state === archived));
    });
    const term = search.value.trim().toLocaleLowerCase(locale());
    const tags = book.tags.filter(tag => tag.archived === archived && matchesText(term, tag.name, tagName(tag)));
    list.replaceChildren(...tags.map(tag => {
      const row = node('li', null, 'tag-manager-row');
      const label = node('div', null, 'tag-manager-label');
      label.append(applyChip(node('span', tagName(tag)), tag), node('small', t('{0} 笔账单', usage.get(tag.id) ?? 0)));
      const actions = node('div', null, 'tag-manager-actions');
      const edit = button(t('编辑'), () => openTagEditor(tag.id, false, () => openTagManager(archived, search.value, tag.id, back)));
      edit.dataset.tagId = tag.id;
      edit.setAttribute('aria-label', t('编辑标签 {0}', tagName(tag)));
      const toggle = button(tag.archived ? t('恢复') : t('停用'), () => {
        try {
          const next = clone(book);
          next.tags.find(item => item.id === tag.id).archived = !tag.archived;
          persist(next);
          if (editing == null && !tag.archived) pickedTags.delete(tag.id);
          render();
          draw();
          filters[Number(archived)].focus({preventScroll:true});
        } catch (failure) {
          error.textContent = failure.message;
        }
      });
      toggle.setAttribute('aria-label', tag.archived ? t('恢复标签 {0}', tagName(tag)) : t('停用标签 {0}', tagName(tag)));
      actions.append(edit, toggle);
      row.append(label, actions);
      return row;
    }));
    if (!tags.length) {
      const message = term ? t('没有匹配的标签') : archived ? t('没有已停用的标签') : t('还没有使用中的标签');
      list.append(node('li', message, 'manager-empty'));
    }
    workbench.scrollTop = 0;
  }
  search.addEventListener('input', draw);
  const footer = node('footer', t('停用标签会保留在原账单中。'), 'tag-manager-footer');
  content.append(toolbar, workbench, footer);
  draw();
  show(t('消费标签'), content);
  const focus = [...list.querySelectorAll('[data-tag-id]')].find(button => button.dataset.tagId === focusId);
  (focus ?? filters[Number(archived)]).focus({preventScroll:true});
}

function openCategories(scope = 'expense', panels = new Map()) {
  const panel = panels.get(scope);
  if (panel) {
    show(t('管理分类'), panel);
    panel.querySelector('button[aria-pressed=true]')?.focus({preventScroll:true});
    return;
  }
  const form = node('form', null, 'category-editor');
  const scopePicker = node('div', null, 'ledger-switch category-scope');
  scopePicker.setAttribute('role','group');
  scopePicker.setAttribute('aria-label',t('收支类型'));
  for (const [kind,label] of [['expense','支出'], ['income','收入']]) {
    const toggle = button(t(label),()=>openCategories(kind,panels),'button');
    toggle.setAttribute('aria-pressed',String(kind===scope));
    scopePicker.append(toggle);
  }
  const hasLegacyTags = Object.values(book.months).some(rec=>rec.expenses.some(expense=>expense.tagIds?.length));
  if (hasLegacyTags) scopePicker.append(button(t('旧账标签'),()=>openTagManager(false,'','',()=>openCategories(scope,panels)),'text-button'));
  form.noValidate = true;
  const toolbar = node('div', null, 'category-toolbar');
  const search = node('input');
  search.type = 'search';
  search.placeholder = t('搜索分类');
  search.setAttribute('aria-label', t('搜索分类或子分类'));
  const searchLabel = node('label', null, 'search-input');
  searchLabel.append(iconGraphic('search'), search);
  const add = button(t('添加分类'), () => {
    search.value = '';
    const item = addGroup();
    filterGroups();
    selectGroup(item);
    item.name.focus();
  }, 'button button-outline');
  add.prepend(iconGraphic('plus'));
  toolbar.append(searchLabel, add);
  const workbench = node('div', null, 'category-workbench');
  const errorBox = node('p', '', 'form-error');
  errorBox.setAttribute('role', 'alert');
  errorBox.id = 'category-editor-error';
  workbench.append(errorBox);
  const empty = node('p', t('没有匹配的分类'), 'manager-empty');
  workbench.append(empty);
  const impact = node('p', '', 'category-editor-note');
  impact.id = 'category-history-impact';
  impact.setAttribute('role', 'status');
  impact.hidden = true;
  const income = scope === 'income';
  const taxonomy = income ? 'incomeCategories' : 'categories';
  const oldCategories = book[taxonomy];
  const groups = [];
  const savedName = (input, origin) => input.value.trim() === input.defaultValue ? origin ?? '' : input.value.trim();

  function describeHistory() {
    const renamed = groups.some(group => !group.removed && group.origin !== undefined &&
      (savedName(group.name, group.origin) !== group.origin ||
        group.subs.some(sub => !sub.removed && sub.origin !== undefined && savedName(sub.input, sub.origin) !== sub.origin)));
    const removed = groups.some(group => group.origin !== undefined &&
      (group.removed || group.subs.some(sub => sub.removed && sub.origin !== undefined)));
    impact.textContent = [renamed && t('改名会同步到历史账单。'), removed && t('历史账单会保留移除项的原名称。')].filter(Boolean).join(language() === 'zh-CN' ? '' : ' ');
    impact.hidden = !impact.textContent;
  }

  function selectGroup(item) {
    errorBox.textContent = '';
    workbench.prepend(errorBox);
    for (const group of groups) {
      group.panel.hidden = group !== item;
      group.toggle.setAttribute('aria-expanded', String(group === item));
    }
  }

  function filterGroups() {
    const query = search.value.trim().toLocaleLowerCase(locale());
    let visible = false;
    for (const group of groups) {
      const values = [group.name.value, savedName(group.name, group.origin),
        ...group.subs.filter(sub => !sub.removed).flatMap(sub => [sub.input.value, savedName(sub.input, sub.origin)])];
      group.section.hidden = group.removed || !matchesText(query, ...values);
      visible ||= !group.section.hidden;
    }
    empty.hidden = visible;
  }
  search.addEventListener('input', filterGroups);

  function showCategoryError(container, message) {
    container.before(errorBox);
    errorBox.textContent = message;
    errorBox.scrollIntoView({block:'nearest'});
  }

  function addGroup(existing) {
    const section = node('section', null, 'category-branch');
    const panel = node('div', null, 'category-edit-panel');
    panel.id = 'manage-category-fields-' + groups.length;
    panel.hidden = true;
    const label = node('label', t('分类名称'), 'category-input-label');
    const name = node('input');
    name.defaultValue = categoryName(existing?.name) ?? '';
    name.placeholder = t('输入分类名称');
    name.required = true;
    label.append(name);
    const subList = node('div', null, 'category-subs');
    const title = node('span', name.value || t('新分类'));
    const count = node('small');
    const toggle = button(null, () => selectGroup(panel.hidden ? item : null), 'category-toggle');
    const categoryGraphic = iconGraphic(categoryIcon(existing?.name ?? name.value));
    const chevron = iconGraphic('chevron-down');
    chevron.classList.add('category-chevron');
    toggle.setAttribute('aria-controls', panel.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(categoryGraphic, title, count, chevron);
    const item = {origin: existing?.name, name, subs: [], removed: false, section, toggle, panel};
    function updateBranch() {
      title.textContent = name.value.trim() || t('新分类');
      categoryGraphic.querySelector('use').setAttribute('href', '#i-' + categoryIcon(savedName(name, item.origin)));
      count.textContent = t('{0} 个子分类', item.subs.filter(sub => !sub.removed).length);
    }
    name.addEventListener('input', updateBranch);
    const removeGroup = button(t('移除分类'), () => {
      const active = groups.filter(group => !group.removed);
      if (active.length === 1) {
        showCategoryError(heading, t('至少保留一个分类。'));
        return;
      }
      const index = active.indexOf(item);
      item.removed = true;
      section.remove();
      filterGroups();
      describeHistory();
      const neighbor = active.slice(index + 1).find(group => !group.section.hidden) ??
        active.slice(0, index).findLast(group => !group.section.hidden);
      selectGroup(null);
      (neighbor?.toggle ?? search).focus();
    }, 'button button-quiet category-remove');
    const heading = node('div', null, 'category-edit-heading');
    heading.append(label, removeGroup);

    function addSub(origin) {
      const row = node('div', null, 'category-row');
      const input = node('input');
      input.defaultValue = subcategoryName(existing?.name, origin) ?? '';
      input.placeholder = t('输入子分类名称');
      input.setAttribute('aria-label', t('子分类名称'));
      input.required = true;
      const sub = {origin, input, removed: false};
      const removeSub = button(t('移除'), () => {
        const active = item.subs.filter(value => !value.removed);
        if (active.length === 1) {
          showCategoryError(row, t('每个分类至少保留一个子分类。'));
          return;
        }
        const index = active.indexOf(sub);
        sub.removed = true;
        row.remove();
        errorBox.textContent = '';
        updateBranch();
        describeHistory();
        (active[index + 1] ?? active[index - 1]).input.focus();
      }, 'button button-quiet category-remove');
      const describeRemoval = () => removeSub.setAttribute('aria-label', input.value.trim() ? t('移除子分类 {0}', input.value.trim()) : t('移除子分类'));
      input.addEventListener('input', describeRemoval);
      describeRemoval();
      row.append(input, removeSub);
      item.subs.push(sub);
      subList.append(row);
      updateBranch();
      return input;
    }
    for (const sub of existing?.subs ?? [undefined]) addSub(sub);
    const subHeading = node('div', null, 'category-subheading');
    subHeading.append(node('h3', t('子分类')), button(t('添加子分类'), () => {
      errorBox.textContent = '';
      addSub().focus();
    }, 'button button-tonal'));
    panel.append(heading, subHeading, subList);
    groups.push(item);
    section.append(toggle, panel);
    workbench.insertBefore(section, empty);
    return item;
  }

  function failField(group, field, message) {
    search.value = '';
    filterGroups();
    selectGroup(group);
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', errorBox.id);
    field.closest('.category-row, .category-edit-heading').before(errorBox);
    errorBox.textContent = message;
    field.focus();
    field.scrollIntoView({block:'nearest'});
    throw new Error(message);
  }

  for (const group of oldCategories) addGroup(group);
  selectGroup(groups.length === 1 ? groups[0] : null);
  filterGroups();
  const footer = node('footer', null, 'category-editor-footer');
  const actions = node('div', null, 'dialog-actions');
  const submit = node('button', t('保存分类'), 'button button-primary');
  submit.type = 'submit';
  submit.setAttribute('aria-describedby', impact.id);
  actions.append(submit);
  footer.append(impact, actions);
  const controls = node('div', null, 'category-editor-controls');
  controls.append(scopePicker, toolbar);
  form.append(controls, workbench, footer);
  panels.set(scope, form);
  function finish() {
    if (panels.size > 1) {
      panels.delete(scope);
      openCategories(scope,panels);
    } else dialog.close();
    render();
    notify(t('已保存分类。'));
  }
  form.addEventListener('input', event => {
    if (event.target.hasAttribute('aria-invalid')) {
      event.target.removeAttribute('aria-invalid');
      event.target.removeAttribute('aria-describedby');
      errorBox.textContent = '';
    }
    describeHistory();
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    for (const field of workbench.querySelectorAll('[aria-invalid]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
    try {
      const changes = new Map();
      const validGroups = groups.filter(group => !group.removed);
      const names = new Set();
      const next = clone(book);
      next[taxonomy] = validGroups.map(group => {
        const name = savedName(group.name, group.origin);
        if (!name || names.has(name)) failField(group, group.name, t('分类名称不能为空或重复。'));
        names.add(name);
        const subMap = new Map();
        const seen = new Set();
        const subs = group.subs.filter(sub => !sub.removed).map(sub => {
          const name = savedName(sub.input, sub.origin);
          if (!name || seen.has(name)) failField(group, sub.input, t('同一分类下的子分类不能为空或重复。'));
          seen.add(name);
          if (sub.origin !== undefined) subMap.set(sub.origin, name);
          return name;
        });
        if (group.origin !== undefined) changes.set(group.origin, {name, subMap});
        return {name, subs};
      });
      function renameSelection(values) {
        const change = changes.get(values.category);
        if (!change) return;
        values.category = change.name;
        values.subcategory = change.subMap.get(values.subcategory) ?? values.subcategory;
      }
      const records = income ? next.cashEntries.filter(entry=>entry.kind === 'income') :
        Object.values(next.months).flatMap(rec=>rec.expenses);
      for (const item of records) {
        const change = changes.get(item.category);
        if (!change) continue;
        item.category = change.name;
        if (item.sub != null) item.sub = change.subMap.get(item.sub) ?? item.sub;
      }
      persist(next);
      if (income) {
        function renameIncomeSelection(values) {
          const change = changes.get(values.incomeCategory);
          if (!change) return;
          values.incomeCategory = change.name;
          values.incomeSubcategory = change.subMap.get(values.incomeSubcategory) ?? values.incomeSubcategory;
        }
        const selection = {incomeCategory,incomeSubcategory};
        renameIncomeSelection(selection);
        selectIncomeCategory(selection.incomeCategory,selection.incomeSubcategory);
        for (const draft of drafts.values()) renameIncomeSelection(draft);
        finish();
        return;
      }
      reportCategory = changes.get(reportCategory)?.name ?? reportCategory;
      for (const draft of drafts.values()) {
        renameSelection(draft.values);
      }
      if (entrySheet.open) {
        const values = {category:$('category').value, subcategory:$('subcategory').value};
        renameSelection(values);
        categories(values.category, values.subcategory, book.months[selectedMonth]?.expenses[editing]);
        if (editSignature) {
          const baseline = JSON.parse(editSignature);
          renameSelection(baseline.values);
          editSignature = JSON.stringify(baseline);
        }
      }
      finish();
    } catch (error) {
      if (!workbench.querySelector('[aria-invalid]')) workbench.prepend(errorBox);
      errorBox.textContent = errorText(error);
    }
  });
  show(t('管理分类'), form);
  const firstControl = groups.length > 1 && matchMedia('(pointer:fine)').matches ? search : $('dialog-close');
  firstControl.focus({preventScroll:true});
}

function openOverview() {
  const list = node('div', null, 'month-overview');
  const months = ledgerMonths();
  for (const month of months) {
    const rec = book.months[month] ?? Ledger.record();
    const st = Ledger.stats(rec);
    const row = button('', () => {
      dialog.close();
      leaveEdit(() => {
        viewMonth(month, false);
        navigateView('summary');
        $('page-title').focus({preventScroll:true});
      });
    }, 'month-overview-row');
    const date = node('time', localMonth(month));
    date.dateTime = month;
    if (month === selectedMonth) row.setAttribute('aria-current', 'date');
    const period = node('span', null, 'month-overview-period');
    period.append(date);
    if (st.balance < 0) period.append(node('small', t('已超支')));
    const metrics = node('span', null, 'month-overview-metrics');
    for (const [label, value, role] of [[t('支出'), st.spent, 'spend'], [t('实余'), st.balance, st.balance < 0 ? 'debt' : 'budget']]) {
      const metric = node('span');
      metric.dataset.moneyRole = role;
      metric.append(node('small', label), node('strong', money(value)));
      metrics.append(metric);
    }
    row.append(period, metrics, iconGraphic('chevron-right'));
    list.append(row);
  }
  show(t('月份总览'), list);
}

function openAdvances() {
  const list = node('div', null, 'advance-list');
  const advances = LedgerAnalysis.outstanding(book);
  if (!advances.length) list.append(node('p', t('这个账本没有待收垫付')));
  else {
    list.append(advanceChart(LedgerAnalysis.advanceComposition(advances)));
    for (const {month, index, expense, due} of advances) {
      const row = node('div', null, 'advance-row');
      const details = node('div');
      const outstanding = node('small', t('{0} · 仍待收 {1}', localMonth(month), money(due)));
      outstanding.dataset.moneyRole = 'due';
      details.append(node('strong', expense.note || categoryName(expense.category)), outstanding);
      const confirm = button(t('记录收回'), () => openRecovery(index, month), 'button button-outline');
      row.append(details, confirm);
      list.append(row);
    }
  }
  show(t('待收垫付'), list);
}

function advanceChart(groups) {
  const section = node('section', null, 'advance-chart');
  const caption = node('h3', t('按原账期看待收'));
  caption.id = 'advance-chart-title';
  section.setAttribute('aria-labelledby', caption.id);
  const totals = groups.reduce((result, group) => ({
    due: result.due + group.due, recovered: result.recovered + group.recovered,
  }), {due: 0, recovered: 0});
  const legend = node('div', null, 'advance-chart-legend');
  legend.append(node('span', t('已收 {0}', money(totals.recovered)), 'advance-key-recovered'),
    node('span', t('待收 {0}', money(totals.due)), 'advance-key-due'));
  const peak = Math.max(...groups.map(group => group.due + group.recovered));
  const rows = groups.map(group => {
    const row = node('div', null, 'advance-chart-row');
    const label = node('span', localMonth(group.month));
    const count = node('small', countEntries(group.count));
    const track = node('div', null, 'advance-chart-track');
    track.setAttribute('aria-hidden', 'true');
    const recovered = node('i', null, 'advance-segment-recovered');
    const due = node('i', null, 'advance-segment-due');
    recovered.style.width = (group.recovered / peak * 100) + '%';
    due.style.width = (group.due / peak * 100) + '%';
    track.append(recovered, due);
    const amounts = node('small', t('已收 {0}', money(group.recovered)) + ' · ' + t('待收 {0}', money(group.due)));
    row.append(label, count, track, amounts);
    return row;
  });
  section.append(caption, legend, ...rows.slice(0, 4));
  if (rows.length > 4) {
    const more = node('details');
    more.append(node('summary', t('查看另外 {0} 个账期', rows.length - 4)), ...rows.slice(4));
    section.append(more);
  }
  return section;
}

let androidExportId = 0;
function saveAndroidFile(blob, filename) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('error', () => reject(new Error(t('生成文件失败，请重试。'))));
    reader.addEventListener('load', () => {
      const id = ++androidExportId;
      function onResult(event) {
        const result = event.detail;
        if (result.id !== id) return;
        window.removeEventListener('bill-file-result', onResult);
        if (result.status === 'saved') resolve(true);
        else if (result.status === 'cancelled') resolve(false);
        else reject(new Error(result.status === 'busy' ? t('请先完成上一次导出。') : t('保存文件失败，请重试。')));
      }
      window.addEventListener('bill-file-result', onResult);
      try {
        androidFiles.save(id, filename, blob.type, reader.result.split(',', 2)[1]);
      } catch {
        window.removeEventListener('bill-file-result', onResult);
        reject(new Error(t('无法打开文件保存窗口。')));
      }
    });
    reader.readAsDataURL(blob);
  });
}

async function downloadBlob(blob, filename) {
  if (androidFiles) return saveAndroidFile(blob, filename);
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

async function download() {
  const backup = Ledger.exportBook(book);
  try {
    const saved = await downloadBlob(new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'}),
      'ledger-' + book.current_month + '.json');
    if (saved && androidFiles) notify(t('已保存账本备份。'));
  } catch (error) {
    notify(errorText(error));
  }
}

async function downloadImage() {
  const trigger = $('export-image');
  const status = $('export-status');
  trigger.disabled = true;
  status.textContent = '';
  try {
    const scope = currentExpenseScope();
    const colors = getComputedStyle(document.documentElement);
    const names = {paper:'paper', card:'card', ink:'ink', muted:'muted', line:'line',
      field:'field', accent:'accent', onAccent:'on-accent'};
    const title = t('日常账本');
    const blob = await LedgerImage.render({
      title, period:scope.label, count:scope.items.length,
      categories:LedgerAnalysis.spendingCategories(scope.items.map(({expense}) => expense))
        .map(([name, amount]) => [categoryName(name), amount]),
      colors:wheelColors.map(token => colors.getPropertyValue(token).trim()),
      theme:Object.fromEntries(Object.entries(names).map(([key, css]) => [key, colors.getPropertyValue('--' + css).trim()])),
    });
    const suffix = language() === 'zh-CN' ? '支出占比' : t('spending-breakdown');
    if (await downloadBlob(blob, title + '-' + scope.fileKey + '-' + suffix + '.png')) {
      status.textContent = t('已导出 {0} 支出占比图', scope.label);
    }
  } catch (error) {
    status.textContent = errorText(error);
  } finally {
    trigger.disabled = false;
  }
}

expenseForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const next = Ledger.entryDraft(book);
    const now = Ledger.timestamp();
    const sourceMonth = selectedMonth;
    Ledger.advanceTo(next, now.slice(0, 7));
    const source = next.months[sourceMonth];
    const existing = editing == null ? null : source?.expenses[editing];
    if (editing != null && !existing) throw new Error(t('这笔记录已变更，请重新打开。'));
    const enteredValue = $('expense-date').value;
    if (calendarEntryDate && !enteredValue) throw new Error(t('请选择要记录的日期和时间。'));
    const {changed:timeChanged, time, month:destination} = expenseDestination(enteredValue, existing, now);
    if (timeChanged && (!/^[1-9]\d{3}-\d{2}-\d{2} \d{2}:\d{2}$/.test(time) ||
        !LedgerAnalysis.dateIndex(time.slice(0, 10), destination) || time > now)) {
      throw new Error(t('请选择有效的时间，最晚为现在。'));
    }
    if (entryKind === 'income') {
      const account = next.accounts.find(item => item.id === $('entry-account').value);
      if (!account) throw new Error(t('请选择收入到账的账户。'));
      const amount = parseAccountAmount($('amount').value, account.currency);
      next.cashEntries = next.cashEntries.slice();
      next.cashEntries.push({id:recordId(), kind:'income', accountId:account.id, time,
        amount, category:incomeCategory, sub:incomeSubcategory, note:$('note').value.trim()});
      persist(next);
      forgetDraft();
      clearEntry();
      entrySheet.close();
      render();
      notify(t('已记收入 {0}', accountMoney(amount, account.currency)) + ' · ' + account.name);
      return;
    }
    const rec = next.months[destination] ??= Ledger.record();
    const moving = destination !== sourceMonth;
    const {account, purchase, amount, foreignPayment} = expensePayment(existing);
    const replaced = existing && !moving ? existing.amount : 0;
    const category = $('category').value;
    const sub = $('subcategory').value;
    if (!category || !sub) throw new Error(t('请选择分类和子分类。'));
    const note = $('note').value.trim();
    const item = {category, sub, amount, note, time};
    if (account) item.accountId = account.id;
    if (foreignPayment) item.foreignPayment = foreignPayment;
    if (!timeChanged && existing?.date) item.date = existing.date;
    if (foreignPayment || purchase.method !== 'self' || purchase.reference != null || purchase.discount) item.purchase = purchase;
    if (pickedTags.size) item.tagIds = [...pickedTags];
    const editedIndex = existing && !moving ? editing : rec.expenses.length;
    rec.expenses = rec.expenses.slice();
    if (existing && moving) {
      source.expenses = source.expenses.slice();
      source.expenses.splice(editing, 1);
    }
    rec.expenses[editedIndex] = item;
    if (amount !== replaced || existing && moving) {
      if (existing && moving && sourceMonth < destination) Ledger.refreshFrom(next, sourceMonth);
      Ledger.refreshFrom(next, destination);
      if (existing && moving && sourceMonth > destination) Ledger.refreshFrom(next, sourceMonth);
    }
    const st = Ledger.stats(rec);
    if (st.spent > Ledger.MAX) throw new Error(t('账期支出超出可记录范围。'));
    persist(next);
    if (!existing) forgetDraft();
    if (moving) {
      selectedMonth = destination;
      reportCategory = '';
      $('tag-filter').value = '';
      $('expense-search').value = '';
    }
    if (activeView === 'ledger' && (moving || calendarSelection || calendarEntryDate)) {
      calendarSelection = LedgerAnalysis.calendarDay(item, destination) || 'undated';
    } else if (moving) {
      calendarSelection = '';
    }
    clearEntry();
    if (existing) restoreDraft();
    render();
    entrySheet.close();
    const message = purchase.method === 'proxy-pay' ? t('已记录垫付，我的支出未增加。')
      : st.balance < 0 ? t('已记支出 {0}，本期预算超支 {1}', money(amount), money(-st.balance))
        : t('已记支出 {0}。', money(amount));
    notify((moving ? t('已保存到 {0}。', localMonth(destination)) + ' ' : '') + message);
    if (existing) {
      $('transactions-status').textContent = t('已保存修改。') + message;
      focusLedgerRow(editedIndex);
    }
  } catch (error) {
    feedback(errorText(error), true);
    $('amount').focus();
  }
});

$('month-select').addEventListener('change', event => {
  const next = event.target.value;
  event.target.value = selectedMonth;
  leaveEdit(() => viewMonth(next));
});
function stepPeriod(direction) {
  const next = periodStep(direction);
  if (!next) return;
  jumpCalendar(next);
  animateChange($('calendar-view'), [
    {opacity:.72, transform:'translateX(' + direction * 12 + 'px)'},
    {opacity:1, transform:'none'},
  ], 180, 'ledger-step');
}
$('calendar-prev').addEventListener('click', () => stepPeriod(-1));
$('calendar-next').addEventListener('click', () => stepPeriod(1));

// Leave vertical scrolling and multi-touch gestures to the WebView.
const monthGrid = $('calendar-days');
let swipeStart;
monthGrid.addEventListener('touchstart', event => {
  swipeStart = event.touches.length === 1 ? event.touches[0] : null;
}, {passive:true});
monthGrid.addEventListener('touchcancel', () => { swipeStart = null; });
monthGrid.addEventListener('touchend', event => {
  const start = swipeStart;
  swipeStart = null;
  const end = event.changedTouches[0];
  if (!start || !end || start.identifier !== end.identifier || event.touches.length) return;
  const dx = end.clientX - start.clientX;
  const dy = end.clientY - start.clientY;
  if (Math.abs(dx) < Math.max(54, Math.abs(dy) * 2)) return;
  if (event.cancelable) event.preventDefault();
  stepPeriod(dx < 0 ? 1 : -1);
}, {passive:false});
const jumpPicker = $('calendar-jump');
function renderJumpMonths() {
  $('jump-year-label').textContent = localYear(jumpYear);
  $('jump-prev-year').disabled = jumpYear === 1000;
  $('jump-next-year').disabled = jumpYear === 9999;
  $('jump-months').replaceChildren(...Array.from({length:12}, (_, index) => {
    const month = jumpYear + '-' + String(index + 1).padStart(2, '0');
    const control = button(shortMonth(month), () => {
      jumpCalendar(month + '-01', 'month');
      closeJumpPicker(true);
    }, 'jump-month');
    control.setAttribute('aria-label', localMonth(month));
    control.setAttribute('aria-pressed', String(month === selectedMonth));
    return control;
  }));
}

function submitJumpYear(year) {
  jumpCalendar(String(year) + selectedMonth.slice(4) + '-01');
  closeJumpPicker(true);
}

function renderJumpYears() {
  const start = 1000 + Math.floor((jumpYear - 1000) / 12) * 12;
  $('jump-year-range').textContent = start + '–' + (start + 11);
  $('jump-earlier-years').disabled = start === 1000;
  $('jump-later-years').disabled = start === 9988;
  $('jump-year-grid').replaceChildren(...Array.from({length:12}, (_, index) => {
    const year = start + index;
    const control = button(String(year), () => submitJumpYear(year), 'jump-month');
    control.setAttribute('aria-pressed', String(year === Number(selectedMonth.slice(0,4))));
    return control;
  }));
}

jumpPicker.addEventListener('toggle', () => {
  if (!jumpPicker.open) return;
  jumpYear = Number(selectedMonth.slice(0,4));
  if (calendarPeriod === 'year') renderJumpYears();
  else renderJumpMonths();
});
for (const [id,step] of [['jump-prev-year',-1],['jump-next-year',1]]) {
  $(id).addEventListener('click', () => {
    jumpYear += step;
    renderJumpMonths();
    if ($(id).disabled) $('jump-months').firstElementChild.focus();
  });
}
for (const [id,step] of [['jump-earlier-years',-12],['jump-later-years',12]]) {
  $(id).addEventListener('click', () => {
    jumpYear = Math.max(1000, Math.min(9999, jumpYear + step));
    renderJumpYears();
    if ($(id).disabled) $('jump-year-grid').firstElementChild.focus();
  });
}
function closeJumpPicker(restoreFocus = false) {
  if (!jumpPicker.open) return;
  jumpPicker.open = false;
  if (restoreFocus) jumpPicker.querySelector('summary').focus();
}
jumpPicker.addEventListener('keydown', event => {
  if (event.key === 'Escape' && jumpPicker.open) {
    event.preventDefault();
    closeJumpPicker(true);
  }
});
document.addEventListener('pointerdown', event => {
  if (!jumpPicker.contains(event.target)) closeJumpPicker();
  if (!$('ledger-sort').contains(event.target)) $('ledger-sort').open = false;
});
$('calendar-today').addEventListener('click', () => {
  checkCalendar();
  const today = Ledger.timestamp().slice(0, 10);
  jumpCalendar(today, calendarPeriod, calendarPeriod !== 'year');
});
$('jump-exact-year').addEventListener('submit', event => {
  event.preventDefault();
  submitJumpYear($('jump-year').value);
});
for (const control of document.querySelectorAll('button[data-period]')) {
  control.addEventListener('click', () => {
    const period = control.dataset.period;
    if (period !== calendarPeriod) jumpCalendar(calendarDate(), period);
    else if (period === 'month' && calendarSelection) selectCalendar('');
  });
}
for (const control of document.querySelectorAll('button[data-display]')) {
  control.addEventListener('click', () => {
    ledgerDisplay = control.dataset.display;
    try { localStorage.setItem('heng-ledger-display', ledgerDisplay); } catch { /* optional preference */ }
    render();
  });
}
$('calendar-undated').addEventListener('click', () => selectCalendar('undated'));
$('open-all-expenses').addEventListener('click', () => openReportLedger());
$('calendar-add').addEventListener('click', openCalendarEntry);
$('toggle-filters').addEventListener('click', event => {
  const toggle = event.currentTarget;
  const open = toggle.getAttribute('aria-expanded') !== 'true';
  toggle.setAttribute('aria-expanded', String(open));
  renderTable();
  if (open) {
    animateChange($('ledger-tools'), [{opacity:0, transform:'translateY(-4px)'}, {opacity:1, transform:'none'}], 160, 'ledger-filters');
    $('expense-search').focus();
  }
});
$('chart-empty-add').addEventListener('click', showEntry);
$('calendar-days').addEventListener('keydown', event => {
  const offsets = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7};
  const date = event.target.dataset.date;
  if (!date) return;
  let next;
  if (Object.prototype.hasOwnProperty.call(offsets, event.key)) next = LedgerCalendar.shiftDay(date, offsets[event.key]);
  else if (event.key === 'Home' || event.key === 'End') {
    const weekday = (new Date(date + 'T00:00:00Z').getUTCDay() + 7 - LedgerI18n.firstWeekday()) % 7;
    next = LedgerCalendar.shiftDay(date, event.key === 'Home' ? -weekday : 6 - weekday);
  } else if (event.key === 'PageUp' || event.key === 'PageDown') {
    const month = date.slice(0,7);
    const step = event.key === 'PageUp' ? -1 : 1;
    if (step < 0 && month === '1000-01' || step > 0 && month === '9999-12') return;
    const nextMonth = step < 0 ? LedgerAnalysis.previousMonth(month) : Ledger.nextMonth(month);
    next = nextMonth + '-' + String(Math.min(Number(date.slice(8)), LedgerAnalysis.daysInMonth(nextMonth))).padStart(2,'0');
    if (!next.startsWith(selectedMonth + '-')) jumpCalendar(next, 'month');
  } else return;
  event.preventDefault();
  if (!next) return;
  if (!next.startsWith(selectedMonth + '-')) jumpCalendar(next, 'month');
  focusCalendarDate(next);
});
$('category').addEventListener('change', () => categories($('category').value, undefined, book.months[selectedMonth]?.expenses[editing]));
$('entry-category-search').addEventListener('input', renderCategoryPicker);
$('entry-more-categories').addEventListener('click', openEntryCategories);
$('entry-account').addEventListener('change', updatePurchase);
$('entry-create-account').addEventListener('click', () => openAccount());
for (const control of document.querySelectorAll('button[data-entry-kind]')) {
  control.addEventListener('click', () => {
    if (editing != null || entryKind === control.dataset.entryKind) return;
    entryKind = control.dataset.entryKind;
    $('entry-category-search').value = '';
    feedback();
    updatePurchase();
    renderCategoryPicker();
  });
}
for (const id of ['amount', 'reference', 'discount-value', 'people', 'share']) $(id).addEventListener('input', updatePurchase);
function renderEntryChoices() {
  for (const [id, icons] of [
    ['method', ['wallet', 'transfer', 'cash', 'bag']],
    ['discount', ['x', 'tags', 'chart-line', 'cash']],
  ]) {
    const select = $(id);
    $(id + '-choices').replaceChildren(...Array.from(select.options, (option, index) => {
      const choice = node('label', null, 'entry-option-choice');
      const radio = node('input');
      radio.type = 'radio';
      radio.name = id + '-choice';
      radio.value = option.value;
      radio.checked = option.selected;
      radio.addEventListener('change', () => {
        select.value = radio.value;
        updatePurchase();
      });
      const label = node('span', null, 'entry-option-label');
      label.append(iconGraphic(icons[index]), node('span', option.text));
      choice.append(radio, label);
      return choice;
    }));
  }
}
$('use-estimate').addEventListener('click', () => {
  const {reference, discount} = readPriceOptions();
  if (reference == null) return;
  const digits = Ledger.currencyDigits(entryAccount()?.currency ?? 'CNY');
  const rawEstimate = Ledger.estimate(reference, discount);
  const estimated = digits === 0 ? Math.round(rawEstimate / 100) * 100 : rawEstimate;
  const paid = $('amount').value.trim();
  const apply = () => {
    $('amount').value = amountInput(estimated,digits);
    updatePurchase();
    requestAnimationFrame(() => $('amount').focus());
  };
  if (paid && Math.round(Number(normalizeDecimal(paid)) * 100) !== estimated) {
    task(t('替换实付金额？'), t('实付金额将填为 {0}', money(estimated)), t('替换金额'), () => { apply(); return ''; });
  } else apply();
});
for (const control of document.querySelectorAll('[data-view],[data-view-link]')) {
  control.addEventListener('click', event => {
    event.preventDefault();
    navigateView(control.dataset.view ?? control.dataset.viewLink);
  });
}
$('sidebar-toggle').addEventListener('click', event => {
  const compact = document.body.classList.toggle('sidebar-compact');
  event.currentTarget.setAttribute('aria-expanded', String(!compact));
  event.currentTarget.setAttribute('aria-label', compact ? t('展开侧栏') : t('收起侧栏'));
});
for (const control of document.querySelectorAll('[data-new-expense]')) {
  control.addEventListener('click', () => {
    checkCalendar();
    if (!isCurrent()) {
      viewMonth(book.current_month);
      if (activeView === 'ledger') selectCalendar(Ledger.timestamp().slice(0, 10));
    }
    showEntry();
  });
}
for (const control of document.querySelectorAll('[data-trend-view]')) {
  control.addEventListener('click', () => {
    if (trendView === control.dataset.trendView) return;
    trendView = control.dataset.trendView;
    renderTrend(trendReport);
    animateChange($('trend-plot'), [{opacity:.42}, {opacity:1}], 180, 'ledger-chart-mode');
  });
}
$('trend-compare').addEventListener('click', () => {
  trendCompare = !trendCompare;
  renderTrend(trendReport);
  animateChange($('chart-legend'), [{opacity:.45}, {opacity:1}], 150, 'ledger-chart-comparison');
});
$('trend-window').addEventListener('click', openTrendWindow);
for (const [id, step] of [['trend-previous-day', -1], ['trend-next-day', 1]]) {
  $(id).addEventListener('click', () => {
    showTrendDay(trendDay + step, trendReport);
  });
}
$('trend-open-day').addEventListener('click', () => openReportLedger(trendReport?.dates[trendDay]));
$('trend-day-select').addEventListener('click', openTrendDate);
function selectExpenseCategory(category) {
  reportCategory = category;
  $('expense-period').hidden = !isRecentLedgerScope();
  renderTable();
  renderLedgerIncome();
  renderLedgerWheel();
}
$('category-filter').addEventListener('change', event => selectExpenseCategory(event.currentTarget.value));
const sortMenu = $('ledger-sort');
const sortOptions = sortMenu.querySelectorAll('[data-sort]');
const sortSummary = sortMenu.querySelector('summary');
const sortNames = {time:'按时间', amount:'按金额'};

function renderSort() {
  const direction = expenseSortAscending ? t('升序') : t('降序');
  const arrow = ascending => ascending ? '#i-arrow-up' : '#i-arrow-down';
  $('sort-label').textContent = t(sortNames[expenseSort]);
  $('sort-direction').querySelector('use').setAttribute('href', arrow(expenseSortAscending));
  const title = t('排序：{0}，{1}', t(sortNames[expenseSort]), direction);
  sortSummary.setAttribute('aria-label', title);
  for (const option of sortOptions) {
    const key = option.dataset.sort;
    const selected = key === expenseSort;
    const nextAscending = selected && sortChosen && !expenseSortAscending;
    option.setAttribute('aria-pressed', String(selected));
    option.querySelector('.sort-direction use').setAttribute('href', arrow(nextAscending));
    const action = t('排序：{0}，{1}', t(sortNames[key]), nextAscending ? t('升序') : t('降序'));
    option.setAttribute('aria-label', action);
    option.title = action;
  }
  return title;
}

for (const control of sortOptions) {
  control.addEventListener('click', () => {
    const key = control.dataset.sort;
    expenseSortAscending = sortChosen && expenseSort === key && !expenseSortAscending;
    expenseSort = key;
    sortChosen = true;
    $('expense-sort-status').textContent = renderSort();
    sortMenu.open = false;
    sortSummary.focus({preventScroll:true});
    renderTable();
  });
}
sortMenu.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !sortMenu.open) return;
  event.preventDefault();
  sortMenu.open = false;
  sortSummary.focus();
});
$('tag-filter').addEventListener('change', renderTable);
$('expense-search').addEventListener('input', renderTable);
bindPager(expensePager, renderExpensePage);
bindPager(activityPager, renderAccountActivity);
bindPager(incomePager, renderIncomePage);
bindHistory('expense', range => {
  expenseHistory = range;
  renderTable();
  renderLedgerIncome();
  renderLedgerWheel();
});
$('expense-more').addEventListener('click', () => {
  const previous = activeView;
  expenseHistory = previous === 'ledger' && expenseHistory ? null : {from:'', to:''};
  if (previous === 'summary') {
    reportCategory = '';
    $('expense-search').value = '';
    $('tag-filter').value = '';
  }
  if (!expenseHistory) {
    viewMonth(book.current_month, false);
    calendarSelection = '';
    calendarPeriod = 'month';
  }
  activeView = 'ledger';
  expensePager.page = 0;
  render();
  if (expenseHistory) focusHistory('expense');
  else $('transactions-heading').focus();
  announceViewChange(previous);
});
bindHistory('activity', range => {
  activityHistory = range;
  activityPager.page = 0;
  renderAccounts();
});
$('activity-more').addEventListener('click', () => {
  activityHistory = activityHistory ? null : {from:'', to:''};
  activityPager.page = 0;
  renderAccounts();
  if (activityHistory) focusHistory('activity');
});
$('expense-date').addEventListener('input', () => {
  refreshClock();
  updatePurchase();
});
for (const control of document.querySelectorAll('[data-theme-choice]')) {
  control.querySelector('i')?.append(iconGraphic('check'));
  control.addEventListener('click', () => {
    const theme = control.dataset.themeChoice;
    if (document.documentElement.dataset.theme === theme && !LedgerTheme.revealing()) return;
    chooseTheme(theme, control.querySelector('i') ?? control);
  });
}

function chooseTheme(theme, origin, preference) {
  const useFade = androidFiles || matchMedia('(max-width:690px), (pointer:coarse)').matches;
  LedgerTheme.reveal(origin, () => {
    if (preference) customTheme = preference;
    applyTheme(theme);
    try {
      if (preference) localStorage.setItem(customThemeKey, JSON.stringify(preference));
      localStorage.setItem(themeKey, theme);
    } catch { /* Keep the applied theme for this session. */ }
    if (activeView === 'summary') renderTrendWindow();
    if (preference) notify(t('已应用自定义主题。'));
  }, useFade ? $('theme-color').content : undefined);
}

function syncThemeChrome() {
  const style = getComputedStyle(document.documentElement);
  const color = style.getPropertyValue('--paper').trim();
  $('theme-color').content = color;
  androidFiles?.setPaperColor(color);
}

function showPalette(mode) {
  for (const tab of document.querySelectorAll('[data-palette-mode]')) {
    const visible = tab.dataset.paletteMode === mode;
    tab.setAttribute('aria-pressed', String(visible));
    $(tab.getAttribute('aria-controls')).hidden = !visible;
  }
}
for (const tab of document.querySelectorAll('[data-palette-mode]')) {
  tab.addEventListener('click', () => {
    const mode = tab.dataset.paletteMode;
    showPalette(mode);
    animateChange($('palette-' + mode), [{opacity:.55}, {opacity:1}], 145, 'palette-switch');
  });
}

function applyTheme(theme) {
  if (theme === 'oat') theme = 'cream';
  const root = document.documentElement;
  const choices = [...document.querySelectorAll('[data-theme-choice]')];
  const active = choices.find(control => control.dataset.themeChoice === theme) ??
    document.querySelector('[data-theme-choice="base"]');
  const useCustom = customTheme && theme === 'custom';
  if (useCustom) LedgerTheme.paint(root, LedgerTheme.palette(customTheme));
  else if (root.dataset.theme === 'custom') LedgerTheme.clear(root);
  root.dataset.theme = useCustom ? 'custom' : active.dataset.themeChoice;
  root.dataset.themeFamily = useCustom ? customTheme.mode : active.dataset.themeFamily ?? 'light';
  showPalette(root.dataset.themeFamily);
  const label = useCustom ? t('自定义') : active.getAttribute('aria-label');
  if ($('theme-current').textContent !== label) $('theme-current').textContent = label;
  $('custom-theme').toggleAttribute('data-active', Boolean(useCustom));
  for (const control of choices) {
    const selected = String(!useCustom && control === active);
    if (control.getAttribute('aria-pressed') !== selected) control.setAttribute('aria-pressed', selected);
  }
  syncThemeChrome();
}

const themeRoles = ['page','icon','ink'];

function customThemeDraft() {
  const overrides = {};
  for (const role of themeRoles) {
    const input = $('theme-' + role);
    if (input.hasAttribute('data-manual')) overrides[role] = input.value;
  }
  return {color:$('custom-theme-color').value, mode:$('custom-theme-mode').value,
    strength:Number($('custom-theme-strength').value), ...overrides};
}

function previewCustomTheme() {
  const draft = customThemeDraft();
  const colors = LedgerTheme.palette(draft);
  for (const role of themeRoles) {
    if (!draft[role]) $('theme-' + role).value = colors[role];
  }
  LedgerTheme.paint($('custom-theme-preview'), colors);
  $('custom-theme-swatch').style.setProperty('--custom-ring', colors.swatch);
  $('custom-theme-swatch').style.setProperty('--custom-preview-panel', colors.panel);
  $('custom-theme-swatch').style.setProperty('--custom-preview-ink', colors.ink);
  $('custom-theme-strength').style.setProperty('--range-fill', draft.strength + '%');
  $('custom-theme-strength').style.setProperty('--range-color', colors.accent);
}

function syncCustomThemeFields() {
  const {color, mode, strength = 50} = customTheme ?? LedgerTheme.defaults;
  $('custom-theme-color').value = color;
  $('custom-theme-mode').value = mode;
  $('custom-theme-strength').value = strength;
  for (const role of themeRoles) {
    const input = $('theme-' + role);
    input.toggleAttribute('data-manual', Boolean(customTheme?.[role]));
    if (customTheme?.[role]) input.value = customTheme[role];
  }
  previewCustomTheme();
}

function showCustomTheme(open) {
  $('custom-theme-form').hidden = !open;
  $('custom-theme-toggle').setAttribute('aria-expanded', String(open));
}

$('custom-theme-toggle').addEventListener('click', () => showCustomTheme($('custom-theme-form').hidden));
$('custom-theme-strength').addEventListener('input', () => {
  previewCustomTheme();
  showCustomTheme(true);
});
for (const role of themeRoles) {
  $('theme-' + role).addEventListener('input', event => {
    event.target.setAttribute('data-manual','');
    previewCustomTheme();
  });
}
$('theme-auto').addEventListener('click', () => {
  for (const role of themeRoles) $('theme-' + role).removeAttribute('data-manual');
  previewCustomTheme();
});
$('custom-theme-color').addEventListener('input', previewCustomTheme);
$('custom-theme-mode').addEventListener('change', previewCustomTheme);
$('custom-theme-form').addEventListener('submit', event => {
  event.preventDefault();
  chooseTheme('custom', event.submitter ?? $('custom-theme-swatch'), customThemeDraft());
});
function focusLedgerRow(index) {
  requestAnimationFrame(() => {
    const button = $('expenses-body').querySelector('[data-edit-index="' + index + '"][data-month="' + selectedMonth + '"]');
    (button ?? $('transactions-heading')).focus();
  });
}
$('cancel-edit').addEventListener('click', closeEntry);
entrySheet.addEventListener('cancel', event => {
  event.preventDefault();
  closeEntry();
});
$('delete-expense').addEventListener('click', () => {
  if (editing != null) remove(editing);
});
$('dialog-close').addEventListener('click', () => dialog.close());
$('manage-categories').addEventListener('click', () => openCategories());
$('entry-tag-search').addEventListener('input', renderEntryTags);
$('set-target').addEventListener('click', openTarget);
$('target-settings').addEventListener('click', openTarget);
$('overview-due').addEventListener('click', openAdvances);
$('open-composition').addEventListener('click', openComposition);
for (const [id, event] of [['account-currency','change'], ['account-search','input'], ['activity-account','change']]) {
  $(id).addEventListener(event, () => {
    activityPager.page = 0;
    renderAccounts();
  });
}
$('add-account').addEventListener('click', () => openAccount());
$('add-transfer').addEventListener('click', () => openCashEntry('transfer'));
for (const control of document.querySelectorAll('[data-overview-scope]')) {
  control.addEventListener('click', () => {
    overviewScope = control.dataset.overviewScope;
    document.querySelectorAll('[data-overview-scope]').forEach(item => item.setAttribute('aria-pressed',String(item === control)));
    renderBudget(book.months[selectedMonth] ?? Ledger.record());
  });
}
$('overview').addEventListener('click', openOverview);
$('export-book').addEventListener('click', download);
$('export-image').addEventListener('click', downloadImage);
$('import-book').addEventListener('click', () => $('import-file').click());
function confirmLegacyMerge(source) {
  task(t('合并旧版游戏账单'), t('会将旧版游戏支出归入「燕云十六声」，并合并消费标签、账户、收入和转账。当前账本的预算设置会保留。'), t('确认合并'), () => {
    const next = Ledger.mergeLegacyBook(book, source, recordId);
    persist(next);
    render();
    return t('已合并旧版游戏账单。');
  }, null, true);
}

$('import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const source = JSON.parse(await file.text());
    if (source?.mode === 'yan') {
      confirmLegacyMerge(Ledger.read(source, 'yan'));
      return;
    }
    const incoming = Ledger.read(source, 'normal');
    task(t('恢复数据'), t('将替换当前账本的全部账期、账户、收入和转账，以及分类、标签和账本设置。未保存草稿也会清除。'), t('替换并恢复'), () => {
      Ledger.advanceTo(incoming, Ledger.timestamp().slice(0, 7));
      persist(incoming, true);
      drafts.clear();
      selectedMonth = book.current_month;
      calendarSelection = '';
      reportCategory = '';
      expenseHistory = activityHistory = null;
      expensePager.page = activityPager.page = incomePager.page = 0;
      clearEntry();
      render();
      return t('已导入备份。');
    }, null, true);
  } catch (error) {
    show(t('导入失败'), node('p', error instanceof SyntaxError ? t('文件不是有效的 JSON。') : errorText(error)));
  }
});
$('reset-book').addEventListener('click', () => {
  const token = t('清空');
  const label = node('label', t('输入「{0}」确认', token));
  const confirmation = node('input');
  confirmation.required = true;
  confirmation.autocomplete = 'off';
  confirmation.maxLength = Math.max(8, token.length + 2);
  label.append(confirmation);
  task(t('删除账本数据'), t('将清空所有账期，删除支出、收入、转账、各期预算、目标和未保存草稿。账户回到期初余额，分类、标签和默认偏好保留。'), t('确认删除'), () => {
    if (confirmation.value.trim() !== token) throw new Error(t('请输入「{0}」再确认。', token));
    const next = Ledger.fresh('normal');
    next.categories = clone(book.categories);
    next.incomeCategories = clone(book.incomeCategories);
    next.tags = clone(book.tags);
    next.accounts = clone(book.accounts);
    next.defaultTarget = book.defaultTarget;
    next.largeExpense = book.largeExpense;
    persist(next, true);
    drafts.clear();
    selectedMonth = book.current_month;
    calendarSelection = '';
    expenseHistory = activityHistory = null;
    expensePager.page = activityPager.page = incomePager.page = 0;
    clearEntry();
    render();
    return t('已清空账本。');
  }, label, true);
});
$('add-budget').addEventListener('click', () => {
  const label = node('label', t('当期增加额（元）'));
  const input = node('input');
  input.inputMode = 'decimal';
  input.placeholder = amountInput(0);
  input.required = true;
  label.append(input);
  task(t('增加预算'), '', t('增加预算'), () => {
    if (!isCurrent()) throw new Error(t('账期已变更，请重新打开。'));
    const amount = parseAmount(input.value.trim());
    const next = Ledger.entryDraft(book);
    const rec = next.months[selectedMonth] ??= Ledger.record();
    if (rec.extra + amount > Ledger.MAX) throw new Error(t('追加预算超出可记录范围。'));
    rec.extra += amount;
    persist(next);
    render();
    return t('已增加 {0} 预算。', money(amount));
  }, label);
});
window.addEventListener('storage', event => {
  if (event.key === customThemeKey) {
    customTheme = LedgerTheme.read(event.newValue);
    syncCustomThemeFields();
    if (document.documentElement.dataset.theme === 'custom') {
      LedgerTheme.stopReveal();
      applyTheme('custom');
      render();
    }
    return;
  }
  if (event.key === themeKey) {
    LedgerTheme.stopReveal();
    applyTheme(event.newValue ?? 'base');
    render();
    return;
  }
  if (event.key !== bookKey || memory !== null) return;
  const wasEditing = editing != null;
  const wasCalendarEntry = Boolean(calendarEntryDate);
  const wasCurrent = isCurrent();
  const viewed = selectedMonth;
  keepDraft();
  if ($('option-picker').open) $('option-picker').close();
  if (dialog.open) dialog.close();
  load();
  if (!wasCurrent) selectedMonth = viewed;
  if (selectedMonth !== viewed) calendarSelection = '';
  clearEntry();
  restoreDraft();
  render();
  if ((wasEditing || wasCalendarEntry) && entrySheet.open) entrySheet.close();
  notify(wasEditing ? t('其他页面已更新账本。请重新打开记录编辑。') : t('账本已同步其他页面的更新。'));
});
let savedTheme = 'base';
try {
  savedTheme = localStorage.getItem(themeKey) ?? 'base';
  customTheme = LedgerTheme.read(localStorage.getItem(customThemeKey));
  if (localStorage.getItem('heng-ledger-display') === 'list') ledgerDisplay = 'list';
} catch { /* storage status is shown by load */ }
const updateStaticLanguage = LedgerI18n.bind(document);
const languageTrigger = $('language-pick');
const languageCurrent = $('language-current');

function renderLanguage(theme = document.documentElement.dataset.theme) {
  document.documentElement.lang = locale();
  updateStaticLanguage();
  const preference = LedgerI18n.preference();
  const selected = LedgerI18n.languageOptions(preference).find(option => option.key === preference);
  const localName = node('span', selected.label);
  if (selected.lang) localName.lang = selected.lang;
  languageCurrent.replaceChildren(localName, document.createTextNode(' · ' + selected.detail));
  renderEntryChoices();
  renderSort();
  $('sidebar-toggle').setAttribute('aria-label',
    document.body.classList.contains('sidebar-compact') ? t('展开侧栏') : t('收起侧栏'));
  applyTheme(theme);
}

syncCustomThemeFields();
renderLanguage(savedTheme);
initializeBook();

function switchLanguage(value) {
  if (value === LedgerI18n.preference()) return;
  LedgerI18n.setPreference(value);
  renderLanguage();
  expenseOrder = expenseScopeCache = wheelScope = null;
  custody();
  updatePurchase();
  if (jumpPicker.open && jumpYear) renderJumpMonths();
  render();
}

languageTrigger.addEventListener('click', () => openPicker(languageTrigger, t('语言和地区'), t('搜索语言或地区'),
  LedgerI18n.languageOptions(), LedgerI18n.preference(), switchLanguage));
window.addEventListener('bill-backup-picker-unavailable', () => notify(t('未找到可打开备份的文件管理器。')));

function finishOpening() {
  const root = document.documentElement;
  if (!root.hasAttribute('data-opening')) return;
  if (!root.hasAttribute('data-opening-run')) {
    window.addEventListener('bill-opening-start', finishOpening, {once:true});
    return;
  }
  const revealApp = () => {
    root.removeAttribute('data-opening');
    root.removeAttribute('data-opening-run');
  };
  const parts = [...$('bill-opening').querySelectorAll('.bill-opening-part')];
  if (typeof parts[0].getAnimations !== 'function') {
    setTimeout(revealApp, 600);
    return;
  }
  const animations = parts.flatMap(part => part.getAnimations());
  Promise.allSettled(animations.map(animation => animation.finished)).then(revealApp);
}

finishOpening();
setInterval(refreshHeaderClock, 1_000);
setInterval(checkCalendar, 30_000);
window.addEventListener('focus', checkCalendar);
document.addEventListener('visibilitychange', checkCalendar);
