/* Méridienne AR — la méridienne de Saint-Sulpice en réalité augmentée, dans le navigateur.
   Android + Chrome : WebXR. Sol par hit-test, murs et formes par hit-test et carte de profondeur, nord par la boussole.
   iPhone et autres navigateurs : mode boussole. Caméra + capteurs + GPS, sol supposé plat, murs placés en les visant.
   Repère « monde » : y vers le haut (convention WebXR). Le téléphone, au moment où on pose la méridienne, est l'œilleton. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const D2R = Math.PI / 180, R2D = 180 / Math.PI, EPS = 23.436;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rotY = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
const w180 = a => ((a % 360) + 540) % 360 - 180;
const UP = [0, 1, 0];

/* ---------- Matrices (4×4 colonne par colonne, 3×3 ligne par ligne) ---------- */
function m4mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
function m4persp(fovy, aspect, n, f) { const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = t / aspect; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; }
function m4view(R, U, B, P) { return new Float32Array([R[0], U[0], B[0], 0, R[1], U[1], B[1], 0, R[2], U[2], B[2], 0, -dot(R, P), -dot(U, P), -dot(B, P), 1]); }
function m4x(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]]; }
function m3mul(a, b) { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; }
function m3mulT(a, b) { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j * 3] + a[i * 3 + 1] * b[j * 3 + 1] + a[i * 3 + 2] * b[j * 3 + 2]; return o; }
const m3rz = a => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
function quatM3(q) { const x = q.x, y = q.y, z = q.z, w = q.w; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]; }
function devM3(al, be, ga) { /* repère Est-Nord-Haut depuis le repère de l'appareil : Rz(alpha)·Rx(beta)·Ry(gamma) */
  const a = al * D2R, b = be * D2R, g = ga * D2R, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  return [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg, sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg, -cb * sg, sb, cb * cg];
}
const screenAngle = () => ((screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : 0)) * D2R;

/* ---------- Soleil (Est, Nord, Haut) ---------- */
const refr = h => h < -1.5 ? 0 : 1 / Math.tan((h + 7.31 / (h + 4.4)) * D2R) / 60; /* réfraction moyenne en degrés (formule de Bennett) */
function sunDirENU(ha, dec, lat) { const H = ha * D2R, d = dec * D2R, p = lat * D2R; return [-Math.cos(d) * Math.sin(H), Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(H), Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H)]; }
function sunAt(ms, lat, lon) {
  const n = ms / 864e5 + 2440587.5 - 2451545, L = 280.460 + .9856474 * n, g = (357.528 + .9856003 * n) * D2R;
  const lam = (L + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * D2R, eps = (23.439 - 4e-7 * n) * D2R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam)) * R2D;
  const ha = w180(280.46061837 + 360.98564736629 * n + lon - ra * R2D), gd = sunDirENU(ha, dec, lat), altG = Math.asin(clamp(gd[2], -1, 1)) * R2D;
  /* la lumière est déviée par l'atmosphère : le Soleil paraît plus haut qu'il n'est (réfraction) */
  const alt = altG + refr(altG), hz = Math.hypot(gd[0], gd[1]) || 1, ca = Math.cos(alt * D2R), dir = [gd[0] / hz * ca, gd[1] / hz * ca, Math.sin(alt * D2R)];
  return { ha, dec, lam: ((lam * R2D) % 360 + 360) % 360, dir, alt, altG };
}
function utcAtSolar(y, m, d, mins, lon) { let t = Date.UTC(y, m, d) + (mins / 60 - lon / 15) * 36e5; const want = (mins / 60 - 12) * 15; for (let i = 0; i < 4; i++) t += w180(want - sunAt(t, 0, lon).ha) / 15 * 36e5; return t; }
function crossTime(target, t0, step) {
  const f = t => w180(sunAt(t, 0, 0).lam - target); let a = t0, fa = f(a);
  for (let i = 0; i < 45; i++) { const b = a + step, fb = f(b);
    if ((fa < 0) !== (fb < 0) && Math.abs(fa - fb) < 90) { let lo = step > 0 ? a : b, hi = step > 0 ? b : a; for (let j = 0; j < 32; j++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; } return (lo + hi) / 2; }
    a = b; fa = fb; }
  return t0;
}

