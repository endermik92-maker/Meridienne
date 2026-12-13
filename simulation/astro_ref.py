import json, warnings, os, numpy as np
warnings.filterwarnings('ignore')
from astropy.utils import iers
iers.conf.auto_download = False; iers.conf.iers_degraded_accuracy = 'ignore'
from astropy.time import Time
from astropy.coordinates import get_sun, EarthLocation, AltAz, GeocentricTrueEcliptic
import astropy.units as u
d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'astro_app.json')))
P = d['pos']; T = Time([p['t'] / 1000 for p in P], format='unix')
sun = get_sun(T)
loc = EarthLocation(lat=[p['lat'] for p in P] * u.deg, lon=[p['lon'] for p in P] * u.deg)
aa = sun.transform_to(AltAz(obstime=T, location=loc, pressure=0 * u.hPa))
ecl = sun.transform_to(GeocentricTrueEcliptic(equinox=T))
# déclinaison apparente (vrai équateur, équinoxe de la date)
from astropy.coordinates import TETE
te = sun.transform_to(TETE(obstime=T))
ealt = np.array([p['alt'] for p in P]) - aa.alt.deg
eaz = (np.array([p['az'] for p in P]) - aa.az.deg + 540) % 360 - 180
edec = np.array([p['dec'] for p in P]) - te.dec.deg
elam = (np.array([p['lam'] for p in P]) - ecl.lon.deg + 540) % 360 - 180
up = aa.alt.deg > 5
print('Position du Soleil (%d cas, 2025-2029, 5 lieux) :' % len(P))
print('  écart altitude   max %.4f°  (Soleil > 5° : %.4f°)' % (abs(ealt).max(), abs(ealt[up]).max()))
print('  écart azimut (Soleil > 5°) max %.4f°' % abs(eaz[up]).max())
print('  écart déclinaison max %.4f°   écart longitude écliptique max %.4f°' % (abs(edec).max(), abs(elam).max()))
# midi solaire : l'angle horaire astropy doit être nul
N = d['noon']; TN = Time([p['t'] / 1000 for p in N], format='unix')
locn = EarthLocation(lat=[p['lat'] for p in N] * u.deg, lon=[p['lon'] for p in N] * u.deg)
s2 = get_sun(TN).transform_to(TETE(obstime=TN))
lst = TN.sidereal_time('apparent', longitude=locn.lon)
ha = ((lst - s2.ra).wrap_at(180 * u.deg)).deg
print('Midi solaire (%d cas) : écart max %.1f s' % (len(N), abs(ha).max() / 15 * 3600))
# entrées dans les signes
I = d['ingress']; TI = Time([p['t'] / 1000 for p in I], format='unix')
li = get_sun(TI).transform_to(GeocentricTrueEcliptic(equinox=TI)).lon.deg
el = (li - np.array([p['target'] for p in I]) + 540) % 360 - 180
print('Entrées dans les signes (%d) : écart max %.4f° de longitude = %.1f min' % (len(I), abs(el).max(), abs(el).max() / 0.9856 * 1440))
for p, e in list(zip(I, el))[:3] + list(zip(I, el))[22:24]:
    print('  ', p['target'], Time(p['t'] / 1000, format='unix').iso[:16], 'UTC  écart %+.1f min' % (e / 0.9856 * 1440))
