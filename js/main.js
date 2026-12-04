/* ==========================================================================
   Main Page Controller (Pure White Gallery Edition)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Section Tab Switchers (Motivation + Rollout Explorer)
  function wireTabGroup(tabSelector, panelSelector, dataKey) {
    const tabs = document.querySelectorAll(tabSelector);
    const panels = document.querySelectorAll(panelSelector);
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('active'));
        panels.forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(tab.dataset[dataKey])?.classList.add('active');
        requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      });
    });
  }

  wireTabGroup('[data-motiv-target]', '.motiv-panel', 'motivTarget');
  wireTabGroup('[data-exp-target]', '.exp-panel', 'expTarget');

  // 2. Boot Interactive Visualizers & Real-Data SVG Charts
  window.initVisibilityLab?.();
  window.initAltitudeLab?.();

  try {
    const [conceptData, benchData, g2dData, a3dData] = await Promise.all([
      fetch('data/concept2d.json?v=4').then((r) => r.json()),
      fetch('data/bench_stats.json?v=4').then((r) => r.json()),
      fetch('data/ground2d_logs.json?v=4').then((r) => r.json()),
      fetch('data/aerial3d_logs.json?v=4').then((r) => r.json()),
    ]);
    window.initGeometryLab?.(conceptData);
    window.initBenchCharts?.(benchData);
    window.initGround2DArena?.(g2dData);
    window.initAerial3DArena?.(a3dData);
  } catch (err) {
    console.error('Failed to load data:', err);
  }
});