/* ---------- Zodiaque : signes, déclinaisons d'entrée, glyphes ---------- */
const SIGNS = ['Bélier', 'Taureau', 'Gémeaux', 'Cancer', 'Lion', 'Vierge', 'Balance', 'Scorpion', 'Sagittaire', 'Capricorne', 'Verseau', 'Poissons'];
const DK = [0, 1, 2, 3].map(k => Math.asin(Math.sin(EPS * D2R) * Math.sin(k * 30 * D2R)) * R2D);
const BOUNDS = [DK[3], DK[2], DK[1], 0, -DK[1], -DK[2], -DK[3]];
const PAIRS = [[2, 3], [1, 4], [0, 5], [11, 6], [10, 7], [9, 8]]; /* [signe montant (à droite), signe descendant (à gauche)] */
const bz = (a, b, c, d, n = 12) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]); } return o; };
const arc = (x, y, r, a0, a1, n = 20) => { const o = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * D2R; o.push([x + r * Math.cos(a), y + r * Math.sin(a)]); } return o; };
const cat = (...p) => p.reduce((s, q) => s.concat(s.length ? q.slice(1) : q), []);
const mx = st => st.map(q => [-q[0], q[1]]);
const ariesL = cat(bz([0, -.42], [0, 0], [0, .38], [-.2, .4]), bz([-.2, .4], [-.38, .42], [-.47, .24], [-.36, .12]));
const GLYPHS = [
  [ariesL, mx(ariesL)],
  [arc(0, -.17, .25, 0, 360, 28), arc(0, .38, .34, 180, 360, 16)],
  [bz([-.4, .44], [-.15, .3], [.15, .3], [.4, .44]), bz([-.4, -.44], [-.15, -.3], [.15, -.3], [.4, -.44]), [[-.15, .34], [-.15, -.34]], [[.15, .34], [.15, -.34]]],
  [arc(-.2, .14, .12, 0, 360, 18), bz([-.2, .26], [.05, .38], [.32, .34], [.44, .14]), arc(.2, -.14, .12, 0, 360, 18), bz([.2, -.26], [-.05, -.38], [-.32, -.34], [-.44, -.14])],
  [arc(-.24, -.16, .14, 0, 360, 18), cat(bz([-.13, -.08], [-.3, .26], [-.02, .5], [.16, .4]), bz([.16, .4], [.4, .28], [.26, .02], [.18, -.18]), bz([.18, -.18], [.1, -.4], [.3, -.5], [.44, -.34]))],
  [[[-.4, .34], [-.4, -.42]], cat(bz([-.4, .2], [-.38, .42], [-.16, .42], [-.16, .2]), [[-.16, .2], [-.16, -.42]]), cat(bz([-.16, .2], [-.14, .42], [.08, .42], [.08, .2]), [[.08, .2], [.08, -.1]], bz([.08, -.1], [.08, -.4], [.44, -.36], [.4, -.08]), bz([.4, -.08], [.36, .14], [.1, .02], [.04, -.48]))],
  [[[-.44, -.28], [.44, -.28]], cat([[-.44, -.02], [-.17, -.02]], bz([-.17, -.02], [-.36, .4], [.36, .4], [.17, -.02]), [[.17, -.02], [.44, -.02]])],
  [[[-.42, .34], [-.42, -.34]], cat(bz([-.42, .2], [-.4, .42], [-.16, .42], [-.16, .2]), [[-.16, .2], [-.16, -.34]]), cat(bz([-.16, .2], [-.14, .42], [.1, .42], [.1, .2]), [[.1, .2], [.1, -.18]], bz([.1, -.18], [.1, -.4], [.28, -.42], [.42, -.24])), [[.26, -.22], [.42, -.24], [.4, -.08]]],
  [[[-.4, -.4], [.4, .4]], [[.12, .4], [.4, .4], [.4, .12]], [[-.3, .06], [.06, -.3]]],
  [cat([[-.46, .28], [-.36, .36], [-.24, -.28], [-.1, .36]], bz([-.1, .36], [-.06, .05], [.02, -.16], [.119, -.19]), arc(.24, -.12, .14, -150, 190, 22), bz([.102, -.144], [.06, -.3], [-.02, -.4], [-.12, -.46]))],
  [[[-.44, .1], [-.22, .3], [0, .1], [.22, .3], [.44, .1]], [[-.44, -.26], [-.22, -.06], [0, -.26], [.22, -.06], [.44, -.26]]],
  [bz([-.36, .44], [-.08, .24], [-.08, -.24], [-.36, -.44]), bz([.36, .44], [.08, .24], [.08, -.24], [.36, -.44]), [[-.3, 0], [.3, 0]]]
];
function glyphSVG(k, sz) { const d = GLYPHS[k].map(st => st.map((q, i) => (i ? 'L' : 'M') + (50 + q[0] * 100).toFixed(1) + ' ' + (50 - q[1] * 100).toFixed(1)).join('')).join(''); return `<svg viewBox="-8 -8 116 116" width="${sz}" height="${sz}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }

/* ---------- État ---------- */
const S = { lat: 48.851, lon: 2.335, geo: false, sim: false, simMs: 0, adj: 0, aimed: false, H: 1.4, fovL: 66, mode: null, walls: [], wallA: null, phase: 'landing', debug: /[?&]debug/.test(location.search) };
const nowMs = () => S.sim ? S.simMs : Date.now();
let DAYC = null, hudK = -1, toastT = 0, errShown = false;
function dayInfo(t) { /* date solaire moyenne du lieu, midi solaire, signe du jour */
  const ds = new Date(t + S.lon / 15 * 36e5), key = `${ds.getUTCFullYear()}-${ds.getUTCMonth()}-${ds.getUTCDate()}|${S.lat.toFixed(3)}|${S.lon.toFixed(3)}`;
  if (DAYC && DAYC.key === key) return DAYC;
  const tn = utcAtSolar(ds.getUTCFullYear(), ds.getUTCMonth(), ds.getUTCDate(), 720, S.lon), sn = sunAt(tn, S.lat, S.lon), k = Math.floor(sn.lam / 30) % 12;
  DAYC = { key, tn, dec: sn.dec, z: zOf(sn.dec), k, k0: crossTime(k * 30, tn, -864e5), k1: crossTime(((k + 1) % 12) * 30, tn, 864e5) };
  return DAYC;
}
const FMT = {};
const fmt = (t, o, k) => (FMT[k] || (FMT[k] = new Intl.DateTimeFormat('fr-FR', o))).format(new Date(t));
const fDM = t => fmt(t, { day: 'numeric', month: 'short' }, 'dm');
const fHM = t => fmt(t, { hour: '2-digit', minute: '2-digit' }, 'hm');
const fTime = t => fmt(t, { weekday: 'short', day: 'numeric', month: 'short' }, 'wd') + ' · ' + fHM(t);

/* ---------- Repère de la méridienne ---------- */
let MF = null; /* { O œilleton, yF hauteur du sol, foot, n nord, e est, s +1 nord / -1 sud } */
function setFrame(O, yF, north) { const n0 = norm([north[0], 0, north[2]]); MF = { O, yF, foot: [O[0], yF, O[2]], n0, n: n0, e: cross(n0, UP), s: S.lat >= 0 ? 1 : -1 }; applyAdj(); }
function applyAdj() { if (!MF) return; MF.n = norm(rotY(MF.n0, S.adj * D2R)); MF.e = cross(MF.n, UP); MF.s = S.lat >= 0 ? 1 : -1; }
/* angle depuis la verticale de la tache de midi pour une déclinaison donnée, réfraction comprise */
const zOf = dec => { const z = S.lat - dec, h = 90 - Math.abs(z); return Math.sign(z) * (Math.abs(z) - refr(h)); };
const dirZ = z => { z *= D2R; return add(mul(MF.n, Math.sin(z)), mul(UP, -Math.cos(z))); };
const enuToWorld = v => add(add(mul(MF.e, v[0]), mul(MF.n, v[1])), mul(UP, v[2]));
const zRange = () => [clamp(Math.min(0, S.lat - EPS) - 2.5, -85, 85), clamp(Math.max(0, S.lat + EPS) + 2.5, -85, 85)];
function sunNow() { const t = nowMs(), s = sunAt(t, S.lat, S.lon); s.t = t; s.w = MF ? enuToWorld(s.dir) : null; return s; }

/* profil = points de la ligne triés par angle ζ depuis la verticale ; brk : rupture avant le point suivant */
function hitAt(prof, z) {
  if (prof.length < 2 || z < prof[0].z - 1e-9 || z > prof[prof.length - 1].z + 1e-9) return null;
  let i = 0; while (i < prof.length - 2 && prof[i + 1].z < z) i++;
  const a = prof[i], b = prof[i + 1]; if (b.z - a.z < 1e-9) return a;
  const t = clamp((z - a.z) / (b.z - a.z), 0, 1);
  if (a.brk) return t < .5 ? a : b;
  return { z, p: lerp3(a.p, b.p, t), nrm: norm(lerp3(a.nrm, b.nrm, t)) };
}
function lineFrame(prof, z, h) {
  const a = hitAt(prof, z - .3), b = hitAt(prof, z + .3), ax = mul(MF.n, MF.s);
  let l = a && b ? sub(b.p, a.p) : ax; if (len(l) < 1e-6) l = ax; l = norm(l);
  if (Math.abs(l[1]) > .5) { if (l[1] < 0) l = mul(l, -1); } else if (dot(l, ax) < 0) l = mul(l, -1);
  l = sub(l, mul(h.nrm, dot(l, h.nrm))); if (len(l) < 1e-6) l = ax; l = norm(l);
  return { l, r: norm(cross(l, h.nrm)) };
}

/* ---------- Maillage : la ligne, les graduations, les glyphes, la tache ---------- */
const C = { halo: [.95, .78, .45, .13], shadow: [.07, .05, .03, .42], brass: [.87, .7, .38, 1], hi: [1, .95, .8, .65], glyph: [.88, .73, .44, .9], on: [1, .84, .52, 1], glow: [1, .6, .25, .26], today: [1, .55, .22, 1], white: [1, 1, 1, .9], whiteA: [1, 1, 1, .4], wall: [.85, .9, 1, .09] };
const pushV = (a, p, c) => a.push(p[0], p[1], p[2], c[0], c[1], c[2], c[3]);
const tri = (a, p, q, r, c) => { pushV(a, p, c); pushV(a, q, c); pushV(a, r, c); };
const quad = (a, p, q, r, s, c) => { tri(a, p, q, r, c); tri(a, p, r, s, c); };
function ribbon(arr, A, B, w, hw, col) { quad(arr, add(A, mul(w, -hw)), add(B, mul(w, -hw)), add(B, mul(w, hw)), add(A, mul(w, hw)), col); }
function bar(arr, P, a, b, col) { quad(arr, sub(sub(P, a), b), sub(add(P, a), b), add(add(P, a), b), add(sub(P, a), b), col); }
function basis(nrm) { const t1 = norm(Math.abs(nrm[1]) < .9 ? cross(nrm, UP) : cross(nrm, [1, 0, 0])); return [t1, cross(nrm, t1)]; }
function disc(arr, c, nrm, r, cIn, cOut, seg = 24) { const [t1, t2] = basis(nrm); for (let i = 0; i < seg; i++) { const a0 = i / seg * 2 * Math.PI, a1 = (i + 1) / seg * 2 * Math.PI; pushV(arr, c, cIn); pushV(arr, add(c, add(mul(t1, r * Math.cos(a0)), mul(t2, r * Math.sin(a0)))), cOut); pushV(arr, add(c, add(mul(t1, r * Math.cos(a1)), mul(t2, r * Math.sin(a1)))), cOut); } }
function ring(arr, c, nrm, r0, r1, col, seg = 32) { const [t1, t2] = basis(nrm); for (let i = 0; i < seg; i++) { const a0 = i / seg * 2 * Math.PI, a1 = (i + 1) / seg * 2 * Math.PI, u0 = add(mul(t1, Math.cos(a0)), mul(t2, Math.sin(a0))), u1 = add(mul(t1, Math.cos(a1)), mul(t2, Math.sin(a1))); quad(arr, add(c, mul(u0, r0)), add(c, mul(u0, r1)), add(c, mul(u1, r1)), add(c, mul(u1, r0)), col); } }
function stroke2D(arr, pts, w, map, col) { for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L; const nx = -dy * w / 2, ny = dx * w / 2, ex = dx * w * .3, ey = dy * w * .3; quad(arr, map([a[0] - ex + nx, a[1] - ey + ny]), map([a[0] - ex - nx, a[1] - ey - ny]), map([b[0] + ex - nx, b[1] + ey - ny]), map([b[0] + ex + nx, b[1] + ey + ny]), col); } }
function beam(arr, a, b, cam, w, ca, cb) { const d = norm(sub(b, a)), side = mul(norm(cross(d, norm(sub(cam, lerp3(a, b, .5))))), w / 2); pushV(arr, sub(a, side), ca); pushV(arr, add(a, side), ca); pushV(arr, add(b, side), cb); pushV(arr, sub(a, side), ca); pushV(arr, add(b, side), cb); pushV(arr, sub(b, side), cb); }
function dashed(arr, a, b, cam, w, col) { const L = len(sub(b, a)); for (let s = 0; s < L; s += .07) beam(arr, lerp3(a, b, s / L), lerp3(a, b, Math.min(L, s + .035) / L), cam, w, col, col); }

function buildStatic(prof) {
  const N = [], A = [];
  if (!MF || prof.length < 2) return { N: new Float32Array(0), A: new Float32Array(0) };
  const d = dayInfo(nowMs()), lift = (p, n) => add(p, mul(n, .002));
  /* une fine ligne de laiton, comme à Saint-Sulpice : léger halo, ombre douce pour la lire sur un sol clair, reflet au centre */
  for (const [hw, col, arr] of [[.028, C.halo, A], [.0115, C.shadow, N], [.0075, C.brass, N], [.0018, C.hi, N]])
    for (let i = 0; i < prof.length - 1; i++) { const a = prof[i], b = prof[i + 1]; if (a.brk) continue;
      const fa = a.p[1] - MF.yF < .02, fb = b.p[1] - MF.yF < .02, sn = fa && fb ? UP : dot(a.nrm, b.nrm) > .8 ? norm(add(a.nrm, b.nrm)) : (a.p[1] > b.p[1] ? a.nrm : b.nrm); /* au coin, la normale de la surface où passe le segment */
      let w = cross(norm(sub(b.p, a.p)), sn); w = len(w) < .3 ? MF.e : norm(w); if (dot(w, MF.e) < 0) w = mul(w, -1); /* largeur couchée sur la surface */
      ribbon(arr, lift(a.p, a.nrm), lift(b.p, b.nrm), w, hw, col); }
  /* repères des solstices, équinoxes et entrées dans les signes : de simples traits fins */
  BOUNDS.forEach((dec, i) => { const z = zOf(dec), h = hitAt(prof, z); if (!h) return; const f = lineFrame(prof, z, h), hw = i === 0 || i === 6 ? .085 : i === 3 ? .07 : .05, P = lift(h.p, h.nrm);
    bar(N, P, mul(f.r, hw + .002), mul(f.l, .004), C.shadow); bar(N, P, mul(f.r, hw), mul(f.l, .0022), C.brass); });
  for (let j = 0; j < 6; j++) {
    const zA = zOf(BOUNDS[j]), zB = zOf(BOUNDS[j + 1]), zm = (zA + zB) / 2, h = hitAt(prof, zm); if (!h) continue;
    const hA = hitAt(prof, zA), hB = hitAt(prof, zB), size = clamp((hA && hB ? len(sub(hA.p, hB.p)) : .2) * .66, .05, .15), f = lineFrame(prof, zm, h), off = .1 + size / 2;
    PAIRS[j].forEach((k, side) => { const c = add(lift(h.p, h.nrm), mul(f.r, side ? -off : off)), on = k === d.k, map = q => add(c, add(mul(f.r, q[0] * size), mul(f.l, q[1] * size)));
      for (const st of GLYPHS[k]) { if (on) stroke2D(A, st, .22, map, C.glow); stroke2D(N, st, .11, map, C.shadow); } /* signes gravés : trait fin, le signe du moment s'éclaire */
      for (const st of GLYPHS[k]) stroke2D(N, st, .062, map, on ? C.on : C.glyph); });
  }
  const ht = hitAt(prof, d.z);
  if (ht) { const f = lineFrame(prof, d.z, ht), P = add(ht.p, mul(ht.nrm, .003)); bar(N, P, mul(f.r, .04), mul(f.l, .0025), C.today); ring(N, P, ht.nrm, .018, .024, C.today); } /* le jour : petit cercle orange */
  ring(N, add(MF.foot, [0, .002, 0]), UP, .022, .027, C.whiteA);
  return { N: new Float32Array(N), A: new Float32Array(A) };
}
const SUN_D = 1.3; /* distance d'affichage du Soleil depuis l'œilleton (m) */
function buildDynamic(cam, spot, sunW, extra) {
  const N = [], A = [], SN = [], SA = []; /* SN, SA : le Soleil, dessiné par-dessus tout (il est « dans le ciel », derrière les murs) */
  if (MF) {
    const O = MF.O, toC = norm(sub(cam, O));
    /* l'œilleton : là où était l'objectif du téléphone quand on a posé la méridienne (plaque dorée percée, fil à plomb jusqu'au sol) */
    if (len(sub(cam, O)) > .15) { disc(A, O, toC, .055, [1, .8, .35, .4], [1, .6, .15, 0]); ring(N, O, toC, .026, .03, [.07, .05, .03, .5]); ring(N, O, toC, .012, .027, C.brass);
      disc(N, O, toC, .012, [1, .99, .92, 1], [1, .9, .65, 1], 16); dashed(N, O, MF.foot, cam, .003, C.whiteA); }
    /* le Soleil : un disque orange dans sa vraie direction, vu depuis l'œilleton, de jour comme de nuit
       (sous l'horizon, voilé et vu « à travers » le sol), relié à l'œilleton par l'axe de la lumière */
    if (sunW) { const S = add(O, mul(sunW, SUN_D)), toS = norm(sub(cam, S)), up = sunW[1] > -.01;
      if (up) { disc(SA, S, toS, .2, [1, .55, .18, .5], [1, .45, .08, 0]); disc(SN, S, toS, .055, [1, .82, .5, 1], [1, .52, .14, 1], 32); beam(SA, S, O, cam, .008, [1, .66, .3, .3], [1, .85, .6, .45]); }
      else { disc(SA, S, toS, .15, [.95, .42, .2, .3], [.9, .35, .15, 0]); disc(SN, S, toS, .05, [1, .66, .48, .8], [.85, .38, .22, .8], 32); beam(SA, S, O, cam, .006, [.95, .55, .35, .25], [.95, .7, .5, .35]); }
      if (!spot) { /* pas de tache (nuit, ou surface pas encore vue) : l'axe continue au-delà de l'œilleton et s'efface */
        const dir = mul(sunW, -1); let L = 2.2; if (dir[1] < -1e-3) L = Math.min(L, (O[1] - MF.yF) / -dir[1]);
        beam(A, O, add(O, mul(dir, L)), cam, .006, up ? [1, .92, .7, .42] : [.95, .7, .5, .3], [1, .92, .7, 0]); } }
    /* la tache : la lumière du Soleil passée par l'œilleton, sur le sol ou le mur */
    if (spot && sunW) {
      beam(A, O, spot.p, cam, .008, [1, .92, .7, .42], [1, .92, .7, .25]);
      const r = spot.t * Math.tan(.2665 * D2R) + .03, P = add(spot.p, mul(spot.nrm, .005));
      disc(A, P, spot.nrm, r * 3.2, [1, .95, .8, .5], [1, .85, .6, 0]);
      disc(N, P, spot.nrm, r, [1, 1, 1, 1], [1, .96, .86, 1]);
    }
  }
  if (extra) extra(N, A);
  return { N: new Float32Array(N), A: new Float32Array(A), SN: new Float32Array(SN), SA: new Float32Array(SA) };
}

/* ---------- Rendu WebGL minimal ---------- */
const GLR = { gl: null };
function glInit(canvas) {
  const gl = canvas.getContext('webgl', { xrCompatible: true, alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: !!window.__MER_TEST });
  if (!gl) return false;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec3 aP;attribute vec4 aC;uniform mat4 uP,uV;varying vec4 vC;varying float vZ;void main(){vC=aC;vec4 v=uV*vec4(aP,1.0);vZ=-v.z;gl_Position=uP*v;}'));
  /* occultation : ce qui est derrière un objet réel (carte de profondeur d'ARCore) s'efface, comme une vraie tache de lumière */
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec4 vC;varying float vZ;uniform sampler2D uD;uniform mat4 uT;uniform float uK,uOcc;uniform vec4 uVP;uniform vec2 uTS;
float dep(vec2 d){vec4 t=texture2D(uD,d);float v=(t.r*255.0+t.a*65280.0)*uK;return v>0.0?v:1e9;}
void main(){float a=vC.a;
if(uOcc>0.5){vec2 nv=vec2((gl_FragCoord.x-uVP.x)/uVP.z,1.0-(gl_FragCoord.y-uVP.y)/uVP.w);vec2 d=(uT*vec4(nv,0.0,1.0)).xy;
if(d.x>=0.0&&d.x<=1.0&&d.y>=0.0&&d.y<=1.0){
float m=min(min(dep(d),dep(d+vec2(uTS.x,0.0))),min(min(dep(d-vec2(uTS.x,0.0)),dep(d+vec2(0.0,uTS.y))),dep(d-vec2(0.0,uTS.y))));
if(m<1e8){float tol=0.06+0.06*m;a*=1.0-smoothstep(tol,tol+0.15,vZ-m);}}}
gl_FragColor=vec4(vC.rgb*a,a);}`));
  gl.linkProgram(p);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const U = n => gl.getUniformLocation(p, n);
  Object.assign(GLR, { gl, p, tex, buf: gl.createBuffer(), aP: gl.getAttribLocation(p, 'aP'), aC: gl.getAttribLocation(p, 'aC'), uP: U('uP'), uV: U('uV'), uD: U('uD'), uT: U('uT'), uK: U('uK'), uOcc: U('uOcc'), uVP: U('uVP'), uTS: U('uTS'), dT: null, dTime: -1e9, dW: 1, dH: 1 });
  return true;
}
function depthTex(di) { /* carte de profondeur -> texture (deux octets par pixel : millimètres) */
  const gl = GLR.gl; let bytes;
  try {
    if (XR.fmt === 'float32') { const f = new Float32Array(di.data), u = GLR.u16 && GLR.u16.length === f.length ? GLR.u16 : (GLR.u16 = new Uint16Array(f.length)), k = di.rawValueToMeters * 1000;
      for (let i = 0; i < f.length; i++) u[i] = Math.min(65535, Math.round(f[i] * k)); bytes = new Uint8Array(u.buffer); GLR.dk = .001; }
    else { bytes = new Uint8Array(di.data); GLR.dk = di.rawValueToMeters; }
    gl.bindTexture(gl.TEXTURE_2D, GLR.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, di.width, di.height, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, bytes);
    GLR.dT = new Float32Array(di.normDepthBufferFromNormView.matrix); GLR.dTime = performance.now(); GLR.dW = di.width; GLR.dH = di.height;
  } catch (e) { GLR.dT = null; }
}
function glDraw(P, V, lists, vp) {
  const gl = GLR.gl; gl.useProgram(GLR.p); gl.uniformMatrix4fv(GLR.uP, false, P); gl.uniformMatrix4fv(GLR.uV, false, V);
  const occ = !!(vp && GLR.dT && performance.now() - GLR.dTime < 300); gl.uniform1f(GLR.uOcc, occ ? 1 : 0);
  if (occ) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, GLR.tex); gl.uniform1i(GLR.uD, 0); gl.uniformMatrix4fv(GLR.uT, false, GLR.dT); gl.uniform1f(GLR.uK, GLR.dk); gl.uniform4f(GLR.uVP, vp.x, vp.y, vp.width, vp.height); gl.uniform2f(GLR.uTS, 1 / GLR.dW, 1 / GLR.dH); }
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND);
  gl.bindBuffer(gl.ARRAY_BUFFER, GLR.buf); gl.enableVertexAttribArray(GLR.aP); gl.enableVertexAttribArray(GLR.aC);
  for (const L of lists) { if (!L.arr || !L.arr.length) continue;
    if (occ) gl.uniform1f(GLR.uOcc, L.noOcc ? 0 : 1);
    gl.bufferData(gl.ARRAY_BUFFER, L.arr, gl.STREAM_DRAW); gl.vertexAttribPointer(GLR.aP, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribPointer(GLR.aC, 4, gl.FLOAT, false, 28, 12);
    gl.blendFunc(gl.ONE, L.add ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, L.arr.length / 7); }
}

