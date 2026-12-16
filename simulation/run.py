"""Campagne de simulations de la Méridienne AR (Chrome headless + horloge simulée + monde réaliste)."""
import asyncio, json, subprocess, sys, time, datetime as dt, copy, traceback, os
from playwright.async_api import async_playwright

ICI = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(ICI)
PORT = 8790
URL = f"http://127.0.0.1:{PORT}/index.html"
WORLD = open(os.path.join(ICI, "world.js"), encoding="utf-8").read()
UA_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"

# ---------- pièces ----------
MUR = dict(name="mur", c=[0, 0, 2.2 + .1], hx=3, hz=.1, h=2.8)              # mur face au sud, à 2,2 m au nord
MUR_BIAIS = dict(name="mur en biais", c=[0, 0, 2.2 + .1], hx=3, hz=.1, h=2.8, yaw=30)
OBELISQUE = dict(name="obélisque", c=[0, 0, 2.6 + .35], hx=.45, hz=.35, h=3.5)
MARCHE = dict(name="estrade", c=[0, 0, 1.6 + 1.5], hx=2, hz=1.5, h=.16)     # estrade de 16 cm qui commence à 1,6 m
TABLE = dict(name="table", c=[0, 0, 1.4], hx=.4, hz=.4, h=.75)
MUR_SUD = dict(name="mur sud", c=[0, 0, -2.2 - .1], hx=3, hz=.1, h=2.8)

def traj_base(wall_n=2.2, south=False):
    s = -1 if south else 1
    y0 = 180 if south else 0
    return [
        dict(t=0, p=[0, 1.4, 0], yaw=y0 + 30, pitch=-45),
        dict(t=1500, p=[0, 1.4, 0], yaw=y0 + 30, pitch=-45),          # lancement
        dict(t=2800, p=[0.1, 1.35, 0.1 * s], yaw=y0 - 25, pitch=-65),   # balayage du sol
        dict(t=4200, p=[-0.1, 1.4, 0.2 * s], yaw=y0 + 35, pitch=-55),
        dict(t=5200, p=[0, 1.4, 0], yaw=y0 + 10, pitch=-50),           # retour à l'œilleton, immobile
        dict(t=7000, p=[0, 1.4, 0], yaw=y0 + 10, pitch=-50),           # pose vers 6,5 s
        dict(t=9500, p=[0.5, 1.5, -0.5 * s], yaw=y0 - 15, pitch=-32),   # recul pour voir la ligne
        dict(t=13000, p=[0.4, 1.5, 0.6 * s], yaw=y0 - 5, pitch=-18),    # on avance vers le mur
        dict(t=17000, p=[0.3, 1.5, 0.9 * s], yaw=y0 + 5, pitch=-25),
        dict(t=21000, p=[0.5, 1.5, -0.3 * s], yaw=y0 - 10, pitch=-30),  # on revient voir l'ensemble
        dict(t=40000, p=[0.5, 1.5, -0.3 * s], yaw=y0 - 10, pitch=-30),
    ]

def traj_calme():
    """utilisateur qui reste immobile jusqu'à l'apparition de l'image caméra"""
    t = traj_base(); t.insert(2, dict(t=2700, p=[0, 1.4, 0], yaw=30, pitch=-45))
    for k in t[3:]: k["t"] += 1200
    return t

def traj_table():
    t = traj_base(); t[4] = dict(t=5200, p=[0, 1.4, 0], yaw=0, pitch=-62); t[5] = dict(t=7000, p=[0, 1.4, 0], yaw=0, pitch=-62)
    return t

def steps_base(extra=()):
    return [(1500, "click", "btnStart"), (6500, "markpose", None), (6500, "click", "bAct"), (9000, "eval", "pose+2,5 s"),
            (16000, "eval", "pose+9,5 s"), (21500, "noon", None), (24000, "eval", "midi, pose+17 s")] + list(extra)

