/* ==========================================================================
   Simple, Instant-Read Benchmark & Ablation Visuals
   Clean bold bars — zero scatter clutter, zero dense paper tables.
   ========================================================================== */

(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== null) node.textContent = text;
    return node;
  }

  function fmtSteps(v) {
    const r = Math.round(v);
    return String(r);
  }

  window.initBenchCharts = function (bench) {
    if (!bench) return;

    const svg = document.getElementById('bench-chart-svg');
    const headline = document.getElementById('bench-headline');
    const gAblSvg = document.getElementById('ablation-ground-svg');
    const aAblSvg = document.getElementById('ablation-aerial-svg');
    const benchBtns = document.querySelectorAll('[data-bench-id]');

    let curBench = 'I';

    // ------------------------------------------------------------------------
    // 1. Clean 2-Metric Benchmark Visual (Safe Success % + Median Steps)
    // ------------------------------------------------------------------------
    function renderBenchmark() {
      if (!svg) return;
      const b = bench[curBench];
      const budget = b.budget;
      const pooled = b.pooled.methods;

      // Sort cleanly: Ours first, then baselines by Safe % desc, then Steps asc
      const ordered = [...bench.methods].sort((a, c) => {
        if (a === 'PVA-VEC') return -1;
        if (c === 'PVA-VEC') return 1;
        const sa = pooled[a], sc = pooled[c];
        if (sc.safe_pct !== sa.safe_pct) return sc.safe_pct - sa.safe_pct;
        return sa.steps_median - sc.steps_median;
      });

      if (headline) {
        if (curBench === 'I') {
          headline.innerHTML = '<strong>100% safe</strong> · 0 collisions · <strong>36% faster</strong> than best baseline';
        } else {
          headline.innerHTML = '<strong>100% safe</strong> · 0 collisions · <strong>22% faster</strong> than best baseline';
        }
      }

      const W = 1020;
      const rowH = 54;
      const topY = 44;
      const H = topY + ordered.length * rowH + 8;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.innerHTML = '';

      const xName = 4;
      const xS0 = 216, barW = 310;      // Safe Success (%)
      const xT0 = 620, stepW = 300;     // Median Steps (shorter = faster)

      svg.appendChild(el('text', { x: xS0, y: 22, fill: '#555552', 'font-size': 15.5, 'font-weight': 600, 'font-family': 'Inter, sans-serif' }, 'Safe Success (higher is better)'));
      svg.appendChild(el('text', { x: xT0, y: 22, fill: '#555552', 'font-size': 15.5, 'font-weight': 600, 'font-family': 'Inter, sans-serif' }, 'Median Steps (lower is faster)'));

      ordered.forEach((m, idx) => {
        const st = pooled[m];
        const isOurs = m === 'PVA-VEC';
        const cy = topY + idx * rowH + rowH / 2;
        const barCol = isOurs ? '#2a78d6' : '#c6c4bc';
        const stepCol = isOurs ? '#2a78d6' : '#b7b5ad';

        const g = el('g', {});
        if (isOurs) {
          g.appendChild(el('rect', { x: -8, y: topY + idx * rowH + 3, width: W + 16, height: rowH - 6, rx: 6, fill: '#eff5fc' }));
        }

        // Method name
        g.appendChild(el('text', {
          x: xName, y: cy + 5.5, fill: isOurs ? '#184f95' : '#191919',
          'font-size': 16.5, 'font-weight': isOurs ? 700 : 500, 'font-family': 'Inter, sans-serif',
        }, isOurs ? 'PVA-VEC (ours)' : m));

        // Safe Success Bar
        g.appendChild(el('rect', { x: xS0, y: cy - 11, width: barW, height: 22, rx: 4, fill: '#f3f2ee' }));
        const sw = Math.max(st.safe_pct > 0 ? 4 : 0, (st.safe_pct / 100) * barW);
        g.appendChild(el('rect', { x: xS0, y: cy - 11, width: sw, height: 22, rx: 4, fill: barCol }));
        g.appendChild(el('text', {
          x: xS0 + barW + 14, y: cy + 5.5, fill: isOurs ? '#184f95' : '#191919',
          'font-size': 16.5, 'font-weight': isOurs ? 700 : 600, 'font-family': 'Inter, sans-serif',
        }, `${Math.round(st.safe_pct)}%`));

        // Median Steps Bar (shorter = faster)
        g.appendChild(el('rect', { x: xT0, y: cy - 11, width: stepW, height: 22, rx: 4, fill: '#f3f2ee' }));
        const tw = (st.steps_median / budget) * stepW;
        g.appendChild(el('rect', { x: xT0, y: cy - 11, width: tw, height: 22, rx: 4, fill: stepCol }));
        const hitBudget = st.steps_median >= budget;
        g.appendChild(el('text', {
          x: xT0 + stepW + 14, y: cy + 5.5, fill: isOurs ? '#184f95' : (hitBudget ? '#8a8883' : '#191919'),
          'font-size': 16.5, 'font-weight': isOurs ? 700 : 500, 'font-family': 'Inter, sans-serif',
        }, hitBudget ? `${budget}+` : fmtSteps(st.steps_median)));

        svg.appendChild(g);
      });
    }

    // ------------------------------------------------------------------------
    // 2. Simple Side-by-Side Ablation Impact Bars (Ground & Aerial)
    // ------------------------------------------------------------------------
    const SHORT_NAME = {
      'Full method': 'Full method',
      'No visibility': 'No visibility',
      'No ergodic term': 'No ergodic term',
      'No survival term': 'No survival term',
      'Cosine basis': 'Cosine basis',
      'Planned steps only': 'No history',
    };

    function renderOneAblation(targetSvg, benchKey) {
      if (!targetSvg || !bench.ablations) return;
      // Full method first, then sorted by biggest drop (lowest safe %) so the story pops instantly
      const items = [...bench.ablations].sort((a, b) => {
        if (a.label === 'Full method') return -1;
        if (b.label === 'Full method') return 1;
        return a[benchKey].safe_pct - b[benchKey].safe_pct;
      });

      const W = 490;
      const rowH = 48;
      const H = items.length * rowH + 6;
      targetSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      targetSvg.innerHTML = '';

      const xLbl = 4;
      const xBar = 152;
      const barW = 212;

      items.forEach((ab, idx) => {
        const st = ab[benchKey];
        const isFull = ab.label === 'Full method';
        const cy = idx * rowH + rowH / 2;
        const pct = Math.round(st.safe_pct);
        const fill = isFull ? '#2a78d6' : (pct < 70 ? '#d95b43' : '#b8b6ae');

        const g = el('g', {});
        if (isFull) {
          g.appendChild(el('rect', { x: -6, y: idx * rowH + 3, width: W + 12, height: rowH - 6, rx: 5, fill: '#eff5fc' }));
        }

        g.appendChild(el('text', {
          x: xLbl, y: cy + 5.5, fill: isFull ? '#184f95' : '#191919',
          'font-size': 15.5, 'font-weight': isFull ? 700 : 500, 'font-family': 'Inter, sans-serif',
        }, SHORT_NAME[ab.label] || ab.label));

        g.appendChild(el('rect', { x: xBar, y: cy - 10, width: barW, height: 20, rx: 4, fill: '#f3f2ee' }));
        g.appendChild(el('rect', { x: xBar, y: cy - 10, width: Math.max(pct > 0 ? 4 : 0, (pct / 100) * barW), height: 20, rx: 4, fill }));

        // Single crisp percentage + altitude callout ONLY on Aerial No survival (6.3m) vs Full (3.6m)
        let valTxt = `${pct}%`;
        if (benchKey === 'II' && (isFull || ab.label === 'No survival term')) {
          valTxt = `${pct}% (${st.mean_z_m.toFixed(1)}m)`;
        }
        g.appendChild(el('text', {
          x: xBar + barW + 12, y: cy + 5.5, fill: isFull ? '#184f95' : (pct < 70 ? '#c43e29' : '#555552'),
          'font-size': 15, 'font-weight': isFull || pct < 70 ? 700 : 500, 'font-family': 'Inter, sans-serif',
        }, valTxt));

        targetSvg.appendChild(g);
      });
    }

    benchBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        benchBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        curBench = btn.dataset.benchId;
        renderBenchmark();
      });
    });

    renderBenchmark();
    renderOneAblation(gAblSvg, 'I');
    renderOneAblation(aAblSvg, 'II');
  };
})();
