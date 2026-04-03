// ──────────────────────────────────────────────
// CHART COLOR PALETTE
// ──────────────────────────────────────────────
const PALETTE = [
  '#6366f1','#22d3ee','#f59e0b','#10b981','#f43f5e',
  '#a78bfa','#34d399','#fbbf24','#60a5fa','#fb923c',
];

// CATEGORY_COLORS is defined in parser.js (loaded first)

// Keep chart instances so we can destroy before re-render
const chartInstances = {};

function destroyChart(id) {
  if (chartInstances[id]) {
    chartInstances[id].destroy();
    delete chartInstances[id];
  }
}

// ──────────────────────────────────────────────
// SPENDING TREND — monthly bar + line
// ──────────────────────────────────────────────
function renderSpendingTrend(receipts) {
  destroyChart('trendChart');
  const ctx = document.getElementById('trendChart').getContext('2d');

  // Group by month
  const monthly = {};
  receipts.forEach(r => {
    const d = new Date(r.date);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthly[key] = (monthly[key] || 0) + r.total;
  });

  const sorted = Object.keys(monthly).sort();
  const labels = sorted.map(k => {
    const [y, m] = k.split('-');
    return new Date(+y, +m - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  });
  const values = sorted.map(k => +monthly[k].toFixed(2));

  chartInstances.trendChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Monthly Spending ($)',
        data: values,
        backgroundColor: 'rgba(99,102,241,0.7)',
        borderColor: '#6366f1',
        borderWidth: 2,
        borderRadius: 6,
      }, {
        label: 'Trend',
        data: values,
        type: 'line',
        borderColor: '#f59e0b',
        backgroundColor: 'transparent',
        pointBackgroundColor: '#f59e0b',
        pointRadius: 4,
        tension: 0.4,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#e2e8f0' } },
        tooltip: {
          callbacks: { label: ctx => ` $${ctx.parsed.y.toFixed(2)}` }
        }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: '#1e293b' } },
        y: { ticks: { color: '#94a3b8', callback: v => '$' + v }, grid: { color: '#1e293b' } },
      },
    },
  });
}

