// Monde simulé réaliste pour tester la Méridienne AR dans Chrome headless (horloge simulée de Playwright).
// Repère « monde » : y vers le haut, nord géographique vrai = -z, est = +x. Tout est déterministe (graine).
// Le téléphone (ARCore simulé) ne connaît pas ce repère : son repère local est tourné, décalé, et dérive.
(() => {
  'use strict';
  window.__MER_TEST = true;
  const CFG = window.__SIM || {};
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const rotY = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; }; // a>0 : sens trigonométrique vu du dessus
  // ---------- hasard déterministe ----------
  let seed = (CFG.seed || 1) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (u === 0) u = rnd(); while (v === 0) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const now = () => performance.now();
  // ---------- matrices 4x4 colonne par colonne ----------
  const M = {
    I: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    inv(m) { const o = new Float32Array(16); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[j * 4 + i] = m[i * 4 + j]; for (let i = 0; i < 3; i++) o[12 + i] = -(o[i] * m[12] + o[4 + i] * m[13] + o[8 + i] * m[14]); o[15] = 1; return o; },
    basis(p, R, U, B) { return new Float32Array([R[0], R[1], R[2], 0, U[0], U[1], U[2], 0, B[0], B[1], B[2], 0, p[0], p[1], p[2], 1]); },
    pt(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
    dir(m, d) { return [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]]; },
    yawT(deg, t) { const a = deg * D2R, c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, t[0], t[1], t[2], 1]); }
  };
  window.__M = M;
  function quatFromM(m) {
    const R = [m[0], m[1], m[2]], U = [m[4], m[5], m[6]], B = [m[8], m[9], m[10]], tr = R[0] + U[1] + B[2]; let x, y, z, w;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = .25 * s; x = (U[2] - B[1]) / s; y = (B[0] - R[2]) / s; z = (R[1] - U[0]) / s; }
    else if (R[0] > U[1] && R[0] > B[2]) { const s = Math.sqrt(1 + R[0] - U[1] - B[2]) * 2; w = (U[2] - B[1]) / s; x = .25 * s; y = (U[0] + R[1]) / s; z = (B[0] + R[2]) / s; }
    else if (U[1] > B[2]) { const s = Math.sqrt(1 + U[1] - R[0] - B[2]) * 2; w = (B[0] - R[2]) / s; x = (U[0] + R[1]) / s; y = .25 * s; z = (B[1] + U[2]) / s; }
    else { const s = Math.sqrt(1 + B[2] - R[0] - U[1]) * 2; w = (R[1] - U[0]) / s; x = (B[0] + R[2]) / s; y = (B[1] + U[2]) / s; z = .25 * s; }
    return { x, y, z, w };
  }
  const T = m => ({ position: { x: m[12], y: m[13], z: m[14], w: 1 }, orientation: quatFromM(m), matrix: new Float32Array(m), inverse: { matrix: M.inv(m) } });

  // ---------- la pièce ----------
  // boîtes : centre du bas c=[est, y, nord], demi-largeurs hx (est), hz (nord), hauteur h, lacet yaw (° horaire vu du dessus)
  const EN = (e, y, n) => [e, y, -n];
  const boxes = (CFG.boxes || []).map((b, i) => {
    const yaw = (b.yaw || 0) * D2R, ex = rotY([1, 0, 0], -yaw), ez = rotY([0, 0, 1], -yaw);
    return { id: 'b' + i, name: b.name || ('boîte ' + i), c: EN(b.c[0], b.c[1] || 0, b.c[2]), hx: b.hx, hz: b.hz, h: b.h, ex, ez, detect: b.detect !== false, faces: {} };
  });
  const floorY = CFG.floorY || 0;
  function castBox(b, o, d) {
    const lo = sub(o, b.c), O = [dot(lo, b.ex), lo[1], dot(lo, b.ez)], D = [dot(d, b.ex), d[1], dot(d, b.ez)];
    const mn = [-b.hx, 0, -b.hz], mx = [b.hx, b.h, b.hz]; let t0 = -Infinity, t1 = Infinity, ax = -1, sg = 0;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(D[k]) < 1e-12) { if (O[k] < mn[k] || O[k] > mx[k]) return null; continue; }
      let ta = (mn[k] - O[k]) / D[k], tb = (mx[k] - O[k]) / D[k], s = -1; if (ta > tb) { const q = ta; ta = tb; tb = q; s = 1; }
      if (ta > t0) { t0 = ta; ax = k; sg = s; } if (tb < t1) t1 = tb; if (t0 > t1) return null;
    }
    if (t1 < 1e-6) return null; if (t0 < 1e-6) return null; // origine dans la boîte : ignorée
    const nl = [0, 0, 0]; nl[ax] = sg; const n = ax === 0 ? mul(b.ex, sg) : ax === 1 ? [0, sg, 0] : mul(b.ez, sg);
    return { t: t0, n, box: b, face: ax + (sg > 0 ? '+' : '-') };
  }
  function cast(o, d, filter) {
    let best = null;
    if (d[1] < -1e-12 && (!filter || filter.floor)) { const t = (floorY - o[1]) / d[1]; if (t > 1e-6) best = { t, n: [0, 1, 0], box: null, face: 'sol' }; }
    for (const b of boxes) { if (filter && !filter.box(b)) continue; const h = castBox(b, o, d); if (h && (!best || h.t < best.t)) best = h; }
    if (best) best.p = add(o, mul(d, best.t)); return best;
  }
  function surfDist(p) {
    let m = Math.abs(p[1] - floorY);
    for (const b of boxes) { const lo = sub(p, b.c), q = [Math.abs(dot(lo, b.ex)) - b.hx, Math.abs(lo[1] - b.h / 2) - b.h / 2, Math.abs(dot(lo, b.ez)) - b.hz];
      const out = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)), inn = Math.min(Math.max(q[0], q[1], q[2]), 0); m = Math.min(m, Math.abs(out + inn)); }
    return m;
  }
  window.__world = { cast, surfDist, boxes };

  // ---------- trajectoire de l'utilisateur ----------
  // images clés {t (ms), p [est, hauteur, nord], yaw (° depuis le nord vrai, sens horaire), pitch (°, négatif = vers le bas), roll}
  const KF = (CFG.traj || [{ t: 0, p: [0, 1.4, 0], yaw: 0, pitch: -50, roll: 0 }]).slice().sort((a, b) => a.t - b.t);
  const sm = x => x * x * (3 - 2 * x);
  const tremor = CFG.tremor == null ? 1 : CFG.tremor;
  const TR = [0, 1, 2, 3, 4, 5].map(() => ({ f: 1.2 + rnd() * 2.5, ph: rnd() * 6.3, f2: .3 + rnd() * .6, ph2: rnd() * 6.3 }));
  function trajAt(t) {
    let a = KF[0], b = KF[KF.length - 1];
    for (let i = 0; i < KF.length - 1; i++) if (t >= KF[i].t && t <= KF[i + 1].t) { a = KF[i]; b = KF[i + 1]; break; }
    if (t <= KF[0].t) a = b = KF[0]; if (t >= KF[KF.length - 1].t) a = b = KF[KF.length - 1];
    const u = a === b ? 0 : sm((t - a.t) / (b.t - a.t)), L = (x, y) => x + (y - x) * u;
    const s = t / 1000, w = (k, amp) => amp * tremor * (Math.sin(2 * Math.PI * TR[k].f * s + TR[k].ph) * .6 + Math.sin(2 * Math.PI * TR[k].f2 * s + TR[k].ph2) * .4);
    const W8 = window.__wave, wv = W8 && t >= W8.t0 && t < W8.t1 ? (t - W8.t0) / 1000 : null; /* geste en « 8 » */
    return { p: [L(a.p[0], b.p[0]) + w(0, .002), L(a.p[1], b.p[1]) + w(1, .002), L(a.p[2], b.p[2]) + w(2, .002)], yaw: L(a.yaw, b.yaw) + w(3, .25) + (wv != null ? 70 * Math.sin(2 * Math.PI * 1.2 * wv) : 0), pitch: L(a.pitch, b.pitch) + w(4, .25) + (wv != null ? 45 * Math.sin(2 * Math.PI * 2.4 * wv) : 0), roll: (L(a.roll || 0, b.roll || 0)) + w(5, .2) };
  }
  // repère de l'écran (droite R, haut U, arrière B) dans le monde
  const scrAngle = CFG.screenAngle || 0;
  function camWorld(t) {
    const q = trajAt(t), fwdH = rotY([0, 0, -1], -q.yaw * D2R), p = q.pitch * D2R;
    const F = norm(add(mul(fwdH, Math.cos(p)), [0, Math.sin(p), 0])); let R = norm(cross(F, [0, 1, 0])); let U = cross(R, F);
    const r = q.roll * D2R; [R, U] = [add(mul(R, Math.cos(r)), mul(U, Math.sin(r))), add(mul(U, Math.cos(r)), mul(R, -Math.sin(r)))];
    const pos = EN(q.p[0], q.p[1], q.p[2]);
    return { m: M.basis(pos, R, U, mul(F, -1)), R, U, B: mul(F, -1), F, pos };
  }
  window.__camWorld = camWorld;

  // ---------- repère local d'ARCore : tourné, décalé, avec dérive et sauts ----------
  const TRK = Object.assign({ startDelay: 700, yaw0: 37, driftYaw: 0, driftPos: [0, 0], jumps: [], lost: [] }, CFG.tracking || {});
  let W2R0 = null, jumpAcc = M.I(), session = null, tStart = 0, jumpsDone = 0;
  function W2R(t) { // monde -> repère local
    if (!W2R0) return M.I();
    const dt = (t - tStart) / 60000, D = M.yawT(TRK.driftYaw * dt, [TRK.driftPos[0] * dt, 0, TRK.driftPos[1] * dt]);
    return M.mul(D, M.mul(jumpAcc, W2R0));
  }
  window.__W2R = () => W2R(now());
  const isLost = t => !session || t - tStart < TRK.startDelay || TRK.lost.some(L => t - tStart >= L[0] && t - tStart < L[1]);
  function applyJumps(t) {
    while (jumpsDone < TRK.jumps.length && t - tStart >= TRK.jumps[jumpsDone].t) {
      const J = TRK.jumps[jumpsDone++], old = W2R(t), Jm = M.yawT(J.yaw || 0, [J.dx || 0, J.dy || 0, J.dz || 0]); jumpAcc = M.mul(Jm, jumpAcc); const nw = W2R(t);
      if (J.reset && session && session.local) { const Tm = M.mul(old, M.inv(nw)), ev = new Event('reset'); ev.transform = J.reset === 'notransform' ? null : { matrix: Tm, inverse: { matrix: M.inv(Tm) } }; session.local.dispatchEvent(ev); }
    }
  }

  // ---------- détection des plans par ARCore ----------
  const PL = Object.assign({ floorDelay: 900, wallSeen: 1500, posNoise: .006, nrmNoise: 1.2, offBias: .012, tiltBias: .8, maxDist: 5 }, CFG.planes || {});
  const faceState = {}; // face -> { seen ms, detected, off, tilt }
  let floorSeen = 0, floorDet = false, lastDetT = 0;
  function updateDetection(t, cam) {
    const dt = Math.min(100, t - (lastDetT || t)); lastDetT = t; if (isLost(t)) return;
    // le sol : visible quand on regarde vers le bas
    if (cam.F[1] < -.3) { floorSeen += dt; if (floorSeen > PL.floorDelay) floorDet = true; }
    for (const b of boxes) { if (!b.detect) continue;
      for (const f of ['0+', '0-', '2+', '2-', '1+']) {
        const k = b.id + f, ax = +f[0], sg = f[1] === '+' ? 1 : -1, n = ax === 0 ? mul(b.ex, sg) : ax === 1 ? [0, 1, 0] : mul(b.ez, sg);
        const ctr = add(b.c, ax === 0 ? mul(b.ex, sg * b.hx) : ax === 1 ? [0, b.h, 0] : mul(b.ez, sg * b.hz)); if (ax !== 1) ctr[1] = Math.min(b.h, 1.2) / 2 + b.c[1];
        const to = sub(ctr, cam.pos), dist = len(to), inView = dot(norm(to), cam.F) > Math.cos(30 * D2R) && dot(n, to) < 0 && dist < PL.maxDist;
        const st = faceState[k] || (faceState[k] = { seen: 0, det: false, off: (rnd() * 2 - 1) * PL.offBias, tilt: (rnd() * 2 - 1) * PL.tiltBias * D2R });
        if (inView) { const h = cast(cam.pos, norm(to)); if (h && h.box === b) st.seen += dt; }
        if (st.seen > PL.wallSeen) st.det = true;
      } }
  }
  function hitDetected(o, d) { // rayon monde -> point sur un plan détecté (avec erreurs d'estimation du plan)
    const h = cast(o, d, { floor: floorDet, box: b => b.detect }); if (!h) return null;
    if (h.box) { const st = faceState[h.box.id + h.face]; if (!st || !st.det) { // la face n'est pas détectée : ARCore ne voit rien ici, le rayon continue
        const h2 = cast(o, d, { floor: floorDet, box: b => b.detect && b !== h.box }); return h2 && (!h2.box || (faceState[h2.box.id + h2.face] || {}).det) ? noisyHit(h2, o, d) : null; }
      return noisyHit(h, o, d, st); }
    return noisyHit(h, o, d);
  }
  function noisyHit(h, o, d, st) {
    let n = h.n, p = h.p;
    if (!h.box && PL.floorWave) { const dd = Math.hypot(h.p[0], h.p[2]), off = PL.floorWave * Math.sin(dd * 2.1 + 1); const den = d[1]; if (Math.abs(den) > 1e-6) { const t = (floorY + off - o[1]) / den; if (t > 0) p = add(o, mul(d, t)); } }
    if (st) { const ax = norm(cross(n, [0, 1, 0])); n = norm(add(n, mul([0, 1, 0], Math.sin(st.tilt)))); const pp = add(h.p, mul(h.n, st.off)), den = dot(n, d); if (Math.abs(den) > 1e-6) { const t = dot(sub(pp, o), n) / den; if (t > 0) p = add(o, mul(d, t)); } }
    p = add(p, [gauss() * PL.posNoise, gauss() * PL.posNoise * .3, gauss() * PL.posNoise]);
    const nn = norm(add(n, [gauss() * PL.nrmNoise * D2R, gauss() * PL.nrmNoise * D2R, gauss() * PL.nrmNoise * D2R]));
    return { p, n: nn };
  }

  // ---------- carte de profondeur ----------
  const DP = Object.assign({ enabled: true, w: 160, h: 90, rotate: true, noiseRel: .02, bias: .01, holes: .06, maxRange: 8, blur: true, period: 66 }, CFG.depth || {});
  let depthCache = null;
  function makeDepth(t, cam, aspect) {
    if (depthCache && t - depthCache.t < DP.period) return depthCache.di;
    const W = DP.w, H = DP.h, raw = new Float32Array(W * H), FOVY = 64 * D2R, ty = Math.tan(FOVY / 2), tx = ty * aspect, ph = rnd() * 6.28;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const du = (x + .5) / W, dv = (y + .5) / H, u = DP.rotate ? 1 - dv : du, v = DP.rotate ? du : dv; // vue normalisée (origine en haut à gauche)
      const dir = norm(add(add(mul(cam.R, (2 * u - 1) * tx), mul(cam.U, (1 - 2 * v) * ty)), cam.F)), hh = cast(cam.pos, dir);
      if (!hh) continue; const z = dot(sub(hh.p, cam.pos), cam.F); if (z > DP.maxRange) continue;
      raw[y * W + x] = z * (1 + DP.bias * Math.sin(3 * u + 2 * v + ph));
    }
    let src = raw;
    if (DP.blur) { src = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, c = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const v = raw[yy * W + xx]; if (v > 0) { s += v; c++; } } src[y * W + x] = c ? s / c : 0; } }
    const f32 = session && session.depthDataFormat === 'float32', data = f32 ? new Float32Array(W * H) : new Uint16Array(W * H);
    for (let i = 0; i < W * H; i++) { const z = src[i]; if (!(z > 0) || rnd() < DP.holes) continue; const zz = z + gauss() * DP.noiseRel * z; data[i] = f32 ? zz : Math.max(1, Math.round(zz * 1000)); }
    const Tm = DP.rotate ? new Float32Array([0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1]) : M.I(); // du = v, dv = 1 - u
    const di = { width: W, height: H, data: data.buffer, rawValueToMeters: f32 ? 1 : .001, normDepthBufferFromNormView: { matrix: Tm }, getDepthInMeters: () => 0 };
    depthCache = { t, di }; return di;
  }

  // ---------- WebXR simulé ----------
  class XRRay { constructor(o, d) { this.origin = { x: o.x || 0, y: o.y || 0, z: o.z || 0, w: 1 }; const dn = norm([d.x || 0, d.y || 0, d.z ?? -1]); this.direction = { x: dn[0], y: dn[1], z: dn[2], w: 0 }; } }
  class XRRigidTransform { constructor(p, q) { const x = q.x || 0, y = q.y || 0, z = q.z || 0, w = q.w ?? 1; Object.assign(this, T(new Float32Array([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p.x || 0, p.y || 0, p.z || 0, 1]))); } }
  class XRWebGLLayer { constructor(s, gl) { this.gl = gl; this.framebuffer = null; } getViewport() { return { x: 0, y: 0, width: this.gl.drawingBufferWidth, height: this.gl.drawingBufferHeight }; } }
  window.XRRay = XRRay; window.XRRigidTransform = XRRigidTransform; window.XRWebGLLayer = XRWebGLLayer;
  const F = Object.assign({ anchors: true, domOverlay: true, anchorHT: 'ok', depth: true }, CFG.features || {});
  class Space extends EventTarget { constructor(type) { super(); this.type = type; } }
  function worldFrom(space, cam, t) { if (space.type === 'local') return M.inv(W2R(t)); if (space.type === 'viewer') return cam.m; if (space.type === 'anchor') return space.M; throw new Error('espace inconnu'); }
  function persp(fovy, aspect, n, f) { const k = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = k / aspect; o[5] = k; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; }
  const stats = window.__simStats = { frames: 0, srcCreated: 0, srcCancelled: 0, srcRejected: 0, anchors: 0, depthCalls: 0, maxLive: 0 };
  class Frame {
    constructor(s, t) { this.session = s; this.t = t; applyJumps(t); this.cam = camWorld(t); const gl = s.renderState.baseLayer && s.renderState.baseLayer.gl; this.aspect = gl ? gl.drawingBufferWidth / gl.drawingBufferHeight : .46; this.lost = isLost(t);
      this.trackedAnchors = new Set(this.lost ? [] : s.anchors); stats.frames++; updateDetection(t, this.cam); window.__lastCam = this.cam; }
    getViewerPose(ref) {
      if (this.t - tStart < TRK.startDelay * .6) return null;
      const m = M.mul(M.inv(worldFrom(ref, this.cam, this.t)), this.cam.m), tr = T(m);
      return { transform: tr, emulatedPosition: this.lost, views: [{ eye: 'none', projectionMatrix: persp(64 * D2R, this.aspect, .05, 100), transform: tr, aspect: this.aspect }] };
    }
    getPose(space, base) { if (space.type === 'anchor' && (this.lost || space.deleted)) return null;
      let W = worldFrom(space, this.cam, this.t); if (space.type === 'anchor' && CFG.anchorWobble) W = M.mul(M.yawT(0, [gauss() * CFG.anchorWobble, 0, gauss() * CFG.anchorWobble]), W);
      return { transform: T(M.mul(M.inv(worldFrom(base, this.cam, this.t)), W)) }; }
    getHitTestResults(src) {
      if (this.lost || src.cancelled) return []; if (src.space.type === 'anchor' && F.anchorHT === 'empty') return [];
      const W = worldFrom(src.space, this.cam, this.t), o = M.pt(W, [src.ray.origin.x, src.ray.origin.y, src.ray.origin.z]), d = norm(M.dir(W, [src.ray.direction.x, src.ray.direction.y, src.ray.direction.z]));
      const h = hitDetected(o, d); if (!h) return [];
      const Y = norm(h.n), X = norm(Math.abs(Y[1]) < .9 ? cross(Y, [0, 1, 0]) : cross(Y, [0, 0, 1])), Z = cross(X, Y), hw = M.basis(h.p, X, Y, Z), cam = this.cam, t = this.t;
      return [{ getPose: base => ({ transform: T(M.mul(M.inv(worldFrom(base, cam, t)), hw)) }) }];
    }
    createAnchor(pose, space) { if (!F.anchors) return Promise.reject(new Error('anchors')); const a = { anchorSpace: { type: 'anchor', M: M.mul(worldFrom(space, this.cam, this.t), pose.matrix) }, delete() { a.anchorSpace.deleted = true; session && session.anchors.delete(a); } }; this.session.anchors.add(a); stats.anchors++; return Promise.resolve(a); }
    getDepthInformation(view) { if (!F.depth || !DP.enabled) throw new Error('depth'); stats.depthCalls++; if (this.lost) return null; return makeDepth(this.t, this.cam, view.aspect); }
  }
  class Session extends EventTarget {
    constructor(init) { super(); this.init = init; this.renderState = { baseLayer: null }; this.anchors = new Set(); this.ended = false; this.live = new Set(); this.inputSources = [];
      const opt = init.optionalFeatures || []; this.enabledFeatures = ['hit-test'].concat(opt.filter(f => (f !== 'anchors' || F.anchors) && (f !== 'depth-sensing' || F.depth) && (f !== 'dom-overlay' || F.domOverlay)));
      this.depthUsage = 'cpu-optimized'; this.depthDataFormat = window.__depthFmt || 'luminance-alpha'; if (!window.__depthFmt) this.enabledFeatures = this.enabledFeatures.filter(f => f !== 'depth-sensing'); if (this.enabledFeatures.includes('dom-overlay')) this.domOverlayState = { type: 'screen' }; }
    updateRenderState(s) { Object.assign(this.renderState, s); }
    async requestReferenceSpace(type) { const sp = new Space(type); if (type === 'local') this.local = sp; return sp; }
    async requestHitTestSource(opt) {
      if (opt.space.type === 'anchor' && F.anchorHT === 'reject') { stats.srcRejected++; throw new Error('NotSupportedError'); }
      stats.srcCreated++; const s = this, src = { space: opt.space, ray: opt.offsetRay || new XRRay({}, {}), cancelled: false, cancel() { if (!this.cancelled) { this.cancelled = true; stats.srcCancelled++; s.live.delete(src); } } };
      this.live.add(src); stats.maxLive = Math.max(stats.maxLive, this.live.size); return src;
    }
    requestAnimationFrame(cb) { if (this.ended) return 0; return window.requestAnimationFrame(ts => { if (!this.ended) cb(ts, new Frame(this, now())); }); }
    async end() { this.ended = true; session = null; this.dispatchEvent(new Event('end')); }
  }
  Object.defineProperty(navigator, 'xr', { configurable: true, value: { isSessionSupported: async m => m === 'immersive-ar' && CFG.xr !== false,
    requestSession: async (mode, init) => {
      if (TRK.promptDelay && !window.__prompted) { window.__prompted = true; window.__inPrompt = true; await new Promise(r => setTimeout(r, TRK.promptDelay)); window.__inPrompt = false; } /* invite d'autorisation : la page n'est plus au premier plan */
      if ((init.requiredFeatures || []).includes('depth-sensing') && !F.depth) throw new Error('depth');
      const known = F.depthFormats || ['luminance-alpha', 'float32', 'unsigned-short'], prefs = (init.depthSensing && init.depthSensing.dataFormatPreference) || [];
      for (const f of prefs) if (!known.includes(f)) { stats.typeErrors = (stats.typeErrors || 0) + 1; throw new TypeError("The provided value '" + f + "' is not a valid enum value of type XRDepthDataFormat."); }
      window.__depthFmt = prefs.find(f => (F.depthSupported || known).includes(f)) || null;
      session = new Session(init); window.__mockSession = session; tStart = now(); jumpsDone = 0; jumpAcc = M.I(); depthCache = null; floorSeen = 0; floorDet = false;
      for (const k in faceState) { faceState[k].seen = 0; faceState[k].det = false; }
      const c0 = camWorld(tStart), y0 = Math.atan2(c0.F[0], -c0.F[2]) * R2D + (TRK.yaw0 || 0); // repère local : origine au téléphone, orientation arbitraire
      W2R0 = M.inv(M.mul(M.yawT(0, [c0.pos[0], c0.pos[1] - 1.2 * 0, c0.pos[2]]), M.yawT(-y0, [0, 0, 0])));
      return session; } } });
  if (CFG.screenAngle) { try { Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => CFG.screenAngle, configurable: true }); } catch (e) {} }

  if (CFG.geoDelay && navigator.geolocation) { const g0 = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (ok, ko, o) => g0(p => setTimeout(() => ok(p), CFG.geoDelay), ko, o); }
  // ---------- boussole (nord magnétique, bruit, retard, perturbations) ----------
  const CP = Object.assign({ mode: 'event', rate: 60, latency: 30, noise: 1.2, walk: 1.5, tau: 4000, dist: [], stopInXR: false, decl: null, bias: 0 }, CFG.compass || {});
  let walk = 0, lastC = 0;
  function declTrue() { if (CP.decl != null) return CP.decl; return typeof window.declinaison === 'function' ? window.declinaison(CFG.lat ?? 48.851, CFG.lon ?? 2.335) : 0; }
  function compassMatrix(t) { // repère de l'appareil -> repère Est, Nord magnétique, Haut
    const c = camWorld(t - CP.latency), dt = Math.min(200, t - (lastC || t)); lastC = t;
    const k = Math.exp(-dt / CP.tau); walk = walk * k + gauss() * CP.walk * Math.sqrt(1 - k * k);
    let dist = 0; for (const D of CP.dist) { const p = c.pos, dd = Math.hypot(p[0] - D.e, -p[2] - D.n); dist += D.deg * Math.exp(-dd * dd / (D.r * D.r)); }
    const hdev = Math.atan2(c.F[0], -c.F[2]), hard = CP.hard ? (window.__wave && t > window.__wave.t1 ? 0 : CP.hard.amp) * Math.sin(hdev + CP.hard.ph * D2R) : 0; /* boussole mal calibrée : erreur qui dépend de la direction du téléphone */
    const err = (declTrue() + walk + gauss() * CP.noise + dist + hard + (window.__compassBias ?? CP.bias)) * D2R; // le nord magnétique est à l'est du nord vrai de « décl »
    // appareil : en paysage, l'écran est tourné par rapport au boîtier
    let X = c.R, Y = c.U; if (scrAngle === 90) { X = c.U; Y = mul(c.R, -1); } else if (scrAngle === 270) { X = mul(c.U, -1); Y = c.R; }
    const Z = cross(X, Y), toENU = v => { const e = v[0], n = -v[2], u = v[1], ca = Math.cos(err), sa = Math.sin(err); return [ca * e - sa * n, sa * e + ca * n, u]; }; // repère vrai -> magnétique
    const cx = toENU(X), cy = toENU(Y), cz = toENU(Z); return [cx[0], cy[0], cz[0], cx[1], cy[1], cz[1], cx[2], cy[2], cz[2]];
  }
  window.__compassMatrix = compassMatrix;
  function emit() {
    if (CP.mode === 'none' || (CP.stopInXR && (session || window.__inPrompt) && !(CP.resumeInXR && session && now() - tStart > CP.resumeInXR)) || CFG.noSensors || typeof DeviceOrientationEvent === 'undefined') return;
    const t = now(), R = compassMatrix(t);
    if (CP.mode === 'event' || CP.mode === 'both') {
      const beta = Math.asin(Math.max(-1, Math.min(1, R[7]))), gamma = Math.atan2(-R[6], R[8]), alpha = Math.atan2(-R[1], R[4]);
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: ((alpha * R2D) + 360) % 360, beta: beta * R2D, gamma: gamma * R2D, absolute: true }));
    }
    if ((CP.mode === 'sensor' || CP.mode === 'both') && window.__sensors) { const m = R, q = quatFromM(new Float32Array([m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, 0, 0, 0, 1])); for (const s of window.__sensors) { s.quaternion = [q.x, q.y, q.z, q.w]; s.dispatchEvent(new Event('reading')); } }
  }
  if (CP.mode === 'sensor' || CP.mode === 'both') {
    window.__sensors = [];
    window.AbsoluteOrientationSensor = class extends EventTarget { constructor() { super(); this.quaternion = null; } start() { window.__sensors.push(this); } stop() {} };
  }
  setInterval(emit, 1000 / CP.rate);

  // ---------- iPhone (mode boussole) ----------
  if (CFG.ios) {
    Object.defineProperty(navigator, 'xr', { configurable: true, value: undefined });
    window.DeviceOrientationEvent.requestPermission = async () => 'granted';
    setInterval(() => { if ((CFG.ios.noHeading && CFG.ios.noHeading !== 'later') || typeof DeviceOrientationEvent === 'undefined') return; const t = now(), Rm = compassMatrix(t);
      // orientation relative : lacet arbitraire de 77°
      const rel = [Math.cos(77 * D2R), -Math.sin(77 * D2R), 0, Math.sin(77 * D2R), Math.cos(77 * D2R), 0, 0, 0, 1], R = [];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = rel[i * 3] * Rm[j] + rel[i * 3 + 1] * Rm[3 + j] + rel[i * 3 + 2] * Rm[6 + j];
      const beta = Math.asin(Math.max(-1, Math.min(1, R[7]))), gamma = Math.atan2(-R[6], R[8]), alpha = Math.atan2(-R[1], R[4]);
      const f = [-Rm[2], -Rm[5]], u = [Rm[1], Rm[4]], v = Math.hypot(f[0], f[1]) > Math.hypot(u[0], u[1]) ? f : u, hc = ((Math.atan2(v[0], v[1]) * R2D) + 360) % 360;
      const ev = new DeviceOrientationEvent('deviceorientation', { alpha: ((alpha * R2D) + 360) % 360, beta: beta * R2D, gamma: gamma * R2D, absolute: false });
      if (!(CFG.ios.noHeading === 'later' && t < 6000)) Object.defineProperty(ev, 'webkitCompassHeading', { value: hc });
      window.dispatchEvent(ev); }, 1000 / 60);
  }

  // ---------- image « caméra » simulée (pour les captures d'écran) ----------
  window.__simPaint = (W = 206, H = 446) => {
    const cam = window.__lastCam; if (!cam) return; let cv = document.getElementById('simfeed');
    if (!cv) { cv = document.createElement('canvas'); cv.id = 'simfeed'; cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:0;image-rendering:auto'; document.body.prepend(cv);
      const st = document.getElementById('stage'); st.hidden = false; st.style.zIndex = 1; st.style.background = 'transparent'; const ui = document.getElementById('ui'); if (ui) ui.style.zIndex = 2; /* comme l'overlay DOM de WebXR : l'interface au-dessus de l'image */ const v = document.getElementById('cam'); if (v) v.style.display = 'none'; }
    cv.width = W; cv.height = H; const g = cv.getContext('2d'), img = g.createImageData(W, H), FOVY = 64 * D2R, ty = Math.tan(FOVY / 2), tx = ty * (innerWidth / innerHeight), L = norm([.3, .8, .5]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + .5) / W, v = (y + .5) / H, dir = norm(add(add(mul(cam.R, (2 * u - 1) * tx), mul(cam.U, (1 - 2 * v) * ty)), cam.F)), h = cast(cam.pos, dir); let c = [40, 44, 52];
      if (h) { const p = h.p; let base;
        if (!h.box) { const ch = (Math.floor(p[0] / .5) + Math.floor(p[2] / .5)) & 1; base = ch ? [176, 160, 132] : [150, 134, 108]; }
        else base = h.box.name.includes('mur') ? [205, 200, 190] : h.box.name.includes('obé') ? [190, 182, 170] : [120, 96, 76];
        const sh = .55 + .45 * Math.max(0, dot(h.n, L)), fog = Math.exp(-h.t / 14); c = base.map(k => k * sh * fog + 40 * (1 - fog)); }
      const i = (y * W + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
  };

  // ---------- mesures : ce que la page affiche, comparé à la vérité ----------
  let truthO = null;
  window.__simSelect = () => { if (session) session.dispatchEvent(new Event('select')); };
  window.__simMarkPose = () => { truthO = camWorld(now()).pos; return truthO; };
  /* rotation de la méridienne pendant l'utilisation : cap mesuré toutes les 200 ms tant qu'elle est posée et visible */
  const NT = window.__simNorthTrace = { mf: null, v: [] };
  setInterval(() => { const m = window.__mer; if (!m || m.S.mode !== 'xr') return; const MF = m.MF, XR = m.XR;
    if (!MF || m.S.phase !== 'xr-posed' || XR.lostShown) { if (!MF) NT.mf = null; return; }
    if (NT.mf !== MF) { NT.mf = MF; NT.v = []; }
    const Aw = XR.anchor ? XR.anchor.anchorSpace.M : M.mul(M.inv(W2R(now())), XR.MA), d = M.dir(Aw, MF.n), n = norm([d[0], 0, d[2]]);
    NT.v.push({ t: now(), a: Math.atan2(n[0], -n[2]) * R2D }); }, 200);
  window.__simEval = () => {
    const m = window.__mer; if (!m) return { err: 'pas de __mer' }; const MF = m.MF, XR = m.XR, S = m.S;
    const out = { phase: S.phase, nord: m.COMP.src, nComp: m.COMP.n, perdu: XR.lostShown, msg: (document.getElementById('msg').hidden ? '' : document.getElementById('msg').textContent), ancre: !!XR.anchor, plans: XR.planes.length,
      sourcesVivantes: session ? session.live.size : 0, sourcesMax: stats.maxLive, sourcesCreees: stats.srcCreated, lat: S.lat };
    if (MF && S.mode === 'fb' && m.FB.fwd) { const c = camWorld(now()), a = m.FB.fwd, b = c.F; out.ecartNord = +(Math.atan2(a[0] * -b[2] - -a[2] * b[0], a[0] * b[0] + a[2] * b[2]) * R2D).toFixed(2); out.fbNord = m.FB.hasNorth; return out; }
    if (!MF || S.mode !== 'xr') return out;
    if (NT.v.length > 1) { const a0 = NT.v[0].a; let mx = 0, steps = 0, prev = a0; for (const x of NT.v) { mx = Math.max(mx, Math.abs(((x.a - a0) + 540) % 360 - 180)); if (Math.abs(((x.a - prev) + 540) % 360 - 180) > .2) steps++; prev = x.a; }
      out.pivot = +mx.toFixed(2); out.pivots = steps; }
    out.soleil = XR.dynInfo || null; const si = document.getElementById('sunInd'); out.indSoleil = !!(si && !si.hidden); const bd = document.getElementById('tNoon'); out.badge = bd && !bd.hidden ? bd.textContent : '';
    const Aw = XR.anchor ? XR.anchor.anchorSpace.M : M.mul(M.inv(W2R(now())), XR.MA); // repère A -> monde
    const toW = p => M.pt(Aw, p), dW = d => M.dir(Aw, d);
    const nW = norm([dW(MF.n)[0], 0, dW(MF.n)[2]]), TN = [0, 0, -1];
    out.ecartNord = +(Math.atan2(nW[0], -nW[2]) * R2D).toFixed(2); // + : la ligne pointe à l'est du nord vrai
    const O = toW(MF.O); if (truthO) out.ecartOeilleton = +len(sub(O, truthO)).toFixed(3);
    out.ecartSol = +(toW(MF.foot)[1] - floorY).toFixed(3);
    const prof = XR.prof || []; out.nProf = prof.length;
    // erreur de détection : même rayon que la page, lancé dans la vraie pièce
    const errs = []; let worst = null;
    for (const q of prof) { const d = norm(sub(toW(q.p), O)), h = cast(O, d); if (!h) continue; const e = len(sub(toW(q.p), h.p)); errs.push(e); if (!worst || e > worst.e) worst = { e: +e.toFixed(3), z: +q.z.toFixed(1), vrai: h.face, t: +h.t.toFixed(2), affiche: +len(sub(toW(q.p), O)).toFixed(2) }; }
    { /* rectitude : pour chaque face plane réellement touchée (mur, dessus de table, côté d'estrade…), écart des points à leur droite 3D
         et angle maximal entre segments voisins ; les segments de moins de 3 mm (points confondus) sont ignorés */
      const runs = []; let cur = null;
      for (const q of prof) { if (q.brk) { cur = null; continue; } const P = toW(q.p), h = cast(O, norm(sub(P, O)));
        const key = h ? (h.box ? h.box.id + h.face : 'sol') : null; if (!key || key === 'sol') { cur = null; continue; }
        if (!cur || cur.key !== key) { cur = { key, pts: [] }; runs.push(cur); } cur.pts.push(P); }
      let mx = null, kink = 0; out.murDetail = [];
      for (const r of runs) { const w = r.pts; if (w.length < 4) continue; const m0 = mx || 0, k0 = kink; let rm = 0, rk = 0, rki = -1;
        const c = w.reduce((s, p) => add(s, p), [0, 0, 0]).map(v => v / w.length); let u = sub(w[w.length - 1], w[0]); if (len(u) < .05) continue; u = norm(u);
        for (let it = 0; it < 6; it++) { let acc = [0, 0, 0]; for (const p of w) { const d = sub(p, c); acc = add(acc, mul(d, dot(d, u))); } if (len(acc) > 1e-9) u = norm(acc); }
        for (const p of w) { const d = sub(p, c), e = len(sub(d, mul(u, dot(d, u)))); mx = Math.max(mx || 0, e); rm = Math.max(rm, e); }
        let prev = null; for (let i = 1; i < w.length; i++) { const sg = sub(w[i], w[i - 1]); if (len(sg) < .003) continue; const dn = norm(sg);
          if (prev) { const an = Math.acos(Math.max(-1, Math.min(1, dot(prev, dn)))) * R2D; kink = Math.max(kink, an); if (an > rk) { rk = an; rki = i; } } prev = dn; }
        out.murDetail.push({ key: r.key, n: w.length, ecart: +rm.toFixed(3), coude: +rk.toFixed(1), ou: rki, pts: rk > 5 ? w.slice(Math.max(0, rki - 3), rki + 3).map(p => p.map(v => +v.toFixed(3))) : undefined }); }
      if (mx != null) { out.rectiMur = +mx.toFixed(4); out.coudeMur = +kink.toFixed(1); } }
    { const fl = []; for (const q of prof) { const P = toW(q.p), d = norm(sub(P, O)), h = cast(O, d); if (h && !h.box) fl.push([len(sub(P, O)), P[1] - floorY, dot(sub(P, O), nW)]); }
      if (fl.length >= 3) { out.solOndul = +Math.max(...fl.map(f => Math.abs(f[1]))).toFixed(4); let k = 0, prev = null, recul = 0;
        for (let i = 1; i < fl.length; i++) { const dx = fl[i][2] - fl[i - 1][2], dy = fl[i][1] - fl[i - 1][1]; if (Math.hypot(dx, dy) < .003) { recul = Math.max(recul, Math.hypot(dx, dy)); continue; }
          const a = Math.atan2(dy, dx); if (prev != null) { const dd = Math.abs(((a - prev) * R2D + 540) % 360 - 180); if (dd > 90) recul = Math.max(recul, Math.hypot(dx, dy)); if (dd > k && dd > 5) out.solDetail = fl.slice(Math.max(0, i - 4), i + 3).map(f => f.map(v => +v.toFixed(3))); k = Math.max(k, dd); } prev = a; }
        out.solCoude = +k.toFixed(1); out.solRecul = +recul.toFixed(4); } }
    errs.sort((a, b) => a - b); out.detMed = errs.length ? +errs[errs.length >> 1].toFixed(3) : null; out.detP90 = errs.length ? +errs[Math.floor(errs.length * .9)].toFixed(3) : null; out.detPire = worst;
    // repères des solstices / équinoxes : position affichée contre la vraie (vrai œilleton, vrai nord)
    const lat = CFG.lat ?? 48.851, marks = {};
    const B = m.BOUNDS; const names = ['été', 'gém', 'tau', 'équi', 'scor', 'sag', 'hiver'];
    const trueDir = z => { z *= D2R; return [0 + Math.sin(z) * 0, -Math.cos(z), -Math.sin(z)]; };
    const refr = h => h < -1.5 ? 0 : 1 / Math.tan((h + 7.31 / (h + 4.4)) * D2R) / 60, zr = z => Math.sign(z) * (Math.abs(z) - refr(90 - Math.abs(z)));
    B.forEach((dec, i) => { const z = zr(S.lat - dec), h = m.hitAt(prof, z); if (!h) { marks[names[i]] = null; return; } const P = toW(h.p);
      const zt = zr(lat - dec), ht = truthO ? cast(truthO, trueDir(zt)) : null; marks[names[i]] = ht ? +len(sub(P, ht.p)).toFixed(3) : null; });
    out.reperes = marks;
    // sommets du maillage loin de toute surface réelle
    const N = XR.mesh && XR.mesh.N; if (N && N.length) { const ds = []; for (let i = 0; i < N.length; i += 7 * 3) ds.push(surfDist(toW([N[i], N[i + 1], N[i + 2]]))); ds.sort((a, b) => a - b); out.horsSurfP95 = +ds[Math.floor(ds.length * .95)].toFixed(3); out.horsSurfMax = +ds[ds.length - 1].toFixed(3); out.nSommets = N.length / 7; }
    // tache de soleil : affichée contre la vraie
    if (XR.lastSpot && truthO) { const sun = m.sunAt(m.nowMs(), lat, CFG.lon ?? 2.335), sd = [sun.dir[0], sun.dir[2], -sun.dir[1]], v = norm(mul(sd, -1)), ht = cast(truthO, v);
      if (ht) { out.ecartTache = +len(sub(toW(XR.lastSpot.p), ht.p)).toFixed(3); } }
    return out;
  };
})();