BASE = dict(seed=7, lat=48.851, lon=2.335, boxes=[MUR], traj=traj_base(), tracking=dict(yaw0=37), compass=dict(), planes=dict(), depth=dict(), features=dict())

def sc(name, steps=None, **kw):
    cfg = copy.deepcopy(BASE); geo = kw.pop("geo", (cfg["lat"], cfg["lon"])); date = kw.pop("date", None)
    for k, v in kw.items():
        if isinstance(v, dict) and isinstance(cfg.get(k), dict): cfg[k].update(v)
        else: cfg[k] = v
    return dict(name=name, cfg=cfg, steps=steps or steps_base(), geo=geo, **({"date": date} if date else {}))

SCENARIOS = {
    "base": sc("Mur droit à 2,2 m, tout fonctionne"),
    "biais": sc("Mur en biais (30°)", boxes=[MUR_BIAIS]),
    "obelisque": sc("Obélisque (90 cm de large)", boxes=[OBELISQUE]),
    "estrade": sc("Estrade de 16 cm à 1,6 m", boxes=[MARCHE]),
    "table": sc("Table sur la ligne", boxes=[TABLE, MUR]),
    "lisse": sc("Mur blanc lisse : ARCore ne le détecte pas, profondeur seule", boxes=[dict(MUR, detect=False)]),
    "sansprof": sc("Sans carte de profondeur", features=dict(depth=False)),
    "lisse_sansprof": sc("Mur lisse et pas de profondeur", boxes=[dict(MUR, detect=False)], features=dict(depth=False)),
    "boussole_coupee": sc("Boussole coupée pendant la RA", compass=dict(stopInXR=True)),
    "capteur": sc("Seulement AbsoluteOrientationSensor", compass=dict(mode="sensor")),
    "magnet": sc("Perturbation magnétique de 12° près de l'œilleton", compass=dict(dist=[dict(e=0, n=0, r=.8, deg=12)])),
    "derive": sc("Dérive d'ARCore + saut après perte de suivi", tracking=dict(driftYaw=1.5, driftPos=[.04, -.03], lost=[[11000, 12500]], jumps=[dict(t=12400, yaw=8, dx=.25, dz=-.15)])),
    "sans_ancre_reset": sc("Sans ancres, recalage annoncé", features=dict(anchors=False), tracking=dict(jumps=[dict(t=12000, yaw=8, dx=.25, dz=-.15, reset=True)])),
    "ht_refuse": sc("Hit-test dans l'espace de l'ancre refusé", features=dict(anchorHT="reject")),
    "ht_vide": sc("Hit-test dans l'espace de l'ancre accepté mais muet", features=dict(anchorHT="empty")),
    "paysage": sc("Téléphone en paysage", screenAngle=90),
    "sans_overlay": sc("Pas de dom-overlay (interface invisible en RA)", features=dict(domOverlay=False)),
    "sydney": sc("Sydney (hémisphère sud), mur au sud", lat=-33.87, lon=151.21, geo=(-33.87, 151.21), boxes=[MUR_SUD], traj=traj_base(south=True)),
    "tromso": sc("Tromsø (69,6° N)", lat=69.65, lon=18.96, geo=(69.65, 18.96)),
    "pas_de_position": sc("Position refusée", geo=None),
    "boussole_coupee_calme": sc("Boussole coupée en RA, téléphone immobile au lancement", compass=dict(stopInXR=True), traj=traj_calme(),
        steps=[(1500, "click", "btnStart"), (7600, "js", "() => console.log('DIAG ' + JSON.stringify({ ph: __mer.S.phase, d: __mer.COMP.diag, src: __mer.COMP.src, n: __mer.COMP.n }))"), (7700, "markpose", None), (7700, "click", "bAct"), (10200, "eval", "pose+2,5 s"), (17200, "eval", "pose+9,5 s"), (22700, "noon", None), (25200, "eval", "midi")]),
    "table_pose": sc("Pose au-dessus d'une table (le réticule est sur la table)", boxes=[dict(name="table", c=[0, 0, .5], hx=.4, hz=.4, h=.75), MUR], traj=traj_table()),
    "sans_overlay_select": sc("Pas de dom-overlay : on pose en touchant l'écran", features=dict(domOverlay=False),
        steps=[(1500, "click", "btnStart"), (6500, "markpose", None), (6500, "js", "() => window.__simSelect()"), (9000, "eval", "pose+2,5 s")]),
    "relance": sc("Quitter puis relancer deux fois", steps=[(1500, "click", "btnStart"), (6500, "markpose", None), (6500, "click", "bAct"), (9000, "eval", "1re pose"),
        (9500, "click", "bQuit"), (10000, "click", "btnStart"), (14000, "js", "() => { window.__simMarkPose(); document.getElementById('bAct').click(); }"), (16500, "eval", "2e pose"),
        (17000, "click", "bQuit"), (17500, "click", "btnStart"), (21000, "js", "() => { window.__simMarkPose(); document.getElementById('bAct').click(); }"), (24000, "eval", "3e pose")]),
    "repose": sc("Reposer depuis les réglages", steps=[(1500, "click", "btnStart"), (6500, "markpose", None), (6500, "click", "bAct"), (9000, "eval", "1re pose"),
        (9500, "js", "() => { document.getElementById('bSet').click(); document.getElementById('bRepose').click(); }"), (12000, "js", "() => { window.__simMarkPose(); document.getElementById('bAct').click(); }"), (15000, "eval", "après Reposer")]),
    "visuel": sc("Captures : mur, pilier devant la ligne, midi", boxes=[MUR, dict(name="pilier", c=[.3, 0, .9], hx=.08, hz=.08, h=2.4)],
        traj=traj_base()[:7] + [dict(t=13000, p=[.75, 1.55, -.6], yaw=-12, pitch=-28), dict(t=17000, p=[.75, 1.55, -.6], yaw=-12, pitch=-28),
                                dict(t=20000, p=[.15, 1.5, 1.1], yaw=0, pitch=-15), dict(t=24000, p=[.15, 1.5, 1.1], yaw=0, pitch=-15),
                                dict(t=27000, p=[1.2, 1.6, -1.2], yaw=-25, pitch=-32), dict(t=31000, p=[1.2, 1.6, -1.2], yaw=-25, pitch=-32),
                                dict(t=34000, p=[1.25, 1.5, .55], yaw=238, pitch=-6), dict(t=40000, p=[1.25, 1.5, .55], yaw=238, pitch=-6),
                                dict(t=42000, p=[.05, 1.45, .9], yaw=180, pitch=6), dict(t=47000, p=[.05, 1.45, .9], yaw=180, pitch=6)],
        steps=[(1000, "js", "() => document.getElementById('simfeed') && document.getElementById('simfeed').remove()"), (1200, "shotraw", "accueil"), (1500, "click", "btnStart"), (3000, "shot", "0_balayage"), (6500, "markpose", None), (6500, "click", "bAct"), (12000, "noon", None),
               (16500, "shot", "1_pilier"), (16500, "eval", "pilier"), (23500, "shot", "2_mur"), (30000, "shot", "3_ensemble"), (30000, "eval", "ensemble"), (36000, "shot", "4_soleil"), (45000, "shot", "5_face_soleil")]),
    "feuilles": sc("Captures : panneaux Temps et Réglages", traj=traj_base()[:7] + [dict(t=9000, p=[0, 1.45, .9], yaw=0, pitch=-35), dict(t=30000, p=[0, 1.45, .9], yaw=0, pitch=-35)],
        steps=[(1500, "click", "btnStart"), (6500, "click", "bAct"), (10000, "click", "bSim"), (11000, "shot", "temps"), (11500, "click", "bClose1"), (12000, "click", "bSet"), (13000, "shot", "reglages"), (13500, "click", "bClose2"), (14500, "shot", "vue")]),
    "nuit": sc("De nuit (23 h 30) : Soleil sous l'horizon, puis Midi solaire", date="2026-12-16T22:30:00+00:00",
        traj=traj_base() + [dict(t=26000, p=[.05, 1.5, -.9], yaw=-10, pitch=-38), dict(t=31000, p=[.05, 1.5, -.9], yaw=-10, pitch=-38)],
        steps=[(1500, "click", "btnStart"), (6500, "markpose", None), (6500, "click", "bAct"), (9000, "eval", "pose+2,5 s"), (12700, "eval", "message de nuit"),
               (13000, "shot", "ligne"), (16000, "eval", "pose+9,5 s"), (21000, "shot", "midi_avant"), (21500, "noon", None), (24000, "eval", "midi, pose+17 s"), (24500, "click", "bReal"), (29500, "shot", "soleil_sous_sol"), (29500, "eval", "nuit, face au Soleil")]),
    "pivot_boussole": sc("Boussole qui erre fort en RA : la ligne ne doit pas pivoter", compass=dict(walk=3.5, tau=6000)),
    "position_tardive": sc("Position reçue 9 s après le lancement (Montréal, décl. −14°)", geo=(45.5, -73.57), geoDelay=9000, lat=45.5, lon=-73.57),
    "pont_puis_boussole": sc("Boussole coupée au lancement, revenue 10 s plus tard", compass=dict(stopInXR=True, resumeInXR=10000), traj=traj_calme()),
    "chrome_recent": sc("Chrome récent : profondeur en « unsigned-short » seulement", features=dict(depthFormats=["float32", "unsigned-short"], depthSupported=["unsigned-short"])),
    "chrome_ancien": sc("Chrome ancien : « unsigned-short » inconnu", features=dict(depthFormats=["luminance-alpha", "float32"])),
    "profondeur_float": sc("Profondeur fournie en float32", features=dict(depthSupported=["float32"])),
    "quito": sc("Quito (équateur), sol seul", lat=-0.18, lon=-78.47, geo=(-0.18, -78.47), boxes=[]),
    "sans_mur": sc("Grande salle sans mur proche", boxes=[]),
    "mal_calibree": sc("Boussole mal calibrée (erreur de ±10° selon la direction du téléphone)", compass=dict(hard=dict(amp=10, ph=40))),
    "mal_calibree_8": sc("Boussole mal calibrée, puis « 8 » à la demande", compass=dict(hard=dict(amp=10, ph=40)),
        steps=steps_base()[:4] + [(12000, "js", "() => { window.__wave = { t0: performance.now(), t1: performance.now() + 2000 }; return document.getElementById('msg').textContent; }"), (16000, "eval", "pose+9,5 s"), (21500, "noon", None), (24000, "eval", "midi, pose+17 s")]),
    "visuel2": sc("Captures : obélisque en biais et estrade", boxes=[dict(name="obélisque", c=[0, 0, 2.95], hx=.45, hz=.35, h=3.5, yaw=20), dict(name="estrade", c=[0, 0, 1.2 + .4], hx=1.5, hz=.4, h=.16)],
        traj=traj_base()[:7] + [dict(t=13000, p=[.9, 1.55, -.4], yaw=-18, pitch=-26), dict(t=40000, p=[.9, 1.55, -.4], yaw=-18, pitch=-26)],
        steps=[(1500, "click", "btnStart"), (6500, "markpose", None), (6500, "click", "bAct"), (12000, "noon", None), (19000, "shot", "obelisque"), (19000, "eval", "fin")]),
    "chrome_coupe_bouge": sc("Chrome coupe la boussole (invite de 2,5 s, on bouge), puis « Relancer »", compass=dict(stopInXR=True), tracking=dict(promptDelay=2500),
        traj=[dict(t=0, p=[0, 1.4, 0], yaw=30, pitch=-45), dict(t=1500, p=[0, 1.4, 0], yaw=30, pitch=-45), dict(t=3500, p=[0, 1.4, 0], yaw=-10, pitch=-60), dict(t=6000, p=[.1, 1.4, .1], yaw=35, pitch=-55),
              dict(t=8500, p=[0, 1.4, 0], yaw=10, pitch=-50), dict(t=15500, p=[0, 1.4, 0], yaw=10, pitch=-50), dict(t=17500, p=[.1, 1.35, .1], yaw=-20, pitch=-62), dict(t=19000, p=[0, 1.4, 0], yaw=5, pitch=-50),
              dict(t=21000, p=[0, 1.4, 0], yaw=5, pitch=-50), dict(t=24000, p=[.5, 1.5, -.5], yaw=-15, pitch=-32), dict(t=40000, p=[.5, 1.5, -.5], yaw=-15, pitch=-32)],
        steps=[(1000, "shot", "accueil"), (1500, "click", "btnStart"), (9500, "eval", "avant Relancer"), (9500, "shot", "message"), (10000, "click", "bAct"), (10400, "shot", "mesure"), (14500, "eval", "après relance"), (20500, "markpose", None), (20500, "click", "bAct"), (26000, "eval", "posée")]),
    "chrome_coupe_calme": sc("Chrome coupe la boussole (invite de 2,5 s), téléphone immobile", compass=dict(stopInXR=True), tracking=dict(promptDelay=2500),
        traj=[dict(t=0, p=[0, 1.4, 0], yaw=30, pitch=-45), dict(t=5200, p=[0, 1.4, 0], yaw=30, pitch=-45), dict(t=7000, p=[.1, 1.35, .1], yaw=-20, pitch=-62), dict(t=8500, p=[0, 1.4, 0], yaw=10, pitch=-50),
              dict(t=10000, p=[0, 1.4, 0], yaw=10, pitch=-50), dict(t=13000, p=[.5, 1.5, -.5], yaw=-15, pitch=-32), dict(t=40000, p=[.5, 1.5, -.5], yaw=-15, pitch=-32)],
        steps=[(1500, "click", "btnStart"), (9400, "js", "() => console.log('DIAG ' + JSON.stringify({ ph: __mer.S.phase, d: __mer.COMP.diag, src: __mer.COMP.src, ev: __mer.COMP.ev, pre: __mer.COMP.pre && __mer.COMP.pre.stable }))"), (9500, "markpose", None), (9500, "click", "bAct"), (15000, "eval", "posée")]),
    "sol_reel": sc("Sol réaliste : plans de sol d'ARCore à ±2 cm, profondeur bruitée (4 %, biais 3 %)", planes=dict(floorWave=.02), depth=dict(noiseRel=.04, bias=.03)),
    "sol_reel_sans_mur": sc("Grande salle, sol réaliste", boxes=[], planes=dict(floorWave=.02), depth=dict(noiseRel=.04, bias=.03)),
    "iphone": sc("iPhone, mode boussole", ios=dict(), compass=dict(mode="none"), steps=[(1500, "click", "btnStart"), (5000, "eval", "3,5 s"), (12000, "eval", "10,5 s"), (12500, "noon", None), (13000, "shot", "midi")]),
    "iphone_cap_tardif": sc("iPhone, le cap arrive après 6 s", ios=dict(noHeading="later"), compass=dict(mode="none"), steps=[(1500, "click", "btnStart"), (4500, "eval", "3 s"), (9000, "eval", "7,5 s")]),
}