/* ---------- Boussole (Android) ---------- */
/* Le nord vient toujours des capteurs, jamais de la direction visée par le téléphone.
   Deux sources : l'événement deviceorientationabsolute et le capteur AbsoluteOrientationSensor, écoutés dès l'ouverture de la page.
   Si Chrome cesse de les transmettre pendant la réalité augmentée, la dernière mesure prise juste avant sert de pont,
   à condition que le téléphone ait été immobile. La boussole donne le nord magnétique : on corrige de la déclinaison (wmm.js). */
const COMP = { R: null, t: 0, c: 0, s: 0, n: 0, ver: 0, hist: [], pre: null, bridged: false, src: '', qT: null, dR: null, dT: 0, cells: new Map(), hb: [], ev: 0, evXR: 0, diag: null };
let DECL = { lat: null, lon: null, v: 0 };
function decl() { /* degrés, positive quand le nord magnétique est à l'est du nord géographique */
  if (DECL.lat !== S.lat || DECL.lon !== S.lon) { let v = 0; try { if (typeof declinaison === 'function') v = declinaison(S.lat, S.lon, Date.now()); } catch (e) { v = 0; } DECL = { lat: S.lat, lon: S.lon, v: isFinite(v) ? v : 0 }; }
  return DECL.v;
}
const camHeading = R => { const f = [-R[2], -R[5]], u = [R[1], R[4]]; const v = Math.hypot(f[0], f[1]) > .35 ? f : u; return Math.atan2(v[0], v[1]) * R2D; };
function compassIn(R, fromDO) {
  const now = performance.now(); COMP.R = R; COMP.t = now; COMP.ev++; if (XR.session && now > XR.startT) COMP.evXR++; if (fromDO) { COMP.dR = R; COMP.dT = now; }
  COMP.hist.push({ t: now, h: camHeading(R) }); while (COMP.hist.length && now - COMP.hist[0].t > 1500) COMP.hist.shift();
}
function onAbs(ev) { if (ev.alpha == null) return; compassIn(devM3(ev.alpha, ev.beta || 0, ev.gamma || 0), true); }
function startAbsSensor() {
  if (COMP.sensor || typeof AbsoluteOrientationSensor !== 'function') return;
  try {
    const sn = new AbsoluteOrientationSensor({ frequency: 30, referenceFrame: 'device' });
    sn.addEventListener('reading', () => { const q = sn.quaternion; if (!q) return; let R = quatM3({ x: q[0], y: q[1], z: q[2], w: q[3] });
      if (COMP.qT == null && COMP.dR && performance.now() - COMP.dT < 200) { /* sens du quaternion : on le cale sur deviceorientationabsolute */
        const h0 = camHeading(COMP.dR), h1 = camHeading(R), Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]], h2 = camHeading(Rt);
        if (Math.abs(w180(h1 - h0)) < 10) COMP.qT = false; else if (Math.abs(w180(h2 - h0)) < 10) COMP.qT = true; }
      if (COMP.qT) R = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
      if (performance.now() - COMP.dT > 300) compassIn(R, false); });
    sn.addEventListener('error', () => {}); sn.start(); COMP.sensor = sn;
  } catch (e) { /* capteur non disponible */ }
}
function compassStill(win) { /* le téléphone est-il resté immobile pendant les dernières mesures ? renvoie le cap moyen, ou null */
  const h = COMP.hist; if (!h.length) return null; const t1 = h[h.length - 1].t, v = h.filter(x => t1 - x.t <= win); if (v.length < 8) return null;
  const mean = a => { let c = 0, s = 0; for (const x of a) { c += Math.cos(x.h * D2R); s += Math.sin(x.h * D2R); } return Math.atan2(s, c) * R2D; };
  const m = mean(v), h1 = mean(v.slice(0, v.length >> 1)), h2 = mean(v.slice(v.length >> 1)); let sd = 0; for (const x of v) sd += w180(x.h - m) ** 2; sd = Math.sqrt(sd / v.length);
  return Math.abs(w180(h1 - h2)) < 3 && sd < 4 ? m : null; /* bruit de la boussole toléré, mais pas une rotation */
}
const compassStable = win => compassStill(win) != null;
const stillR = (R, m) => m == null ? R : m3mul(m3rz(w180(camHeading(R) - m) * D2R), R); /* dernière mesure ramenée au cap moyen (moins de bruit) */
function deltaFrom(R, q) { /* écart de cap entre le repère WebXR et le vrai repère Est-Nord-Haut */
  const Res = m3mul(R, m3rz(-screenAngle())), X = quatM3(q), Q = [X[0], X[1], X[2], -X[6], -X[7], -X[8], X[3], X[4], X[5]], Y = m3mulT(Res, Q);
  return Math.atan2(Y[3] - Y[1], Y[0] + Y[4]);
}
/* Une boussole est déviée par le métal proche (radiateur, structure) : on range les mesures par zone de 60 cm
   de la pièce et on prend la médiane des zones, ce qui écarte une zone perturbée quand on s'est déplacé. */
const cellKey = (x, z) => Math.floor(x / .6) + ',' + Math.floor(z / .6);
function addDelta(d, src, pos, hd) {
  if (src === 'boussole' && COMP.src !== 'boussole') { COMP.n = 0; COMP.c = COMP.s = 0; COMP.cells.clear(); COMP.hb = []; if (MF && S.mode === 'xr') { XR.recal = 'précisé par la boussole'; XR.estH = []; } } /* les mesures en direct remplacent le pont */
  if (COMP.n > 60 && Math.abs(w180((d - Math.atan2(COMP.s, COMP.c)) * R2D)) > 30) return;
  const a = Math.max(1 / 600, 1 / (COMP.n + 1)); COMP.c += (Math.cos(d) - COMP.c) * a; COMP.s += (Math.sin(d) - COMP.s) * a; COMP.n++; COMP.ver++; COMP.src = src;
  if (pos) { const k = cellKey(pos[0], pos[2]); let c = COMP.cells.get(k); if (!c) COMP.cells.set(k, c = { x: pos[0], z: pos[2], c: 0, s: 0, n: 0 });
    const b = Math.max(1 / 400, 1 / (c.n + 1)); c.c += (Math.cos(d) - c.c) * b; c.s += (Math.sin(d) - c.s) * b; c.n++; }
  /* une boussole mal calibrée se trompe différemment selon la direction du téléphone : on range aussi les mesures par direction visée */
  if (hd != null) { const k = ((Math.floor(hd / 30) % 12) + 12) % 12, h = COMP.hb[k] || (COMP.hb[k] = { c: 0, s: 0, n: 0 }), b = Math.max(1 / 300, 1 / (h.n + 1)); h.c += (Math.cos(d) - h.c) * b; h.s += (Math.sin(d) - h.s) * b; h.n++; }
}
function headA() { /* cap du nord magnétique dans le repère A */
  let g = Math.atan2(COMP.s, COMP.c); const hb = COMP.hb.filter(h => h && h.n >= 20);
  if (hb.length >= 3) { let c = 0, s = 0; for (const h of hb) { const a = Math.atan2(h.s, h.c); c += Math.cos(a); s += Math.sin(a); } g = Math.atan2(s, c); } /* moyenne à poids égal entre directions */
  const cs = []; for (const c of COMP.cells.values()) if (c.n >= 30) cs.push(w180((Math.atan2(c.s, c.c) - g) * R2D));
  if (cs.length < 3) return g; cs.sort((a, b) => a - b); const m = cs.length;
  return g + (m % 2 ? cs[m >> 1] : (cs[m / 2 - 1] + cs[m / 2]) / 2) * D2R;
}
function shiftCells(O) { const old = [...COMP.cells.values()]; COMP.cells = new Map(); for (const c of old) { c.x -= O[0]; c.z -= O[2]; COMP.cells.set(cellKey(c.x, c.z), c); } }
/* Les mesures sont rangées dans le repère A (celui de l'ancre une fois la méridienne posée, le repère local avant) :
   si ARCore recale son repère local, l'estimation du nord reste juste. */
const toA = d => { const v = m4dir(XR.MAi, [Math.sin(d), 0, -Math.cos(d)]); return Math.atan2(v[0], -v[2]); };
function tiltDeg(R, q) { /* écart d'inclinaison entre la mesure d'avant lancement et la première image suivie, en degrés */
  const Res = m3mul(R, m3rz(-screenAngle())), X = quatM3(q), a = [Res[6], Res[7], Res[8]], b = [X[3], X[4], X[5]];
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * R2D;
}
function compassSample(pose) {
  const q = pose.transform.orientation, tp = pose.transform.position, pos = m4pt(XR.MAi, [tp.x, tp.y, tp.z]);
  const now = performance.now(); let rate = Infinity; /* vitesse de rotation du téléphone sur les 200 dernières ms, en °/s */
  const H = XR.qHist || (XR.qHist = []); H.push({ t: now, q: { x: q.x, y: q.y, z: q.z, w: q.w } }); while (H.length > 2 && now - H[1].t > 200) H.shift();
  if (now - H[0].t > 120) { let mx = 0; for (const h of H) { const p = h.q, dq = Math.abs(p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w); mx = Math.max(mx, 2 * Math.acos(Math.min(1, dq)) * R2D); } rate = mx / ((now - H[0].t) / 1000); }
  /* « 8 » de calibration (rotation rapide pendant près d'une seconde) : la boussole vient de changer, on repart de zéro */
  const dtq = Math.min(100, now - (XR.lastQT || now)); XR.lastQT = now;
  if (rate > 120) { XR.fastT = (XR.fastT || 0) + dtq; if (XR.fastT > 800 && !XR.waved && COMP.src === 'boussole') { XR.waved = true; COMP.n = 0; COMP.c = COMP.s = 0; COMP.cells.clear(); COMP.hb = []; XR.calWarn = false; if (MF) { XR.recal = 'recalé après calibration'; XR.estH = []; } } }
  else if (rate < 60) { XR.fastT = 0; XR.waved = false; }
  /* boussole et image ne sont pas synchronisées : on n'utilise que les instants où le téléphone tourne lentement */
  if (COMP.R && now - COMP.t < 100 && COMP.t > XR.startT) { if (rate < 25) { const f = m4dir(XR.MAi, quatM3(q).filter((_, i) => i % 3 === 2).map(v => -v)); addDelta(toA(deltaFrom(COMP.R, q)), 'boussole', pos, Math.hypot(f[0], f[2]) > .3 ? Math.atan2(f[0], -f[2]) * R2D : null); } return; }
  if (!COMP.bridged && COMP.src !== 'boussole') { COMP.bridged = true; /* première image suivie : pont avec la dernière mesure d'avant lancement */
    /* Chrome coupe les capteurs quand la page n'est plus au premier plan (invite d'autorisation, réalité augmentée) :
       la dernière mesure peut dater de plusieurs secondes. On l'accepte si le téléphone était immobile et n'a pas changé d'inclinaison. */
    const m = COMP.R && now - COMP.t < 10000 ? compassStill(800) : null, R = m != null ? stillR(COMP.R, m) : (COMP.pre && COMP.pre.stable && now - COMP.pre.t < 10000 ? COMP.pre.R : null);
    const tilt = R ? tiltDeg(R, q) : null;
    COMP.diag = { gap: COMP.R ? (now - COMP.t) / 1000 : null, tilt, still: m != null || !!(COMP.pre && COMP.pre.stable), ok: !!(R && tilt < 3.5) };
    if (COMP.diag.ok) addDelta(toA(deltaFrom(R, q)), 'mesure avant lancement', null); }
}
const compassReady = () => COMP.n >= (COMP.src === 'boussole' ? 45 : 1) && Math.hypot(COMP.c, COMP.s) > .5;
const northA = () => { const d = headA() - decl() * D2R; return [Math.sin(d), 0, -Math.cos(d)]; }; /* nord géographique, repère A */

/* ---------- Mode réalité augmentée (WebXR) ---------- */
/* Une fois posée, la méridienne vit dans le repère d'une ancre ARCore (« repère A ») :
   ARCore recale l'ancre sur la pièce réelle, même après une perte de suivi (objectif masqué, mouvement brusque). */
