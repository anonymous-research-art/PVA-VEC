/* ==========================================================================
   Interactive Live Replay Arenas (Real Logged Trajectories + Live Belief)
   1. Interactive 3D Urban Aerial Explorer (mouse-orbit + 49 rays + live belief)
   2. Interactive 2D Ground Search Arena (all 6 layouts × all 6 planners + live belief)
   ========================================================================== */

(function () {
  function setupHiDPI(canvas, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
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
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
      if (d < best) best = d;
    }
    return best;
  }

  // ==========================================================================
  // 1. INTERACTIVE 3D URBAN AERIAL EXPLORER
  // ==========================================================================
  window.initAerial3DArena = function (data) {
    const canvas = document.getElementById('canvas-arena-3d');
    const sparkCanvas = document.getElementById('canvas-alt-spark');
    if (!canvas || !data) return;

    const layoutBtns = document.querySelectorAll('[data-a3d-layout]');
    const plannerBar = document.getElementById('a3d-planner-bar');
    const playBtn = document.getElementById('a3d-play');
    const scrub = document.getElementById('a3d-scrub');
    const stepReadout = document.getElementById('a3d-step-readout');
    const hudAlt = document.getElementById('a3d-hud-alt');
    const hudVis = document.getElementById('a3d-hud-vis');
    const hudOcc = document.getElementById('a3d-hud-occ');
    const hudMeanZ = document.getElementById('a3d-hud-meanz');
    const hudBelief = document.getElementById('a3d-hud-belief');
    const beliefFill = document.getElementById('a3d-belief-fill');
    const targetDotsWrap = document.getElementById('a3d-target-dots');

    const rayDirs = data.ray_dirs;
    const S = 10.0;
    const R0 = 0.36;
    const HOLD_TICKS = 36; // ~2.7s pause after completion before looping

    const state = {
      layout: 'B',
      planner: 'PVA-VEC',
      step: 0,
      holdTicks: 0,
      playing: true,
      azim: -2.38,
      elev: 0.66,
      dist: 19.2,
      targetAzim: null,
      targetElev: null,
      targetDist: null,
      autoOrbit: true,
      hasInteracted: false,
      dragging: false,
      lastX: 0,
      lastY: 0,
      lastTick: 0,
    };
    const orbitCue = document.getElementById('a3d-orbit-cue');
    const autoOrbitBtn = document.getElementById('a3d-auto-orbit');
    const camPresetBtns = document.querySelectorAll('[data-a3d-cam]');

    const buildingTints = ['#f1eee8', '#eceae6', '#e6e9ee', '#efe9df', '#e9ecef', '#f0ede6'];
    const PLANNER_ORDER = ['PVA-VEC', 'NBV', 'HEDAC', 'VEC', 'No survival (ablation)'];

    function currentRun() {
      const L = data.layouts[state.layout];
      if (!L.planners[state.planner]) state.planner = 'PVA-VEC';
      return { L, run: L.planners[state.planner] };
    }

    function rebuildPlannerButtons() {
      const { L } = currentRun();
      plannerBar.innerHTML = '';
      const keys = PLANNER_ORDER.filter((k) => L.planners[k]).concat(
        Object.keys(L.planners).filter((k) => !PLANNER_ORDER.includes(k))
      );
      keys.forEach((name) => {
        const b = document.createElement('button');
        b.className = 'chip-btn' + (name === state.planner ? ' active' : '');
        const r = L.planners[name];
        const disp = name === 'PVA-VEC' ? 'PVA-VEC (ours)' : name;
        b.textContent = `${disp} (${r.found}/5 · ${r.steps}s)`;
        b.addEventListener('click', () => {
          state.planner = name;
          state.step = 0;
          state.holdTicks = 0;
          rebuildPlannerButtons();
          syncControls();
          render();
        });
        plannerBar.appendChild(b);
      });
    }

    function syncControls() {
      const { run } = currentRun();
      const maxS = run.traj.length - 1;
      scrub.max = maxS;
      scrub.value = state.step;
      const allFoundNow = run.found_step.every((fs) => fs >= 0 && state.step >= fs);
      const atEnd = state.step >= maxS;
      if (allFoundNow) {
        stepReadout.textContent = `All 5/5 found · ${run.steps} steps`;
        stepReadout.classList.add('done');
      } else if (atEnd) {
        const fNow = run.found_step.filter((fs) => fs >= 0 && state.step >= fs).length;
        stepReadout.textContent = `${fNow}/5 found · ${run.steps} steps`;
        stepReadout.classList.remove('done');
      } else {
        stepReadout.textContent = `Step ${state.step} / ${run.steps}`;
        stepReadout.classList.remove('done');
      }
    }

    // Exact ray-box intersection in metres (matching figgen/common.py)
    function castCameraRays(pose, buildings) {
      const px = pose[0] * S, py = pose[1] * S, pz = Math.max(pose[2], 0.05) * S, yaw = pose[3];
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const vis = [], occ = [];
      for (let k = 0; k < rayDirs.length; k++) {
        const rx = rayDirs[k][0], ry = rayDirs[k][1], rz = rayDirs[k][2];
        const dx = c * rx - s * ry, dy = s * rx + c * ry, dz = rz;
        const tg = pz / Math.max(-dz, 0.15);
        let to = Infinity;
        for (let bi = 0; bi < buildings.length; bi++) {
          const b = buildings[bi];
          const loX = (b[0] - b[2]) * S, hiX = (b[0] + b[2]) * S;
          const loY = (b[1] - b[3]) * S, hiY = (b[1] + b[3]) * S;
          const loZ = 0, hiZ = b[4] * S;
          const ix = Math.abs(dx) > 1e-8 ? 1 / dx : 1e8;
          const iy = Math.abs(dy) > 1e-8 ? 1 / dy : 1e8;
          const iz = Math.abs(dz) > 1e-8 ? 1 / dz : 1e8;
          const t1x = (loX - px) * ix, t2x = (hiX - px) * ix;
          const t1y = (loY - py) * iy, t2y = (hiY - py) * iy;
          const t1z = (loZ - pz) * iz, t2z = (hiZ - pz) * iz;
          const tn = Math.max(Math.min(t1x, t2x), Math.min(t1y, t2y), Math.min(t1z, t2z));
          const tf = Math.min(Math.max(t1x, t2x), Math.max(t1y, t2y), Math.max(t1z, t2z));
          if (tf >= Math.max(tn, 0)) {
            const hit = tn > 1e-4 ? tn : tf;
            if (hit < to) to = hit;
          }
        }
        const gx = px + tg * dx, gy = py + tg * dy;
        if (to < tg - 1e-3) {
          occ.push([px + to * dx, py + to * dy, pz + to * dz]);
        } else if (gx >= 0 && gx <= S && gy >= 0 && gy <= S) {
          const rng = Math.hypot(gx - px, gy - py, -pz) / S;
          const p = 1 / (1 + Math.pow(Math.max(rng, 0.02) / R0, 4));
          vis.push([gx, gy, 0.02, p]);
        }
      }
      return { cam: [px, py, pz], vis, occ };
    }

    // Exact ray-occluded Bayesian belief update cache per (layout, planner) on 20×20 ground grid
    const belief3DCache = {};
    function getBelief3D(layoutCode, plannerName) {
      const key = `${layoutCode}|${plannerName}`;
      if (belief3DCache[key]) return belief3DCache[key];

      const L = data.layouts[layoutCode];
      const run = L.planners[plannerName];
      const GN = 20;
      const qN = L.prior.length;
      const cellM = S / GN;
      const init = new Float32Array(GN * GN);
      let initSum = 0;

      // Mask out building footprints and downsample prior onto 20×20 open-ground cells
      for (let i = 0; i < GN; i++) {
        for (let j = 0; j < GN; j++) {
          const wx = (i + 0.5) * cellM / S;
          const wy = (j + 0.5) * cellM / S;
          let insideB = false;
          for (let bi = 0; bi < L.buildings.length; bi++) {
            const b = L.buildings[bi];
            if (Math.abs(wx - b[0]) < b[2] && Math.abs(wy - b[1]) < b[3]) {
              insideB = true;
              break;
            }
          }
          if (insideB) continue;
          const qi = Math.min(qN - 1, Math.floor(((i + 0.5) / GN) * qN));
          const qj = Math.min(qN - 1, Math.floor(((j + 0.5) / GN) * qN));
          const v = L.prior[qi][qj];
          init[i * GN + j] = v;
          initSum += v;
        }
      }

      const cur = new Float32Array(init);
      const T = run.traj.length;
      const grids = new Array(T);
      const frac = new Float32Array(T);
      const sig2 = 2 * 0.48 * 0.48; // metres^2 (matching Benchmark II sigma_kappa = 0.42m + cell smoothing)
      const radCells = 3;

      for (let t = 0; t < T; t++) {
        const { vis } = castCameraRays(run.traj[t], L.buildings);
        for (let vi = 0; vi < vis.length; vi++) {
          const vx = vis[vi][0], vy = vis[vi][1];
          const pDet = Math.min(0.92, vis[vi][3]);
          if (pDet < 0.02) continue;
          const ci = Math.floor(vx / cellM);
          const cj = Math.floor(vy / cellM);
          const i0 = Math.max(0, ci - radCells), i1 = Math.min(GN - 1, ci + radCells);
          const j0 = Math.max(0, cj - radCells), j1 = Math.min(GN - 1, cj + radCells);
          for (let i = i0; i <= i1; i++) {
            const dx = (i + 0.5) * cellM - vx;
            for (let j = j0; j <= j1; j++) {
              const idx = i * GN + j;
              if (cur[idx] < 1e-4) continue;
              const dy = (j + 0.5) * cellM - vy;
              const d2 = dx * dx + dy * dy;
              if (d2 < 1.9) {
                cur[idx] *= (1 - pDet * Math.exp(-d2 / sig2));
              }
            }
          }
        }
        grids[t] = new Float32Array(cur);
        let s = 0;
        for (let k = 0; k < cur.length; k++) s += cur[k];
        frac[t] = initSum > 1e-6 ? s / initSum : 0;
      }

      const res = { GN, init, grids, frac };
      belief3DCache[key] = res;
      return res;
    }

    // 3D perspective camera projection
    function makeCamera(W, H) {
      const cx = 5.0, cy = 5.0, cz = 1.4;
      const ex = cx + state.dist * Math.cos(state.elev) * Math.cos(state.azim);
      const ey = cy + state.dist * Math.cos(state.elev) * Math.sin(state.azim);
      const ez = cz + state.dist * Math.sin(state.elev);

      let fx = cx - ex, fy = cy - ey, fz = cz - ez;
      const fl = Math.hypot(fx, fy, fz);
      fx /= fl; fy /= fl; fz /= fl;
      let rx = fy, ry = -fx, rz = 0;
      const rl = Math.hypot(rx, ry) || 1;
      rx /= rl; ry /= rl;
      const ux = ry * fz - rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy - ry * fx;
      const fovScale = H / (2 * Math.tan((31 * Math.PI) / 360));

      return {
        eye: [ex, ey, ez],
        proj(x, y, z) {
          const dx = x - ex, dy = y - ey, dz = z - ez;
          const dep = dx * fx + dy * fy + dz * fz;
          const d = Math.max(0.2, dep);
          const sx = (dx * rx + dy * ry + dz * rz) * (fovScale / d) + W / 2;
          const sy = H / 2 - (dx * ux + dy * uy + dz * uz) * (fovScale / d);
          return [sx, sy, dep];
        },
      };
    }

    function drawPoly(ctx, pts, fill, stroke, lw = 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }

    function renderSparkline(run) {
      if (!sparkCanvas) return;
      const W = sparkCanvas.parentElement.clientWidth - 32 || 300;
      const H = 96;
      sparkCanvas.style.height = H + 'px';
      const ctx = setupHiDPI(sparkCanvas, Math.max(180, W), H);
      ctx.clearRect(0, 0, W, H);

      const padL = 36, padR = 8, padT = 10, padB = 18;
      const pw = W - padL - padR, ph = H - padT - padB;
      const maxSteps = Math.max(120, run.traj.length - 1);
      const z2y = (zm) => padT + ph * (1 - Math.min(9.6, zm) / 9.6);
      const s2x = (s) => padL + (s / maxSteps) * pw;

      const y36 = z2y(3.6);
      ctx.strokeStyle = 'rgba(42, 120, 214, 0.55)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(padL, y36); ctx.lineTo(W - padR, y36); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#184f95';
      ctx.font = '600 11.5px Inter, sans-serif';
      ctx.fillText('3.6m', 0, y36 + 4);
      ctx.fillStyle = '#6c6d72';
      ctx.fillText('9m', 6, padT + 8);
      ctx.fillText('0m', 6, padT + ph + 3);

      ctx.beginPath();
      run.traj.forEach((p, idx) => {
        const x = s2x(idx), y = z2y(p[2] * 10);
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = 'rgba(22, 23, 26, 0.14)'; ctx.lineWidth = 1.4; ctx.stroke();

      const isOurs = state.planner === 'PVA-VEC';
      ctx.beginPath();
      for (let i = 0; i <= state.step; i++) {
        const x = s2x(i), y = z2y(run.traj[i][2] * 10);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isOurs ? '#2a78d6' : '#52514e'; ctx.lineWidth = 2.1; ctx.stroke();

      const curP = run.traj[state.step];
      ctx.beginPath(); ctx.arc(s2x(state.step), z2y(curP[2] * 10), 4, 0, Math.PI * 2);
      ctx.fillStyle = isOurs ? '#2a78d6' : '#16171a'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }

    function render() {
      const { L, run } = currentRun();
      const rect = canvas.parentElement.getBoundingClientRect();
      const W = Math.max(320, rect.width || 620);
      const H = 430;
      canvas.style.height = H + 'px';
      const ctx = setupHiDPI(canvas, W, H);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      const cam = makeCamera(W, H);
      const isOurs = state.planner === 'PVA-VEC';
      const pathColor = isOurs ? '#2a78d6' : '#3d414b';

      // Subtle 3D orbit ring around the plinth
      ctx.beginPath();
      for (let k = 0; k <= 64; k++) {
        const a = (k / 64) * Math.PI * 2;
        const rp = cam.proj(5.0 + 7.6 * Math.cos(a), 5.0 + 7.6 * Math.sin(a), 0);
        if (k === 0) ctx.moveTo(rp[0], rp[1]); else ctx.lineTo(rp[0], rp[1]);
      }
      ctx.strokeStyle = '#e7e6e1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Architectural Plinth
      const plinthTop = [cam.proj(-0.7, -0.7, 0), cam.proj(10.7, -0.7, 0), cam.proj(10.7, 10.7, 0), cam.proj(-0.7, 10.7, 0)];
      drawPoly(ctx, plinthTop, '#e7e5de', '#c2bfb6', 1.2);
      const blockTop = [cam.proj(0, 0, 0.005), cam.proj(10, 0, 0.005), cam.proj(10, 10, 0.005), cam.proj(0, 10, 0.005)];
      drawPoly(ctx, blockTop, '#e3e5e8', '#a6abb3', 1.2);

      // Ground street grid
      ctx.strokeStyle = 'rgba(130, 136, 148, 0.26)';
      ctx.lineWidth = 0.8;
      for (let g = 1; g < 10; g++) {
        const a = cam.proj(g, 0, 0.01), b = cam.proj(g, 10, 0.01);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        const c = cam.proj(0, g, 0.01), d = cam.proj(10, g, 0.01);
        ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
      }

      // Dynamic ray-occluded Bayesian belief floor (pale cleared prior + vivid remaining belief)
      const b3d = getBelief3D(state.layout, state.planner);
      const GN = b3d.GN;
      const cellS = S / GN;
      const curGrid = b3d.grids[state.step];
      for (let i = 0; i < GN; i++) {
        for (let j = 0; j < GN; j++) {
          const idx = i * GN + j;
          const q0 = b3d.init[idx];
          if (q0 < 0.04) continue;
          const rem = curGrid[idx];
          const p0 = cam.proj(i * cellS, j * cellS, 0.012);
          const p1 = cam.proj((i + 1) * cellS, j * cellS, 0.012);
          const p2 = cam.proj((i + 1) * cellS, (j + 1) * cellS, 0.012);
          const p3 = cam.proj(i * cellS, (j + 1) * cellS, 0.012);

          const qp = Math.pow(Math.max(0, rem), 0.65);
          const q0p = Math.pow(q0, 0.65);
          if (qp > 0.06) {
            const gCol = Math.round(212 - qp * 138);
            const bCol = Math.round(142 - qp * 116);
            drawPoly(ctx, [p0, p1, p2, p3], `rgba(235, ${gCol}, ${bCol}, ${(0.24 + qp * 0.68).toFixed(2)})`);
          } else {
            // Cleared belief footprint: subtle pale peach ghost so cleared area is unmistakably visible
            drawPoly(ctx, [p0, p1, p2, p3], `rgba(247, 214, 192, ${(q0p * 0.24).toFixed(2)})`);
          }
        }
      }

      // Build depth-sorted drawables: buildings + target beacons
      const drawables = [];
      L.buildings.forEach((b, bi) => {
        const cx = b[0] * S, cy = b[1] * S, hx = b[2] * S, hy = b[3] * S, h = b[4] * S;
        const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy;
        const centerDepth = cam.proj(cx, cy, h * 0.45)[2];
        const tint = buildingTints[bi % buildingTints.length];
        drawables.push({
          depth: centerDepth,
          draw() {
            const b00 = cam.proj(x0, y0, 0), b10 = cam.proj(x1, y0, 0), b11 = cam.proj(x1, y1, 0), b01 = cam.proj(x0, y1, 0);
            const t00 = cam.proj(x0, y0, h), t10 = cam.proj(x1, y0, h), t11 = cam.proj(x1, y1, h), t01 = cam.proj(x0, y1, h);
            const faces = [
              { pts: [b00, b10, t10, t00], n: [0, -1, 0], shade: '#dad8d1' },
              { pts: [b10, b11, t11, t10], n: [1, 0, 0], shade: '#e8e6e0' },
              { pts: [b11, b01, t01, t11], n: [0, 1, 0], shade: '#cbc9c2' },
              { pts: [b01, b00, t00, t01], n: [-1, 0, 0], shade: '#d4d3cc' },
            ];
            faces.forEach((f) => {
              const vx = cam.eye[0] - cx, vy = cam.eye[1] - cy;
              if (vx * f.n[0] + vy * f.n[1] > 0) {
                drawPoly(ctx, f.pts, f.shade, '#b4b2aa', 0.8);
                const floors = Math.max(2, Math.floor(h / 0.92));
                for (let fl = 0; fl < floors; fl++) {
                  const za = (fl + 0.34) / floors, zb = (fl + 0.72) / floors;
                  const lerpP = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
                  const wl0 = lerpP(f.pts[0], f.pts[3], za), wl1 = lerpP(f.pts[0], f.pts[3], zb);
                  const wr0 = lerpP(f.pts[1], f.pts[2], za), wr1 = lerpP(f.pts[1], f.pts[2], zb);
                  const q0 = lerpP(wl0, wr0, 0.08), q1 = lerpP(wl0, wr0, 0.92);
                  const q2 = lerpP(wl1, wr1, 0.92), q3 = lerpP(wl1, wr1, 0.08);
                  drawPoly(ctx, [q0, q1, q2, q3], 'rgba(56, 68, 84, 0.58)');
                }
              }
            });
            drawPoly(ctx, [t00, t10, t11, t01], tint, '#b8b6ae', 0.9);
          },
        });
      });

      // Targets
      L.targets.forEach((tg, ti) => {
        const tx = tg[0] * S, ty = tg[1] * S;
        const found = run.found_step[ti] >= 0 && state.step >= run.found_step[ti];
        const depth = cam.proj(tx, ty, 0.4)[2];
        drawables.push({
          depth,
          draw() {
            const base = cam.proj(tx, ty, 0.02);
            const top = cam.proj(tx, ty, 0.85);
            ctx.beginPath(); ctx.ellipse(base[0], base[1], 8, 4.5, 0, 0, Math.PI * 2);
            ctx.fillStyle = '#fff'; ctx.fill();
            ctx.strokeStyle = found ? '#0ca30c' : '#d03b3b'; ctx.lineWidth = 2.2; ctx.stroke();
            ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]);
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.stroke();
            ctx.beginPath(); ctx.arc(top[0], top[1], 6.5, 0, Math.PI * 2);
            if (found) {
              ctx.fillStyle = '#0ca30c'; ctx.fill();
              ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
            } else {
              ctx.fillStyle = '#fff'; ctx.fill();
              ctx.strokeStyle = '#d03b3b'; ctx.lineWidth = 2.8; ctx.stroke();
            }
          },
        });
      });

      drawables.sort((a, b) => b.depth - a.depth);
      drawables.forEach((d) => d.draw());

      // Camera Rays (49 live rays)
      const pose = run.traj[state.step];
      const { cam: dronePos, vis, occ } = castCameraRays(pose, L.buildings);
      const dProj = cam.proj(dronePos[0], dronePos[1], dronePos[2]);
      const allFoundNow = run.found_step.every((fs) => fs >= 0 && state.step >= fs);

      if (!allFoundNow) {
        vis.forEach(([vx, vy, vz, p]) => {
          const ep = cam.proj(vx, vy, vz);
          ctx.beginPath(); ctx.moveTo(dProj[0], dProj[1]); ctx.lineTo(ep[0], ep[1]);
          ctx.strokeStyle = 'rgba(18, 181, 229, 0.34)'; ctx.lineWidth = 1.1; ctx.stroke();
          ctx.beginPath(); ctx.arc(ep[0], ep[1], 2.0 + 3.2 * Math.sqrt(p), 0, Math.PI * 2);
          ctx.fillStyle = '#12b5e5'; ctx.fill();
        });

        occ.forEach(([ox, oy, oz]) => {
          const ep = cam.proj(ox, oy, oz);
          ctx.beginPath(); ctx.moveTo(dProj[0], dProj[1]); ctx.lineTo(ep[0], ep[1]);
          ctx.strokeStyle = 'rgba(240, 82, 43, 0.50)'; ctx.lineWidth = 1.25; ctx.stroke();
          ctx.beginPath(); ctx.arc(ep[0], ep[1], 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#f0522b'; ctx.fill();
        });
      }

      // 3D Flight Trajectory Ribbon
      if (state.step >= 1) {
        ctx.beginPath();
        for (let k = 0; k <= state.step; k++) {
          const p = run.traj[k];
          const pr = cam.proj(p[0] * S, p[1] * S, p[2] * S);
          if (k === 0) ctx.moveTo(pr[0], pr[1]); else ctx.lineTo(pr[0], pr[1]);
        }
        ctx.strokeStyle = pathColor;
        ctx.lineWidth = isOurs ? 3.2 : 2.6;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // Quadrotor Drone Icon
      const yaw = pose[3];
      const arms = [[0.38, 0.38], [0.38, -0.38], [-0.38, 0.38], [-0.38, -0.38]];
      const cY = Math.cos(yaw), sY = Math.sin(yaw);
      arms.forEach(([ax, ay]) => {
        const wx = dronePos[0] + cY * ax - sY * ay;
        const wy = dronePos[1] + sY * ax + cY * ay;
        const ap = cam.proj(wx, wy, dronePos[2]);
        ctx.beginPath(); ctx.moveTo(dProj[0], dProj[1]); ctx.lineTo(ap[0], ap[1]);
        ctx.strokeStyle = '#242830'; ctx.lineWidth = 2.6; ctx.stroke();
        ctx.beginPath(); ctx.ellipse(ap[0], ap[1], 7, 3.6, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(180,190,202,0.85)'; ctx.fill();
        ctx.strokeStyle = '#2a2f3a'; ctx.lineWidth = 1.2; ctx.stroke();
      });
      ctx.beginPath(); ctx.arc(dProj[0], dProj[1], 6, 0, Math.PI * 2);
      ctx.fillStyle = isOurs ? '#2a78d6' : '#6c7078'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.stroke();

      // Update Sidebar HUD
      const meanZ = run.traj.slice(0, state.step + 1).reduce((a, p) => a + p[2] * 10, 0) / (state.step + 1);
      const remPct = Math.round(b3d.frac[state.step] * 100);
      if (hudAlt) hudAlt.textContent = `${(pose[2] * 10).toFixed(1)} m`;
      if (hudVis) hudVis.textContent = `${vis.length} / 49`;
      if (hudOcc) hudOcc.textContent = `${occ.length}`;
      if (hudMeanZ) hudMeanZ.textContent = `${meanZ.toFixed(1)} m`;
      if (hudBelief) hudBelief.textContent = `${remPct}%`;
      if (beliefFill) beliefFill.style.width = `${remPct}%`;
      if (targetDotsWrap) {
        targetDotsWrap.innerHTML = '';
        run.found_step.forEach((fs, idx) => {
          const d = document.createElement('span');
          const ok = fs >= 0 && state.step >= fs;
          d.className = 'tdot' + (ok ? ' found' : '');
          d.title = ok ? `Target ${idx + 1} detected at step ${fs}` : `Target ${idx + 1} undetected`;
          targetDotsWrap.appendChild(d);
        });
      }
      renderSparkline(run);
    }

    function markInteracted() {
      if (!state.hasInteracted) {
        state.hasInteracted = true;
        orbitCue?.classList.add('hidden');
      }
    }

    // Orbit Drag + Wheel Zoom
    canvas.addEventListener('pointerdown', (ev) => {
      state.dragging = true;
      state.autoOrbit = false;
      state.targetAzim = state.targetElev = state.targetDist = null;
      autoOrbitBtn?.classList.remove('active');
      markInteracted();
      canvas.style.cursor = 'grabbing';
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
      canvas.setPointerCapture(ev.pointerId);
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!state.dragging) return;
      state.azim -= (ev.clientX - state.lastX) * 0.0085;
      state.elev = Math.max(0.16, Math.min(1.44, state.elev + (ev.clientY - state.lastY) * 0.0075));
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
      render();
    });
    function endDrag() {
      state.dragging = false;
      canvas.style.cursor = 'grab';
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      markInteracted();
      state.targetDist = null;
      state.dist = Math.max(12.5, Math.min(28.0, state.dist + ev.deltaY * 0.012));
      render();
    }, { passive: false });

    const CAM_PRESETS = {
      iso: { azim: -2.38, elev: 0.66, dist: 19.2 },
      top: { azim: -1.57, elev: 1.40, dist: 21.5 },
      low: { azim: -2.15, elev: 0.28, dist: 16.8 },
    };
    camPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        camPresetBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const p = CAM_PRESETS[btn.dataset.a3dCam];
        if (!p) return;
        state.autoOrbit = false;
        autoOrbitBtn?.classList.remove('active');
        markInteracted();
        state.targetAzim = p.azim;
        state.targetElev = p.elev;
        state.targetDist = p.dist;
      });
    });

    autoOrbitBtn?.addEventListener('click', () => {
      state.autoOrbit = !state.autoOrbit;
      autoOrbitBtn.classList.toggle('active', state.autoOrbit);
      if (state.autoOrbit) state.targetAzim = null;
    });

    layoutBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        layoutBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.layout = btn.dataset.a3dLayout;
        state.step = 0;
        state.holdTicks = 0;
        rebuildPlannerButtons();
        syncControls();
        render();
      });
    });

    playBtn?.addEventListener('click', () => {
      state.playing = !state.playing;
      playBtn.textContent = state.playing ? '❚❚' : '▶';
    });

    scrub?.addEventListener('input', () => {
      state.playing = false;
      state.holdTicks = 0;
      playBtn.textContent = '▶';
      state.step = Number(scrub.value);
      syncControls();
      render();
    });

    function loop(ts) {
      let dirty = false;
      const isVisible = canvas.offsetParent !== null;
      if (isVisible) {
        if (state.autoOrbit && !state.dragging) {
          state.azim += 0.0032;
          dirty = true;
        }
        if (state.targetElev !== null) {
          state.elev += (state.targetElev - state.elev) * 0.12;
          state.dist += (state.targetDist - state.dist) * 0.12;
          if (state.targetAzim !== null) state.azim += (state.targetAzim - state.azim) * 0.12;
          if (Math.abs(state.targetElev - state.elev) < 0.004 && Math.abs(state.targetDist - state.dist) < 0.04) {
            state.targetAzim = state.targetElev = state.targetDist = null;
          }
          dirty = true;
        }
        if (state.playing && ts - state.lastTick > 75) {
          state.lastTick = ts;
          const { run } = currentRun();
          const maxS = run.traj.length - 1;
          if (state.step < maxS) {
            state.step++;
            state.holdTicks = 0;
          } else {
            // Pause clearly at completion so reader recognizes all targets were found
            state.holdTicks++;
            if (state.holdTicks >= HOLD_TICKS) {
              state.step = 0;
              state.holdTicks = 0;
            }
          }
          syncControls();
          dirty = true;
        }
        if (dirty) render();
      }
      requestAnimationFrame(loop);
    }

    rebuildPlannerButtons();
    syncControls();
    render();
    window.addEventListener('resize', render);
    requestAnimationFrame(loop);
  };

  // ==========================================================================
  // 2. INTERACTIVE 2D GROUND SEARCH ARENA (All 6 Layouts × All 6 Planners + Live Belief)
  // ==========================================================================
  window.initGround2DArena = function (data) {
    const canvas = document.getElementById('canvas-arena-2d');
    if (!canvas || !data) return;

    const layoutBtns = document.querySelectorAll('[data-g2d-layout]');
    const playBtn = document.getElementById('g2d-play');
    const scrub = document.getElementById('g2d-scrub');
    const stepReadout = document.getElementById('g2d-step-readout');

    const ORDER_ALL = ['VEC', 'KL-Footprint', 'HEDAC', 'NBV', 'Cosine basis', 'PVA-VEC'];
    const HOLD_TICKS = 42; // ~2.8s pause at completion before looping
    const state = {
      layout: 'A',
      step: 0,
      holdTicks: 0,
      playing: true,
      lastTick: 0,
    };

    const heatStops = [[0, [255, 255, 255]], [0.28, [253, 230, 212]], [0.62, [246, 178, 134]], [1.0, [224, 114, 62]]];
    function heatCol(t) {
      t = Math.max(0, Math.min(1, t));
      for (let k = 0; k < heatStops.length - 1; k++) {
        const [a, ca] = heatStops[k], [b, cb] = heatStops[k + 1];
        if (t <= b) {
          const u = (t - a) / (b - a);
          return [Math.round(ca[0] + u * (cb[0] - ca[0])), Math.round(ca[1] + u * (cb[1] - ca[1])), Math.round(ca[2] + u * (cb[2] - ca[2]))];
        }
      }
      return heatStops[3][1];
    }

    // Ray-occluded 2D Bayesian belief update cache per (layout, planner) on 32×32 grid (sampled every 2 steps)
    const belief2DCache = {};
    const BG_GN = 32;
    const STRIDE = 2;
    const offCanvas = document.createElement('canvas');
    offCanvas.width = BG_GN;
    offCanvas.height = BG_GN;
    const offCtx = offCanvas.getContext('2d');
    const offImg = offCtx.createImageData(BG_GN, BG_GN);

    function getBelief2D(layoutCode, pName) {
      const key = `${layoutCode}|${pName}`;
      if (belief2DCache[key]) return belief2DCache[key];

      const L = data[layoutCode];
      const run = L.planners[pName];
      const prior = L.prior;
      const pN = prior.length;
      const init = new Float32Array(BG_GN * BG_GN);
      let initSum = 0;

      for (let i = 0; i < BG_GN; i++) {
        const wx = (i + 0.5) / BG_GN;
        const pi = Math.min(pN - 1, Math.floor(wx * pN));
        for (let j = 0; j < BG_GN; j++) {
          const wy = (j + 0.5) / BG_GN;
          if (boxSdf2(wx, wy, L.obstacles) <= 0) continue;
          const pj = Math.min(pN - 1, Math.floor(wy * pN));
          const v = prior[pi][pj];
          init[i * BG_GN + j] = v;
          initSum += v;
        }
      }

      const cur = new Float32Array(init);
      const T = run.traj.length;
      const snaps = [];
      const fracs = [];
      const sig2 = 2 * 0.036 * 0.036;
      const radCells = 3;

      for (let t = 0; t < T; t++) {
        const [rx, ry, rth, omega] = run.traj[t];
        const pOm = 0.65 / (1 + Math.pow((omega || 0) / 0.87, 2));
        const ox = rx + 0.055 * Math.cos(rth), oy = ry + 0.055 * Math.sin(rth);
        for (let ri = 0; ri < 13; ri += 2) {
          const ang = rth + ((-32 + (64 * ri) / 12) * Math.PI) / 180;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          for (let si = 2; si <= 18; si += 2) {
            const r = (0.34 * si) / 18;
            const px = ox + r * ca, py = oy + r * sa;
            if (px <= 0.002 || px >= 0.998 || py <= 0.002 || py >= 0.998 || boxSdf2(px, py, L.obstacles) < 0) break;
            const ci = Math.floor(px * BG_GN);
            const cj = Math.floor(py * BG_GN);
            const i0 = Math.max(0, ci - radCells), i1 = Math.min(BG_GN - 1, ci + radCells);
            const j0 = Math.max(0, cj - radCells), j1 = Math.min(BG_GN - 1, cj + radCells);
            for (let i = i0; i <= i1; i++) {
              const dx = (i + 0.5) / BG_GN - px;
              for (let j = j0; j <= j1; j++) {
                const idx = i * BG_GN + j;
                if (cur[idx] < 1e-4) continue;
                const dy = (j + 0.5) / BG_GN - py;
                const d2 = dx * dx + dy * dy;
                if (d2 < 0.012) {
                  cur[idx] *= (1 - Math.min(0.95, pOm * Math.exp(-d2 / sig2)));
                }
              }
            }
          }
        }
        if (t % STRIDE === 0 || t === T - 1) {
          snaps.push(new Float32Array(cur));
          let s = 0;
          for (let k = 0; k < cur.length; k++) s += cur[k];
          fracs.push(initSum > 1e-6 ? s / initSum : 0);
        }
      }

      const res = { init, snaps, fracs, T };
      belief2DCache[key] = res;
      return res;
    }

    function drawDynamicBelief2D(ctx, b2d, sc, x0, y0, S) {
      const snapIdx = Math.min(b2d.snaps.length - 1, Math.floor(sc / STRIDE));
      const rem = b2d.snaps[snapIdx];
      const init = b2d.init;
      const d = offImg.data;
      for (let i = 0; i < BG_GN; i++) {
        for (let j = 0; j < BG_GN; j++) {
          const idx = i * BG_GN + j;
          const q0 = init[idx];
          const qr = rem[idx];
          // Blend subtle pale prior ghost (0.18) with vivid remaining belief (0.82)
          const eff = Math.pow(Math.min(1, 0.16 * q0 + 0.84 * qr), 0.72);
          const [r, g, b] = heatCol(eff);
          const p = ((BG_GN - 1 - j) * BG_GN + i) * 4;
          d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
        }
      }
      offCtx.putImageData(offImg, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(offCanvas, x0, y0, S, S);
      return Math.round(b2d.fracs[snapIdx] * 100);
    }

    function plannerListForLayout(L) {
      const present = ORDER_ALL.filter((m) => L.planners[m]);
      return present.length ? present : Object.keys(L.planners);
    }

    function maxStepForLayout() {
      const L = data[state.layout];
      const plist = plannerListForLayout(L);
      let mx = 0;
      plist.forEach((m) => {
        const len = L.planners[m].traj.length - 1;
        if (len > mx) mx = len;
      });
      return mx;
    }

    function syncControls() {
      const mx = maxStepForLayout();
      scrub.max = mx;
      scrub.value = Math.min(state.step, mx);
      if (state.step >= mx) {
        stepReadout.textContent = `Complete · ${mx} / ${mx}`;
        stepReadout.classList.add('done');
      } else {
        stepReadout.textContent = `Step ${Math.min(state.step, mx)} / ${mx}`;
        stepReadout.classList.remove('done');
      }
    }

    function drawTile(ctx, L, pName, x0, y0, S, curS) {
      const run = L.planners[pName];
      const isOurs = pName === 'PVA-VEC';
      const sc = Math.min(curS, run.traj.length - 1);
      const done = run.found_step.every((f) => f >= 0) && curS >= run.steps;
      const toX = (x) => x0 + x * S;
      const toY = (y) => y0 + (1 - y) * S;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, S, S);
      ctx.clip();

      // Dynamic dissolving Bayesian belief heatmap
      const b2d = getBelief2D(L.code, pName);
      const remPct = drawDynamicBelief2D(ctx, b2d, sc, x0, y0, S);

      // Subtle grid
      ctx.strokeStyle = 'rgba(180,176,166,0.24)';
      ctx.lineWidth = 0.6;
      for (let k = 1; k < 10; k++) {
        ctx.beginPath(); ctx.moveTo(x0 + (k / 10) * S, y0); ctx.lineTo(x0 + (k / 10) * S, y0 + S); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x0, y0 + (k / 10) * S); ctx.lineTo(x0 + S, y0 + (k / 10) * S); ctx.stroke();
      }

      // Live 13-ray LiDAR fan (clipped strictly inside [0, 1] and stopped at walls)
      if (!done) {
        const [rx, ry, rth] = run.traj[sc];
        const ox = rx + 0.055 * Math.cos(rth), oy = ry + 0.055 * Math.sin(rth);
        for (let ri = 0; ri < 13; ri++) {
          const ang = rth + ((-32 + (64 * ri) / 12) * Math.PI) / 180;
          let ex = ox, ey = oy;
          let hitWall = false;
          for (let si = 1; si <= 18; si++) {
            const px = ox + (0.34 * si / 18) * Math.cos(ang);
            const py = oy + (0.34 * si / 18) * Math.sin(ang);
            if (px <= 0.002 || px >= 0.998 || py <= 0.002 || py >= 0.998) break;
            if (boxSdf2(px, py, L.obstacles) < 0) { hitWall = true; break; }
            ex = px; ey = py;
          }
          ctx.beginPath(); ctx.moveTo(toX(ox), toY(oy)); ctx.lineTo(toX(ex), toY(ey));
          ctx.strokeStyle = hitWall ? 'rgba(240, 82, 43, 0.45)' : (isOurs ? 'rgba(18, 181, 229, 0.58)' : 'rgba(120, 165, 195, 0.46)');
          ctx.lineWidth = 1.15; ctx.stroke();
        }
      }

      // Obstacles
      L.obstacles.forEach(([cx, cy, hx, hy]) => {
        ctx.fillStyle = '#33363f';
        ctx.fillRect(toX(cx - hx), toY(cy + hy), 2 * hx * S, 2 * hy * S);
      });

      // Path
      if (sc >= 1) {
        ctx.beginPath();
        for (let k = 0; k <= sc; k++) {
          const px = toX(run.traj[k][0]), py = toY(run.traj[k][1]);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = isOurs ? '#184f95' : '#4a4e58';
        ctx.lineWidth = isOurs ? 2.4 : 1.7;
        ctx.stroke();
      }

      // Targets
      L.targets.forEach(([tx, ty], ti) => {
        const ok = run.found_step[ti] >= 0 && curS >= run.found_step[ti];
        ctx.beginPath(); ctx.arc(toX(tx), toY(ty), 6.2, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(toX(tx), toY(ty), 4.6, 0, Math.PI * 2);
        if (ok) { ctx.fillStyle = '#0ca30c'; ctx.fill(); }
        else { ctx.strokeStyle = '#d03b3b'; ctx.lineWidth = 2.2; ctx.stroke(); }
      });

      // Robot
      const [rx, ry, rth] = run.traj[sc];
      ctx.beginPath(); ctx.arc(toX(rx), toY(ry), Math.max(4.5, S * 0.032), 0, Math.PI * 2);
      ctx.fillStyle = '#22262e'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(toX(rx), toY(ry));
      ctx.lineTo(toX(rx + 0.045 * Math.cos(rth)), toY(ry + 0.045 * Math.sin(rth)));
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();

      ctx.restore();

      // Frame border
      ctx.strokeStyle = isOurs ? '#2a78d6' : '#d2cfc6';
      ctx.lineWidth = isOurs ? 2.4 : 1;
      ctx.strokeRect(x0, y0, S, S);

      // Header text
      ctx.fillStyle = isOurs ? '#184f95' : '#141518';
      ctx.font = '600 14.5px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(isOurs ? 'PVA-VEC (ours)' : pName, x0, y0 - 8);

      const fnow = run.found_step.filter((f) => f >= 0 && curS >= f).length;
      ctx.textAlign = 'right';
      ctx.font = '600 12.5px Inter, sans-serif';
      ctx.fillStyle = done ? '#0ca30c' : '#55575e';
      ctx.fillText(done ? `All 3/3 · ${run.steps}s` : `${fnow}/3 · ${remPct}% belief`, x0 + S, y0 - 8);
    }

    function render() {
      const L = data[state.layout];
      const plist = plannerListForLayout(L);
      const rect = canvas.parentElement.getBoundingClientRect();
      const W = Math.max(320, rect.width || 900);
      const cols = plist.length > 1 ? (W < 640 ? 2 : 3) : 1;
      const rows = Math.ceil(plist.length / cols);
      const gap = 26;
      const topPad = 34;
      const S = plist.length > 1 ? Math.min(285, Math.floor((W - 24 - (cols - 1) * gap) / cols)) : Math.min(410, W - 36);
      const H = rows * (S + topPad + 14) + 10;
      canvas.style.height = H + 'px';
      const ctx = setupHiDPI(canvas, W, H);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      const totalW = cols * S + (cols - 1) * gap;
      const startX = Math.floor((W - totalW) / 2);
      plist.forEach((pName, idx) => {
        const r = Math.floor(idx / cols), c = idx % cols;
        drawTile(ctx, L, pName, startX + c * (S + gap), topPad + r * (S + topPad + 14), S, state.step);
      });
    }

    layoutBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        layoutBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.layout = btn.dataset.g2dLayout;
        state.step = 0;
        state.holdTicks = 0;
        syncControls();
        render();
      });
    });

    playBtn?.addEventListener('click', () => {
      state.playing = !state.playing;
      playBtn.textContent = state.playing ? '❚❚' : '▶';
    });

    scrub?.addEventListener('input', () => {
      state.playing = false;
      state.holdTicks = 0;
      playBtn.textContent = '▶';
      state.step = Number(scrub.value);
      syncControls();
      render();
    });

    function loop(ts) {
      if (state.playing && canvas.offsetParent !== null && ts - state.lastTick > 65) {
        state.lastTick = ts;
        const mx = maxStepForLayout();
        if (state.step < mx) {
          state.step = Math.min(mx, state.step + 2);
          state.holdTicks = 0;
        } else {
          state.holdTicks++;
          if (state.holdTicks >= HOLD_TICKS) {
            state.step = 0;
            state.holdTicks = 0;
          }
        }
        syncControls();
        render();
      }
      requestAnimationFrame(loop);
    }

    syncControls();
    render();
    window.addEventListener('resize', render);
    requestAnimationFrame(loop);
  };
})();
