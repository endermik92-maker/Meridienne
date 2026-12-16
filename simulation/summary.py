import json, sys, os
d = json.load(open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'resultats.json')))
print(f"{'scénario':24s} {'quand':18s} {'phase':10s} {'nord°':>6s} {'repères max cm':>14s} {'détect p90 cm':>13s} {'hors surf cm':>12s} {'tache cm':>8s} {'mur écart cm':>12s} {'mur coude°':>10s}  remarques")
for r in d:
    if 'crash' in r: print(r['key'], 'PLANTAGE', r['crash']); continue
    for e in r['evals']:
        rep = [v for v in (e.get('reperes') or {}).values() if v is not None]
        f = lambda v, k=100: ('%.1f' % (v * k)) if isinstance(v, (int, float)) else '-'
        rem = []
        if e.get('perdu'): rem.append('perdu')
        if e.get('phase') not in ('xr-posed', 'fb-run'): rem.append((e.get('msg') or '')[:150])
        if e.get('fbNord') is False: rem.append('pas de nord')
        print(f"{r['key'][:24]:24s} {e['quand'][:18]:18s} {e.get('phase','')[:10]:10s} {f(e.get('ecartNord'),1):>6s} {f(max(rep)) if rep else '-':>14s} {f(e.get('detP90')):>13s} {f(e.get('horsSurfMax')):>12s} {f(e.get('ecartTache')):>8s} {f(e.get('rectiMur')):>12s} {f(e.get('coudeMur'), 1):>10s}  {' '.join(rem)}")
    errs = [x for x in r.get('errs', []) if 'InvalidStateError' not in x]
    if errs: print('   ERREURS', errs[:3])