const I4 = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const m4tr = p => { const m = I4(); m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; return m; };
function m4rinv(m) { const o = I4(); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[j * 4 + i] = m[i * 4 + j]; for (let i = 0; i < 3; i++) o[12 + i] = -(o[i] * m[12] + o[4 + i] * m[13] + o[8 + i] * m[14]); return o; }
const m4dir = (m, d) => [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
const m4pt = (m, p) => m4x(m, p).slice(0, 3);
const XR = { session: null, ref: null, viewer: null, vHT: null, floorY: null, reticle: null, lastPose: null, depth: false, fmt: 'luminance-alpha', frameNo: 0, probes: [], sun: null, sunSrcT: 0, planes: [], prof: [], mesh: null, dirty: true, lastBuild: 0, lastHud: 0, todayZ: null, startT: 0, anchor: null, wantAnchor: null, MA: I4(), MAi: I4(), MAsrc: null, srcT: 0, fbins: null, lost: false, lostShown: false, lostT: 0, anchors: false };
function mkProbe(z, special, dir) { const d = dir || dirZ(z); return { z, d, special, tF: d[1] < -1e-6 ? (MF.O[1] - MF.yF) / -d[1] : Infinity, tHT: null, nHT: null, hist: [], free: [], src: null }; }
/* Les sources de hit-test sont exprimées dans le repère local (le plus sûr) et recréées quand ARCore déplace l'ancre. */
function xrSource(p) {
  if (!XR.session || !MF) return; const O = m4pt(XR.MA, MF.O), d = m4dir(XR.MA, p.d); let ray;
  try { ray = new XRRay({ x: O[0], y: O[1], z: O[2], w: 1 }, { x: d[0], y: d[1], z: d[2], w: 0 }); } catch (e) { return; }
  XR.MAsrc = XR.MA;
  XR.session.requestHitTestSource({ space: XR.ref, offsetRay: ray })
    .then(src => { if (XR.probes.includes(p) || XR.sun === p) { if (p.src) p.src.cancel(); p.src = src; } else src.cancel(); }).catch(() => {});
}
function xrRefreshSources(t) {
  if (!XR.MAsrc || t - XR.srcT < 1000) return; const a = XR.MA, b = XR.MAsrc;
  if (Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) < .02 && a[0] * b[0] + a[2] * b[2] > Math.cos(.5 * D2R)) return;
  XR.srcT = t; XR.MAsrc = XR.MA; XR.probes.concat(XR.sun ? [XR.sun] : []).forEach(p => { if (p.src) xrSource(p); });
}
const dropSrc = p => { if (p && p.src) { try { p.src.cancel(); } catch (e) {} p.src = null; } };
function xrMakeProbes(keep) { /* keep : petite rotation de la ligne, on garde ce qui a déjà été mesuré le long de chaque rayon */
  const old = keep ? new Map(XR.probes.map(p => [p.z.toFixed(2), p])) : null;
  XR.probes.forEach(dropSrc); if (!keep) { dropSrc(XR.sun); XR.sun = null; }
  const [lo, hi] = zRange(), d = dayInfo(nowMs()), zs = [];
  let i = 0; for (let z = lo; z <= hi + 1e-9; z += 1.5, i++) zs.push({ z, sp: i % 2 === 0 });
  BOUNDS.forEach(dec => zs.push({ z: zOf(dec), sp: true })); zs.push({ z: d.z, sp: true, today: true });
  zs.sort((a, b) => a.z - b.z);
  for (let i = zs.length - 1; i > 0; i--) if (zs[i].z - zs[i - 1].z < .02) { zs[i - 1].sp = true; zs[i - 1].today = zs[i - 1].today || zs[i].today; zs.splice(i, 1); } /* deux sondes au même angle (jour d'un solstice) : une seule */
  XR.probes = zs.map(o => { const p = mkProbe(o.z, o.sp); p.today = !!o.today; const q = old && old.get(o.z.toFixed(2)); if (q) { p.tHT = q.tHT; p.nHT = q.nHT; p.hist = q.hist; p.free = q.free; } return p; });
  XR.probes.forEach(p => { if (p.special) xrSource(p); });
  XR.todayZ = d.z; XR.dirty = true;
}
function xrTodayProbe() { /* la date simulée a changé : on remplace seulement la sonde du jour */
  const d = dayInfo(nowMs()); if (XR.todayZ === d.z) return;
  const old = XR.probes.find(p => p.today); if (old) { old.today = false; if (!BOUNDS.some(dec => Math.abs(zOf(dec) - old.z) < .02)) { dropSrc(old); XR.probes.splice(XR.probes.indexOf(old), 1); } }
  const same = XR.probes.find(p => Math.abs(p.z - d.z) < .02); if (same) { same.today = true; XR.todayZ = d.z; XR.dirty = true; return; }
  const p = mkProbe(d.z, true); p.today = true; XR.probes.push(p); XR.probes.sort((a, b) => a.z - b.z); xrSource(p); XR.todayZ = d.z; XR.dirty = true;
}
/* Murs vus par le hit-test : plans verticaux bornés à ce qui a été observé (hauteur et largeur), avec une petite marge. */
function addPlane(pos, nrm) { /* le plan passe par le centre des points touchés : une erreur d'orientation ne le décale pas là où on l'a vu */
  const n = norm([nrm[0], 0, nrm[2]]);
  for (const pl of XR.planes) if (dot(pl.n, n) > .985 && Math.abs(dot(pl.n, pos) - pl.d) < .08) { pl.c++; const a = Math.max(.01, 1 / pl.c);
    pl.P = lerp3(pl.P, pos, a); pl.n = norm(lerp3(pl.n, n, a)); pl.tg = cross(UP, pl.n); pl.d = dot(pl.n, pl.P); const u = dot(pl.tg, pos);
    pl.y0 = Math.min(pl.y0, pos[1]); pl.y1 = Math.max(pl.y1, pos[1]); pl.u0 = Math.min(pl.u0, u); pl.u1 = Math.max(pl.u1, u); return; }
  const tg = cross(UP, n), u = dot(tg, pos); XR.planes.push({ n, P: pos, d: dot(n, pos), tg, u0: u, u1: u, y0: pos[1], y1: pos[1], c: 1 }); XR.dirty = true;
}
const median = (a, k) => { if (a.length < k) return null; const v = a.slice().sort((x, y) => x - y); return v[v.length >> 1]; };
const depthT = p => median(p.hist, 3), freeT = p => median(p.free, 3);
function probeT(p) { /* première surface rencontrée : sol, murs vus par le hit-test, carte de profondeur */
  let t = p.tF, nrm = UP; const free = freeT(p), td = depthT(p);
  for (const pl of XR.planes) { if (pl.c < 2) continue; const den = dot(pl.n, p.d); if (Math.abs(den) < 1e-6) continue; const tt = (pl.d - dot(pl.n, MF.O)) / den;
    if (!(tt > .1 && tt < t)) continue; const q = add(MF.O, mul(p.d, tt)), u = dot(pl.tg, q), up = Math.min(.15, Math.max(.05, (pl.y1 - pl.y0) / 2));
    if (q[1] < Math.max(MF.yF, pl.y0 - .25) || q[1] > pl.y1 + up || u < pl.u0 - .3 || u > pl.u1 + .3) continue;
    if ((free != null && free > tt + Math.max(.06, .04 * tt)) || (td != null && td > tt + Math.max(.08, .05 * tt))) continue; /* la profondeur voit au-delà : ce mur ne va pas jusque-là */
    t = tt; nrm = den < 0 ? pl.n : mul(pl.n, -1); }
  /* ARCore a touché une surface sur ce rayon même : s'il est d'accord avec le sol ou un mur déjà connu, on garde ce dernier
     (moyenné sur beaucoup de points, donc lisse) ; sinon sa mesure l'emporte */
  /* le sol, lui, reste le sol : ARCore découpe souvent le même sol en plans à quelques centimètres d'écart, ce qui ferait onduler la ligne */
  const htFloor = p.tHT != null && p.nHT && p.nHT[1] > .9 && Math.abs(MF.O[1] + p.d[1] * p.tHT - MF.yF) < .06;
  if (p.tHT != null && !htFloor && Math.abs(p.tHT - t) > Math.max(.03, .02 * p.tHT)) { t = p.tHT; nrm = p.nHT; }
  /* la carte de profondeur est floue près des coins et bruitée (quelques %) : elle ne l'emporte que si l'écart est net */
  if (td != null && td < t - Math.max(.05, .06 * t)) { t = td; nrm = null; }
  return { t, nrm };
}
function depthMarch(view, di, probes) {
  /* On avance le long de chaque rayon de la méridienne et on regarde, dans la carte de profondeur, quand il passe derrière une surface.
     Au bord d'un objet (pilier, table), la carte mélange le premier plan et le fond : ces pixels sont ignorés,
     sinon un objet posé à côté de la ligne la couperait à tort. */
  const V = m4mul(view.transform.inverse.matrix, XR.MA), PV = m4mul(view.projectionMatrix, V), T = di.normDepthBufferFromNormView.matrix, Wd = di.width, Hd = di.height, k = di.rawValueToMeters;
  let arr = null; try { arr = XR.fmt === 'float32' ? new Float32Array(di.data) : new Uint16Array(di.data); } catch (e) { arr = null; }
  const at = (x, y) => (x < 0 || y < 0 || x >= Wd || y >= Hd) ? 0 : arr[y * Wd + x] * k;
  const edge = (x, y, c) => { /* écart à un plan local : grand au bord d'un objet, petit sur une surface continue */
    const lim = Math.max(.08, .04 * c); for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 0], [0, 2]]) { const a = at(x - dx, y - dy), b = at(x + dx, y + dy); if (!a || !b || Math.abs(a + b - 2 * c) > lim) return true; } return false; };
  const read = (u, v) => { if (!arr) { try { return [di.getDepthInMeters(u, v), false]; } catch (e) { return [0, false]; } }
    const du = T[0] * u + T[4] * v + T[12], dv = T[1] * u + T[5] * v + T[13], x = Math.floor(du * Wd), y = Math.floor(dv * Hd), c = at(x, y); return [c, c > 0 && edge(x, y, c)]; };
  const O = MF.O;
  for (const p of probes) {
    const tMax = Math.min(p.tF, 12) + .2; let t = .2, prev = null, found = null, front = null;
    while (t < tMax) {
      const q = add(O, mul(p.d, t)), c = m4x(PV, q); let ok = false;
      if (c[3] > .05) { const nx = c[0] / c[3], ny = c[1] / c[3];
        if (nx > -1 && nx < 1 && ny > -1 && ny < 1) { const [dm, ed] = read((nx + 1) / 2, (1 - ny) / 2);
          if (dm > 0 && !ed) { ok = true; const vz = -(V[2] * q[0] + V[6] * q[1] + V[10] * q[2] + V[14]), diff = vz - dm; if (diff < -Math.max(.04, .04 * dm)) front = t;
            if (diff >= -.015) { if (diff < .25 && prev && Math.abs(dm - prev.dm) < Math.max(.12, .06 * dm)) { found = prev.t + (t - prev.t) * (-prev.diff) / (diff - prev.diff); break; } prev = null; }
            else prev = { t, diff, dm }; } } }
      if (!ok) prev = null;
      t += Math.max(.02, .012 * t);
    }
    if (found != null && O[1] + p.d[1] * found - MF.yF > .08) { p.hist.push(found); /* moins de 8 cm au-dessus du sol : c'est le sol, vu avec le bruit de la profondeur */ if (p.hist.length > 7) p.hist.shift(); if (p !== XR.sun) XR.dirty = true; }
    if (front != null) { p.free.push(found != null ? Math.min(front, found) : front); if (p.free.length > 7) p.free.shift(); }
  }
}
function xrUpdateProbes(frame, view) {
  const O = MF.O, all = XR.sun ? XR.probes.concat([XR.sun]) : XR.probes;
  for (const p of all) {
    if (!p.src) continue; const res = frame.getHitTestResults(p.src); if (!res.length) continue;
    const hp = res[0].getPose(XR.ref); if (!hp) continue; const m = quatM3(hp.transform.orientation);
    const pos = m4pt(XR.MAi, [hp.transform.position.x, hp.transform.position.y, hp.transform.position.z]), nrm = norm(m4dir(XR.MAi, [m[1], m[4], m[7]]));
    const t = dot(sub(pos, O), p.d);
    if (t > .1) { if (p !== XR.sun && (p.tHT == null || Math.abs(p.tHT - t) > .005)) XR.dirty = true; p.tHT = t; p.nHT = nrm; if (Math.abs(nrm[1]) < .35) addPlane(pos, nrm); }
  }
  if (XR.depth) { let di = null; try { di = frame.getDepthInformation(view); } catch (e) { XR.depth = false; } if (di) { depthTex(di); if (XR.frameNo % 3 === 0) depthMarch(view, di, all); } }
}
function xrProfile() {
  const O = MF.O; let out = [];
  for (const p of XR.probes) { const r = probeT(p); if (!isFinite(r.t) || r.t > 25) { if (out.length) out[out.length - 1].hard = true; continue; } out.push({ z: p.z, d: p.d, p: add(O, mul(p.d, r.t)), nrm: r.nrm, t: r.t, dep: !r.nrm, brk: false }); }
  const gap = (a, b) => { const L = len(sub(b.p, a.p)); if (L <= Math.max(.12, 2.5 * a.t * Math.abs(b.z - a.z) * D2R)) return false;
    /* surface presque horizontale vue en rasant : les points sont naturellement plus espacés */
    const h = (a.p[1] + b.p[1]) / 2; return !(Math.abs(a.p[1] - b.p[1]) < Math.max(.03, .02 * a.t) && h < O[1] - .05 && L <= 1.6 * (O[1] - h) * Math.abs(Math.tan(b.z * D2R) - Math.tan(a.z * D2R)) + .05); }, links = () => { for (let i = 0; i < out.length; i++) out[i].brk = !!out[i].hard || i === out.length - 1 || gap(out[i], out[i + 1]); };
  links();
  /* point isolé venu de la seule carte de profondeur : artefact au bord d'un objet (pixels « volants »), retiré */
  out = out.filter((q, i) => !(q.dep && q.brk && (i === 0 || out[i - 1].brk))); links();
  /* suites de points de profondeur : on les redresse sur un plan horizontal (plateau, marche) ou vertical (mur), moins bruité */
  const runs = []; let cur = [];
  for (const q of out) { if (q.dep) cur.push(q); if (!q.dep || q.brk) { if (cur.length) runs.push(cur); cur = []; } }
  const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  for (const r of runs) { if (r.length < 3) continue;
    const hs = r.map(q => q.p[1]), mh = med(hs), ss = r.map(q => dot(sub(q.p, O), MF.n)), ms = med(ss);
    if (r.every(q => Math.abs(q.p[1] - mh) < Math.max(.03, .015 * q.t)) && mh < O[1] - .05 && mh - MF.yF > .06) r.forEach(q => { q.t = (O[1] - mh) / -q.d[1]; q.p = add(O, mul(q.d, q.t)); q.nrm = UP; });
    else if (r.every((q, k) => Math.abs(ss[k] - ms) < .04) && Math.abs(dot(r[0].d, MF.n)) > .05) r.forEach(q => { q.t = ms / dot(q.d, MF.n); q.p = add(O, mul(q.d, q.t)); }); }
  links();
  for (let i = 0; i < out.length; i++) if (!out[i].nrm) { let ia = i - 1, ib = i + 1; while (ia > 0 && len(sub(out[ia].p, out[i].p)) < .005) ia--; while (ib < out.length - 1 && len(sub(out[ib].p, out[i].p)) < .005) ib++;
    const a = out[Math.max(0, ia)], b = out[Math.min(out.length - 1, ib)]; let tg = sub(b.p, a.p); if (len(tg) < 1e-6) tg = MF.n; let nn = norm(cross(norm(tg), MF.e)); if (dot(nn, sub(O, out[i].p)) < 0) nn = mul(nn, -1); out[i].nrm = nn; }
  straighten(out);
  const res = [], onF = q => q.p[1] - MF.yF < .02, zOf = q => Math.atan2(dot(sub(q, O), MF.n), -(q[1] - O[1])) * R2D;
  for (let i = 0; i < out.length; i++) { /* coin entre le sol et une paroi : on prolonge la paroi jusqu'au sol */
    res.push(out[i]); const a = out[i], b = out[i + 1]; if (!b || a.brk || onF(a) === onF(b)) continue;
    const w = onF(a) ? b : a, w2 = onF(a) ? out[i + 2] : out[i - 1]; if (!w2 || w2.brk || (onF(a) ? b.brk : false) || onF(w2)) continue;
    const dy = Math.abs(w2.p[1] - w.p[1]), dh = Math.hypot(w2.p[0] - w.p[0], w2.p[2] - w.p[2]); if (dy < .02 || dy < 2 * dh) continue;
    const q = lerp3(w.p, w2.p, (MF.yF - w.p[1]) / (w2.p[1] - w.p[1])), zq = zOf(q);
    if (zq > Math.min(a.z, b.z) && zq < Math.max(a.z, b.z)) res.push({ z: zq, p: [q[0], MF.yF, q[2]], nrm: w.nrm, t: len(sub(q, O)), brk: false });
  }
  return res;
}
/* La méridienne posée sur une surface plane est une droite. On découpe le profil en morceaux droits
   (Douglas–Peucker, tolérance de l'ordre du bruit de mesure), on ajuste une droite par morceau et on y ramène les points le long de leur rayon :
   plus de petits zigzags sur un mur droit, et des coins nets. */
