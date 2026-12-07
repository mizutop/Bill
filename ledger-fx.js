/* Frankfurter USD reference snapshot, 2026-12-07.
   https://api.frankfurter.dev/v2/rates?base=USD */
const LedgerFx = (() => {
  const date = '2026-12-07';
  const source = 'Frankfurter';
  const usdRates = {
    AED:3.6725, ARS:1618.96, AUD:1.5181, BDT:124.99, BRL:5.6834, CAD:1.4235,
    CHF:0.85214, CLP:1033.53, CNY:6.6596, COP:3511.19, CZK:22.525, DKK:6.9004,
    EGP:53.943, EUR:0.92307, GBP:0.77016, HKD:7.8413, HUF:341.27, IDR:18394,
    ILS:3.2867, INR:92.74, ISK:126.36, JPY:160.79, KES:130.01, KRW:1317.82,
    MXN:19.7961, MYR:4.1775, NGN:1378.52, NOK:9.9106, NZD:1.8557, PEN:3.4771,
    PHP:64.132, PKR:276.79, PLN:4.1037, RON:4.9378, SAR:3.75, SEK:10.3682,
    SGD:1.2948, THB:33.942, TRY:50.997, TWD:33.01, USD:1, VND:26087,
    ZAR:17.3888,
  };

  const scale = 1_000_000_000;
  const allowedPercent = 20;
  const precisions = {useGrouping:false, maximumFractionDigits:9};

  function ticksOf(rate) {
    if (!Number.isFinite(rate) || rate <= 0) return null;
    const ticks = Math.round(rate * scale);
    return ticks > 0 && ticks <= Number.MAX_SAFE_INTEGER / (100 + allowedPercent) && ticks / scale === rate ? ticks : null;
  }

  function bounds(rate) {
    const ticks = ticksOf(rate);
    if (ticks == null) return null;
    const minimum = Math.ceil(ticks * (100 - allowedPercent) / 100) / scale;
    const maximum = Math.floor(ticks * (100 + allowedPercent) / 100) / scale;
    return {minimum, maximum};
  }

  function reference(from, to) {
    if (from === to || !Object.hasOwn(usdRates, from) || !Object.hasOwn(usdRates, to)) return null;
    return {rate:Math.round(usdRates[to] / usdRates[from] * scale) / scale, date};
  }

  function allows(rate, referenceRate) {
    const range = bounds(referenceRate);
    return Boolean(range && ticksOf(rate) != null && rate >= range.minimum && rate <= range.maximum);
  }

  function received(amount, rate, digits) {
    const ticks = ticksOf(rate);
    if (ticks == null || !Number.isSafeInteger(amount) || amount <= 0 || ![0,2].includes(digits)) return NaN;
    const unit = digits === 0 ? 100n : 1n;
    const denominator = BigInt(scale) * unit;
    // Round half up once to the currency's smallest recordable unit.
    return Number((BigInt(amount) * BigInt(ticks) + denominator / 2n) / denominator * unit);
  }

  return {reference, bounds, allows, received, source, allowedPercent, precisions};
})();

if (typeof module !== 'undefined') module.exports = LedgerFx;
