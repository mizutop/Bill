const assert = require('node:assert/strict');
const test = require('node:test');
const Ledger = require('../ledger-web.js');
const Analysis = require('../ledger-analysis.js');
const Calendar = require('../ledger-calendar.js');
const Theme = require('../ledger-theme.js');
const Fx = require('../ledger-fx.js');

function expense(amount, time, category = '餐饮') {
  return {amount, time, category, sub: 'a', note: ''};
}

test('each preset subcategory has a display color and custom subcategories can use the neutral color', () => {
  const {categories, incomeCategories} = Ledger.fresh('normal', '2026-12');
  const neutral = new Set(['自驾', '物业', '杂项', '其他']);
  for (const group of [...categories, ...incomeCategories]) {
    for (const sub of group.subs) {
      const color = Ledger.subcategoryColor(sub);
      assert.ok(Ledger.tagPresetColors.includes(color), sub);
      assert.equal(color === 'gray', neutral.has(sub), sub);
    }
  }
  assert.equal(Ledger.subcategoryColor('自定义子分类'), 'gray');
  assert.equal(Ledger.subcategoryColor('constructor'), 'gray');
});

test('legacy income remains unclassified at the child level while new income categories and subcategories round-trip', () => {
  const input = {
    current_month:'2026-12',months:{},accounts:[{id:'a',name:'Bank',kind:'bank',currency:'CNY',opening:0}],
    cashEntries:[{id:'old',kind:'income',accountId:'a',amount:250,time:'2026-12-08 10:00',note:'',category:'工资'}],
  };
  const book = Ledger.read(input,'normal');
  assert.equal(book.cashEntries[0].sub,undefined);
  assert.ok(book.incomeCategories.find(group=>group.name === '工资').subs.includes('基本工资'));
  book.incomeCategories.push({name:'Side business',subs:['Invoices']});
  book.cashEntries.push({...book.cashEntries[0],id:'new',category:'Side business',sub:'Invoices'});
  assert.deepEqual(Ledger.read(Ledger.exportBook(book),'normal'),book);
  assert.equal(Analysis.cashIncomeByDay(book).get('2026-12-08').amount,50000);
});

test('foreign purchases debit the account in the original currency and preserve the CNY budget amount', () => {
  const book = Ledger.fresh('normal','2026-12');
  book.accounts = [{id:'dollar',name:'Card',kind:'bank',currency:'USD',opening:30000}];
  const quote = Fx.reference('USD','CNY');
  const native = {method:'self',paid:1000,reference:1200,discount:{kind:'minus',value:100}};
  const converted = Ledger.convertPurchase(native,'USD',quote.rate);
  const advance = {method:'proxy-pay',paid:2000,recovered:400,reimbursed:false};
  book.months[book.current_month] = {...Ledger.record(),expenses:[
    {...expense(converted.paid,'2026-12-08 10:00'), accountId:'dollar',purchase:converted,foreignPayment:{purchase:native,...quote}},
    {...expense(0,'2026-12-08 11:00'),accountId:'dollar',purchase:Ledger.convertPurchase(advance,'USD',quote.rate),foreignPayment:{purchase:advance,...quote}},
  ]};
  assert.equal(Ledger.accountBalances(book).get('dollar'),27400);
  assert.equal(Ledger.stats(book.months[book.current_month]).spent,6660);
  assert.deepEqual(Ledger.read(Ledger.exportBook(book),'normal'),book);
});

