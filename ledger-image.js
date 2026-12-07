/* Render the same scoped, integer-cent totals used by the ledger. */
const LedgerImage = (() => {
  const WIDTH = 1120;
  const MARGIN = 48;
  const {t, currency, number, language} = LedgerI18n;
  const yuan = amount => currency(amount, 'CNY');

  function render({title, period, count, categories, colors, theme}) {
    const typography = getComputedStyle(document.documentElement);
    const SANS = typography.getPropertyValue('--sans').trim() || 'sans-serif';
    const NUMBERS = typography.getPropertyValue('--numbers').trim() || SANS;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('当前浏览器无法生成图片。'));
    const total = categories.reduce((sum, [, value]) => sum + value, 0);
    const groups = categories.slice(0, colors.length - 1).map(([name, value], index) =>
      ({name, value, color:colors[index]}));
    const tail = categories.slice(groups.length);
    if (tail.length) groups.push({
      name:tail.length === 1 ? tail[0][0] : t('其余 {0} 类', tail.length),
      value:tail.reduce((sum, [, value]) => sum + value, 0),
      color:colors[colors.length - 1],
    });
    const chartWidth = WIDTH - MARGIN * 2;
    const cardHeight = Math.max(490, 96 + groups.length * 49);
    canvas.width = WIDTH;
    canvas.height = 190 + cardHeight + 82;

    function text(value, x, y, font, color, align = 'left', maxWidth) {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      const printable = String(value).replace(/\s+/g, ' ');
      if (!maxWidth || ctx.measureText(printable).width <= maxWidth) {
        ctx.fillText(printable, x, y);
        return;
      }
      const chars = Array.from(printable);
      while (chars.length && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
      ctx.fillText(chars.join('') + '…', x, y);
    }

    function fitValue(value, x, y, size, color, align, maxWidth) {
      ctx.font = '600 ' + size + 'px ' + NUMBERS;
      const width = ctx.measureText(value).width;
      const fontSize = Math.min(size, Math.floor(size * maxWidth / width));
      text(value, x, y, '600 ' + fontSize + 'px ' + NUMBERS, color, align);
    }

    function roundedRect(x, y, width, height, radius, fill, stroke) {
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, radius);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    function circle(x, y, radius, fill) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }

    ctx.fillStyle = theme.paper;
    ctx.fillRect(0, 0, WIDTH, canvas.height);
    roundedRect(MARGIN, 45, 38, 38, 10, theme.accent);
    text(language() === 'zh-CN' ? '衡' : 'B', MARGIN + 19, 72, '600 23px ' + SANS, theme.onAccent, 'center');
    text(title, MARGIN + 52, 72, '500 24px ' + SANS, theme.ink);
    text(period, WIDTH - MARGIN, 72, '500 24px ' + SANS, theme.muted, 'right', 600);
    text(t('支出分类占比'), MARGIN, 147, '650 47px ' + SANS, theme.ink);
    text(t('{0} 笔账单', count), WIDTH - MARGIN, 145, '21px ' + SANS, theme.muted, 'right');
    roundedRect(MARGIN, 190, chartWidth, cardHeight, 24, theme.card, theme.line);

    const centerX = MARGIN + 226;
    const centerY = 190 + (cardHeight - 86) / 2;
    const radius = 152;
    circle(centerX, centerY, radius, theme.field);
    let angle = -Math.PI / 2;
    for (const {value, color} of groups) {
      const extent = value / total * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.arc(centerX, centerY, radius, angle, angle + extent);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      if (groups.length > 1) {
        ctx.strokeStyle = theme.card;
        ctx.lineWidth = Math.min(2, radius * extent * 0.3);
        ctx.stroke();
      }
      angle += extent;
    }
    text(t('本人支出'), centerX, centerY + radius + 33, '21px ' + SANS, theme.muted, 'center');
    fitValue(yuan(total), centerX, centerY + radius + 76, 38, theme.ink, 'center', 280);

    const listX = MARGIN + 450;
    const lastX = WIDTH - MARGIN - 32;
    const valueX = lastX - 105;
    if (groups.length) {
      text(t('分类'), listX, 239, '18px ' + SANS, theme.muted);
      text(t('金额'), valueX, 239, '18px ' + SANS, theme.muted, 'right');
      text(t('占比'), lastX, 239, '18px ' + SANS, theme.muted, 'right');
      groups.forEach(({name, value, color}, index) => {
        const y = 280 + index * 49;
        ctx.fillStyle = theme.line;
        ctx.fillRect(listX, y - 25, lastX - listX, 1);
        circle(listX + 7, y - 2, 7, color);
        text(name, listX + 24, y + 6, '500 21px ' + SANS, theme.ink, 'left', 206);
        fitValue(yuan(value), valueX, y + 6, 23, theme.ink, 'right', 200);
        const share = value / total * 100;
        text(share < 0.1 ? '<0.1%' : number(share / 100, {style:'percent', maximumFractionDigits:1}), lastX, y + 6, '21px ' + NUMBERS, theme.muted, 'right');
      });
    } else {
      text(count ? t('这个范围没有本人支出') : t('这个范围没有账单'), listX, centerY, '600 27px ' + SANS, theme.ink, 'left', lastX - listX);
    }
    text(t('衡帐'), MARGIN, canvas.height - 40, '18px ' + SANS, theme.muted);
    text(t('人民币 · CNY'), WIDTH - MARGIN, canvas.height - 40, '18px ' + SANS, theme.muted, 'right');
    return new Promise((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error(t('图片生成失败，请再试一次。'))), 'image/png'));
  }

  return {render};
})();
