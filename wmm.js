/* Déclinaison magnétique : World Magnetic Model 2025 (NOAA / NGA, domaine public), valable 2025–2030.
   La boussole du téléphone donne le nord magnétique ; on en déduit le nord géographique. */
(() => {
  const G = [0,-29351.8,-1410.8,-2556.6,2951.1,1649.3,1361,-2404.1,1243.8,453.6,895,799.5,55.7,-281.1,12.1,-233.2,368.9,187.2,-138.7,-142,20.9,64.4,63.8,76.9,-115.7,-40.9,14.9,-60.7,79.5,-77,-8.8,59.3,15.8,2.5,-11.1,14.2,23.2,10.8,-17.5,2,-21.7,16.9,15,-16.8,0.9,4.6,7.8,3,-0.2,-2.5,-13.1,2.4,8.6,-8.7,-12.9,-1.3,-6.4,0.2,2,-1,-0.6,-0.9,1.5,0.9,-2.7,-3.9,2.9,-1.5,-2.5,2.4,-0.6,-0.1,-0.6,-0.1,1.1,-1,-0.2,2.6,-2,-0.2,0.3,1.2,-1.3,0.6,0.6,0.5,-0.1,-0.4,-0.2,-1.3,-0.7],
    H = [0,0,4545.4,0,-3133.6,-815.1,0,-56.6,237.5,-549.5,0,278.6,-133.9,212,-375.6,0,45.4,220.2,-122.9,43,106.1,0,-18.4,16.8,48.8,-59.8,10.9,72.7,0,-48.9,-14.4,-1,23.4,-7.4,-25.1,-2.3,0,7.1,-12.6,11.4,-9.7,12.7,0.7,-5.2,3.9,0,-24.8,12.2,8.3,-3.3,-5.2,7.2,-0.6,0.8,10,0,3.3,0,2.4,5.3,-9.1,0.4,-4.2,-3.8,0.9,-9.1,0,0,2.9,-0.6,0.2,0.5,-0.3,-1.2,-1.7,-2.9,-1.8,-2.3,0,-1.3,0.7,1,-1.4,0,0.6,-0.1,0.8,0.1,-1,0.1,0.2],
    GD = [0,12,9.7,-11.6,-5.2,-8,-1.3,-4.2,0.4,-15.6,-1.6,-2.4,-6,5.6,-7,0.6,1.4,0,0.6,2.2,0.9,-0.2,-0.4,0.9,1.2,-0.9,0.3,0.9,0,-0.1,-0.1,0.5,-0.1,-0.8,-0.8,0.8,-0.1,0.2,0,0.5,-0.1,0.3,0.2,0,0.2,0,-0.1,0.1,0.3,-0.3,0,0.3,-0.1,0.1,-0.1,0.1,0,0.1,0.1,0,-0.3,0,-0.1,-0.1,0,0,0,0,0,0,0,-0.1,0,0,-0.1,-0.1,-0.1,-0.1,0,0,0,0,0,0,0.1,0,0,0,-0.1,0,-0.1],
    HD = [0,0,-21.5,0,-27.7,-12.1,0,4,-0.3,-4.1,0,-1.1,4.1,1.6,-4.4,0,-0.5,2.2,0.4,1.7,1.9,0,0.3,-1.6,-0.4,0.9,0.7,0.9,0,0.6,0.5,-0.8,0,-1,0.6,-0.2,0,-0.2,0.5,-0.4,0.4,-0.5,-0.6,0.3,0.2,0,-0.3,0.3,-0.3,0.3,0.2,-0.1,-0.2,0.4,0.1,0,0,0,-0.2,0.1,-0.1,0.1,0,-0.1,0.2,0,0,0,0.1,0,0.1,0,0,0.1,0,0,0,0,0,0,0,-0.1,0.1,0,0,0,0,0,0,0,-0.1], N = 12, EPOCH = 2025, RE = 6371.2;
  const D2R = Math.PI / 180, idx = (n, m) => n * (n + 1) / 2 + m;
  /* facteurs de Schmidt */
  const SF = new Float64Array(91); SF[0] = 1;
  for (let n = 1; n <= N; n++) { SF[idx(n, 0)] = SF[idx(n - 1, 0)] * (2 * n - 1) / n; for (let m = 1; m <= n; m++) SF[idx(n, m)] = SF[idx(n, m - 1)] * Math.sqrt((n - m + 1) * (m === 1 ? 2 : 1) / (n + m)); }
  function field(latDeg, lonDeg, altKm, year) {
    const a = 6378.137, f = 1 / 298.257223563, e2 = f * (2 - f), phi = latDeg * D2R, lam = lonDeg * D2R, sp = Math.sin(phi), cp = Math.cos(phi);
    const Rc = a / Math.sqrt(1 - e2 * sp * sp), p = (Rc + altKm) * cp, z = (Rc * (1 - e2) + altKm) * sp, r = Math.hypot(p, z), phis = Math.asin(z / r);
    const ct = Math.sin(phis), st = Math.max(1e-10, Math.cos(phis)), dt = year - EPOCH;
    const P = new Float64Array(91), dP = new Float64Array(91); P[0] = 1;
    for (let n = 1; n <= N; n++) for (let m = 0; m <= n; m++) {
      const i = idx(n, m);
      if (n === m) { const j = idx(n - 1, m - 1); P[i] = st * P[j]; dP[i] = st * dP[j] + ct * P[j]; }
      else { const j = idx(n - 1, m), K = n > 1 ? ((n - 1) * (n - 1) - m * m) / ((2 * n - 1) * (2 * n - 3)) : 0, P2 = n - 2 >= m ? P[idx(n - 2, m)] : 0, dP2 = n - 2 >= m ? dP[idx(n - 2, m)] : 0;
        P[i] = ct * P[j] - K * P2; dP[i] = ct * dP[j] - st * P[j] - K * dP2; }
    }
    let X = 0, Y = 0, Z = 0;
    for (let n = 1; n <= N; n++) { const ar = Math.pow(RE / r, n + 2);
      for (let m = 0; m <= n; m++) { const i = idx(n, m), g = G[i] + dt * GD[i], h = H[i] + dt * HD[i], cm = Math.cos(m * lam), sm = Math.sin(m * lam), Ps = P[i] * SF[i], dPs = dP[i] * SF[i], gh = g * cm + h * sm;
        X += ar * gh * dPs; Y += ar * m * (g * sm - h * cm) * Ps / st; Z -= (n + 1) * ar * gh * Ps; } }
    const psi = phis - phi, Xg = X * Math.cos(psi) - Z * Math.sin(psi), Zg = X * Math.sin(psi) + Z * Math.cos(psi);
    return { x: Xg, y: Y, z: Zg, decl: Math.atan2(Y, Xg) / D2R };
  }
  const yearOf = ms => { const d = new Date(ms), y = d.getUTCFullYear(), a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1); return y + (ms - a) / (b - a); };
  /* déclinaison en degrés, positive quand le nord magnétique est à l'est du nord géographique */
  window.declinaison = (lat, lon, ms = Date.now()) => field(lat, lon, 0, Math.min(2030, Math.max(2025, yearOf(ms)))).decl;
  window.__wmmField = field;
})();
