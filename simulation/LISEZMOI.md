# Simulations

Banc d'essai de l'app sans téléphone : Chrome sans écran fait tourner la vraie page, avec un ARCore et une boussole simulés
(`world.js` : pièce, bruit du hit-test et de la carte de profondeur, flou aux bords, dérive et sauts du repère,
boussole bruitée, en retard, perturbée ou mal calibrée) et une horloge simulée.

- `python3 run.py` lance tous les scénarios (ou `python3 run.py base biais` pour quelques-uns), puis `python3 summary.py` affiche le tableau :
  écart du nord, écart des repères des solstices et équinoxes, erreur de détection des surfaces, sommets hors des surfaces réelles, écart de la tache.
- `node astro_dump.js && python3 astro_ref.py` compare la position du Soleil, le midi solaire et les entrées dans les signes avec astropy.

Il faut Python 3 avec `playwright` (et `astropy` pour l'astronomie). Pour utiliser un Chrome déjà installé : `CHROME=/chemin/vers/chrome python3 run.py`.
