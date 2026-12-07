const LedgerCalendar = (() => {
  const solar = typeof module !== 'undefined' ? require('./vendor/lunar-1.7.8.js').Solar
    : typeof Solar !== 'undefined' ? Solar : null;
  const cache = new Map();
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];

  function weekday(date) {
    return '星期' + weekdays[new Date(date + 'T00:00:00Z').getUTCDay()];
  }

  function almanac(date) {
    if (!solar) return null;
    if (cache.has(date)) return cache.get(date);
    const [year, month, day] = date.split('-').map(Number);
    if (year < 1900 || year > 2100) return null;
    let result = null;
    try {
      const gregorian = solar.fromYmd(year, month, day);
      const lunar = gregorian.getLunar();
      const lunarMonth = lunar.getMonthInChinese() + '月';
      const lunarDay = lunar.getDayInChinese();
      const festivals = [...new Set([...lunar.getFestivals(), ...gregorian.getFestivals()])];
      const term = lunar.getJieQi();
      result = {
        lunar: '农历' + lunarMonth + lunarDay, term, festivals,
        currentTerm: term || lunar.getPrevJieQi(true)?.getName() || '',
        lunarMonth: lunar.getMonth(), lunarDay: lunar.getDay(),
        lunarText: lunarMonth + lunarDay,
        yearCycle: lunar.getYearInGanZhi(), zodiac: lunar.getYearShengXiao(),
        caption: festivals[0] || term || (lunar.getDay() === 1 ? lunarMonth : lunarDay),
      };
    } catch {
      // Lunar annotations are optional. The Gregorian calendar still works.
    }
    if (cache.size >= 366) cache.clear();
    cache.set(date, result);
    return result;
  }

  function shiftDay(date, step) {
    const value = new Date(date + 'T00:00:00Z');
    value.setUTCDate(value.getUTCDate() + step);
    const year = value.getUTCFullYear();
    return year >= 1000 && year <= 9999 ? value.toISOString().slice(0, 10) : '';
  }

  return {weekday, almanac, shiftDay};
})();

if (typeof module !== 'undefined') module.exports = LedgerCalendar;