function straighten(out) {
  const O = MF.O, P = q => [dot(sub(q.p, O), MF.n), q.p[1]], cr = (a, b) => a[0] * b[1] - a[1] * b[0];
  const fit = pts => { let cs = 0, cy = 0; for (const p of pts) { cs += p[0]; cy += p[1]; } cs /= pts.length; cy /= pts.length; let sxx = 0, syy = 0, sxy = 0;
    for (const p of pts) { sxx += (p[0] - cs) ** 2; syy += (p[1] - cy) ** 2; sxy += (p[0] - cs) * (p[1] - cy); } const th = .5 * Math.atan2(2 * sxy, sxx - syy); return { c: [cs, cy], u: [Math.cos(th), Math.sin(th)] }; };
  const onRay = (q, L) => { const r = [dot(q.d, MF.n), q.d[1]], den = cr(r, L.u); if (Math.abs(den) < 1e-4) return null; const t = cr([L.c[0], L.c[1] - O[1]], L.u) / den; return t > .05 ? t : null; };
  const meet = (A, B) => { const den = cr(A.u, B.u); if (Math.abs(den) < 1e-3) return null; const k = cr([B.c[0] - A.c[0], B.c[1] - A.c[1]], B.u) / den; return [A.c[0] + A.u[0] * k, A.c[1] + A.u[1] * k]; };
  let i0 = 0;
  for (let i = 0; i < out.length; i++) { if (!out[i].brk && i < out.length - 1) continue;
    const run = out.slice(i0, i + 1); i0 = i + 1; if (run.length < 3) continue;
    const pts = run.map(P), cuts = [0, run.length - 1];
    const dp = (a, b) => { if (b - a < 2) return; const ab = [pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]], L = Math.hypot(ab[0], ab[1]) || 1e-9; let k = -1, m = 0;
      for (let j = a + 1; j < b; j++) { const dd = Math.abs(cr(ab, [pts[j][0] - pts[a][0], pts[j][1] - pts[a][1]])) / L; if (dd > m) { m = dd; k = j; } }
      if (k > 0 && m > Math.max(.012, .006 * run[k].t)) { cuts.push(k); dp(a, k); dp(k, b); } };
    dp(0, run.length - 1); cuts.sort((a, b) => a - b);
    /* fusion des morceaux voisins qui tiennent sur une seule droite, à un ou deux points bruités près (pointe isolée, crochet au bord
       d'une table ou d'une marche, petit décalage de profondeur) : ces points seront ensuite ramenés sur la droite */
    const tol = j => Math.max(.012, .006 * run[j].t), gap = j => Math.max(.05, .03 * run[j].t);
    const fitR = (a, b) => { const idx = []; for (let j = a; j <= b; j++) idx.push(j); let L = fit(idx.map(j => pts[j])), out = [];
      for (let it = 0; it < 3; it++) { const res = j => Math.abs(cr(L.u, [pts[j][0] - L.c[0], pts[j][1] - L.c[1]]));
        const inl = idx.filter(j => res(j) <= tol(j)); out = idx.filter(j => res(j) > tol(j)); if (inl.length < 3 || !out.length) break; L = fit(inl.map(j => pts[j])); }
      const res = j => Math.abs(cr(L.u, [pts[j][0] - L.c[0], pts[j][1] - L.c[1]])); out = idx.filter(j => res(j) > tol(j));
      const ok = idx.length - out.length >= 3 && out.length <= Math.max(1, Math.floor(idx.length / 5)) && out.every(j => { const t = onRay(run[j], L); return t != null && Math.abs(t - run[j].t) < gap(j); });
      let sc = 0; for (const j of idx) if (!out.includes(j)) sc = Math.max(sc, res(j)); return { L, ok, sc }; };
    for (;;) { let best = null;
      for (let c = 1; c < cuts.length - 1; c++) { const r = fitR(cuts[c - 1], cuts[c + 1]); if (r.ok && (!best || r.sc < best.sc)) best = { c, sc: r.sc }; }
      if (!best) break; cuts.splice(best.c, 1); }
    const segs = []; for (let k = 0; k < cuts.length - 1; k++) { const a = cuts[k], b = cuts[k + 1]; segs.push({ a, b, L: b - a >= 3 ? fitR(a, b).L : fit(pts.slice(a, b + 1)) }); }
    segs.forEach(g => { /* morceau presque horizontal tout près du sol : c'est le sol */
      if (Math.abs(g.L.u[1]) < .12 && Math.abs(g.L.c[1] - MF.yF) < .06) g.L = { c: [g.L.c[0], MF.yF], u: [1, 0] }; });
    segs.forEach((g, k) => {
      let nn = [0, 0, 0]; for (let j = g.a; j <= g.b; j++) if (run[j].nrm) nn = add(nn, run[j].nrm); nn = len(nn) > 1e-6 ? norm(nn) : null;
      for (let j = g.a; j <= g.b; j++) { const q = run[j];
        if ((j === g.a && k > 0) || (j === g.b && k < segs.length - 1)) continue; /* coin : traité plus bas */
        const fl = g.L.u[1] === 0 && g.L.c[1] === MF.yF, t = g.b - g.a >= 2 || fl ? onRay(q, g.L) : null;
        if (t != null && (fl || Math.abs(t - q.t) < Math.max(.05, .03 * q.t))) { q.t = t; q.p = add(O, mul(q.d, t)); }
        if (fl) q.nrm = UP; else if (nn && g.b - g.a >= 2) q.nrm = nn; }
    });
    for (let k = 0; k < segs.length - 1; k++) { const q = run[segs[k].b], m = meet(segs[k].L, segs[k + 1].L); /* coin : intersection des deux droites */
      if (m && Math.hypot(m[0] - pts[segs[k].b][0], m[1] - pts[segs[k].b][1]) < .06) { q.p = add(add(O, mul(MF.n, m[0])), [0, m[1] - O[1], 0]); q.t = len(sub(q.p, O)); } }
  }
  /* dernier passage : un point à moins de 2,5 cm du sol et tourné vers le haut est sur le sol, exactement */
  for (const q of out) { const dy = q.p[1] - MF.yF; if (Math.abs(dy) < 1e-5 || Math.abs(dy) > .025 || q.d[1] > -1e-3) continue;
    const t = (O[1] - MF.yF) / -q.d[1]; if ((q.nrm && q.nrm[1] > .9) || (!q.nrm && Math.abs(t - q.t) < .04)) { q.t = t; q.p = add(O, mul(q.d, t)); q.nrm = UP; } }
}
function xrSpot(sun, t) {
  if (sun.alt <= .3) return null;
  const v = norm(mul(sun.w, -1));
  if (!XR.sun || dot(XR.sun.d, v) < Math.cos(.5 * D2R)) { if (!XR.sun) XR.sun = mkProbe(null, true, v); else { const s = XR.sun, big = dot(s.d, v) < Math.cos(3 * D2R); s.d = v; s.tF = v[1] < -1e-6 ? (MF.O[1] - MF.yF) / -v[1] : Infinity; if (big) { dropSrc(s); s.tHT = null; s.hist = []; s.free = []; } s.needSrc = true; } if (!XR.sun.src) XR.sun.needSrc = true; }
  if (XR.sun.needSrc && t - XR.sunSrcT > 800) { XR.sun.needSrc = false; XR.sunSrcT = t; xrSource(XR.sun); }
  const r = probeT(XR.sun); if (!isFinite(r.t) || r.t > 30) return null;
  const p = add(MF.O, mul(XR.sun.d, r.t)), nrm = r.nrm || (p[1] - MF.yF < .03 ? UP : norm([-XR.sun.d[0], 0, -XR.sun.d[2]]));
  return { p, nrm, t: r.t };
}
async function startXR() {
  try { if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') DeviceOrientationEvent.requestPermission().catch(() => {}); } catch (e) {} /* Chrome 151+ : sans effet aujourd'hui, utile si l'autorisation devient obligatoire */
  const m0 = compassStill(1000); COMP.pre = (COMP.R && performance.now() - COMP.t < 600) ? { R: stillR(COMP.R, m0), t: COMP.t, stable: m0 != null } : null; COMP.bridged = false;
  const ui = $('ui');
  /* formats de la carte de profondeur : la liste a changé selon les versions de Chrome ; un format inconnu fait échouer la demande, on essaie donc plusieurs listes */
  const base = { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'anchors'], domOverlay: { root: ui } }, tries = [['luminance-alpha', 'unsigned-short', 'float32'], ['luminance-alpha', 'float32'], ['unsigned-short', 'float32'], null];
  let session = null, err = null;
  for (const fmts of tries) {
    const init = fmts ? Object.assign({}, base, { optionalFeatures: base.optionalFeatures.concat(['depth-sensing']), depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: fmts } }) : base;
    try { session = await navigator.xr.requestSession('immersive-ar', init); break; } catch (e) { err = e; }
  }
  if (!session) { landingNote('La réalité augmentée n’a pas démarré (' + (err && (err.message || err.name)) + '). Essaie le mode boussole.', true); return; }
  XR.session = session; XR.startT = performance.now(); XR.frameNo = 0; XR.qHist = []; XR.trackT = 0; XR.noCompShown = false; COMP.n = 0; COMP.c = COMP.s = 0; COMP.src = ''; COMP.evXR = 0; COMP.diag = null; COMP.cells.clear(); COMP.hb = []; S.mode = 'xr'; enterUI('xr');
  session.addEventListener('end', onXREnd);
  session.addEventListener('select', () => { if (S.phase === 'xr-ready') xrPose(); }); /* sans interface superposée, toucher l'écran pose la méridienne */
  window.addEventListener('deviceorientationabsolute', onAbs); startAbsSensor();
  if (!S.geo) getGeo();
  const gl = GLR.gl;
  try { if (gl.makeXRCompatible) await gl.makeXRCompatible(); } catch (e) { console.warn(e); /* contexte déjà créé avec xrCompatible */ }
  try {
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
    XR.ref = await session.requestReferenceSpace('local');
    XR.viewer = await session.requestReferenceSpace('viewer');
    XR.vHT = await session.requestHitTestSource({ space: XR.viewer });
    XR.ref.addEventListener('reset', onRefReset);
  } catch (e) { reportError(e); }
  const feats = session.enabledFeatures;
  XR.depth = feats ? (feats.includes('depth-sensing') && (session.depthUsage || 'cpu-optimized') === 'cpu-optimized') : true;
  XR.anchors = feats ? feats.includes('anchors') : true;
  XR.fmt = session.depthDataFormat || 'luminance-alpha';
  setPhase('xr-start');
  session.requestAnimationFrame(xrFrame);
}
function onRefReset(ev) { /* ARCore a déplacé l'origine du repère local */
  const T = ev && ev.transform;
  if (!MF) { /* pas encore posée : le sol, la pose en attente et le nord mesuré passent dans le nouveau repère */
    XR.fbins = null; COMP.cells.clear(); COMP.hb = [];
    if (T) { const Ti = T.inverse.matrix; if (XR.floorY != null) XR.floorY -= T.matrix[13];
      if (XR.pending) XR.pending = { O: m4pt(Ti, XR.pending.O), yF: XR.pending.yF - T.matrix[13] };
      if (COMP.n) { const e = Math.atan2(COMP.s, COMP.c), r = Math.hypot(COMP.c, COMP.s), v = m4dir(Ti, [Math.sin(e), 0, -Math.cos(e)]), e2 = Math.atan2(v[0], -v[2]); COMP.c = r * Math.cos(e2); COMP.s = r * Math.sin(e2); } }
    else { XR.floorY = null; XR.pending = null; COMP.n = 0; COMP.c = COMP.s = 0; COMP.src = ''; setPhase('xr-scan'); }
    return;
  }
  if (XR.anchor) return; /* l'ancre suit la pièce d'elle-même */
  if (ev && ev.transform) { XR.MA = m4mul(ev.transform.inverse.matrix, XR.MA); XR.MAi = m4rinv(XR.MA); if (XR.floorY != null) XR.floorY = MF.yF + XR.MA[13]; xrMakeProbes(); }
  else { XR.lost = true; toast('Repère perdu : repose la méridienne (Réglages).'); }
}
function floorAdd(y) { /* le sol est la surface horizontale la plus basse vue souvent, pas la dernière visée (table, estrade) */
  const B = XR.fbins || (XR.fbins = new Map()), k = Math.round(y / .03), b = B.get(k) || { n: 0, s: 0 }; b.n++; b.s += y; B.set(k, b);
  let best = null; for (const [kk, v] of B) if (v.n >= 6 && (best == null || kk < best)) best = kk; if (best == null) return;
  let n = 0, sum = 0; for (const kk of [best - 1, best, best + 1]) { const v = B.get(kk); if (v) { n += v.n; sum += v.s; } } XR.floorY = sum / n;
}
function xrFrame(t, frame) { frame.session.requestAnimationFrame(xrFrame); try { xrStep(t, frame); } catch (e) { reportError(e); } }
function xrStep(t, frame) {
  const layer = XR.session.renderState.baseLayer, gl = GLR.gl; if (!layer) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  const pose = XR.ref && frame.getViewerPose(XR.ref); if (!pose) { xrLost(!!MF, t); return; }
  XR.frameNo++; XR.lastPose = pose;
  const view = pose.views[0], tp = pose.transform.position, camR = [tp.x, tp.y, tp.z];
  let extra = null, lost = !!pose.emulatedPosition;
  if (!lost && !XR.lostShown) compassSample(pose);
  if (!lost && !XR.trackT) { XR.trackT = t; if (S.phase === 'xr-start') setPhase('xr-scan'); }
  /* pas de boussole pendant la réalité augmentée et pas de pont possible : on le dit tout de suite, avec un bouton pour relancer */
  if (XR.trackT && !MF && !XR.noCompShown && !compassReady() && t - XR.trackT > 2500) { XR.noCompShown = true; XR.pending = null; setPhase('xr-nocomp'); }
  if (!MF) {
    XR.MA = I4(); XR.MAi = I4(); XR.reticle = null;
    const res = XR.vHT && !lost ? frame.getHitTestResults(XR.vHT) : [];
    if (res.length) { const hp = res[0].getPose(XR.ref); if (hp) { const m = quatM3(hp.transform.orientation), p = [hp.transform.position.x, hp.transform.position.y, hp.transform.position.z];
      if (m[4] > .85 && p[1] < camR[1] - .25) { XR.reticle = p; floorAdd(p[1]); } } }
    if (XR.floorY != null && S.phase === 'xr-scan') setPhase('xr-ready');
    if (S.phase === 'xr-nocomp' && compassReady()) setPhase(XR.floorY != null ? 'xr-ready' : 'xr-scan'); /* la boussole est revenue */
    if (XR.pending && compassReady()) xrDoPose(XR.pending.O, XR.pending.yF);
    if (!MF) extra = N => { if (!XR.reticle || XR.pending) return; const P = add(XR.reticle, [0, .003, 0]); ring(N, P, UP, .07, .085, C.white); disc(N, P, UP, .012, C.white, C.white, 12); };
  }
  if (MF) {
    if (XR.wantAnchor && frame.createAnchor) { const w = XR.wantAnchor; XR.wantAnchor = null;
      try { frame.createAnchor(new XRRigidTransform({ x: w[0], y: w[1], z: w[2] }, { x: 0, y: 0, z: 0, w: 1 }), XR.ref).then(a => { if (!MF) { try { a.delete(); } catch (e) {} return; } XR.anchor = a; xrMakeProbes(true); }).catch(() => {}); } catch (e) { /* ancres indisponibles */ } }
    if (XR.anchor) { const ap = frame.getPose(XR.anchor.anchorSpace, XR.ref), tracked = !frame.trackedAnchors || frame.trackedAnchors.has(XR.anchor);
      if (ap && tracked) { XR.MA = new Float32Array(ap.transform.matrix); XR.MAi = new Float32Array(ap.transform.inverse.matrix); } else lost = true; }
    if (XR.lost) lost = true;
    if (!lost) { xrRefineNorth(t); xrRefreshSources(t); xrTodayProbe(); xrUpdateProbes(frame, view);
      if (XR.dirty && t - XR.lastBuild > 200) { XR.prof = xrProfile(); XR.mesh = buildStatic(XR.prof); XR.dirty = false; XR.lastBuild = t; } }
  }
  xrLost(lost && !!MF, t);
  const cam = m4pt(XR.MAi, camR), sun = sunNow(), spot = XR.lastSpot = MF && !lost ? xrSpot(sun, t) : null, dyn = lost && MF ? null : buildDynamic(cam, spot, sun.w, extra);
  XR.dynInfo = dyn ? { soleil: dyn.SN.length > 0, axe: dyn.SA.length > 0, tache: !!spot, haut: +sun.alt.toFixed(2) } : null; /* pour les vérifications */
  for (const v of pose.views) { const vp = layer.getViewport(v); gl.viewport(vp.x, vp.y, vp.width, vp.height);
    if (!(lost && MF)) glDraw(v.projectionMatrix, m4mul(v.transform.inverse.matrix, XR.MA), [{ arr: dyn && dyn.SA, add: true, noOcc: true }, { arr: dyn && dyn.SN, noOcc: true }, { arr: XR.mesh && XR.mesh.N }, { arr: XR.mesh && XR.mesh.A, add: true }, { arr: dyn && dyn.A, add: true }, { arr: dyn && dyn.N }], MF ? vp : null); }
  if (t - XR.lastHud > 100) { XR.lastHud = t; hud(view.projectionMatrix, m4mul(view.transform.inverse.matrix, XR.MA), window.innerWidth, window.innerHeight, sun, cam, lost ? [] : XR.prof); }
}
function xrLost(lost, t) { /* suivi perdu : on cache la méridienne plutôt que de l'afficher au mauvais endroit */
  if (lost && XR.lostShown && !XR.lostLong && t - XR.lostT > 8000) { XR.lostLong = true; XR.lostMsg = 'La méridienne ne retrouve pas sa place. Reviens près de l’endroit où tu l’as posée et filme la pièce. Sinon\u00a0: Réglages, puis Reposer.'; msg(XR.lostMsg); }
  if (lost === XR.lostShown) return; XR.lostShown = lost; XR.lostT = t; XR.lostLong = false;
  XR.lostMsg = 'Repère perdu. Montre à nouveau la pièce au téléphone, sans masquer l’objectif\u00a0: la méridienne va revenir à sa place.';
  if (lost) msg(XR.lostMsg); else setPhase(S.phase);
}
function xrPose() {
  /* La méridienne est toujours la ligne nord–sud géographique, quelle que soit la direction du téléphone :
     le téléphone ne donne que la position de l'œilleton, le nord vient de la boussole. */
  if (!XR.lastPose || XR.floorY == null) return;
  const tp = XR.lastPose.transform.position, O = [tp.x, tp.y, tp.z];
  if (O[1] - XR.floorY < .2) { toast('Tiens le téléphone plus haut au-dessus du sol.'); return; }
  if (!compassReady()) { XR.pending = { O, yF: XR.floorY }; XR.pendT = performance.now(); XR.pendWarn = false; setPhase('xr-wait'); return; }
  xrDoPose(O, XR.floorY);
}
function xrDoPose(O, yF) {
  XR.pending = null; S.aimed = false;
  if (XR.anchor) { try { XR.anchor.delete(); } catch (e) {} } XR.MA = m4tr(O); XR.MAi = m4rinv(XR.MA); XR.anchor = null; XR.lost = false; XR.wantAnchor = XR.anchors ? O : null;
  XR.planes = []; S.adj = 0; shiftCells(O); setFrame([0, 0, 0], yF - O[1], northA()); XR.northT = performance.now(); XR.northN = COMP.n; XR.estH = []; XR.recal = null; XR.refined = false;
  xrMakeProbes(); XR.mesh = null; setPhase('xr-posed');
  toast(COMP.src === 'boussole' ? 'Regarde le long de la ligne\u00a0: les murs et les reliefs sont détectés au fur et à mesure.' : 'La boussole ne répond pas pendant la réalité augmentée\u00a0: le nord vient de la mesure faite au lancement (quelques degrés près).');
}
function compassSpread() { /* écart entre les directions visées : grand si la boussole est mal calibrée */
  const a = COMP.hb.filter(h => h && h.n >= 40).map(h => Math.atan2(h.s, h.c)); let m = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) m = Math.max(m, Math.abs(w180((a[i] - a[j]) * R2D))); return m;
}
/* Une fois posée, la méridienne ne pivote plus au gré de la boussole (elle bougeait par petits pas de 0,7°).
   Elle n'est recalée qu'en trois cas, toujours en une fois et annoncés : après un « 8 » de calibration, quand la boussole
   revient en direct après le pont du lancement, ou une seule fois si les mesures prises à plusieurs endroits de la pièce s'accordent
   sur un nord nettement différent (4° ou plus, métal près de l'endroit de la pose). */