test('the embedded exchange snapshot covers every account pair and constrains custom rates', () => {
  const quote = Fx.reference('USD','CNY');
  assert.deepEqual(quote,{rate:6.6596,date:'2026-12-07'});
  assert.deepEqual(Fx.bounds(quote.rate),{minimum:5.32768,maximum:7.99152});
  assert.ok(Fx.allows(5.32768,quote.rate));
  assert.ok(Fx.allows(7.99152,quote.rate));
  assert.equal(Fx.allows(5.327679999,quote.rate),false);
  assert.equal(Fx.allows(7.991520001,quote.rate),false);
  assert.equal(Fx.reference('USD','USD'),null);
  for (const from of Ledger.currencies) {
    for (const to of Ledger.currencies.filter(code=>code!==from)) {
      const reference = Fx.reference(from,to);
      assert.ok(Fx.allows(reference?.rate, reference?.rate),from + ' → ' + to);
    }
  }
  assert.equal(Fx.received(100,1.5,0),200);
  assert.equal(Fx.received(1,1.5,2),2);
  assert.equal(Fx.received(1,0.4,2),0);
});

test('currency exchanges preserve both original amounts and the historical reference in backups', () => {
  const book = Ledger.fresh('normal','2026-12');
  book.accounts = [
    {id:'source',name:'USD',kind:'bank',currency:'USD',opening:20000},
    {id:'target',name:'CNY',kind:'bank',currency:'CNY',opening:500},
  ];
  book.cashEntries = [{
    id:'fx',kind:'transfer',accountId:'source',toAccountId:'target',amount:10000,time:'2026-12-08 10:00',note:'',
    exchange:{received:42000,rate:4.2,reference:{rate:4,date:'2025-12-07'}},
  }];
  const backup = Ledger.exportBook(book);
  assert.equal(backup.cashEntries[0].exchange.received,420);
  assert.deepEqual(Ledger.read(backup,'normal'),book);
  assert.deepEqual(Ledger.read(book,'normal',true),book);
  assert.deepEqual([...Ledger.accountBalances(book)],[['source',10000],['target',42500]]);
  backup.cashEntries[0].exchange.received++;
  assert.throws(()=>Ledger.read(backup,'normal'),/兑换记录格式有误/);
});

test('regional currencies retain cents and currencies with no decimal places reject fractional amounts', () => {
  const book = Ledger.fresh('normal', '2026-12');
  book.accounts = ['GBP','KRW','TWD'].map(currency => ({
    id:currency, name:currency, kind:'bank', currency, opening:10000,
  }));
  book.cashEntries = [
    {id:'gb-income', kind:'income', accountId:'GBP', amount:1250, category:'工资', time:'2026-12-08 10:00', note:''},
    {id:'tw-income', kind:'income', accountId:'TWD', amount:2901, category:'奖金', time:'2026-12-08 10:00', note:''},
  ];
  assert.deepEqual(Ledger.read(Ledger.exportBook(book), 'normal'), book);
  assert.equal(Ledger.accountBalances(book).get('TWD'),12901);
  book.accounts[1].opening = 12345;
  assert.throws(() => Ledger.read(Ledger.exportBook(book), 'normal'), {ledgerCurrency:'KRW'});
});

