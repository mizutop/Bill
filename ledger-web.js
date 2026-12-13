/* Calculations use integer cents. JSON import/export uses the desktop yuan format. */
const Ledger = (() => {
  const fx = typeof module !== 'undefined' ? require('./ledger-fx.js') : LedgerFx;
  const BASE = 200000;
  const LEGACY_BASE = 140000;
  const LIMIT = 40000;
  const MAX = 1_000_000_000_000;
  const hasOwn = (record, key) => Object.prototype.hasOwnProperty.call(record, key);

  function cloneBook(book) {
    // The ledger stores only JSON values, including dates and amounts.
    return typeof structuredClone === 'function' ? structuredClone(book) : JSON.parse(JSON.stringify(book));
  }
  // Entry edits replace records instead of mutating them. Carry-over can
  // change any later month header, but only touched lists need copying.
  function entryDraft(book) {
    const months = {};
    for (const [key, rec] of Object.entries(book.months)) months[key] = {...rec};
    return {...book, months};
  }

  const tagColorNames = {
    clay:'朱红', coral:'珊瑚', orange:'橙橘', amber:'琥珀', yellow:'柠黄', lime:'青柠',
    olive:'橄榄', jade:'松绿', mint:'薄荷', teal:'孔雀绿', cyan:'晴蓝', blue:'靛蓝',
    iris:'鸢蓝', violet:'藤紫', plum:'梅紫', pink:'玫红', brown:'栗褐', gray:'墨灰',
  };
  const tagColors = Object.keys(tagColorNames);
  const tagPresetColors = tagColors.filter(color => color !== 'iris');
  const legacyTagHex = {iris: '#7679dc'};

  function normalizeTagColor(value) {
    if (tagColors.includes(value)) return value;
    return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value)
      ? value.toLowerCase() : null;
  }
  const accountKinds = {cash:'现金', bank:'银行卡', wallet:'电子钱包', credit:'信用账户', other:'其他'};
  const currencyRegions = {
    CNY:['CN'], USD:['US'], EUR:['EU','AT','BE','BG','HR','CY','EE','FI','FR','DE','GR','IE','IT','LV','LT','LU','MT','NL','PT','SK','SI','ES'],
    JPY:['JP'], HKD:['HK'], GBP:['GB'], TWD:['TW'], KRW:['KR'], SGD:['SG'], AUD:['AU'], CAD:['CA'], NZD:['NZ'],
    CHF:['CH','LI'], SEK:['SE'], NOK:['NO'], DKK:['DK'], PLN:['PL'], CZK:['CZ'], HUF:['HU'], RON:['RO'],
    ISK:['IS'], INR:['IN'], IDR:['ID'], MYR:['MY'], PHP:['PH'], THB:['TH'], VND:['VN'], BDT:['BD'], PKR:['PK'],
    AED:['AE'], SAR:['SA'], ILS:['IL'], TRY:['TR'], MXN:['MX'], BRL:['BR'], ARS:['AR'], CLP:['CL'], COP:['CO'],
    PEN:['PE'], ZAR:['ZA'], EGP:['EG'], NGN:['NG'], KES:['KE'],
  };
  const currencies = Object.keys(currencyRegions);
  const zeroDecimalCurrencies = new Set(['JPY','KRW','ISK','VND','CLP']);
  const currencyDigits = code => zeroDecimalCurrencies.has(code) ? 0 : 2;

  function validateCurrencyAmount(amount, currency) {
    if (currencyDigits(currency) === 0 && amount % 100) {
      throw Object.assign(new RangeError('请输入整数金额（' + currency + '）。'), {ledgerCurrency:currency});
    }
  }
  const monthPattern = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
  const gameCategory = {name:'燕云十六声', subs:['外观','月卡','战令','充值','其他']};
  const gameTags = [['game-yanyun','燕云十六声','jade'], ['game-cosmetic','外观','plum'],
    ['game-month-pass','月卡','blue'], ['game-battle-pass','战令','clay'], ['game-recharge','充值','amber']];
  const normalCategories = [
    ['餐饮', ['正餐', '饮品', '零食']], ['交通', ['公交地铁', '打车', '自驾']],
    ['购物', ['服饰', '日用', '数码']], ['住房', ['房租', '物业', '家居']],
    ['娱乐', ['影音', '游戏', '活动']], ['医疗', ['就诊', '药品', '体检']],
    ['学习', ['书籍', '课程', '考试']], ['其他', ['杂项']],
    ['水电通信', ['水电燃气', '话费网费']], ['旅行', ['住宿', '门票', '行程交通']],
    ['运动', ['健身', '装备']], ['宠物', ['食品', '用品', '医疗']],
    ['人情', ['礼物', '红包', '聚会']], ['订阅', ['软件', '会员']],
    ['家庭', ['育儿', '长辈', '家庭用品']], ['保险', ['医疗险', '财产险']],
  ].map(([name, subs]) => ({name, subs}));
  const incomeCategories = [
    ['工资',['基本工资','加班费','津贴']], ['奖金',['绩效奖金','年终奖']],
    ['退款',['购物退款','服务退款']], ['兼职',['项目报酬','劳务报酬']],
    ['礼金',['节日礼金','其他']], ['其他收入',['利息','其他']],
  ].map(([name, subs]) => ({name, subs}));

  const subcategoryColors = {
    正餐:'orange', 饮品:'cyan', 零食:'pink',
    公交地铁:'blue', 打车:'teal', 自驾:'gray',
    服饰:'violet', 日用:'olive', 数码:'blue',
    房租:'brown', 物业:'gray', 家居:'amber',
    影音:'plum', 游戏:'violet', 活动:'coral',
    就诊:'teal', 药品:'jade', 体检:'cyan',
    书籍:'blue', 课程:'violet', 考试:'amber', 杂项:'gray',
    水电燃气:'amber', 话费网费:'cyan',
    住宿:'brown', 门票:'coral', 行程交通:'teal',
    健身:'jade', 装备:'blue',
    食品:'orange', 用品:'mint', 医疗:'teal',
    礼物:'pink', 红包:'clay', 聚会:'plum',
    软件:'blue', 会员:'violet',
    育儿:'pink', 长辈:'brown', 家庭用品:'olive',
    医疗险:'teal', 财产险:'blue',
    外观:'plum', 月卡:'blue', 战令:'clay', 充值:'amber', 其他:'gray',
    基本工资:'jade', 加班费:'teal', 津贴:'mint',
    绩效奖金:'amber', 年终奖:'yellow',
    购物退款:'blue', 服务退款:'cyan',
    项目报酬:'violet', 劳务报酬:'olive',
    节日礼金:'clay', 利息:'jade',
  };

  function subcategoryColor(name) {
    return hasOwn(subcategoryColors, name) ? subcategoryColors[name] : 'gray';
  }

  function timestamp(date = new Date()) {
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function fresh(mode, current_month = timestamp().slice(0, 7)) {
    const categories = mode === 'yan' ? [{name:'游戏消费', subs:[...gameCategory.subs]}]
      : normalCategories.map(({name, subs}) => ({name, subs:[...subs]}));
    const book = {current_month, months: {}, categories,
      tags: [], incomeCategories:cloneBook(incomeCategories), defaultTarget: 0, largeExpense: 0, accounts: [], cashEntries: []};
    if (mode !== 'yan') addGamePresets(book);
    return book;
  }

  function addGamePresets(book) {
    if (!book.categories.some(item => item.name === gameCategory.name)) {
      book.categories.push({name:gameCategory.name, subs:[...gameCategory.subs]});
    }
    for (const [id, name, color] of gameTags) {
      if (!book.tags.some(tag => tag.id === id || tag.name === name)) {
        book.tags.push({id, name, color, archived:false});
      }
    }
    book.gamePresets = true;
  }

  function record() {
    return {baseBudget: BASE, extra: 0, surplus: 0, debt: 0, penalty: 0, locked: false, streak: 0, target: 0, expenses: []};
  }

  function stats(rec) {
    const budget = (rec.baseBudget ?? BASE) + rec.extra + rec.surplus - rec.penalty;
    const spent = rec.expenses.reduce((sum, item) => sum + item.amount, 0);
    const limit = rec.locked ? 0 : LIMIT;
    return {
      budget, spent, limit,
      remaining: budget + limit - spent,
      overdraft: Math.max(0, limit - Math.max(0, spent - budget)),
      balance: budget - spent - rec.debt,
    };
  }

  function nextMonth(value) {
    const [year, month] = value.split('-').map(Number);
    const to = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
    if (!monthPattern.test(to)) throw new Error('已到支持的最大账期。');
    return to;
  }

  function transfer(book, from, to) {
    const rec = book.months[from] ?? record();
    const {balance} = stats(rec);
    const next = book.months[to] ?? {...record(), target: book.defaultTarget || 0};
    const streak = balance < 0 ? (rec.locked ? rec.streak + 1 : 1) : 0;
    const penalty = balance < 0 && rec.locked ? Math.round(10000 * 2 ** (streak - 2)) : 0;
    if (penalty > MAX || Math.abs(balance) > MAX) throw new Error('结算金额超出可记录范围。');
    Object.assign(next, {
      streak, penalty, locked: balance < 0,
      surplus: Math.max(0, balance), debt: Math.max(0, -balance),
    });
    book.months[from] = rec;
    book.months[to] = next;
    return {to, next};
  }

  function settle(book) {
    const report = transfer(book, book.current_month, nextMonth(book.current_month));
    book.current_month = report.to;
    return report;
  }

  function advanceTo(book, month) {
    if (!monthPattern.test(month)) throw new Error('账期格式有误。');
    while (book.current_month < month) settle(book);
  }

  function refreshFrom(book, month) {
    while (month < book.current_month && hasOwn(book.months, month)) {
      const following = nextMonth(month);
      if (!hasOwn(book.months, following)) break;
      transfer(book, month, following);
      month = following;
    }
  }

  function cents(value, integer = false) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('账本包含无效金额。');
    let amount = value;
    if (!integer) {
      // Shift the decimal before rounding so 1.005 yuan lands exactly on 100.5 cents.
      const [digits, exponent = '0'] = String(value).split('e');
      amount = Math.round(Number(digits + 'e' + (Number(exponent) + 2)));
    }
    if (!Number.isSafeInteger(amount) || amount > MAX) throw new Error('金额超出可记录范围。');
    return amount;
  }

  function readFinance(value, book, integer) {
    const accounts = value.accounts ?? [];
    const entries = value.cashEntries ?? [];
    if (!Array.isArray(accounts) || !Array.isArray(entries)) throw new Error('账户或收付款格式有误。');
    const byId = new Map();
    book.accounts = accounts.map(account => {
      if (!account || typeof account.id !== 'string' || !account.id || byId.has(account.id) ||
          typeof account.name !== 'string' || !account.name.trim() || account.name.length > 48 ||
          !hasOwn(accountKinds, account.kind) || !currencies.includes(account.currency)) throw new Error('账户信息有误。');
      const opening = account.opening ?? 0;
      if (typeof opening !== 'number') throw new Error('账户期初余额有误。');
      const result = {id:account.id, name:account.name.trim(), kind:account.kind, currency:account.currency,
        opening:Math.sign(opening) * cents(Math.abs(opening), integer)};
      validateCurrencyAmount(result.opening, result.currency);
      byId.set(result.id, result);
      return result;
    });
    const ids = new Set();
    book.cashEntries = entries.map(entry => {
      const account = byId.get(entry?.accountId);
      const to = byId.get(entry?.toAccountId);
      const time = entry?.time;
      const date = typeof time === 'string' && /^[1-9]\d{3}-\d{2}-\d{2} \d{2}:\d{2}$/.test(time) ? new Date(time.replace(' ', 'T') + ':00Z') : null;
      if (!account || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) ||
          !['income', 'transfer'].includes(entry.kind) || !date || !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0, 16).replace('T', ' ') !== time || typeof entry.note !== 'string' ||
          (entry.kind === 'transfer' && (!to || to.id === account.id ||
            (to.currency !== account.currency && !entry.exchange)))) throw new Error('收付款记录格式有误。');
      const amount = cents(entry.amount, integer);
      if (amount === 0) throw new Error('收付款金额须大于零。');
      validateCurrencyAmount(amount, account.currency);
      ids.add(entry.id);
      const detail = entry.kind === 'transfer'
        ? {toAccountId:to.id, ...readExchange(entry.exchange, amount, account.currency, to.currency, integer)}
        : {category:typeof entry.category === 'string' ? entry.category : '其他收入'};
      if (entry.kind === 'income' && entry.sub != null) {
        if (typeof entry.sub !== 'string' || !entry.sub.trim()) throw new Error('分类或子分类格式有误。');
        detail.sub = entry.sub;
      }
      return {id:entry.id, kind:entry.kind, accountId:account.id, amount, time, note:entry.note, ...detail};
    });
    return byId;
  }

  function readExchange(exchange, amount, from, to, integer) {
    if (from === to && exchange == null) return {};
    const {rate, reference} = exchange ?? {};
    const quoteDate = reference?.date;
    const parsedDate = typeof quoteDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(quoteDate)
      ? new Date(quoteDate + 'T00:00:00Z') : null;
    if (from === to || !parsedDate || !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0,10) !== quoteDate || !fx.allows(rate, reference?.rate)) {
      throw new Error('兑换记录格式有误。');
    }
    const received = cents(exchange.received, integer);
    if (!received || received !== fx.received(amount, rate, currencyDigits(to))) throw new Error('兑换记录格式有误。');
    return {exchange:{received, rate, reference:{rate:reference.rate, date:quoteDate}}};
  }

  function accountBalances(book) {
    const balances = new Map(book.accounts.map(account => [account.id, account.opening]));
    for (const entry of book.cashEntries) {
      if (entry.kind === 'transfer') {
        balances.set(entry.accountId, balances.get(entry.accountId) - entry.amount);
        balances.set(entry.toAccountId, balances.get(entry.toAccountId) + (entry.exchange?.received ?? entry.amount));
      } else balances.set(entry.accountId, balances.get(entry.accountId) + entry.amount);
    }
    for (const {expenses} of Object.values(book.months)) {
      for (const expense of expenses) {
        if (!expense.accountId) continue;
        const purchase = expense.foreignPayment?.purchase ?? expense.purchase;
        const paid = purchase?.paid ?? expense.amount;
        balances.set(expense.accountId, balances.get(expense.accountId) - paid + advanceReceived(purchase));
      }
    }
    return balances;
  }

  function read(value, mode, integer = false) {
    const object = item => item && typeof item === 'object' && !Array.isArray(item);
    const string = item => typeof item === 'string';
    if (!object(value) || (value.months !== undefined && !object(value.months)) ||
        (!('months' in value) && !('current_month' in value))) throw new Error('请选择有效的账本 JSON 文件。');
    if (value.mode !== undefined && value.mode !== mode) throw new Error('这份备份属于另一个模式。');
    if (mode === 'yan' && value.mode !== 'yan' && !integer) throw new Error('桌面账本请在普通模式导入。');
    const book = fresh(mode, value.current_month ?? timestamp().slice(0, 7));
    const accounts = readFinance(value, book, integer);
    if (!string(book.current_month) || !monthPattern.test(book.current_month)) throw new Error('账期格式有误。');
    book.defaultTarget = cents(value.defaultTarget ?? 0, integer);
    book.largeExpense = cents(value.largeExpense ?? 0, integer);
    if (value.tags != null) {
      if (!Array.isArray(value.tags)) throw new Error('消费标签格式有误。');
      const ids = new Set();
      const names = new Set();
      book.tags = value.tags.map(tag => {
        const name = string(tag?.name) ? tag.name.trim() : '';
        const color = normalizeTagColor(tag?.color);
        if (!object(tag) || !string(tag.id) || !tag.id || ids.has(tag.id) || !name || name.length > 24 || names.has(name) ||
            !color) throw new Error('消费标签的名称、颜色或编号有误。');
        ids.add(tag.id);
        names.add(name);
        return {id: tag.id, name, color, archived: tag.archived === true};
      });
    }
    for (const type of ['categories','incomeCategories']) {
      if (value[type] == null) continue;
      if (!Array.isArray(value[type])) throw new Error('分类格式有误。');
      const names = new Set();
      const imported = value[type].map(category => {
        if (!object(category) || !string(category.name) || !category.name.trim() || names.has(category.name) ||
            (category.subs != null && (!Array.isArray(category.subs) || category.subs.some(sub => !string(sub) || !sub.trim())))) {
          throw new Error('分类或子分类格式有误。');
        }
        names.add(category.name);
        return {name: category.name, subs: category.subs?.length ? [...new Set(category.subs)] : [type === 'categories' ? 'a' : '其他']};
      });
      const legacyDefaults = type === 'categories' && mode === 'normal' && imported.length === 8 &&
        imported.every(({name, subs}, index) => name === normalCategories[index].name &&
          subs.length === 2 && subs[0] === 'a' && subs[1] === 'b');
      if (imported.length && !legacyDefaults) book[type] = imported;
    }
    for (const [month, raw] of Object.entries(value.months ?? {})) {
      if (!monthPattern.test(month) || !object(raw) || (raw.expenses != null && !Array.isArray(raw.expenses))) {
        throw new Error('月度记录格式有误。');
      }
      const rec = record();
      rec.baseBudget = raw.baseBudget == null ? (month < book.current_month ? LEGACY_BASE : BASE) : cents(raw.baseBudget, integer);
      rec.target = cents(raw.target ?? 0, integer);
      const oldBudget = !integer && 'budget' in raw ? cents(raw.budget ?? 0) : LEGACY_BASE;
      rec.extra = raw.extra == null ? Math.max(0, oldBudget - LEGACY_BASE) : cents(raw.extra, integer);
      const oldCarry = !integer && 'carry' in raw ? cents(raw.carry ?? 0) : 0;
      const debt = cents(raw.debt ?? 0, integer);
      for (const key of ['surplus', 'penalty']) rec[key] = cents(raw[key] ?? 0, integer);
      rec.debt = debt || oldCarry;
      rec.locked = raw.locked ?? (!debt && oldCarry > 0);
      rec.streak = raw.streak ?? Number(!debt && oldCarry > 0);
      if (typeof rec.locked !== 'boolean' || !Number.isSafeInteger(rec.streak) || rec.streak < 0) throw new Error('月度结算状态有误。');
      rec.expenses = (raw.expenses ?? []).map(item => {
        if (!object(item) || !string(item.category) || !string(item.sub ?? 'a') ||
            !string(item.note ?? '') || !string(item.time ?? '')) throw new Error('支出格式有误。');
        const expense = {category: item.category, sub: item.sub ?? 'a', amount: cents(item.amount, integer), note: item.note ?? '', time: item.time ?? ''};
        if (item.date != null) {
          if (!string(item.date) || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) throw new Error('消费日期格式有误。');
          expense.date = item.date;
        }
        if (item.purchase != null) {
          expense.purchase = readPurchase(item.purchase, integer);
          if (mode === 'yan' && !expense.note) {
            const id = item.purchase.productId;
            const previousNames = {'month-pass':'月卡','elite-pass':'精英战令','premium-pass':'典藏战令','pass-upgrade':'战令升级礼'};
            if (hasOwn(previousNames, id)) expense.note = previousNames[id];
            else if (typeof id === 'string' && /^pearls-\d{1,7}$/.test(id)) expense.note = id.slice(7) + ' 长鸣珠';
          }
        }
        if (item.accountId != null) {
          const account = accounts.get(item.accountId);
          if (!account || !['self','proxy-pay'].includes(expense.purchase?.method ?? 'self')) {
            throw new Error('账单的付款账户或付款方式有误。');
          }
          expense.accountId = item.accountId;
          if (account.currency !== 'CNY') {
            const {purchase:rawPurchase, rate, date} = item.foreignPayment ?? {};
            const day = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
            if (!day || !Number.isFinite(+day) || day.toISOString().slice(0,10) !== date || !fx.bounds(rate)) {
              throw new Error('外币付款明细有误。');
            }
            const native = readPurchase(rawPurchase, integer);
            const converted = convertPurchase(native, account.currency, rate);
            if (!expense.purchase || expense.amount !== personalAmount(converted) ||
                Object.keys(converted).some(key => key === 'discount'
                  ? JSON.stringify(converted.discount) !== JSON.stringify(expense.purchase.discount)
                  : converted[key] !== expense.purchase[key])) {
              throw new Error('外币付款明细有误。');
            }
            expense.foreignPayment = {purchase:native, rate, date};
          } else if (item.foreignPayment != null) throw new Error('外币付款明细有误。');
        } else if (item.foreignPayment != null) {
          throw new Error('外币付款明细有误。');
        }
        if (item.tagIds != null) {
          if (!Array.isArray(item.tagIds) || item.tagIds.some(id => !string(id) || !id)) throw new Error('支出的消费标签格式有误。');
          expense.tagIds = [...new Set(item.tagIds)];
        }
        return expense;
      });
      if (stats(rec).spent > MAX) throw new Error('月度支出超出可记录范围。');
      book.months[month] = rec;
    }
    if (mode !== 'yan' && value.gamePresets !== true) addGamePresets(book);
    if (value.legacyImported === true) book.legacyImported = true;
    return book;
  }

  function mergeLegacyBook(book, legacy, newId) {
    if (book.legacyImported) throw new Error('此账本已合并过旧版独立账本。');
    const next = cloneBook(book);
    addGamePresets(next);
    const category = next.categories.find(item => item.name === gameCategory.name);
    const accounts = new Map();
    for (const account of legacy.accounts) {
      const id = newId();
      accounts.set(account.id, id);
      next.accounts.push({...account, id});
    }
    const tags = new Map();
    for (const tag of legacy.tags) {
      const existing = next.tags.find(item => item.name === tag.name);
      const id = existing?.id ?? newId();
      tags.set(tag.id, id);
      if (!existing) next.tags.push({...tag, id});
    }
    for (const entry of legacy.cashEntries) {
      const copy = {...entry, id:newId(), accountId:accounts.get(entry.accountId)};
      if (entry.kind === 'transfer') copy.toAccountId = accounts.get(entry.toAccountId);
      next.cashEntries.push(copy);
    }
    for (const source of legacy.incomeCategories ?? []) {
      const group = next.incomeCategories.find(item=>item.name === source.name);
      if (group) group.subs = [...new Set([...group.subs, ...source.subs])];
      else next.incomeCategories.push({name:source.name, subs:[...source.subs]});
    }
    const firstMonth = Object.keys(legacy.months).sort()[0];
    for (const [month, source] of Object.entries(legacy.months)) {
      if (!source.expenses.length) continue;
      const target = next.months[month] ?? (next.months[month] = record());
      for (const entry of source.expenses) {
        const sub = entry.sub || '其他';
        if (!category.subs.includes(sub)) category.subs.push(sub);
        const defaultTags = next.tags.filter(tag => tag.name === gameCategory.name || tag.name === sub).map(tag => tag.id);
        const expense = {...entry, category:category.name, sub,
          tagIds:[...new Set([...defaultTags, ...(entry.tagIds ?? []).map(id => tags.get(id)).filter(Boolean)])]};
        if (entry.accountId) expense.accountId = accounts.get(entry.accountId);
        target.expenses.push(expense);
      }
      if (stats(target).spent > MAX) throw new Error('合并后有账期超过可记录金额。');
    }
    if (firstMonth) refreshFrom(next, firstMonth);
    next.legacyImported = true;
    return next;
  }

  // A single localStorage key retains atomic replacement and cross-tab checks.
  // Pack only large snapshots. Optional payment details remain ordinary JSON.
  function packEntries(entries, fields) {
    return entries.map(entry => {
      const values = fields.map(key => entry[key] ?? null);
      const extra = {};
      for (const key of Object.keys(entry)) if (!fields.includes(key)) extra[key] = entry[key];
      if (Object.keys(extra).length) values.push(extra);
      return values;
    });
  }

  const expenseFields = ['amount','time','category','sub','note','accountId'];
  const cashFields = ['amount','time','kind','accountId','id','note'];
  function encodeLocal(book) {
    const records = Object.values(book.months);
    const count = records.reduce((n,rec) => n+rec.expenses.length,book.cashEntries.length);
    if (count < 17000) {
      const raw = JSON.stringify(book);
      if (raw.length <= 2000000) return raw;
    }
    const months = {};
    for (const [month,rec] of Object.entries(book.months)) {
      months[month] = {...rec, expenses:packEntries(rec.expenses,expenseFields)};
    }
    return JSON.stringify({billStorage:2, data:{...book, months, cashEntries:packEntries(book.cashEntries,cashFields)}});
  }

  function decodeLocal(raw) {
    const value = JSON.parse(raw);
    if (value?.billStorage !== 2) return value;
    const data = value.data;
    function unpack(row, fields) {
      if (!Array.isArray(row) || row.length < fields.length || row.length > fields.length+1) throw new Error('Invalid ledger row');
      const entry = {...row[fields.length]};
      fields.forEach((key,i) => { if (row[i] !== null) entry[key] = row[i]; });
      return entry;
    }
    for (const rec of Object.values(data.months)) rec.expenses = rec.expenses.map(row => unpack(row,expenseFields));
    data.cashEntries = data.cashEntries.map(row => unpack(row,cashFields));
    return data;
  }

  function exportBook(book) {
    const result = cloneBook(book);
    result.defaultTarget /= 100;
    result.largeExpense /= 100;
    for (const account of result.accounts ?? []) account.opening /= 100;
    for (const entry of result.cashEntries ?? []) {
      entry.amount /= 100;
      if (entry.exchange) entry.exchange.received /= 100;
    }
    for (const rec of Object.values(result.months)) {
      rec.baseBudget = (rec.baseBudget ?? BASE) / 100;
      for (const key of ['extra', 'surplus', 'debt', 'penalty', 'target']) rec[key] /= 100;
      for (const item of rec.expenses) {
        item.amount /= 100;
        for (const purchase of [item.purchase, item.foreignPayment?.purchase]) {
          if (!purchase) continue;
          purchase.paid /= 100;
          if (purchase.reference != null) purchase.reference /= 100;
          if (purchase.discount?.kind === 'minus') purchase.discount.value /= 100;
          if (purchase.recovered != null) purchase.recovered /= 100;
        }
      }
    }
    return result;
  }

  function parseAmount(raw, allowZero = false) {
    const pattern = /^(?:\d{1,11}(?:\.\d{1,2})?|\.\d{1,2})$/;
    if (!pattern.test(raw)) throw new Error('请输入正金额，最多保留两位小数。');
    const amount = Math.round(Number(raw) * 100);
    if ((!allowZero && amount === 0) || amount > MAX) throw new Error('金额超出可记录范围，或此处需要大于零的金额。');
    return amount;
  }

  const methods = ['self', 'aa', 'proxy-pay', 'proxy-buy'];

  function readPurchase(raw, integer) {
    if (!raw || typeof raw !== 'object' || !methods.includes(raw.method)) throw new Error('付款明细格式有误。');
    const purchase = {method: raw.method, paid: cents(raw.paid, integer)};
    if (raw.reference != null) {
      purchase.reference = cents(raw.reference, integer);
    }
    if (raw.discount != null) {
      const {kind, value} = raw.discount;
      if (kind === 'half') purchase.discount = {kind};
      else if (kind === 'rate' && Number.isInteger(value) && value > 0 && value <= 1000) purchase.discount = {kind, value};
      else if (kind === 'minus') purchase.discount = {kind, value: cents(value, integer)};
      else throw new Error('优惠明细格式有误。');
    }
    if (purchase.method === 'aa' && raw.people != null) {
      if (!Number.isInteger(raw.people) || raw.people < 2 || raw.people > 999) throw new Error('AA 人数须为 2 到 999。');
      purchase.people = raw.people;
    }
    if (purchase.method === 'aa' && raw.manualShare === true) purchase.manualShare = true;
    if (purchase.method === 'proxy-pay') {
      purchase.reimbursed = raw.reimbursed === true;
      if (raw.recovered != null) {
        purchase.recovered = cents(raw.recovered, integer);
        if (purchase.recovered > purchase.paid) throw new Error('累计已收金额超过垫付金额。');
        purchase.reimbursed = purchase.recovered === purchase.paid;
      }
    }
    return purchase;
  }

  function convertPurchase(purchase, currency, rate) {
    if (!['self','proxy-pay'].includes(purchase.method) || !fx.bounds(rate)) throw new Error('外币付款明细有误。');
    const convert = amount => {
      validateCurrencyAmount(amount, currency);
      return cents(amount === 0 ? 0 : fx.received(amount, rate, 2), true);
    };
    const converted = {...purchase, paid:convert(purchase.paid)};
    if (purchase.reference != null) converted.reference = convert(purchase.reference);
    if (purchase.discount?.kind === 'minus') converted.discount = {kind:'minus', value:convert(purchase.discount.value)};
    if (purchase.recovered != null) {
      converted.recovered = convert(purchase.recovered);
      converted.reimbursed = converted.recovered === converted.paid;
    }
    return converted;
  }

  function estimate(reference, discount) {
    if (discount?.kind === 'half') return Math.round(reference / 2);
    if (discount?.kind === 'rate') return Math.round(reference * discount.value / 1000);
    if (discount?.kind === 'minus') return Math.max(0, reference - discount.value);
    return reference;
  }

  function personalAmount(purchase, share) {
    if (purchase.method === 'proxy-pay') return 0;
    if (purchase.method !== 'aa') return purchase.paid;
    if (share != null) {
      if (share > purchase.paid) throw new Error('自己承担的金额不能超过整单实付。');
      return share;
    }
    if (purchase.people == null) throw new Error('请填 AA 人数或直接填写自己承担的金额。');
    return Math.round(purchase.paid / purchase.people);
  }

  function advanceReceived(purchase) {
    if (purchase?.method !== 'proxy-pay') return 0;
    return purchase.recovered ?? (purchase.reimbursed ? purchase.paid : 0);
  }

  function advanceDue(purchase) {
    return purchase?.method === 'proxy-pay' ? purchase.paid - advanceReceived(purchase) : 0;
  }

  function goalPressure(target, spent) {
    if (target <= 0) return {state: 'unset', percent: 0, gap: 0};
    const percent = spent / target * 100;
    const gap = target - spent;
    let state = 'easy';
    if (gap < 0) state = 'over';
    else if (gap === 0) state = 'full';
    else if (percent >= 90) state = 'near';
    else if (percent >= 75) state = 'watch';
    return {state, percent, gap};
  }

  function largeExpenseThreshold(override, target) {
    return override || (target ? Math.ceil(target / 4) : 30000);
  }

  return {BASE, LIMIT, MAX, tagColors, tagPresetColors, legacyTagHex, tagColorNames, normalizeTagColor, accountKinds, currencies, currencyRegions, currencyDigits, accountBalances, normalCategories, incomeCategories, fresh, record, stats, settle, nextMonth, advanceTo, refreshFrom, read, exportBook, timestamp,
    parseAmount, convertPurchase, estimate, personalAmount, advanceReceived, advanceDue, goalPressure, largeExpenseThreshold, cloneBook, entryDraft, encodeLocal, decodeLocal, mergeLegacyBook, subcategoryColor};
})();

if (typeof module !== 'undefined') module.exports = Ledger;
