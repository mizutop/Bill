/* Chart.js presentation takes read-only cent amounts from LedgerAnalysis. */
const LedgerChart = (() => {
  const charts = new WeakMap();
  const {t, date, number} = LedgerI18n;

  function axisAmount(value) {
    const options = {style:'currency', currency:'CNY', currencyDisplay:'narrowSymbol',
      notation:Math.abs(value) >= 10000 ? 'compact' : 'standard', minimumFractionDigits:0, maximumFractionDigits:2};
    return number(value, options);
  }

  function plotColors() {
    const theme = getComputedStyle(document.documentElement);
    const color = name => theme.getPropertyValue(name).trim();
    return {actual: color('--data-line'), fill: color('--data-fill'), plan: color('--data-plan'),
      prior: color('--data-prior'), line: color('--line'), muted: color('--muted'),
      ink: color('--ink'), card: color('--card'), field: color('--field'),
      font: color('--numbers')};
  }

  function dailyAmounts(points, values, cutoff) {
    return points.map(day => day <= cutoff && values[day] != null ? values[day] / 100 : null);
  }

  function curveFill(context, color) {
    const {ctx, chartArea} = context.chart;
    if (!chartArea) return color;
    const fill = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
    fill.addColorStop(0, color);
    fill.addColorStop(1, 'transparent');
    return fill;
  }

  function plotData(report, points, colors, daily, compare) {
    const target = !daily && report.targetPace;
    const actualSpend = report.trend.total > 0;
    const prior = compare ? report.comparable : null;
    const showPrior = prior && (prior.total > 0 || actualSpend || target);
    const showActual = report.dates || actualSpend || report.cutoff && !report.trend.undatedCount && (target || showPrior);
    const measure = daily ? 'days' : 'cumulative';
    const series = [];
    const datasets = [];
    if (showActual) {
      datasets.push({
        label: t('本人支出'),
        data: dailyAmounts(points, report.trend[measure], report.cutoff),
        borderColor: colors.actual,
        ...(daily ? {backgroundColor: colors.actual, maxBarThickness: 18} :
              {backgroundColor: context => curveFill(context, colors.fill), borderWidth: 2.5, borderCapStyle:'round', borderJoinStyle:'round', fill: 'origin', cubicInterpolationMode: 'monotone'}),
      });
      series.push({label: t('本人支出'), color: colors.actual, pattern: daily ? 'bar' : 'solid'});
    }
    if (showPrior) {
      const label = report.dates ? t('前 14 天') : daily ? t('上期同日') : t('上期同期');
      datasets.push({
        label,
        data: dailyAmounts(points, prior[measure], report.matchDays),
        borderColor: colors.prior,
        ...(daily ? {backgroundColor: colors.card, borderWidth: 1.25, borderSkipped: false, maxBarThickness: 18} :
          {borderDash: [6, 4], borderWidth: 1.75, order: 1, cubicInterpolationMode: 'monotone'}),
      });
      series.push({label, color: colors.prior, dashed: !daily, pattern: daily ? 'outline' : 'dash'});
    }
    if (target) {
      datasets.push({
        label: t('均匀目标节奏'), data: points.map(day => target[day] / 100),
        borderColor: colors.plan, borderDash: [2, 4], borderWidth: 1.5, order: 2,
      });
      series.push({label: t('均匀目标节奏'), color: colors.plan, dashed: true, pattern: 'dot'});
    }
    return {datasets, series, actual: showActual ? datasets[0].data : null};
  }

  function selectable(day, cutoff) {
    return Number.isInteger(day) && day >= 1 && day <= cutoff;
  }

  function plotGuides(selection, points, colors, daily, actual) {
    return {
      id: 'ledgerPlotGuides',
      beforeDatasetsDraw({ctx, chartArea, scales}) {
        if (!daily || !selection.cutoff || selection.cutoff >= points.length) return;
        const from = scales.x.getPixelForValue(selection.cutoff - 0.5);
        ctx.save();
        ctx.fillStyle = colors.field;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(from, chartArea.top, chartArea.right - from, chartArea.height);
        ctx.restore();
      },
      afterDatasetsDraw({ctx, chartArea, scales}) {
        if (!selection.day) return;
        const index = points.indexOf(selection.day);
        const axisX = scales.x.getPixelForValue(index);
        const axisY = actual?.[index];
        ctx.save();
        ctx.strokeStyle = colors.muted;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(axisX, chartArea.top);
        ctx.lineTo(axisX, chartArea.bottom);
        ctx.stroke();
        if (!daily && axisY != null) {
          ctx.setLineDash([]);
          ctx.fillStyle = colors.actual;
          ctx.strokeStyle = colors.card;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(axisX, scales.y.getPixelForValue(axisY), 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      },
    };
  }

  function render(canvas, report, {view, compare, selectedDay, onDay, formatMoney, lastDay = report.periodDays}) {
    charts.get(canvas)?.chart.destroy();
    charts.delete(canvas);
    if (!report.trend.total && !report.targetPace && !(compare && report.comparable?.total)) {
      return {series:[], drawn:false, unavailable:false};
    }
    if (typeof Chart === 'undefined') return {series: [], drawn: false, unavailable: true};

    const daily = view === 'daily';
    const firstDay = daily || report.dates ? 1 : 0;
    const points = Array.from({length: lastDay + 1 - firstDay}, (_, index) => index + firstDay);
    const colors = plotColors();
    const {datasets, series, actual} = plotData(report, points, colors, daily, compare);
    if (!datasets.length) return {series, drawn: false, unavailable: false};

    const selection = {day: selectable(selectedDay, report.cutoff) ? selectedDay : 0, cutoff: report.cutoff};
    const chart = new Chart(canvas, {
      type: daily ? 'bar' : 'line',
      data: {labels: points, datasets},
      plugins: [plotGuides(selection, points, colors, daily, actual)],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: {mode: 'index', intersect: false},
        layout: {padding: {top: 8, right: 8}},
        elements: {point: {radius: 0, hoverRadius: 4, hitRadius: 10}},
        onClick(event, _elements, activeChart) {
          if (!onDay || event.x == null || event.y == null) return;
          const {left, right, top, bottom} = activeChart.chartArea;
          if (event.x < left || event.x > right || event.y < top || event.y > bottom) return;
          const day = points[activeChart.scales.x.getValueForPixel(event.x)];
          if (selectable(day, report.cutoff)) onDay(day);
        },
        plugins: {
          legend: {display: false},
          tooltip: {
            displayColors: true, padding: 10, backgroundColor: colors.ink, cornerRadius:8,
            bodyFont:{family:colors.font, size:12},
            titleColor: colors.card, bodyColor: colors.card, multiKeyBackground: colors.card,
            filter: context => context.parsed.y != null,
            callbacks: {
              title: ([context]) => {
                if (!context) return '';
                const day = report.dates?.[Number(context.label)];
                if (day) return date(day, {year:'numeric', month:'short', day:'numeric'});
                return Number(context.label) === 0 ? t('期初') : daily ? t('第 {0} 日', context.label) : t('第 {0} 日累计', context.label);
              },
              label: context => context.dataset.label + '  ' + formatMoney(Math.round(context.parsed.y * 100)),
            },
          },
        },
        scales: {
          x: {
            offset: daily, border: {display: false}, grid: {display: false},
            ticks: {color: colors.muted, autoSkip: false, maxRotation: 0, minRotation: 0, padding: 8, font: {size: 11,family:colors.font},
              callback(value) {
                const day = points[value];
                const stride = lastDay > 18 ? 7 : lastDay > 8 ? 3 : 1;
                if (day === 1 || day === lastDay || day > 1 && (stride === 1 || day < lastDay - 1 && day % stride === 0)) {
                  const stamp = report.dates?.[day];
                  return stamp ? date(stamp, {month:'numeric', day:'numeric'}) : number(day);
                }
                return '';
              }},
          },
          y: {
            beginAtZero: true, border: {display: false}, grid: {color: colors.line},
            ticks: {color: colors.muted, padding: 8, maxTicksLimit: 6, precision: 2, font:{family:colors.font,size:11}, callback: axisAmount},
          },
        },
      },
    });
    charts.set(canvas, {chart, selection});
    return {series, drawn: true, unavailable: false};
  }

  function selectDay(canvas, day) {
    const rendered = charts.get(canvas);
    if (!rendered) return;
    const {chart, selection} = rendered;
    const next = selectable(day, selection.cutoff) ? day : 0;
    if (next === selection.day) return;
    selection.day = next;
    chart.draw();
  }

  return {render, selectDay};
})();