async def run_one(b, key, sc_, verbose=True, date="2026-12-21T10:00:00+00:00"):
    cfg = sc_["cfg"]; res = {"key": key, "nom": sc_["name"], "evals": [], "errs": []}
    landscape = cfg.get("screenAngle") in (90, 270)
    vw, vh = (892, 412) if landscape else (412, 892)
    opts = dict(viewport={"width": vw, "height": vh}, device_scale_factor=1, is_mobile=True, has_touch=True,
                user_agent=UA_IPHONE if cfg.get("ios") else UA_ANDROID, locale="fr-FR", timezone_id="Europe/Paris")
    if sc_["geo"]: opts.update(geolocation={"latitude": sc_["geo"][0], "longitude": sc_["geo"][1]}, permissions=["geolocation"])
    ctx = await b.new_context(**opts)
    await ctx.clock.install(time=dt.datetime.fromisoformat(date))  # l'horloge simulée d'abord : le monde simulé doit l'utiliser
    await ctx.add_init_script("window.__SIM = " + json.dumps(cfg) + ";\n" + WORLD)
    pg = await ctx.new_page()
    pg.on("pageerror", lambda e: res["errs"].append(f"pageerror {e}"))
    pg.on("console", lambda m: (res["errs"].append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") and "InvalidStateError" not in m.text else None) or (print("   ", m.text) if m.text.startswith("DIAG") else None))
    await pg.goto(URL, wait_until="domcontentloaded")
    await pg.evaluate(f"() => {{ const c = document.getElementById('gl'); c.width = {vw}; c.height = {vh}; }}")
    tnow = 0
    for (t, act, arg) in sc_["steps"]:
        if t > tnow: await ctx.clock.run_for(t - tnow); tnow = t
        if act == "click": await pg.evaluate(f"() => document.getElementById('{arg}').click()")
        elif act == "markpose": await pg.evaluate("() => window.__simMarkPose()")
        elif act == "noon": await pg.evaluate("() => document.getElementById('bNoon').click()")
        elif act == "js": await pg.evaluate(arg)
        elif act == "shot": await pg.evaluate("() => window.__simPaint()"); await pg.screenshot(path=os.path.join(ICI, "captures", f"{key}_{arg}.png"))
        elif act == "shotraw": await pg.screenshot(path=os.path.join(ICI, "captures", f"{key}_{arg}.png"))
        elif act == "eval":
            r = await pg.evaluate("() => window.__simEval()"); r["quand"] = arg; res["evals"].append(r)
            if verbose: print(f"  [{arg}]", short(r))
    res["stats"] = await pg.evaluate("() => window.__simStats")
    await ctx.close()
    return res

def short(r):
    keys = ["phase", "nord", "ecartNord", "ecartOeilleton", "ecartSol", "detMed", "detP90", "detPire", "reperes", "horsSurfP95", "horsSurfMax", "ecartTache", "perdu", "ancre", "plans", "sourcesVivantes", "msg", "lat"]
    return {k: r[k] for k in keys if k in r and r[k] not in (None, "", False) or k in ("ecartNord",) and k in r}

async def main(keys):
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1", "--directory", SITE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1); out = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**({"executable_path": os.environ["CHROME"]} if os.environ.get("CHROME") else {}), args=["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
            for k in keys:
                print(f"== {k} : {SCENARIOS[k]['name']}", flush=True); t0 = time.time()
                try: r = await run_one(b, k, SCENARIOS[k], **({"date": SCENARIOS[k]["date"]} if SCENARIOS[k].get("date") else {}))
                except Exception as e: traceback.print_exc(); r = {"key": k, "crash": str(e)}
                if r.get("errs"): print("  ERREURS :", r["errs"][:5])
                print(f"  ({time.time() - t0:.0f} s)", flush=True); out.append(r)
            await b.close()
    finally:
        srv.terminate()
    json.dump(out, open(os.path.join(ICI, "resultats.json"), "w"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    os.makedirs(os.path.join(ICI, "captures"), exist_ok=True)
    ks = sys.argv[1:] or list(SCENARIOS)
    asyncio.run(main(ks))
