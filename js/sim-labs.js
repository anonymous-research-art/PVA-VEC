/* ==========================================================================
   Interactive Method Labs ("Touch the Physics")
   Lab A: Beer-Lambert Visibility & Yaw-Rate Sensing Quality (Benchmark I)
   Lab B: Cosine vs. Neumann Free-Space Modes (Real Potential Fields)
   Lab C: Camera Altitude vs. Cumulative Detection Effort (Benchmark II)
   ========================================================================== */

(function () {
  const COL = {
    bg: '#ffffff',
    grid: '#ecebe6',
    wall: '#33363f',
    wallTop: '#565c69',
    ours: '#2a78d6',
    oursDark: '#184f95',
    oursSoft: '#86b6ef',
    cyan: '#12b5e5',
    block: '#f0522b',
    good: '#0ca30c',
    crit: '#d03b3b',
    gray: '#8b8982',
    ink: '#191919',
  };

  function setupHiDPI(canvas, cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function boxSdf2(px, py, boxes) {
    let best = 1e9;
    for (let i = 0; i < boxes.length; i++) {
      const [cx, cy, hx, hy] = boxes[i];
      const qx = Math.abs(px - cx) - hx;
      const qy = Math.abs(py - cy) - hy;
      const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const ins = Math.min(Math.max(qx, qy), 0);
      const d = out + ins;
      if (d < best) best = d;
    }
    return best;
  }

  // --------------------------------------------------------------------------
  // LAB A: Beer-Lambert Visibility & Yaw-Rate Quality Playground
  // --------------------------------------------------------------------------
  window.initVisibilityLab = function () {
    const canvas = document.getElementById('canvas-lab-vis');
    if (!canvas) return;
    const modeBtns = document.querySelectorAll('[data-vis-mode]');
    const omegaSlider = document.getElementById('vis-omega');
    const headingVal = document.getElementById('vis-heading-val');
    const omegaVal = document.getElementById('vis-omega-val');
    const mVis = document.getElementById('vis-m-visible');
    const mFalse = document.getElementById('vis-m-false');
    const mProb = document.getElementById('vis-m-prob');
    const mWeight = document.getElementById('vis-m-weight');

    // Partition wall with a doorway gap at the top!
    const walls = [
      [0.54, 0.34, 0.028, 0.34],
      [0.54, 0.90, 0.028, 0.10],
    ];
    const hiddenTarget = [0.71, 0.42];
    const HANDLE_R = 0.145;
    const state = {
      x: 0.30,
      y: 0.44,
      theta: 0.0,
      omega: 0.35,
      weighted: true,
      dragMode: null,   // null | 'pos' | 'heading'
      hoverMode: null,  // null | 'pos' | 'heading'
      grabDx: 0,
      grabDy: 0,
    };

    function getLayout() {
      const rect = canvas.getBoundingClientRect();
      const W = Math.max(320, rect.width || canvas.parentElement.getBoundingClientRect().width || 560);
      const H = Math.max(360, Math.min(430, W * 0.78));
      const S = Math.min(W, H) - 24;
      return { rect, W, H, S, ox0: (W - S) / 2, oy0: (H - S) / 2 };
    }

    function handleWorld() {
      return [
        state.x + HANDLE_R * Math.cos(state.theta),
        state.y + HANDLE_R * Math.sin(state.theta),
      ];
    }

    function draw() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const W = Math.max(320, rect.width || 560);
      const H = Math.max(360, Math.min(430, W * 0.78));
      canvas.style.height = H + 'px';
      const ctx = setupHiDPI(canvas, W, H);

      // Coordinate mapping (square centered with padding)
      const S = Math.min(W, H) - 24;
      const ox0 = (W - S) / 2;
      const oy0 = (H - S) / 2;
      const toX = (x) => ox0 + x * S;
      const toY = (y) => oy0 + (1 - y) * S;

      ctx.fillStyle = COL.bg;
      ctx.fillRect(0, 0, W, H);

      // Floor grid
      ctx.strokeStyle = COL.grid;
      ctx.lineWidth = 1;
      for (let k = 0; k <= 10; k++) {
        const gx = ox0 + (k / 10) * S;
        const gy = oy0 + (k / 10) * S;
        ctx.beginPath(); ctx.moveTo(gx, oy0); ctx.lineTo(gx, oy0 + S); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ox0, gy); ctx.lineTo(ox0 + S, gy); ctx.stroke();
      }
      ctx.strokeStyle = '#cfccc2';
      ctx.strokeRect(ox0, oy0, S, S);

      // Exact Benchmark I LiDAR parameters
      const rMax = 0.34, nR = 13, nS = 18;
      const dr = rMax / (nS - 1);
      const oX = state.x + 0.055 * Math.cos(state.theta);
      const oY = state.y + 0.055 * Math.sin(state.theta);
      const pOmega = 0.65 / (1 + Math.pow(state.omega / 0.87, 2));
      const pNorm = pOmega / 0.65;

      // Clip all LiDAR rays, samples, walls, targets inside the [0, 1] map box
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox0, oy0, S, S);
      ctx.clip();

      // Soft FOV sector background: clipped cleanly to walls in PVA-VEC mode; unclipped (passing through wall) in VEC mode
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(toX(oX), toY(oY));
      if (state.weighted) {
        for (let k = 0; k <= 36; k++) {
          const ang = state.theta + ((-32 + (64 * k) / 36) * Math.PI) / 180;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          let rHit = rMax;
          for (let si = 1; si <= 36; si++) {
            const rr = (rMax * si) / 36;
            const px = oX + rr * ca, py = oY + rr * sa;
            if (px <= 0 || px >= 1 || py <= 0 || py >= 1 || boxSdf2(px, py, walls) < 0) {
              rHit = (rMax * (si - 1)) / 36;
              break;
            }
          }
          ctx.lineTo(toX(oX + rHit * ca), toY(oY + rHit * sa));
        }
      } else {
        const a0 = -state.theta - (32 * Math.PI) / 180;
        const a1 = -state.theta + (32 * Math.PI) / 180;
        ctx.arc(toX(oX), toY(oY), rMax * S, a0, a1);
      }
      ctx.closePath();
      ctx.fillStyle = state.weighted ? 'rgba(42, 120, 214, 0.08)' : 'rgba(208, 59, 59, 0.07)';
      ctx.fill();
      ctx.restore();

      let visCount = 0;
      let falseCredit = 0;
      let totalWeight = 0;

      // Compute rays & samples
      for (let ri = 0; ri < nR; ri++) {
        const delta = ((-32 + (64 * ri) / (nR - 1)) * Math.PI) / 180;
        const ang = state.theta + delta;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        let tauAcc = 0;
        let blockedYet = false;
        let lastVisX = oX, lastVisY = oY;
        let blockPt = null;

        for (let si = 0; si < nS; si++) {
          const r = si * dr;
          const px = oX + r * ca;
          const py = oY + r * sa;
          if (px < 0 || px > 1 || py < 0 || py > 1) break;
          const sdf = boxSdf2(px, py, walls);
          const sig = 150.0 / (1.0 + Math.exp(Math.max(-40, Math.min(40, sdf / 0.010))));
          tauAcc += sig * dr;
          const T = Math.exp(-tauAcc);
          const V = Math.max(0, T - 0.05) / 0.95;
          if (sdf < 0) {
            if (!blockedYet) blockPt = [px, py];
            blockedYet = true;
          }
          if (si === 0) continue;

          const etaRange = (r + 0.05) / (1 + Math.pow(r / 0.34, 2));
          const w = V * (etaRange / 0.175) * pNorm;

          const sx = toX(px), sy = toY(py);
          if (!state.weighted) {
            // Standard VEC: uniform weight = 1 everywhere
            totalWeight += 1.0;
            if (blockedYet && sdf >= 0) falseCredit++;
            else if (!blockedYet) visCount++;

            ctx.beginPath();
            ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = COL.ours;
            ctx.fill();
            if (blockedYet && sdf >= 0) {
              ctx.beginPath();
              ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
              ctx.strokeStyle = COL.crit;
              ctx.lineWidth = 1.4;
              ctx.stroke();
            }
          } else {
            if (V > 0.05) {
              visCount++;
              totalWeight += w;
              lastVisX = px; lastVisY = py;
              const rad = 1.8 + 4.0 * Math.sqrt(Math.min(1.3, w));
              ctx.beginPath();
              ctx.arc(sx, sy, rad, 0, Math.PI * 2);
              const alpha = 0.25 + 0.75 * Math.min(1, V * pNorm + 0.15);
              ctx.fillStyle = `rgba(24, 118, 214, ${alpha.toFixed(2)})`;
              ctx.fill();
            } else if (blockedYet && sdf >= 0 && si % 2 === 0) {
              ctx.beginPath();
              ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(139,137,130,0.32)';
              ctx.fill();
            }
          }
        }
        // Subtle ray lines in weighted mode
        if (state.weighted) {
          ctx.beginPath();
          ctx.moveTo(toX(oX), toY(oY));
          ctx.lineTo(toX(lastVisX), toY(lastVisY));
          ctx.strokeStyle = 'rgba(18, 181, 229, 0.28)';
          ctx.lineWidth = 1;
          ctx.stroke();
          if (blockPt) {
            ctx.beginPath();
            ctx.arc(toX(blockPt[0]), toY(blockPt[1]), 3, 0, Math.PI * 2);
            ctx.fillStyle = COL.block;
            ctx.fill();
          }
        }
      }

      // Draw walls
      walls.forEach(([cx, cy, hx, hy]) => {
        const x0 = toX(cx - hx), y0 = toY(cy + hy);
        const w = 2 * hx * S, h = 2 * hy * S;
        ctx.fillStyle = 'rgba(15,17,22,0.12)';
        ctx.fillRect(x0 + 4, y0 + 5, w, h);
        ctx.fillStyle = COL.wall;
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = COL.wallTop;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x0, y0, w, h);
      });

      // Doorway label
      ctx.fillStyle = '#6f737d';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DOORWAY', toX(0.54), toY(0.74));

      // Target behind wall — exact FOV cone + full 28-step line-of-sight occlusion check
      const tx = toX(hiddenTarget[0]), ty = toY(hiddenTarget[1]);
      const dtx = hiddenTarget[0] - oX, dty = hiddenTarget[1] - oY;
      const distT = Math.hypot(dtx, dty);
      let angDiff = Math.atan2(dty, dtx) - state.theta;
      while (angDiff > Math.PI) angDiff -= 2 * Math.PI;
      while (angDiff < -Math.PI) angDiff += 2 * Math.PI;
      let losClear = distT <= rMax && Math.abs(angDiff) <= (32 * Math.PI) / 180;
      if (losClear) {
        for (let si = 1; si <= 28; si++) {
          const f = si / 28;
          if (boxSdf2(oX + dtx * f, oY + dty * f, walls) <= 0.002) {
            losClear = false;
            break;
          }
        }
      }
      const tVisible = losClear;
      ctx.beginPath(); ctx.arc(tx, ty, 10, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(tx, ty, 7.5, 0, Math.PI * 2);
      ctx.strokeStyle = tVisible ? COL.good : COL.crit;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = COL.ink;
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText('Target', tx, ty + 20);

      // Robot body
      const rx = toX(state.x), ry = toY(state.y);
      const rPx = 0.04 * S;
      const posActive = state.dragMode === 'pos' || state.hoverMode === 'pos';
      ctx.beginPath(); ctx.arc(rx, ry, rPx + (posActive ? 7 : 4), 0, Math.PI * 2);
      ctx.fillStyle = posActive ? 'rgba(42,120,214,0.28)' : 'rgba(42,120,214,0.14)'; ctx.fill();
      ctx.beginPath(); ctx.arc(rx, ry, rPx, 0, Math.PI * 2);
      ctx.fillStyle = '#252932'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(rx, ry, rPx * 0.46, 0, Math.PI * 2);
      ctx.fillStyle = state.weighted ? COL.ours : COL.gray; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + rPx * 1.35 * Math.cos(state.theta), ry - rPx * 1.35 * Math.sin(state.theta));
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();

      ctx.restore();

      // Direct Heading Aim Handle (drawn unclipped so it stays grabbable even near map edges)
      const [hwx, hwy] = handleWorld();
      const hx = toX(hwx), hy = toY(hwy);
      const aimActive = state.dragMode === 'heading' || state.hoverMode === 'heading';
      const accent = state.weighted ? COL.ours : '#4d5058';

      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = aimActive ? accent : 'rgba(42, 120, 214, 0.55)';
      ctx.lineWidth = aimActive ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.moveTo(rx + (rPx + 2) * Math.cos(state.theta), ry - (rPx + 2) * Math.sin(state.theta));
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.restore();

      if (aimActive) {
        ctx.beginPath();
        ctx.arc(hx, hy, 14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(42, 120, 214, 0.16)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(hx, hy, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Directional arrowhead inside the heading handle
      const ux = Math.cos(state.theta), uy = -Math.sin(state.theta);
      const pxv = -uy, pyv = ux;
      ctx.beginPath();
      ctx.moveTo(hx + ux * 4.2, hy + uy * 4.2);
      ctx.lineTo(hx - ux * 2.4 + pxv * 3.1, hy - uy * 2.4 + pyv * 3.1);
      ctx.lineTo(hx - ux * 2.4 - pxv * 3.1, hy - uy * 2.4 - pyv * 3.1);
      ctx.closePath();
      ctx.fillStyle = accent;
      ctx.fill();

      // Update live metrics
      const deg = Math.round((state.theta * 180) / Math.PI);
      if (headingVal) headingVal.textContent = `${deg}°`;
      if (mVis) mVis.textContent = `${visCount} / 221`;
      if (mFalse) {
        mFalse.textContent = state.weighted ? '0 (suppressed)' : `${falseCredit} false`;
        mFalse.style.color = (!state.weighted && falseCredit > 0) ? COL.crit : COL.good;
      }
      if (mProb) mProb.textContent = `${(pOmega * 100).toFixed(1)}%`;
      if (mWeight) mWeight.textContent = totalWeight.toFixed(1);
    }

    function pointerInfo(ev) {
      const { rect, S, ox0, oy0 } = getLayout();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      const wx = (px - ox0) / S;
      const wy = 1 - (py - oy0) / S;
      const rx = ox0 + state.x * S, ry = oy0 + (1 - state.y) * S;
      const [hwx, hwy] = handleWorld();
      const hx = ox0 + hwx * S, hy = oy0 + (1 - hwy) * S;
      const dHandle = Math.hypot(px - hx, py - hy);
      const dRobot = Math.hypot(px - rx, py - ry);
      return { wx, wy, dHandle, dRobot, rPx: 0.04 * S };
    }

    function applyDrag(ev) {
      const { wx, wy } = pointerInfo(ev);
      if (state.dragMode === 'pos') {
        const nx = Math.max(0.08, Math.min(0.92, wx + state.grabDx));
        const ny = Math.max(0.08, Math.min(0.92, wy + state.grabDy));
        if (boxSdf2(nx, ny, walls) > 0.045) {
          state.x = nx;
          state.y = ny;
          draw();
        }
      } else if (state.dragMode === 'heading') {
        if (Math.hypot(wx - state.x, wy - state.y) > 0.015) {
          state.theta = Math.atan2(wy - state.y, wx - state.x);
          draw();
        }
      }
    }

    canvas.addEventListener('pointerdown', (ev) => {
      const info = pointerInfo(ev);
      canvas.setPointerCapture(ev.pointerId);
      if (info.dHandle <= 20) {
        state.dragMode = 'heading';
        canvas.style.cursor = 'grabbing';
      } else if (info.dRobot <= Math.max(24, info.rPx + 10)) {
        state.dragMode = 'pos';
        state.grabDx = state.x - info.wx;
        state.grabDy = state.y - info.wy;
        canvas.style.cursor = 'grabbing';
      } else {
        state.dragMode = 'heading';
        canvas.style.cursor = 'grabbing';
      }
      applyDrag(ev);
    });

    canvas.addEventListener('pointermove', (ev) => {
      if (state.dragMode) {
        applyDrag(ev);
        return;
      }
      const info = pointerInfo(ev);
      const prev = state.hoverMode;
      if (info.dHandle <= 20) {
        state.hoverMode = 'heading';
        canvas.style.cursor = 'grab';
      } else if (info.dRobot <= Math.max(24, info.rPx + 10)) {
        state.hoverMode = 'pos';
        canvas.style.cursor = 'move';
      } else {
        state.hoverMode = null;
        canvas.style.cursor = 'crosshair';
      }
      if (prev !== state.hoverMode) draw();
    });

    const endDrag = () => {
      if (!state.dragMode) return;
      state.dragMode = null;
      canvas.style.cursor = state.hoverMode === 'pos' ? 'move' : (state.hoverMode === 'heading' ? 'grab' : 'crosshair');
      draw();
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', () => {
      if (!state.dragMode && state.hoverMode) {
        state.hoverMode = null;
        draw();
      }
    });

    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        modeBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.weighted = btn.dataset.visMode === 'pva';
        draw();
      });
    });

    omegaSlider?.addEventListener('input', () => {
      state.omega = Number(omegaSlider.value);
      omegaVal.textContent = `${state.omega.toFixed(2)} rad/s`;
      draw();
    });

    window.addEventListener('resize', draw);
    draw();
  };

  // --------------------------------------------------------------------------
  // LAB B: Cosine vs. Neumann Free-Space Modes (REAL concept2d.json fields)
  // --------------------------------------------------------------------------
  window.initGeometryLab = function (conceptData) {
    const canvas = document.getElementById('canvas-lab-geo');
    if (!canvas || !conceptData) return;

    const modeBtns = document.querySelectorAll('[data-geo-mode]');
    const clearBtn = document.getElementById('geo-reset-btn');
    const statBox = document.getElementById('geo-stat-outcome');
    const statWall = document.getElementById('geo-stat-wall');

    const G = conceptData.grid_n;
    const obstacles = conceptData.obstacles;
    const targets = conceptData.targets;
    const fields = { cos: conceptData.T_cos, geo: conceptData.T_geo };

    // Precompute smooth gradients via central differences
    function computeGrad(F) {
      const dx = Array.from({ length: G }, () => new Float32Array(G));
      const dy = Array.from({ length: G }, () => new Float32Array(G));
      for (let i = 0; i < G; i++) {
        const im = Math.max(0, i - 1), ip = Math.min(G - 1, i + 1);
        for (let j = 0; j < G; j++) {
          const jm = Math.max(0, j - 1), jp = Math.min(G - 1, j + 1);
          dx[i][j] = (F[ip][j] - F[im][j]) / (ip - im);
          dy[i][j] = (F[i][jp] - F[i][jm]) / (jp - jm);
        }
      }
      return { dx, dy };
    }
    const grads = { cos: computeGrad(fields.cos), geo: computeGrad(fields.geo) };

    // Pre-render field heatmaps into offscreen canvases
    const potStops = [
      [0.0, [247, 246, 243]],
      [0.25, [253, 233, 223]],
      [0.52, [249, 199, 176]],
      [0.78, [240, 138, 98]],
      [1.0, [200, 67, 26]],
    ];
    function colorRamp(t) {
      t = Math.max(0, Math.min(1, t));
      for (let k = 0; k < potStops.length - 1; k++) {
        const [t0, c0] = potStops[k], [t1, c1] = potStops[k + 1];
        if (t <= t1) {
          const u = (t - t0) / (t1 - t0);
          return [
            Math.round(c0[0] + u * (c1[0] - c0[0])),
            Math.round(c0[1] + u * (c1[1] - c0[1])),
            Math.round(c0[2] + u * (c1[2] - c0[2])),
          ];
        }
      }
      return potStops[potStops.length - 1][1];
    }

    function makeFieldBitmap(F) {
      const off = document.createElement('canvas');
      off.width = G; off.height = G;
      const octx = off.getContext('2d');
      const id = octx.createImageData(G, G);
      const lev = 10;
      for (let i = 0; i < G; i++) {
        for (let j = 0; j < G; j++) {
          const v = F[i][j];
          const band = Math.floor(Math.min(0.999, v) * lev) / (lev - 1);
          const [r, g, b] = colorRamp(band);
          const px = ((G - 1 - j) * G + i) * 4;
          id.data[px] = r; id.data[px + 1] = g; id.data[px + 2] = b; id.data[px + 3] = 255;
        }
      }
      octx.putImageData(id, 0, 0);
      return off;
    }

    const bitmaps = { cos: makeFieldBitmap(fields.cos), geo: makeFieldBitmap(fields.geo) };

    function sampleGrad(mode, x, y) {
      const fx = Math.max(0, Math.min(G - 1.001, x * (G - 1)));
      const fy = Math.max(0, Math.min(G - 1.001, y * (G - 1)));
      const i = Math.floor(fx), j = Math.floor(fy);
      const u = fx - i, v = fy - j;
      const g = grads[mode];
      const gx = (1 - u) * (1 - v) * g.dx[i][j] + u * (1 - v) * g.dx[i + 1][j] + (1 - u) * v * g.dx[i][j + 1] + u * v * g.dx[i + 1][j + 1];
      const gy = (1 - u) * (1 - v) * g.dy[i][j] + u * (1 - v) * g.dy[i + 1][j] + (1 - u) * v * g.dy[i][j + 1] + u * v * g.dy[i + 1][j + 1];
      return [gx, gy];
    }

    function traceStreamline(mode, x0, y0) {
      let x = x0, y = y0;
      const pts = [[x, y]];
      let hitWall = false;
      for (let k = 0; k < 280; k++) {
        const [gx, gy] = sampleGrad(mode, x, y);
        const nm = Math.hypot(gx, gy);
        if (nm < 1e-6) break;
        const nx = x + 0.0055 * (gx / nm);
        const ny = y + 0.0055 * (gy / nm);
        if (boxSdf2(nx, ny, obstacles) < 0.015) {
          hitWall = true;
          break;
        }
        if (nx < 0.025 || nx > 0.975 || ny < 0.025 || ny > 0.975) break;
        x = nx; y = ny;
        pts.push([x, y]);
      }
      const crossedDoorway = pts[pts.length - 1][0] > 0.50;
      return { pts, hitWall, crossedDoorway };
    }

    let mode = 'geo'; // 'geo' | 'cos' | 'split'
    let seeds = [];
    let animPhase = 0;

    function resetSeeds() {
      seeds = [
        [conceptData.pose[0], conceptData.pose[1]],
        [0.14, 0.25], [0.22, 0.36], [0.16, 0.58], [0.25, 0.72], [0.18, 0.80],
      ];
      animPhase = 0;
    }
    resetSeeds();

    function drawOneBoard(ctx, boardMode, ox, oy, S) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bitmaps[boardMode], ox, oy, S, S);
      ctx.strokeStyle = boardMode === 'geo' ? COL.ours : COL.crit;
      ctx.lineWidth = 2;
      ctx.strokeRect(ox, oy, S, S);

      const toX = (x) => ox + x * S;
      const toY = (y) => oy + (1 - y) * S;

      // Walls
      obstacles.forEach(([cx, cy, hx, hy]) => {
        ctx.fillStyle = COL.wall;
        ctx.fillRect(toX(cx - hx), toY(cy + hy), 2 * hx * S, 2 * hy * S);
      });

      // Targets
      targets.forEach(([tx, ty]) => {
        ctx.beginPath(); ctx.arc(toX(tx), toY(ty), 7.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(toX(tx), toY(ty), 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = COL.crit; ctx.lineWidth = 2.4; ctx.stroke();
      });

      // Streamlines with animated pulse
      let crossed = 0, walled = 0;
      const prog = Math.min(1, animPhase);
      seeds.forEach(([sx, sy], idx) => {
        const res = traceStreamline(boardMode, sx, sy);
        if (res.crossedDoorway) crossed++;
        if (res.hitWall && !res.crossedDoorway) walled++;
        const n = Math.max(1, Math.floor(res.pts.length * prog));
        ctx.beginPath();
        for (let k = 0; k < n; k++) {
          const px = toX(res.pts[k][0]), py = toY(res.pts[k][1]);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = boardMode === 'geo' ? (idx === 0 ? COL.oursDark : COL.ours) : '#2b2e35';
        ctx.lineWidth = idx === 0 ? 3.2 : 2.0;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Moving tip dot
        const tip = res.pts[n - 1];
        ctx.beginPath(); ctx.arc(toX(tip[0]), toY(tip[1]), idx === 0 ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(toX(tip[0]), toY(tip[1]), idx === 0 ? 3.5 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = res.crossedDoorway ? COL.ours : COL.crit; ctx.fill();
      });

      // Label tag inside top-left
      ctx.fillStyle = 'rgba(15,17,22,0.78)';
      ctx.beginPath();
      ctx.roundRect(ox + 8, oy + 8, boardMode === 'geo' ? 164 : 148, 24, 12);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(boardMode === 'geo' ? 'Neumann Free-Space' : 'Cosine Basis (Box)', ox + 18, oy + 24);
      ctx.restore();
      return { crossed, walled };
    }

    function render() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const W = Math.max(320, rect.width || 560);
      const H = mode === 'split' ? Math.max(300, Math.min(370, W * 0.56)) : Math.max(360, Math.min(430, W * 0.78));
      canvas.style.height = H + 'px';
      const ctx = setupHiDPI(canvas, W, H);
      ctx.fillStyle = COL.bg;
      ctx.fillRect(0, 0, W, H);

      let stats;
      if (mode === 'split') {
        const gap = 14;
        const S = Math.min((W - 28 - gap) / 2, H - 24);
        const oy = (H - S) / 2;
        const ox1 = (W - 2 * S - gap) / 2;
        drawOneBoard(ctx, 'cos', ox1, oy, S);
        stats = drawOneBoard(ctx, 'geo', ox1 + S + gap, oy, S);
      } else {
        const S = Math.min(W, H) - 24;
        stats = drawOneBoard(ctx, mode, (W - S) / 2, (H - S) / 2, S);
      }

      if (statBox) statBox.textContent = `${stats.crossed} / ${seeds.length} reach room`;
      if (statWall) statWall.textContent = mode === 'cos' ? `${stats.walled} stalled at wall` : '0 stalled at wall';
    }

    function tick() {
      if (animPhase < 1) {
        animPhase = Math.min(1, animPhase + 0.022);
        render();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    canvas.addEventListener('pointerdown', (ev) => {
      const rect = canvas.getBoundingClientRect();
      const W = rect.width, H = rect.height;
      let ox, oy, S;
      if (mode === 'split') {
        const gap = 14;
        S = Math.min((W - 28 - gap) / 2, H - 24);
        oy = (H - S) / 2;
        const ox1 = (W - 2 * S - gap) / 2;
        const mx = ev.clientX - rect.left;
        ox = mx > ox1 + S + gap / 2 ? ox1 + S + gap : ox1;
      } else {
        S = Math.min(W, H) - 24;
        ox = (W - S) / 2;
        oy = (H - S) / 2;
      }
      const wx = (ev.clientX - rect.left - ox) / S;
      const wy = 1 - (ev.clientY - rect.top - oy) / S;
      if (wx > 0.04 && wx < 0.96 && wy > 0.04 && wy < 0.96 && boxSdf2(wx, wy, obstacles) > 0.025) {
        if (seeds.length > 14) seeds.splice(1, 1);
        seeds.push([wx, wy]);
        animPhase = 0.05;
        render();
      }
    });

    modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        modeBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        mode = btn.dataset.geoMode;
        animPhase = 0.05;
        render();
      });
    });

    clearBtn?.addEventListener('click', () => { resetSeeds(); render(); });
    window.addEventListener('resize', render);
  };

  // --------------------------------------------------------------------------
  // LAB C: Camera Altitude vs. Cumulative Detection Effort (Benchmark II)
  // --------------------------------------------------------------------------
  window.initAltitudeLab = function () {
    const canvas = document.getElementById('canvas-lab-alt');
    if (!canvas) return;

    const zVal = document.getElementById('alt-z-val');
    const mProb = document.getElementById('alt-m-prob');
    const mEff = document.getElementById('alt-m-eff');
    const mArea = document.getElementById('alt-m-area');
    const mRegime = document.getElementById('alt-m-regime');
    const presetBtns = document.querySelectorAll('[data-alt-preset]');

    // Exact Benchmark II physics constants
    const TILT = (22 * Math.PI) / 180;
    const HF = (24 * Math.PI) / 180;
    const VF = (20 * Math.PI) / 180;
    const R0 = 0.36, SIG = 0.042;
    const DU = (2 * Math.tan(VF)) / 6;
    const DV = (2 * Math.tan(HF)) / 6;
    const H_ALT = 400;
    const GY_ALT = H_ALT - 46;
    const TOP_ALT = 26;

    function evalAlt(zm) {
      const rr = (zm / 10) / Math.cos(TILT);
      const p = 1 / (1 + Math.pow(rr / R0, 4));
      const share = Math.min(1, (DU * DV * rr * rr) / Math.cos(TILT) / (2 * Math.PI * SIG * SIG));
      const effort = -Math.log(1 - Math.min(p, 0.92)) * share;
      const footW = 2 * zm * Math.tan(HF);
      const footH = zm * (Math.tan(TILT + VF) - Math.tan(Math.max(0, TILT - VF)));
      return { p, effort, area: footW * footH, rr: rr * 10 };
    }

    let maxEff = 0;
    const curve = [];
    for (let k = 0; k <= 160; k++) {
      const z = 0.4 + (9.2 * k) / 160;
      const e = evalAlt(z);
      if (e.effort > maxEff) maxEff = e.effort;
      curve.push({ z, p: e.p, eff: e.effort });
    }

    let curZ = 3.6;
    let targetZ = 3.6;
    let draggingAlt = false;
    let hoveringAlt = false;
    let hoverZ = null;

    function drawChevron(ctx, x, y, dir, col) {
      ctx.beginPath();
      ctx.moveTo(x - 4, y + dir * 3);
      ctx.lineTo(x, y - dir * 2);
      ctx.lineTo(x + 4, y + dir * 3);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    function draw() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const W = Math.max(320, rect.width || 560);
      const H = H_ALT;
      canvas.style.height = H + 'px';
      const ctx = setupHiDPI(canvas, W, H);

      ctx.fillStyle = COL.bg;
      ctx.fillRect(0, 0, W, H);

      const splitX = Math.round(W * 0.54);
      const gY = GY_ALT;
      const topY = TOP_ALT;
      const z2y = (z) => gY - (z / 9.8) * (gY - topY);

      // Left architectural side-view
      ctx.fillStyle = '#e7e5df';
      ctx.fillRect(14, topY - 8, splitX - 24, gY - topY + 8);
      // Buildings
      ctx.fillStyle = '#d3d1ca';
      ctx.fillRect(28, z2y(5.2), 54, gY - z2y(5.2));
      ctx.fillRect(splitX - 74, z2y(3.2), 46, gY - z2y(3.2));
      // Ground slab
      ctx.fillStyle = '#c8cbd1';
      ctx.fillRect(14, gY, splitX - 24, 28);
      ctx.strokeStyle = '#8b9099';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(14, gY); ctx.lineTo(splitX - 10, gY); ctx.stroke();

      const info = evalAlt(curZ);
      const effNorm = info.effort / maxEff;
      const xt = 14 + (splitX - 24) * 0.56;
      const dy = z2y(curZ);
      const dx = Math.max(38, xt - curZ * Math.tan(TILT) * 16);
      const halfSpan = Math.min((splitX - 40) * 0.44, curZ * Math.tan(VF) * 28);
      const lx = Math.max(20, xt - halfSpan);
      const rx = Math.min(splitX - 16, xt + halfSpan);

      const inSweet = curZ >= 2.3 && curZ <= 4.6;
      const coneRgb = inSweet ? '42, 120, 214' : (curZ > 5.5 ? '208, 59, 59' : '139, 137, 130');

      // Camera frustum cone
      ctx.beginPath();
      ctx.moveTo(dx, dy + 4);
      ctx.lineTo(lx, gY);
      ctx.lineTo(rx, gY);
      ctx.closePath();
      ctx.fillStyle = `rgba(${coneRgb}, ${(0.14 + 0.30 * info.p).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${coneRgb}, 0.85)`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Footprint detection dots
      for (let k = 0; k < 7; k++) {
        const gx = lx + ((rx - lx) * k) / 6;
        const rad = 2.2 + 5.5 * Math.sqrt(info.p);
        ctx.beginPath(); ctx.arc(gx, gY, rad, 0, Math.PI * 2);
        ctx.fillStyle = `rgb(${coneRgb})`; ctx.fill();
      }

      // Target marker on ground
      ctx.beginPath(); ctx.arc(xt, gY - 2, 8, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(xt, gY - 2, 6, 0, Math.PI * 2);
      ctx.strokeStyle = info.p > 0.35 ? COL.good : COL.crit; ctx.lineWidth = 2.6; ctx.stroke();

      // Drone body + vertical drag affordance chevrons
      if (hoveringAlt || draggingAlt) {
        ctx.beginPath(); ctx.arc(dx, dy, 16, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(42, 120, 214, 0.14)'; ctx.fill();
      }
      ctx.strokeStyle = '#262a33'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(dx - 20, dy); ctx.lineTo(dx + 20, dy); ctx.stroke();
      ctx.fillStyle = inSweet ? COL.ours : COL.gray;
      ctx.beginPath(); ctx.arc(dx, dy, 6.5, 0, Math.PI * 2); ctx.fill();
      const chevCol = (hoveringAlt || draggingAlt) ? COL.oursDark : 'rgba(82, 81, 78, 0.55)';
      drawChevron(ctx, dx, dy - 13, 1, chevCol);
      drawChevron(ctx, dx, dy + 14, -1, chevCol);

      // Subtle hover preview guide line across both panels
      const pL = splitX + 42;
      const pR = W - 22;
      const pW = pR - pL;
      if (hoveringAlt && !draggingAlt && hoverZ !== null) {
        const hy = z2y(hoverZ);
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = 'rgba(42, 120, 214, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(14, hy); ctx.lineTo(pR, hy); ctx.stroke();
        ctx.restore();
      }

      // Right plot: Effort & p(r) sharing exact vertical altitude axis!
      ctx.strokeStyle = '#c3c1b8'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(pL, topY); ctx.lineTo(pL, gY); ctx.lineTo(pR, gY); ctx.stroke();

      // Reference dashed lines with guaranteed non-overlapping label placement
      // At z=9.4m & 6.3m the curve is far left (effort < 35%), so right-aligned labels sit in open white space.
      // At z=3.6m the curve reaches ~80% right, so placing the label cleanly on the LEFT side (above the dashed line) guarantees ZERO overlap with the curve or dot!
      [
        { z: 9.4, label: 'VEC (+Bayes) (9.4 m)', col: '#a84444', align: 'right', x: pR, dy: -5 },
        { z: 6.3, label: 'No survival (6.3 m)', col: '#6c6a64', align: 'right', x: pR, dy: -5 },
        { z: 3.6, label: 'PVA-VEC (3.6 m)', col: COL.oursDark, align: 'left', x: pL + 8, dy: -7 },
      ].forEach((r) => {
        const ry = z2y(r.z);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = r.col;
        ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.moveTo(pL, ry); ctx.lineTo(pR, ry); ctx.stroke();
        ctx.restore();
        ctx.fillStyle = r.col;
        ctx.font = '600 11.5px Inter, sans-serif';
        ctx.textAlign = r.align;
        ctx.fillText(r.label, r.x, ry + r.dy);
      });

      // Shaded effort fill
      ctx.beginPath();
      ctx.moveTo(pL, z2y(curve[0].z));
      curve.forEach((pt) => ctx.lineTo(pL + (pt.eff / maxEff) * pW, z2y(pt.z)));
      ctx.lineTo(pL, z2y(curve[curve.length - 1].z));
      ctx.closePath();
      ctx.fillStyle = 'rgba(42, 120, 214, 0.13)';
      ctx.fill();

      // p(r) dashed cyan curve
      ctx.beginPath();
      curve.forEach((pt, idx) => {
        const x = pL + pt.p * pW, y = z2y(pt.z);
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = COL.cyan; ctx.lineWidth = 1.6; ctx.stroke();

      // Effort solid blue curve
      ctx.beginPath();
      curve.forEach((pt, idx) => {
        const x = pL + (pt.eff / maxEff) * pW, y = z2y(pt.z);
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = COL.ours; ctx.lineWidth = 3; ctx.stroke();

      // Live altitude leader across BOTH panels
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = draggingAlt ? 'rgba(42, 120, 214, 0.65)' : 'rgba(15, 17, 22, 0.35)';
      ctx.lineWidth = draggingAlt ? 1.5 : 1.1;
      ctx.beginPath(); ctx.moveTo(dx + 22, dy); ctx.lineTo(pL + effNorm * pW, dy); ctx.stroke();
      ctx.restore();

      const cxDot = pL + effNorm * pW;
      if (hoveringAlt || draggingAlt) {
        ctx.beginPath(); ctx.arc(cxDot, dy, 14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(42, 120, 214, 0.16)'; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(cxDot, dy, 7.2, 0, Math.PI * 2);
      ctx.fillStyle = COL.ours; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.stroke();
      drawChevron(ctx, cxDot, dy - 13, 1, chevCol);
      drawChevron(ctx, cxDot, dy + 13, -1, chevCol);

      // Axis ticks (hide static ticks near live dy so live altitude tag never overlaps)
      ctx.fillStyle = '#8a8883';
      ctx.font = '500 11px Inter, sans-serif';
      ctx.textAlign = 'right';
      [0, 3, 6, 9].forEach((zv) => {
        const ty = z2y(zv);
        if (Math.abs(ty - dy) > 15) ctx.fillText(`${zv}m`, pL - 7, ty + 3.5);
      });
      ctx.fillStyle = inSweet ? COL.oursDark : COL.ink;
      ctx.font = '700 12px Inter, sans-serif';
      ctx.fillText(`${curZ.toFixed(1)}m`, pL - 7, dy + 4);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#52514e';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText('Effort per look (blue) · p(r) (cyan)', pL + pW / 2, H - 14);

      // Update KPI readouts
      if (zVal) {
        zVal.textContent = `${curZ.toFixed(1)} m`;
        zVal.style.color = inSweet ? COL.oursDark : (curZ > 5.5 ? COL.crit : COL.ink);
      }
      if (mProb) mProb.textContent = `${(info.p * 100).toFixed(1)}%`;
      if (mEff) mEff.textContent = `${(effNorm * 100).toFixed(0)}% peak`;
      if (mArea) mArea.textContent = `${info.area.toFixed(1)} m²`;
      if (mRegime) {
        if (curZ < 2.2) mRegime.innerHTML = 'Too low (narrow FOV)';
        else if (curZ <= 4.5) mRegime.innerHTML = 'Optimal sensing band';
        else if (curZ <= 7.0) mRegime.innerHTML = 'Degraded (no <i>P</i><sub>miss</sub>)';
        else mRegime.innerHTML = 'Blind altitude (&lt;5%)';
      }
    }

    function clientYToAlt(clientY) {
      const rect = canvas.getBoundingClientRect();
      const py = clientY - rect.top;
      const z = ((GY_ALT - py) / (GY_ALT - TOP_ALT)) * 9.8;
      return Math.max(1.2, Math.min(9.5, Math.round(z * 10) / 10));
    }

    canvas.addEventListener('pointerdown', (ev) => {
      draggingAlt = true;
      canvas.setPointerCapture(ev.pointerId);
      curZ = targetZ = clientYToAlt(ev.clientY);
      draw();
    });

    canvas.addEventListener('pointermove', (ev) => {
      hoveringAlt = true;
      hoverZ = clientYToAlt(ev.clientY);
      if (draggingAlt) {
        curZ = targetZ = hoverZ;
      }
      draw();
    });

    const endAltDrag = () => {
      if (draggingAlt) {
        draggingAlt = false;
        draw();
      }
    };
    canvas.addEventListener('pointerup', endAltDrag);
    canvas.addEventListener('pointercancel', endAltDrag);
    canvas.addEventListener('pointerleave', () => {
      hoveringAlt = false;
      hoverZ = null;
      draw();
    });

    function animate() {
      if (!draggingAlt && Math.abs(curZ - targetZ) > 0.01) {
        curZ += (targetZ - curZ) * 0.16;
        draw();
      }
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);

    presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        targetZ = Number(btn.dataset.altPreset);
      });
    });

    window.addEventListener('resize', draw);
    draw();
  };
})();