function xrRefineNorth(t) {
  if (!compassReady() || t - (XR.northChk || 0) < 400) return; XR.northChk = t;
  if (!XR.calWarn && compassSpread() > 6) { XR.calWarn = true; toast('La boussole semble mal calibrée\u00a0: fais deux ou trois « 8 » avec le téléphone, la ligne se recalera une fois.'); }
  const nA = northA(), a = Math.atan2(nA[0], -nA[2]), H = XR.estH || (XR.estH = []); H.push({ t, a }); while (H.length && t - H[0].t > 3000) H.shift();
  if (H.length < 6 || t - H[0].t < 2500) return; let mv = 0; for (const h of H) mv = Math.max(mv, Math.abs(w180((h.a - a) * R2D)));
  if (mv > .6) return; /* l'estimation bouge encore : on attend qu'elle se pose */
  const diff = Math.abs(w180((a - Math.atan2(MF.n0[0], -MF.n0[2])) * R2D)), fresh = COMP.src === 'boussole' ? COMP.n - (XR.northN || 0) : 0;
  let why = null;
  if (XR.recal && COMP.src === 'boussole' && COMP.n >= 60) { if (diff >= 1) why = XR.recal; else XR.recal = null; }
  else if (!XR.recal && !XR.refined && diff >= 4 && fresh >= 150 && t - XR.northT > 8000 && [...COMP.cells.values()].filter(c => c.n >= 30).length >= 3) { why = 'affiné'; XR.refined = true; } /* une seule fois, et seulement si plusieurs endroits de la pièce s'accordent */
  if (!why) return;
  XR.recal = null; MF.n0 = nA; applyAdj(); xrMakeProbes(true); XR.northT = t; XR.northN = COMP.n; XR.estH = [];
  toast(`Nord ${why}\u00a0: la ligne a pivoté de ${String(diff.toFixed(1)).replace('.', ',')}°.`);
}
function xrUnpose() { XR.probes.forEach(dropSrc); dropSrc(XR.sun); XR.probes = []; XR.sun = null; XR.planes = []; XR.prof = []; XR.mesh = null; if (XR.anchor) { try { XR.anchor.delete(); } catch (e) {} } XR.anchor = null; XR.wantAnchor = null; XR.pending = null; XR.lost = false; XR.MA = I4(); XR.MAi = I4(); XR.MAsrc = null; MF = null; }
function onXREnd() {
  xrUnpose();
  Object.assign(XR, { session: null, ref: null, viewer: null, vHT: null, floorY: null, fbins: null, reticle: null, lastPose: null, dirty: true, todayZ: null, lostShown: false });
  MF = null; leaveUI();
}