// ──────────────────────────────────────────────
// CATEGORY BREAKDOWN — doughnut
// ──────────────────────────────────────────────
function renderCategoryBreakdown(receipts) {
  destroyChart('categoryChart');
  const ctx = document.getElementById('categoryChart').getContext('2d');

  const catTotals = {};
  receipts.forEach(r => {
    r.items.forEach(item => {
      catTotals[item.category] = (catTotals[item.category] || 0) + item.price;
    });
  });

  const sorted = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
  const labels = sorted.map(([k]) => k);
  const values = sorted.map(([, v]) => +v.toFixed(2));
  const colors = labels.map(l => CATEGORY_COLORS[l] || '#cbd5e1');

  chartInstances.categoryChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: colors,
        borderColor: '#0f172a',
        borderWidth: 3,
        hoverOffset: 8,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: {
        legend: {
          position: 'right',
          labels: { color: '#e2e8f0', padding: 12, boxWidth: 14 },
        },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.label}: $${ctx.parsed.toFixed(2)} (${((ctx.parsed / values.reduce((a,b)=>a+b,0))*100).toFixed(1)}%)`
          }
        }
      },
    },
  });
}

// ──────────────────────────────────────────────
// TOP ITEMS — horizontal bar
// ──────────────────────────────────────────────
function renderTopItems(receipts) {
  destroyChart('itemsChart');
  const ctx = document.getElementById('itemsChart').getContext('2d');

  const itemCount = {};
  const itemSpend = {};
  receipts.forEach(r => {
    r.items.forEach(item => {
      itemCount[item.name] = (itemCount[item.name] || 0) + 1;
      itemSpend[item.name] = (itemSpend[item.name] || 0) + item.price;
    });
  });

  const sorted = Object.entries(itemSpend).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const labels = sorted.map(([k]) => k.length > 22 ? k.slice(0, 22) + '…' : k);
  const values = sorted.map(([, v]) => +v.toFixed(2));

  chartInstances.itemsChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Total Spent ($)',
        data: values,
        backgroundColor: labels.map((_, i) => PALETTE[i % PALETTE.length] + 'cc'),
        borderColor: labels.map((_, i) => PALETTE[i % PALETTE.length]),
        borderWidth: 1,
        borderRadius: 4,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: ctx => ` $${ctx.parsed.x.toFixed(2)}` }
        }
      },
      scales: {
        x: { ticks: { color: '#94a3b8', callback: v => '$' + v }, grid: { color: '#1e293b' } },
        y: { ticks: { color: '#e2e8f0' }, grid: { color: 'transparent' } },
      },
    },
  });
}

// ──────────────────────────────────────────────
// STORE COMPARISON — bar chart
// ──────────────────────────────────────────────
function renderStoreComparison(receipts) {
  destroyChart('storeChart');
  const ctx = document.getElementById('storeChart').getContext('2d');

  const storeTotals = {};
  const storeVisits = {};
  receipts.forEach(r => {
    const name = r.storeName || 'Unknown';
    storeTotals[name] = (storeTotals[name] || 0) + r.total;
    storeVisits[name] = (storeVisits[name] || 0) + 1;
  });

  const sorted = Object.entries(storeTotals).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const labels = sorted.map(([k]) => k.length > 18 ? k.slice(0, 18) + '…' : k);
  const spends = sorted.map(([, v]) => +v.toFixed(2));
  const visits = sorted.map(([k]) => storeVisits[k]);

  chartInstances.storeChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Total Spent ($)',
          data: spends,
          backgroundColor: 'rgba(34,211,238,0.7)',
          borderColor: '#22d3ee',
          borderWidth: 2,
          borderRadius: 6,
          yAxisID: 'y',
        },
        {
          label: 'Visits',
          data: visits,
          type: 'line',
          borderColor: '#f59e0b',
          backgroundColor: 'transparent',
          pointBackgroundColor: '#f59e0b',
          pointRadius: 5,
          tension: 0.3,
          yAxisID: 'y2',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#e2e8f0' } },
        tooltip: {
          callbacks: {
            label: ctx => ctx.dataset.label === 'Visits'
              ? ` ${ctx.parsed.y} visit(s)`
              : ` $${ctx.parsed.y.toFixed(2)}`
          }
        }
      },
      scales: {
        x: { ticks: { color: '#94a3b8' }, grid: { color: '#1e293b' } },
        y: { ticks: { color: '#94a3b8', callback: v => '$' + v }, grid: { color: '#1e293b' } },
        y2: {
          position: 'right',
          ticks: { color: '#f59e0b', stepSize: 1 },
          grid: { display: false },
        },
      },
    },
  });
}

// ──────────────────────────────────────────────
// WEEKLY HEATMAP — spending per day-of-week
// ──────────────────────────────────────────────
function renderDayOfWeekChart(receipts) {
  destroyChart('dowChart');
  const ctx = document.getElementById('dowChart').getContext('2d');

  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const totals = new Array(7).fill(0);
  const counts = new Array(7).fill(0);
  receipts.forEach(r => {
    const d = new Date(r.date).getDay();
    totals[d] += r.total;
    counts[d]++;
  });
  const avgs = totals.map((t, i) => counts[i] ? +(t / counts[i]).toFixed(2) : 0);

  chartInstances.dowChart = new Chart(ctx, {
    type: 'radar',
    data: {
      labels: days,
      datasets: [{
        label: 'Avg Spend per Visit ($)',
        data: avgs,
        backgroundColor: 'rgba(99,102,241,0.3)',
        borderColor: '#6366f1',
        pointBackgroundColor: '#6366f1',
        pointRadius: 4,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#e2e8f0' } },
        tooltip: { callbacks: { label: ctx => ` $${ctx.parsed.r.toFixed(2)}` } }
      },
      scales: {
        r: {
          ticks: { color: '#94a3b8', backdropColor: 'transparent' },
          grid: { color: '#1e293b' },
          pointLabels: { color: '#e2e8f0' },
        },
      },
    },
  });
}

// ──────────────────────────────────────────────
// RENDER ALL CHARTS
// ──────────────────────────────────────────────
function renderAllCharts(receipts) {
  renderSpendingTrend(receipts);
  renderCategoryBreakdown(receipts);
  renderTopItems(receipts);
  renderStoreComparison(receipts);
  renderDayOfWeekChart(receipts);
}