test('custom theme palettes keep readable text on light and dark surfaces', () => {
  for (const color of ['#000000','#ffffff','#d8ff00','#fffff0','#ff00ff','#4d7b64']) {
    for (const mode of ['light','dark']) {
      const palette = Theme.palette({color,mode});
      assert.match(palette.page, /^#[0-9a-f]{6}$/);
      for (const surface of ['page','panel','field','selection']) {
        for (const ink of ['ink','muted','accent']) assert.ok(Theme.contrast(palette[surface],palette[ink]) >= 4.5);
      }
      assert.ok(Theme.contrast(palette.accent,mode === 'dark' ? '#101112' : '#ffffff') >= 4.5);
    }
  }
  assert.equal(Theme.read('{"color":"red","mode":"light"}'),null);
  assert.deepEqual(Theme.read('{"color":"#ABCDEF","mode":"dark"}'),{color:'#abcdef',mode:'dark'});
});

test('the retired game ledger merges without replacing ordinary records or duplicating ids', () => {
  const book = Ledger.fresh('normal', '2026-12');
  book.months['2026-12'] = {...Ledger.record(), target:50000, expenses:[expense(230, '2026-12-01')]};
  book.accounts = [{id:'cash',name:'日常现金',kind:'cash',currency:'CNY',opening:1000}];
  const old = {mode:'yan',current_month:'2026-12',
    accounts:[{id:'cash',name:'游戏账户',kind:'cash',currency:'CNY',opening:200}],
    tags:[{id:'old',name:'充值',color:'amber'}],
    months:{'2026-12':{expenses:[{category:'游戏消费',sub:'充值',amount:95,time:'2026-12-07 12:00',
      accountId:'cash',tagIds:['old'],purchase:{method:'self',paid:95,productId:'pearls-1000',reference:100}}]}}};
  let id = 0;
  const merged = Ledger.mergeLegacyBook(book, Ledger.read(old, 'yan'), () => 'new-' + ++id);
  const month = merged.months['2026-12'];
  assert.equal(month.target,50000);
  assert.equal(month.expenses.length,2);
  assert.equal(month.expenses[1].category,'燕云十六声');
  assert.equal(month.expenses[1].amount,9500);
  assert.equal(month.expenses[1].accountId,'new-1');
  assert.equal(month.expenses[1].note,'1000 长鸣珠');
  assert.deepEqual(month.expenses[1].tagIds,['game-yanyun','game-recharge']);
  assert.equal(book.months['2026-12'].expenses.length,1);
  assert.deepEqual(Ledger.read(Ledger.exportBook(merged), 'normal'), merged);
  assert.throws(() => Ledger.mergeLegacyBook(merged, Ledger.read(old, 'yan'), () => 'new'), /已合并/);
});

test('game category and tags are seeded once when reading pre-upgrade books', () => {
  const book = Ledger.read({current_month:'2026-12', months:{}, categories:[{name:'自定义',subs:['a']}],
    tags:[{id:'existing',name:'月卡',color:'jade'}]}, 'normal');
  assert.deepEqual(book.categories.map(item=>item.name),['自定义','燕云十六声']);
  assert.equal(book.tags.filter(item=>item.name==='月卡').length,1);
  book.tags = book.tags.filter(item=>item.name!=='充值');
  book.categories.pop();
  assert.deepEqual(Ledger.read(Ledger.exportBook(book), 'normal'), book);
});

test('decimal imports round half a cent consistently', () => {
  const values = [1.005, 10.075, 0.005, 12.34];
  const source = {current_month: '2026-12', months: {'2026-12': {expenses: values.map(amount => expense(amount, '2026-12-01'))}}};
  const book = Ledger.read(source, 'normal');
  assert.deepEqual(book.months['2026-12'].expenses.map(item => item.amount), [101, 1008, 1, 1234]);
  assert.deepEqual(Ledger.read(Ledger.exportBook(book, 'normal'), 'normal'), book);
});

test('the new budget applies to the current month and keeps settled legacy budgets', () => {
  const legacy = {current_month: '2026-12', months: {
    '2026-11': {budget: 1450, expenses: [expense(1350, '2026-11-04')]},
    '2026-12': {extra: 25, surplus: 100},
  }};
  const book = Ledger.read(legacy, 'normal');
  assert.equal(Ledger.stats(book.months['2026-11']).balance, 10000);
  assert.equal(Ledger.stats(book.months['2026-12']).budget, 212500);
  assert.equal(Ledger.stats(Ledger.record()).budget, 200000);
  Ledger.advanceTo(book, '2027-01');
  assert.equal(Ledger.stats(book.months['2027-01']).budget, 412500);
  assert.deepEqual(Ledger.read(Ledger.exportBook(book, 'normal'), 'normal'), book);
});

test('category statistics include counts and classes with no personal spending', () => {
  const expenses = [expense(1200, '', '餐饮'), expense(300, '', '餐饮'), expense(0, '', '交通'), expense(50, '', '')];
  assert.deepEqual(Analysis.categoryTotals(expenses), [
    {name: '餐饮', count: 2, amount: 1500}, {name: '其他', count: 1, amount: 50}, {name: '交通', count: 1, amount: 0},
  ]);
  assert.deepEqual(Analysis.spendingCategories(expenses), [['餐饮', 1500], ['其他', 50]]);
});

test('the archive starts after 14 calendar days and date queries include both endpoints', () => {
  const today = '2027-01-07';
  const start = Calendar.shiftDay(today, -13);
  assert.equal(start, '2026-12-25');
  const window = {start, today};
  assert.equal(Analysis.matchesTimeline('2026-12-25', window), true);
  assert.equal(Analysis.matchesTimeline('2027-01-07', window), true);
  assert.equal(Analysis.matchesTimeline('2026-12-24', window), false);
  assert.equal(Analysis.matchesTimeline('2027-01-08', window), false);
  assert.equal(Analysis.matchesTimeline('', window), false);
  const history = {...window, history:true};
  assert.equal(Analysis.matchesTimeline('2026-12-24', history), true);
  assert.equal(Analysis.matchesTimeline('2026-12-25', history), false);
  assert.equal(Analysis.matchesTimeline('', history), true);
  assert.equal(Analysis.matchesTimeline('', {...history, to:'2026-12-24'}), false);
  const query = {...history, from:'2026-12-20', to:'2026-12-22'};
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-23'].map(day => Analysis.matchesTimeline(day, query)), [false, true, true, false]);
});

test('timeline expenses span months and preserve the source identity of old bills', () => {
  const book = Ledger.fresh('normal', '2027-01');
  book.months['2026-11'] = {...Ledger.record(), expenses: [expense(30, '')]};
  book.months['2026-12'] = {...Ledger.record(), expenses: [expense(40, '2026-12-24'), expense(50, '2026-12-25')]};
  book.months['2027-01'] = {...Ledger.record(), expenses: [expense(60, '2027-01-07')]};
  const window = {start:'2026-12-25', today:'2027-01-07'};
  assert.deepEqual(Analysis.timelineExpenses(book, window).map(item => [item.month, item.index, item.expense.amount]), [
    ['2026-12', 1, 50], ['2027-01', 0, 60],
  ]);
  assert.deepEqual(Analysis.timelineExpenses(book, {...window, history:true}).map(item => item.expense.amount), [30, 40]);
  assert.deepEqual(Analysis.timelineExpenses(book, {...window, history:true, from:'2026-12-24'}).map(item => item.expense.amount), [40]);
});

test('expense dates reject invalid months and honor Gregorian leap years', () => {
  assert.equal(Analysis.dateIndex('2024-02-29', '2024-02'), 29);
  assert.equal(Analysis.dateIndex('2025-02-29', '2025-02'), 0);
  assert.equal(Analysis.dateIndex('2026-00-01', '2026-00'), 0);
  assert.equal(Analysis.dateIndex('2026-13-01', '2026-13'), 0);
  assert.equal(Analysis.dateIndex('0000-01-01', '0000-01'), 0);
  assert.equal(Analysis.dateIndex('2026-11-30', '2026-12'), 0);
});

test('a dated advance does not supply dates for prior personal spending', () => {
  const book = Ledger.fresh('normal', '2026-12');
  book.months['2026-11'] = {...Ledger.record(), expenses: [
    expense(4100, ''),
    {...expense(0, '2026-11-01 12:00'), purchase: {method: 'proxy-pay', paid: 9000, recovered: 2000}},
  ]};
  const report = Analysis.report(book, '2026-12', '2026-12-07');
  assert.equal(report.comparable, null);
  assert.equal(report.priorUnavailable, true);
  assert.equal(report.totalOutstanding, 7000);
});

test('dated and undated spending reconcile across calendar, chart and category', () => {
  const book = Ledger.fresh('normal', '2026-12');
  const rec = {...Ledger.record(), expenses: [
    expense(2000, '2026-12-01 12:00'), expense(1500, '2026-12-07 12:00'),
    expense(950, '2026-12-31 12:00', '交通'), expense(1200, '', '交通'),
  ]};
  book.months['2026-12'] = rec;
  book.months['2026-11'] = {...Ledger.record(), expenses: [expense(3250, '2026-11-03'), expense(8700, '2026-11-20')]};
  const report = Analysis.report(book, '2026-12', '2026-12-07');
  assert.equal(report.trend.total, 3500);
  assert.equal(report.trend.unplotted, 2150);
  assert.equal(report.comparable.total, 3250);
  assert.equal(report.comparisonSafe, false);
  assert.equal(Analysis.calendar(rec, '2026-12').spent, 5650);
  assert.equal(report.categories.reduce((sum, [, amount]) => sum + amount, 0), 5650);
});

test('month-end applies successive deficits and stops recalculation at a gap', () => {
  const book = Ledger.fresh('normal', '2026-09');
  book.months['2026-09'] = {...Ledger.record(), expenses: [expense(Ledger.BASE + 10000, '2026-09-01')]};
  Ledger.advanceTo(book, '2026-10');
  assert.deepEqual([book.months['2026-10'].debt, book.months['2026-10'].locked], [10000, true]);
  book.months['2026-10'].expenses.push(expense(Ledger.BASE - 5000, '2026-10-01'));
  Ledger.advanceTo(book, '2026-11');
  assert.deepEqual([book.months['2026-11'].debt, book.months['2026-11'].penalty], [5000, 10000]);
  book.months['2026-09'].expenses[0].amount = Ledger.BASE - 10000;
  Ledger.refreshFrom(book, '2026-09');
  assert.deepEqual([book.months['2026-10'].surplus, book.months['2026-11'].surplus, book.months['2026-11'].penalty], [10000, 15000, 0]);
  book.months['2026-11'].surplus = 700;
  delete book.months['2026-10'];
  Ledger.refreshFrom(book, '2026-09');
  assert.equal(book.months['2026-11'].surplus, 700);
});

test('same-currency transfers conserve balances and recoveries preserve personal spending', () => {
  const book = Ledger.fresh('normal', '2026-12');
  book.accounts = [
    {id:'a', name:'工资卡', kind:'bank', currency:'CNY', opening:10000},
    {id:'b', name:'现金', kind:'cash', currency:'CNY', opening:2000},
    {id:'c', name:'日元账户', kind:'bank', currency:'JPY', opening:100000},
  ];
  book.cashEntries = [
    {id:'transfer', kind:'transfer', accountId:'a', toAccountId:'b', amount:2500, time:'2026-12-01 12:00', note:''},
    {id:'income', kind:'income', accountId:'a', amount:3500, time:'2026-12-02 12:00', note:'', category:'工资'},
  ];
  const advance = {method:'proxy-pay', paid:1500, recovered:400, reimbursed:false};
  book.months['2026-12'] = {...Ledger.record(), expenses: [
    {...expense(0, '2026-12-02 12:00'), accountId:'b', purchase:advance},
    {...expense(525, '2026-12-02 12:01'), accountId:'b'},
  ]};
  assert.equal(Ledger.personalAmount(advance), 0);
  assert.equal(Ledger.personalAmount({method:'aa', paid:1000, people:3}), 333);
  assert.throws(() => Ledger.personalAmount({method:'aa', paid:1000}, 1001));
  assert.deepEqual([...Ledger.accountBalances(book)], [['a',11000], ['b',2875], ['c',100000]]);
  assert.equal(Analysis.outstanding(book)[0].due, 1100);
  assert.equal(Ledger.stats(book.months['2026-12']).spent, 525);
  const backup = Ledger.exportBook(book, 'normal');
  assert.deepEqual(Ledger.read(backup, 'normal'), book);
  backup.cashEntries[0].toAccountId = 'c';
  assert.throws(() => Ledger.read(backup, 'normal'), /收付款记录格式有误/);
});

test('money entry, discounts and goals keep their documented boundaries', () => {
  assert.equal(Ledger.parseAmount('.01'), 1);
  assert.equal(Ledger.parseAmount('60', true), 6000);
  assert.throws(() => Ledger.parseAmount('0'));
  assert.throws(() => Ledger.parseAmount('1.001'));
  assert.equal(Ledger.estimate(501, {kind:'half'}), 251);
  assert.equal(Ledger.estimate(500, {kind:'minus', value:600}), 0);
  assert.deepEqual([74, 75, 90, 100, 101].map(value => Ledger.goalPressure(100, value).state),
    ['easy', 'watch', 'near', 'full', 'over']);

});

test('the 17 presets and the legacy iris retain their label associations', () => {
  const previousColors = ['jade', 'clay', 'blue', 'amber', 'plum', 'gray'];
  assert.equal(new Set(Ledger.tagColors).size, 18);
  assert.equal(new Set(Ledger.tagPresetColors).size, 17);
  assert.ok(!Ledger.tagPresetColors.includes('iris'));
  assert.equal(Ledger.legacyTagHex.iris, '#7679dc');
  assert.ok(previousColors.every(color => Ledger.tagColors.includes(color)));
  for (const mode of ['normal']) {
    const book = Ledger.fresh(mode, '2026-12');
    book.tags = Ledger.tagColors.map(color => ({
      id: color, name: Ledger.tagColorNames[color], color, archived: false,
    }));
    book.months['2026-12'] = {...Ledger.record(), expenses: [{
      ...expense(100, '2026-12-07 12:00'), tagIds: [...Ledger.tagColors],
    }]};
    const backup = Ledger.exportBook(book, mode);
    assert.deepEqual(Ledger.read(backup, mode), book);
    assert.deepEqual(Ledger.read(JSON.parse(JSON.stringify(book)), mode, true), book);
    backup.tags[0].color = 'unknown';
    assert.throws(() => Ledger.read(backup, mode), /消费标签的名称、颜色或编号有误/);
  }
});

test('expenses beyond the former budget cap remain in balances, settlement and backups', () => {
  const book = Ledger.fresh('normal', '2026-11');
  const november = {...Ledger.record(), expenses: [expense(999900, '2026-11-10')]};
  book.months['2026-11'] = november;
  assert.ok(Ledger.stats(november).remaining < 0);
  Ledger.advanceTo(book, '2026-12');
  assert.equal(book.months['2026-12'].debt, 999900 - Ledger.BASE);
  book.months['2026-12'].expenses.push(expense(250000, '2026-12-07'));
  assert.equal(Ledger.stats(book.months['2026-12']).balance, 2 * Ledger.BASE - 1249900);
  assert.deepEqual(Ledger.read(Ledger.exportBook(book, 'normal'), 'normal'), book);
});

test('the receipt scope distinguishes day, month, year and undated expenses', () => {
  const book = Ledger.fresh('normal', '2026-12');
  book.months['2026-12'] = {...Ledger.record(), expenses: [
    expense(2500, '2026-12-07 11:15'), expense(1500, '2026-12-09 10:30', '交通'),
    expense(400, '', '购物'), expense(0, '2026-12-07 13:00', '垫付'),
  ]};
  book.months['2026-11'] = {...Ledger.record(), expenses: [expense(4100, '2026-11-01 10:00', '交通')]};
  book.months['2025-12'] = {...Ledger.record(), expenses: [expense(90000, '2025-12-07 10:00')]};
  const get = options => Analysis.expenseScope(book, '2026-12', options);
  const composition = scope => Analysis.spendingCategories(scope.items.map(({expense}) => expense));
  const day = get({date:'2026-12-07'});
  assert.deepEqual([day.key, day.items.length, composition(day)], ['2026-12-07', 2, [['餐饮',2500]]]);
  const month = get();
  assert.deepEqual([month.key, month.items.length, composition(month)], ['2026-12', 4, [['餐饮',2500], ['交通',1500], ['购物',400]]]);
  const year = get({yearly:true});
  assert.deepEqual([year.key, year.items.length, composition(year)], ['2026', 5, [['交通',5600], ['餐饮',2500], ['购物',400]]]);
  const unassigned = get({date:'undated'});
  assert.deepEqual([unassigned.key, composition(unassigned)], ['2026-12-未归日', [['购物',400]]]);
  assert.deepEqual(composition(get({date:'2026-12-06'})), []);
});

test('custom labels accept only six-digit RGB hex and round-trip without losing their associations', () => {
  for (const mode of ['normal']) {
    const book = Ledger.fresh(mode, '2026-12');
    book.tags = [
      {id: 'custom', name: '自定义', color: '#00c8ff', archived: true},
      {id: 'named', name: '命名色', color: 'jade', archived: false},
      {id: 'black', name: '黑色', color: '#000000', archived: false},
      {id: 'white', name: '白色', color: '#ffffff', archived: false},
    ];
    book.months['2026-12'] = {...Ledger.record(), expenses: [
      {...expense(100, '2026-12-07 12:00'), tagIds: ['custom', 'named']},
    ]};
    const backup = Ledger.exportBook(book, mode);
    backup.tags[0].color = '#00C8FF';
    assert.deepEqual(Ledger.read(backup, mode), book);
    assert.deepEqual(Ledger.read(JSON.parse(JSON.stringify(book)), mode, true), book);
    for (const invalid of ['#fff', '#112233ff', '#12345g', '#012345\n', ' #012345', 'rgb(0 0 0)', 'red', 'custom',
      '#123456;--foo:red', '__proto__', null, 123456, ['#123456']]) {
      backup.tags[0].color = invalid;
      assert.throws(() => Ledger.read(backup, mode), /消费标签的名称、颜色或编号有误/);
    }
  }
});

test('the December solar terms retain their names alongside other almanac data', () => {
  assert.equal(Calendar.almanac('2026-12-07').term, '大雪');
  assert.equal(Calendar.almanac('2026-12-08').currentTerm, '大雪');
  assert.equal(Calendar.almanac('2026-12-22').term, '冬至');
  assert.match(Calendar.almanac('2026-12-22').lunar, /农历/);
  assert.equal(Calendar.almanac('2026-12-25').term, '');
  assert.ok(Calendar.almanac('2026-12-25').festivals.includes('圣诞节'));
});

test('the lunar year and zodiac switch at Lunar New Year', () => {
  const eve = Calendar.almanac('2026-02-16');
  const newYear = Calendar.almanac('2026-02-17');
  assert.deepEqual([eve.yearCycle,eve.zodiac], ['乙巳','蛇']);
  assert.deepEqual([newYear.yearCycle,newYear.zodiac,newYear.lunarText], ['丙午','马','正月初一']);
  assert.ok(newYear.festivals.includes('春节'));
});

test('theme intensity is optional in old preferences and affects saved custom palettes', () => {
  const legacy = {color:'#764ed6',mode:'dark'};
  assert.deepEqual(Theme.palette(legacy),Theme.palette({...legacy,strength:50}));
  const strong = {...legacy,strength:95};
  assert.deepEqual(Theme.read(JSON.stringify(strong)),strong);
  assert.notEqual(Theme.palette(strong).swatch,Theme.palette(legacy).swatch);
  const palette = Theme.palette(strong);
  assert.ok(Theme.contrast(palette.accent,palette.page) >= 4.5);
});

test('the old default category list expands, preserving existing custom lists and recorded categories', () => {
  const fresh = Ledger.fresh('normal', '2026-12');
  assert.equal(fresh.categories.length, 17);
  const input = {
    current_month: fresh.current_month,
    categories: fresh.categories.slice(0, 8).map(({name}) => ({name,subs:['a','b']})),
    months: {'2026-12': {expenses:[{...expense(20, '2026-12-01'), sub:'b'}]}},
  };
  const expanded = Ledger.read(input,'normal');
  assert.deepEqual(expanded.categories, fresh.categories);
  assert.equal(expanded.months['2026-12'].expenses[0].sub, 'b');
  input.categories[0].subs.push('晚餐');
  assert.deepEqual(Ledger.read(input,'normal').categories.slice(0,-1), input.categories);
  assert.deepEqual([Ledger.largeExpenseThreshold(0, 0), Ledger.largeExpenseThreshold(0, 100001),
    Ledger.largeExpenseThreshold(2024, 100001)], [30000,25001,2024]);
});

test('period income respects year boundaries and propagates FX estimates only within scope', () => {
  const days = new Map([
    ['2025-12-31', {amount:9900,count:1,estimated:true}],
    ['2026-01-01', {amount:350,count:2,estimated:false}],
    ['2026-12-31', {amount:100,count:1,estimated:true}],
  ]);
  assert.deepEqual(Analysis.periodIncome(days,'2026-01'), {count:2,amount:350,estimated:false});
  assert.deepEqual(Analysis.periodIncome(days,'2026'), {count:3,amount:450,estimated:true});
  assert.deepEqual(Analysis.periodIncome(days,'2027'), {count:0,amount:0,estimated:false});
});

test('manual colors survive storage and maintain contrast across modes', () => {
  for (const mode of ['light','dark']) {
    const role = mode === 'dark' ? '#111111' : '#eeeeee';
    const draft = {color:'#ff0099',mode,ink:role,icon:role,page:'#888888'};
    assert.deepEqual(Theme.read(JSON.stringify(draft)),draft);
    const colors = Theme.palette(draft);
    for (const surface of ['page','panel','field','selection']) {
      for (const key of ['ink','icon','muted','accent']) {
        assert.ok(Theme.contrast(colors[key],colors[surface]) >= 4.5);
      }
    }
  }
  assert.equal(Theme.read('{"mode":"dark","color":"#111111","ink":"invalid"}').ink,undefined);
});

test('entry drafts isolate month rollovers and leave unrelated lists shared', () => {
  const book = Ledger.fresh('normal','2026-11');
  book.months['2026-11'] = {...Ledger.record(), expenses:[expense(1500,'2026-11-05 12:00')]};
  Ledger.advanceTo(book,'2026-12');
  const original = JSON.stringify(book);
  const next = Ledger.entryDraft(book);
  const nov = next.months['2026-11'];
  nov.expenses = [...nov.expenses, expense(2800,'2026-11-07 12:00')];
  Ledger.refreshFrom(next,'2026-11');
  assert.equal(next.months['2026-12'].surplus,book.months['2026-12'].surplus-2800);
  assert.equal(next.months['2026-12'].expenses,book.months['2026-12'].expenses);
  assert.equal(JSON.stringify(book),original);
});

test('large local snapshots round-trip optional fields without changing exported backups', () => {
  const book = Ledger.fresh('normal','2026-12');
  book.accounts = [{id:'a',name:'wallet',kind:'cash',currency:'CNY',opening:100}];
  book.cashEntries = [{kind:'income',id:'salary',time:'2026-12-05 12:30',accountId:'a',amount:1000,category:'work',sub:'bonus',note:'test'}];
  assert.deepEqual(Ledger.decodeLocal(Ledger.encodeLocal(book)),book);
  const rows=Array.from({length:17000},(_,i)=>({...expense(i+1,'2026-12-02 10:00'),note:'note '+i}));
  rows[0].accountId='a';
  rows[0].tagIds=['one','two'];
  rows[1].date='2026-12-02';
  book.months['2026-12']={...Ledger.record(),expenses:rows};
  const packed=Ledger.encodeLocal(book);
  assert.ok(packed.length < JSON.stringify(book).length);
  const restored=Ledger.read(Ledger.decodeLocal(packed),'normal',true);
  assert.deepEqual(Ledger.exportBook(restored),Ledger.exportBook(book));
  rows[2].amount=444;
  assert.equal(Ledger.decodeLocal(Ledger.encodeLocal(book)).months['2026-12'].expenses[2].amount,444);
  assert.throws(()=>Ledger.decodeLocal('{"billStorage":2,"data":{"months":{},"cashEntries":[[]]}}'));
});