/* ---------- Mode boussole (iPhone et navigateurs sans WebXR) ---------- */
const FB = { stream: null, R: null, pc: 0, ps: 0, raf: 0, mesh: null, dirty: true, prof: [], reticle: null, lastHud: 0, dayKey: '' };
function fbOri(ev) {
  if (ev.alpha == null) return; const R = devM3(ev.alpha, ev.beta || 0, ev.gamma || 0), now = performance.now();
  if (ev.type === 'deviceorientationabsolute') { FB.R = R; FB.absT = now; FB.hasNorth = true; return; }
  if (now - (FB.absT || -1e9) < 600) return; /* l'orientation absolue suffit quand elle existe */
  if (ev.absolute === true && typeof ev.webkitCompassHeading !== 'number') { FB.R = R; FB.hasNorth = true; return; }
  const hc = ev.webkitCompassHeading; /* iPhone : cap magnétique fourni à part, l'orientation est relative */
  if (typeof hc === 'number' && hc >= 0) { FB.hasNorth = true; const top = [R[1], R[4]], camd = [-R[2], -R[5]], ref = Math.hypot(camd[0], camd[1]) > Math.hypot(top[0], top[1]) ? camd : top, psi = w180(hc - Math.atan2(ref[0], ref[1]) * R2D) * D2R; FB.pc = FB.pc * .9 + Math.cos(psi) * .1; FB.ps = FB.ps * .9 + Math.sin(psi) * .1; }
  FB.R = (FB.pc || FB.ps) ? m3mul(m3rz(-Math.atan2(FB.ps, FB.pc)), R) : R;
}
function fbCast(o, d) {
  let b = null;
  if (d[1] < -1e-9) b = { t: (MF.yF - o[1]) / d[1], nrm: UP, id: 0 };
  S.walls.forEach((w, i) => { const den = dot(w.n, d); if (den >= -1e-9) return; const t = (w.d - dot(w.n, o)) / den; if (t <= 1e-4 || (b && t >= b.t)) return; const y = o[1] + d[1] * t; if (y < MF.yF - 1e-4 || y > MF.yF + 3.5) return; b = { t, nrm: w.n, id: i + 1 }; });
  if (b) b.p = add(o, mul(d, b.t)); return b;
}
function fbProfile() {
  const O = MF.O, [lo, hi] = zRange(), out = [];
  const edge = (z0, z1, id) => { let l = z0, u = z1; for (let i = 0; i < 20; i++) { const m = (l + u) / 2, r = fbCast(O, dirZ(m)); if (r && r.id === id) l = m; else u = m; } return [l, u]; };
  let prev = null;
  for (let z = lo; z <= hi + 1e-9; z += .25) {
    const h = fbCast(O, dirZ(z)); if (!h || h.t > 25) { if (out.length) out[out.length - 1].brk = true; prev = null; continue; }
    if (prev && prev.id !== h.id) { for (const zz of edge(prev.z, z, prev.id)) { const e = fbCast(O, dirZ(zz)); if (e) out.push({ z: zz, p: e.p, nrm: e.nrm, t: e.t, brk: false }); } }
    out.push({ z, p: h.p, nrm: h.nrm, t: h.t, brk: false }); prev = { z, id: h.id };
  }
  for (let i = 0; i < out.length - 1; i++) if (len(sub(out[i + 1].p, out[i].p)) > .3) out[i].brk = true;
  return out;
}
function fbExtra(N) {
  for (const w of S.walls) { const al = norm(sub(w.B, w.A)), a = add(w.A, mul(al, -4)), b = add(w.B, mul(al, 4)); quad(N, a, b, add(b, [0, 2.6, 0]), add(a, [0, 2.6, 0]), C.wall); ribbon(N, add(a, [0, .004, 0]), add(b, [0, .004, 0]), cross(UP, al), .006, C.whiteA); }
  if ((S.phase === 'fb-wallA' || S.phase === 'fb-wallB') && FB.reticle) { const P = add(FB.reticle, [0, .003, 0]); ring(N, P, UP, .07, .085, C.white); if (S.phase === 'fb-wallB' && S.wallA) { const al = sub(P, S.wallA); if (len(al) > .01) ribbon(N, add(S.wallA, [0, .004, 0]), P, cross(UP, norm(al)), .008, C.white); } }
}
async function startFB() {
  try { if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') await DeviceOrientationEvent.requestPermission(); } catch (e) { /* refus : on continuera sans capteurs */ }
  S.mode = 'fb'; enterUI('fb'); $('stage').hidden = false;
  const vid = $('cam');
  try { FB.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }); vid.srcObject = FB.stream; await vid.play().catch(() => {}); }
  catch (e) { toast('Caméra indisponible (' + (e.name || e.message) + ').'); }
  if (!S.geo) getGeo();
  window.addEventListener('deviceorientationabsolute', fbOri); window.addEventListener('deviceorientation', fbOri);
  S.adj = 0; S.aimed = false; FB.hasNorth = false; setFrame([0, S.H, 0], 0, [0, 0, -1]); FB.dirty = true; setPhase('fb-run');
  toast(`Sol supposé ${String(S.H).replace('.', ',')} m sous le téléphone. Ajoute un mur dans Réglages.`);
  FB.t0 = performance.now(); FB.warned = false; FB.noNorth = false; FB.raf = requestAnimationFrame(fbLoop);
}
function fbLoop(t) { FB.raf = requestAnimationFrame(fbLoop); try { fbStep(t); } catch (e) { reportError(e); } }
function fbStep(t) {
  const cv = $('gl'), dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight, gl = GLR.gl;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  if (!FB.R) { if (t - FB.t0 > 4000 && !FB.warned) { FB.warned = true; toast('Capteurs d’orientation indisponibles sur ce navigateur.'); } return; }
  if (!FB.hasNorth) { if (!FB.noNorth && t - FB.t0 > 2500) { FB.noNorth = true; msg('Ce navigateur ne donne pas le nord\u00a0: la méridienne ne peut pas être orientée. Sur iPhone, autorise « Mouvement et orientation » quand Safari le demande, puis relance.'); } return; }
  if (FB.noNorth) { FB.noNorth = false; setPhase(S.phase); }
  const Res = m3mul(m3mul(m3rz(-decl() * D2R), FB.R), m3rz(-screenAngle())), Wv = v => [v[0], v[2], -v[1]];
  const right = Wv([Res[0], Res[3], Res[6]]), up = Wv([Res[1], Res[4], Res[7]]), back = Wv([Res[2], Res[5], Res[8]]), cam = MF.O;
  const V = m4view(right, up, back, cam), aspect = W / H, L = S.fovL * D2R, P = m4persp(aspect < 1 ? L : 2 * Math.atan(Math.tan(L / 2) / aspect), aspect, .03, 100);
  const dk = dayInfo(nowMs()).key; if (dk !== FB.dayKey) { FB.dayKey = dk; FB.dirty = true; }
  if (FB.dirty) { FB.prof = fbProfile(); FB.mesh = buildStatic(FB.prof); FB.dirty = false; }
  const fwd = mul(back, -1); FB.fwd = fwd; FB.reticle = null; if (fwd[1] < -.05) { const tt = (cam[1] - MF.yF) / -fwd[1]; if (tt < 15) FB.reticle = add(cam, mul(fwd, tt)); }
  const sun = sunNow(); let spot = null;
  if (sun.alt > .3) { const h = fbCast(cam, norm(mul(sun.w, -1))); if (h && h.t < 30) spot = { p: h.p, nrm: h.nrm, t: h.t }; }
  const dyn = buildDynamic(cam, spot, sun.w, fbExtra);
  glDraw(P, V, [{ arr: dyn.SA, add: true }, { arr: dyn.SN }, { arr: FB.mesh.N }, { arr: FB.mesh.A, add: true }, { arr: dyn.A, add: true }, { arr: dyn.N }]);
  if (t - FB.lastHud > 100) { FB.lastHud = t; hud(P, V, W, H, sun, cam, FB.prof); }
}
function stopFB() { cancelAnimationFrame(FB.raf); if (FB.stream) FB.stream.getTracks().forEach(k => k.stop()); FB.stream = null; window.removeEventListener('deviceorientationabsolute', fbOri); window.removeEventListener('deviceorientation', fbOri); FB.R = null; FB.pc = FB.ps = 0; $('stage').hidden = true; MF = null; leaveUI(); }

