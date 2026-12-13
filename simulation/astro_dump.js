// Extrait les fonctions astronomiques d'app.js et calcule des valeurs de contrôle.
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
const a = src.indexOf("const D2R"), b = src.indexOf("/* ---------- Zodiaque");
const code = src.slice(a, b).replace(/^const UP.*$/m, '');
const f = new Function(code + '; return { sunAt, utcAtSolar, crossTime };')();
const locs = [['Paris', 48.851, 2.335], ['Sydney', -33.87, 151.21], ['Quito', -0.18, -78.47], ['Tromso', 69.65, 18.96], ['LosAngeles', 34.05, -118.24]];
const out = { pos: [], noon: [], ingress: [] };
let rng = 12345; const rnd = () => (rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let d = 0; d < 365 * 5; d += 7) {
  const t = Date.UTC(2025, 0, 1) + d * 864e5 + Math.floor(rnd() * 864e5);
  for (const [n, lat, lon] of locs) { const s = f.sunAt(t, lat, lon); out.pos.push({ n, lat, lon, t, dec: s.dec, ha: s.ha, lam: s.lam, alt: s.alt, az: Math.atan2(s.dir[0], s.dir[1]) * 180 / Math.PI }); }
}
for (let d = 0; d < 365 * 5; d += 11) { const dt = new Date(Date.UTC(2025, 0, 1) + d * 864e5);
  for (const [n, lat, lon] of locs) out.noon.push({ n, lat, lon, t: f.utcAtSolar(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), 720, lon) }); }
for (let k = 0; k < 12 * 5; k++) { const t0 = Date.UTC(2025, 0, 1) + k * 30.44 * 864e5; const target = ((Math.floor(f.sunAt(t0, 0, 0).lam / 30) + 1) % 12) * 30; out.ingress.push({ target, t: f.crossTime(target, t0, 864e5) }); }
fs.writeFileSync(require('path').join(__dirname, 'astro_app.json'), JSON.stringify(out));
console.log('positions', out.pos.length, 'midis', out.noon.length, 'entrées', out.ingress.length);