/* ---------- Interface ---------- */
function hud(P, V, W, H, sun, cam, prof) {
  const t = sun.t, d = dayInfo(t);
  $('tTime').textContent = fTime(t);
  const nb = $('tNoon'), night = sun.alt < -.27; /* la nuit, le badge le dit : pas de tache de lumière possible */
  nb.classList.toggle('night', night); nb.textContent = night ? 'Soleil couché' : 'midi solaire'; nb.hidden = !night && Math.abs(t - d.tn) > 120000;
  if (night && MF && !S.sim && !S.nightShown) { S.nightT = S.nightT || performance.now(); if (performance.now() - S.nightT > 5500) { S.nightShown = true; const r = sunriseAfter(t);
    toast(`Le Soleil est couché${r ? ` (lever à ${fHM(r)})` : ''}\u00a0: pas de tache de lumière d’ici là. Pour la voir tout de suite\u00a0: horloge, puis « Midi solaire ».`); } }
  sunIndicator(P, V, W, H, sun);
  if (hudK !== d.k) { $('sG').innerHTML = glyphSVG(d.k, 40); hudK = d.k; }
  $('sN').textContent = SIGNS[d.k]; $('sD').textContent = fDM(d.k0 + 432e5) + ' – ' + fDM(d.k1 - 432e5);
  const g = $('guide');
  if (!MF || !prof || prof.length < 2) { g.hidden = true; } else {
    const PV = m4mul(P, V), pts = prof.filter((_, i) => i % 3 === 0).map(q => q.p), ht = hitAt(prof, d.z), T = ht ? ht.p : prof[prof.length >> 1].p;
    const vis = pts.concat([T]).some(p => { const c = m4x(PV, p); if (c[3] < .05) return false; const x = c[0] / c[3], y = c[1] / c[3]; return Math.abs(x) < .9 && Math.abs(y) < .9; });
    if (vis) g.hidden = true; else {
      const c = m4x(PV, T), vs = m4x(V, T); let dx, dy;
      if (vs[2] < 0 && c[3] > .05) { dx = c[0] / c[3]; dy = -c[1] / c[3]; } else { dx = Math.sign(vs[0]) || 1; dy = 0; }
      const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      const right = [V[0], V[4], V[8]], fwd = [-V[2], -V[6], -V[10]], to = sub(T, cam), dif = Math.atan2(to[0] * right[0] + to[2] * right[2], to[0] * fwd[0] + to[2] * fwd[2]) * R2D;
      $('gtx').textContent = Math.abs(dif) > 25 ? `${Math.round(Math.abs(dif))}° à ${dif > 0 ? 'droite' : 'gauche'}` : (dy > 0 ? 'plus bas' : 'plus haut');
      g.hidden = false; /* la pastille reste entière à l'écran, collée au bord du côté de la ligne */
      const gw = g.offsetWidth || 200, gh = g.offsetHeight || 40, bx = Math.max(10, W / 2 - gw / 2 - 14), by = Math.max(10, H / 2 - gh / 2 - 90),
        k = Math.min(Math.abs(dx) > 1e-6 ? bx / Math.abs(dx) : 1e9, Math.abs(dy) > 1e-6 ? by / Math.abs(dy) : 1e9);
      g.style.left = (W / 2 + dx * k) + 'px'; g.style.top = (H / 2 + dy * k) + 'px'; $('garr').style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    }
  }
  if (S.debug) { const m = $('msg'); m.hidden = false; m.textContent = `mode ${S.mode} · nord : ${S.mode === 'fb' ? (FB.hasNorth ? 'boussole' : 'aucun') : (COMP.src || 'aucun')} (${COMP.n}) · mesures accueil ${COMP.ev - COMP.evXR}, en RA ${COMP.evXR}${COMP.diag ? ` · pont ${COMP.diag.ok ? 'oui' : 'non'} (${COMP.diag.gap == null ? '-' : COMP.diag.gap.toFixed(1) + ' s'}, ${COMP.diag.tilt == null ? '-' : COMP.diag.tilt.toFixed(1) + '°'}, ${COMP.diag.still ? 'immobile' : 'bouge'})` : ''} · déclinaison ${decl().toFixed(1)}° · ancre ${XR.anchor ? 'oui' : 'non'} · suivi ${XR.lostShown ? 'perdu' : 'ok'} · profondeur ${XR.depth ? 'oui' : 'non'} · murs ${XR.planes.length} · lat ${S.lat.toFixed(2)}${S.geo ? '' : ' (défaut)'}`; }
  if (!$('pSet').hidden) $('northO').textContent = S.adj ? `${S.adj > 0 ? '+' : ''}${S.adj}°` : 'aucun';
}
function sunriseAfter(t) { /* prochain lever du Soleil (bord supérieur), à la minute près ; null s'il ne se lève pas dans les 26 h (nuit polaire) */
  const up = x => sunAt(x, S.lat, S.lon).altG > -.833; if (up(t)) return t; let a = t; /* convention des éphémérides : centre à 0,833° sous l'horizon */
  for (let b = t + 3e5; b < t + 26 * 36e5; b += 3e5) { if (up(b)) { while (b - a > 3e4) { const m = (a + b) / 2; if (up(m)) b = m; else a = m; } return b; } a = b; } return null;
}
function sunIndicator(P, V, W, H, sun) { /* le Soleil hors de l'écran : une pastille au bord indique où se tourner */
  const si = $('sunInd'); if (!MF || !sun.w || (S.mode === 'xr' && XR.lostShown)) { si.hidden = true; return; } /* repère perdu : rien n'est affiché */
  const Sp = add(MF.O, mul(sun.w, SUN_D)), c = m4x(m4mul(P, V), Sp), vs = m4x(V, Sp);
  if (c[3] > .05 && Math.abs(c[0] / c[3]) < .92 && Math.abs(c[1] / c[3]) < .92) { si.hidden = true; return; }
  let dx, dy; if (vs[2] < 0 && c[3] > .05) { dx = c[0] / c[3]; dy = -c[1] / c[3]; } else { dx = vs[0]; dy = -vs[1]; if (Math.hypot(dx, dy) < 1e-3) { dx = 0; dy = -1; } }
  const L = Math.hypot(dx, dy); dx /= L; dy /= L;
  si.hidden = false; const sw = si.offsetWidth || 90, sh = si.offsetHeight || 36, bx = Math.max(10, W / 2 - sw / 2 - 12), by = Math.max(10, H / 2 - sh / 2 - 96), k = Math.min(Math.abs(dx) > 1e-6 ? bx / Math.abs(dx) : 1e9, Math.abs(dy) > 1e-6 ? by / Math.abs(dy) : 1e9);
  let x = W / 2 + dx * k, y = H / 2 + dy * k; const g = $('guide');
  if (!g.hidden) { const gx = parseFloat(g.style.left), gy = parseFloat(g.style.top); /* pas par-dessus la pastille de la méridienne */
    if (Math.abs(x - gx) < (g.offsetWidth + sw) / 2 + 8 && Math.abs(y - gy) < (g.offsetHeight + sh) / 2 + 8) { if (Math.abs(dx) > Math.abs(dy)) y = gy + (y <= gy ? -1 : 1) * ((g.offsetHeight + sh) / 2 + 10); else x = gx + (x <= gx ? -1 : 1) * ((g.offsetWidth + sw) / 2 + 10); } }
  si.classList.toggle('night', sun.alt < -.27); si.style.left = clamp(x, sw / 2 + 8, W - sw / 2 - 8) + 'px'; si.style.top = clamp(y, 96, H - 96) + 'px'; $('sarr').style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
}
function msg(text) { const m = $('msg'); if (S.debug) return; m.textContent = text || ''; m.hidden = !text; }
function toast(text) { msg(text); const id = ++toastT; setTimeout(() => { if (id === toastT) setPhase(S.phase); }, 5000); }
function reportError(e) { console.error(e); if (!errShown) { errShown = true; msg('Erreur : ' + (e && e.message ? e.message : e)); } }
function landingNote(text, err) { const n = $('modeNote'); n.textContent = text; n.style.color = err ? 'var(--sun)' : ''; }
function enterUI(mode) { $('landing').hidden = true; const ui = $('ui'); ui.hidden = false; ui.className = mode; closeSheets(); }
function leaveUI() { $('ui').hidden = true; $('landing').hidden = false; S.mode = null; S.phase = 'landing'; S.sim = false; closeSheets(); }
const IS_BRAVE = !!(navigator.brave && typeof navigator.brave.isBrave === 'function');
const chromeURL = () => 'intent://' + location.host + location.pathname + location.search + '#Intent;scheme=https;package=com.android.chrome;end';
function noCompMsg() { /* pourquoi le nord manque, en clair */
  if (!COMP.ev && IS_BRAVE) return 'Brave bloque la boussole pour tous les sites : sans elle, impossible de trouver le nord. Ouvre cette page dans Chrome.';
  if (!COMP.ev) return 'Ce navigateur ne transmet aucune donnée de boussole. Dans Chrome : ⋮ → Paramètres → Paramètres des sites → Capteurs de mouvement → Autoriser, puis touche Relancer.';
  return `${COMP.evXR ? 'La boussole répond mal' : 'Chrome coupe la boussole'} pendant la réalité augmentée : le nord n’a pas pu être repris. Touche Relancer et garde le téléphone immobile jusqu’à l’image.`; /* la cause précise reste dans ?debug */
}
function setPhase(ph) {
  S.phase = ph; toastT++;
  const act = $('bAct'), cross = $('cross'), info = {
    'xr-start': ['Garde le téléphone immobile, la caméra démarre…', null, false],
    'xr-scan': ['Balaye doucement le sol avec le téléphone.', null, true],
    'xr-nocomp': [noCompMsg(), 'Relancer', false],
    'xr-ready': ['Sol trouvé. Tiens le téléphone à l’endroit de l’œilleton, puis touche Poser.', 'Poser la méridienne', true],
    'xr-wait': ['Recherche du nord…', null, false],
    'xr-posed': [null, null, false],
    'fb-run': [null, null, false],
    'fb-wallA': ['Vise le pied du mur, là où il touche le sol.', 'Premier point', true],
    'fb-wallB': ['Vise un autre point du pied du même mur.', 'Deuxième point', true]
  }[ph] || [null, null, false];
  msg(S.mode === 'xr' && MF && XR.lostShown ? XR.lostMsg : info[0]); act.hidden = !info[1]; if (info[1]) act.textContent = info[1]; cross.hidden = !info[2];
}
function closeSheets() { $('pSim').hidden = true; $('pSet').hidden = true; $('bSim').setAttribute('aria-pressed', 'false'); $('bSet').setAttribute('aria-pressed', 'false'); $('bottom').hidden = false; }
function openSheet(id) { const was = !$(id).hidden; closeSheets(); if (was) return; $(id).hidden = false; $('bottom').hidden = true; $(id === 'pSim' ? 'bSim' : 'bSet').setAttribute('aria-pressed', 'true'); if (id === 'pSim') syncSim(); if (id === 'pSet') syncSet(); }
function syncSim() { const t = new Date(nowMs()), y0 = new Date(t.getFullYear(), 0, 1); $('simDay').max = (new Date(t.getFullYear() + 1, 0, 1) - y0) / 864e5 - 1; $('simDay').value = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - y0) / 864e5); $('simMin').value = t.getHours() * 60 + t.getMinutes(); simOut(); $('bReal').setAttribute('aria-pressed', String(!S.sim)); }
function simOut() { $('simDayO').textContent = fmt(nowMs(), { weekday: 'long', day: 'numeric', month: 'long' }, 'dl'); $('simMinO').textContent = fHM(nowMs()); }
function simFromSliders() { const y = new Date(nowMs()).getFullYear(), m = +$('simMin').value; S.sim = true; S.simMs = new Date(y, 0, 1 + +$('simDay').value, Math.floor(m / 60), m % 60).getTime(); $('bReal').setAttribute('aria-pressed', 'false'); simOut(); geoChanged(false); }
function syncSet() { $('hH').value = S.H; $('hHO').textContent = String(S.H.toFixed(2)).replace('.', ',') + ' m'; $('hF').value = S.fovL; $('hFO').textContent = S.fovL + '°'; }
function geoChanged(full) { if (!MF) return; if (S.mode === 'xr') { if (full) xrMakeProbes(); } else FB.dirty = true; }
function rotate(deg) { if (!MF) return; S.adj += deg; applyAdj(); if (S.mode === 'xr') xrMakeProbes(true); else FB.dirty = true; }
function getGeo() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => { const d0 = decl(); S.lat = p.coords.latitude; S.lon = p.coords.longitude; S.geo = true; DAYC = null;
    if (MF && S.mode === 'xr') { /* position arrivée après la pose : seule la déclinaison change le nord, on la corrige en une fois */
      const dd = decl() - d0, a = Math.atan2(MF.n0[0], -MF.n0[2]) - dd * D2R; MF.n0 = [Math.sin(a), 0, -Math.cos(a)]; if (Math.abs(dd) >= 1) toast(`Position reçue\u00a0: nord corrigé de ${String(Math.abs(dd).toFixed(1)).replace('.', ',')}°.`); }
    if (MF) { applyAdj(); geoChanged(true); } },
    () => toast('Position refusée : le Soleil est calculé pour Paris (Saint-Sulpice).'), { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
}
function drawQR() {
  const url = location.origin + location.pathname; $('qrUrl').textContent = url;
  if (typeof qrcode !== 'function') return;
  const q = qrcode(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(); let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  $('qr').innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges"><rect x="-3" y="-3" width="${n + 6}" height="${n + 6}" fill="#fff"/><path d="${d}" fill="#14161a"/></svg>`;
}

async function relaunchXR() { /* un seul toucher : on quitte, on reprend la boussole téléphone immobile, on relance */
  const s = XR.session; if (s) { try { await s.end(); } catch (e) {} }
  landingNote('Mesure du nord… garde le téléphone immobile.');
  const t0 = performance.now();
  while (performance.now() - t0 < 2500) { await new Promise(r => setTimeout(r, 100)); if (performance.now() - t0 > 900 && COMP.R && performance.now() - COMP.t < 200 && compassStill(800) != null) break; }
  startXR();
}
$('bAct').addEventListener('click', () => {
  if (S.phase === 'xr-nocomp') { relaunchXR(); return; }
  if (S.phase === 'xr-ready') xrPose();
  else if (S.phase === 'fb-wallA') { if (!FB.reticle) return toast('Vise le sol plus près.'); S.wallA = FB.reticle; setPhase('fb-wallB'); }
  else if (S.phase === 'fb-wallB') { if (!FB.reticle) return toast('Vise le sol plus près.'); const A = S.wallA, B = FB.reticle, al = sub(B, A);
    if (len(al) < .1) return toast('Choisis deux points plus écartés.');
    let n = norm(cross(UP, norm(al))); if (dot(n, sub(MF.O, A)) < 0) n = mul(n, -1);
    S.walls.push({ A, B, n, d: dot(n, A) }); S.wallA = null; FB.dirty = true; setPhase('fb-run'); }
});
$('bQuit').addEventListener('click', () => { if (S.mode === 'xr' && XR.session) XR.session.end(); else if (S.mode === 'fb') stopFB(); });
$('bSim').addEventListener('click', () => openSheet('pSim'));
$('bSet').addEventListener('click', () => openSheet('pSet'));
$('bClose1').addEventListener('click', closeSheets); $('bClose2').addEventListener('click', closeSheets);
$('simDay').addEventListener('input', simFromSliders); $('simMin').addEventListener('input', simFromSliders);
$('bNoon').addEventListener('click', () => { const tn = dayInfo(nowMs()).tn; S.sim = true; S.simMs = tn; syncSim(); });
$('bReal').addEventListener('click', () => { S.sim = false; syncSim(); });
$('bRotL').addEventListener('click', () => rotate(1)); $('bRotR').addEventListener('click', () => rotate(-1));
$('bRepose').addEventListener('click', () => { xrUnpose(); closeSheets(); setPhase(XR.floorY != null ? 'xr-ready' : 'xr-scan'); });
$('hH').addEventListener('input', () => { S.H = +$('hH').value; syncSet(); if (MF && S.mode === 'fb') { MF.O = [0, S.H, 0]; MF.foot = [0, 0, 0]; FB.dirty = true; } });
$('hF').addEventListener('input', () => { S.fovL = +$('hF').value; syncSet(); });
$('bWall').addEventListener('click', () => { closeSheets(); S.wallA = null; setPhase('fb-wallA'); });
$('bWallClr').addEventListener('click', () => { S.walls = []; FB.dirty = true; closeSheets(); });

function compassNote() { /* état de la boussole sur l'accueil : on voit tout de suite si le navigateur la transmet */
  const el = $('compassNote'); if ($('landing').hidden) return; const now = performance.now();
  el.textContent = !COMP.ev ? (now > 2500 ? (IS_BRAVE ? 'Boussole : bloquée par Brave.' : 'Boussole : aucune donnée. Dans Chrome : ⋮ → Paramètres → Paramètres des sites → Capteurs de mouvement → Autoriser.') : 'Boussole : …')
    : now - COMP.t > 1500 ? 'Boussole : en pause' : compassStill(800) != null ? 'Boussole : prête ✓' : 'Boussole : tiens le téléphone immobile';
}
async function init() {
  drawQR();
  window.addEventListener('deviceorientationabsolute', onAbs); startAbsSensor();
  const b = $('btnStart'), force = (location.search.match(/[?&]mode=(\w+)/) || [])[1];
  let glOK = false; try { glOK = glInit($('gl')); } catch (e) { console.error(e); }
  if (!glOK) { b.textContent = 'WebGL indisponible'; landingNote('Ce navigateur ne peut pas afficher la méridienne en 3D.', true); return; }
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)) || force;
  if (mobile) { $('qrBox').hidden = true; getGeo(); } /* la position est demandée dès l'accueil : pendant la réalité augmentée, la demande pourrait rester cachée */
  $('ui').addEventListener('beforexrselect', e => e.preventDefault());
  if (!window.isSecureContext) { b.textContent = 'Adresse non sécurisée'; landingNote('La caméra et les capteurs demandent une adresse en https://.', true); return; }
  let xr = false; try { xr = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch (e) { xr = false; }
  const cam = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  if (force === 'boussole') xr = false;
  if (IS_BRAVE && /Android/i.test(navigator.userAgent)) { /* Brave n'envoie aucun capteur de mouvement aux sites : la méridienne ne peut pas être orientée */
    b.textContent = 'Ouvrir dans Chrome'; b.disabled = false; b.onclick = () => { location.href = chromeURL(); };
    landingNote('Brave bloque la boussole du téléphone pour tous les sites, donc le nord ne peut pas être trouvé. Ouvre cette page dans Chrome : le bouton ci-dessus le fait directement.', true); return; }
  if (xr) { $('compassNote').hidden = false; setInterval(compassNote, 400); b.textContent = 'Lancer la réalité augmentée'; b.disabled = false; b.onclick = startXR; landingNote('Les murs et les reliefs sont détectés automatiquement. Autorise la caméra et la position. Conseil : fais d’abord deux ou trois « 8 » avec le téléphone pour calibrer sa boussole, puis garde-le immobile pendant le lancement.'); }
  else if (mobile && cam) { b.textContent = 'Lancer en mode boussole'; b.disabled = false; b.onclick = startFB; landingNote('Ce navigateur ne gère pas la réalité augmentée du web : le sol est supposé plat et les murs se placent en les visant.'); }
  else { b.hidden = true; landingNote('Ouvre cette page sur un téléphone : Android avec Chrome pour la version complète, iPhone en mode boussole.'); }
}
init();
window.__mer = { S, XR, FB, COMP, get MF() { return MF; }, sunAt, dayInfo, m4mul, m4x, decl, hitAt, BOUNDS, nowMs, compassSpread };
})();
