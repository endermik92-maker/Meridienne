# Méridienne AR, version web

Un site sans installation : on scanne un QR code, le téléphone filme la pièce et la méridienne de Saint-Sulpice apparaît, avec les signes du zodiaque et la tache de soleil. Le téléphone joue le rôle de l'œilleton.

## Mettre le site en ligne

Le site est autonome : il ne charge rien d'extérieur (polices et générateur de QR code sont inclus), n'a pas de serveur à faire tourner et n'envoie aucune donnée. Il suffit de copier le dossier entier (`index.html`, `app.js`, `wmm.js`, `qrcode.js` et le dossier `fonts`) chez n'importe quel hébergeur, et de le changer d'hébergeur quand tu veux.

Une seule exigence : une adresse en `https://` avec un vrai certificat. Sans elle, le téléphone bloque la caméra, la boussole et le GPS. Une adresse locale du type `http://192.168…` ou un certificat « auto-signé » ne suffisent pas.

**Option 1, ton propre nom de domaine chez un hébergeur web classique**
1. Avec un hébergement mutualisé (la plupart incluent le https gratuit), envoie le dossier par FTP ou SFTP dans le répertoire web, par exemple dans `www/meridienne/`.
2. Active le certificat https dans l'espace client de l'hébergeur si ce n'est pas automatique.
3. L'adresse devient `https://ton-domaine.fr/meridienne/`.

**Option 2, GitHub Pages (gratuit)**
1. Crée un dépôt public sur github.com, puis « Add file » → « Upload files » et dépose tout le contenu du dossier.
2. Dans « Settings » → « Pages », choisis la branche `main` et le dossier `/ (root)`, puis « Save ».
3. L'adresse est `https://<ton-compte>.github.io/<nom-du-dépôt>/`.

**Option 3, ta propre machine (serveur, Raspberry Pi, ordinateur toujours allumé)**
1. Installe Caddy (https://caddyserver.com) : il obtient et renouvelle seul le certificat https.
2. Il faut un nom de domaine qui pointe vers la machine et les ports 80 et 443 ouverts. Avec une connexion à la maison, un nom gratuit de DNS dynamique convient.
3. Adapte `Caddyfile.exemple` (nom de domaine, chemin du dossier) puis lance `caddy run --config Caddyfile.exemple`.

Netlify ou Cloudflare Pages fonctionnent aussi, mais ne sont pas nécessaires.

## Le QR code

Ouvre l'adresse du site sur un ordinateur : la page affiche un grand QR code qui renvoie vers elle-même. Il suffit de le projeter ou de l'imprimer.

## Sur le téléphone

**Android avec Chrome** : réalité augmentée complète. **Brave ne convient pas** : il bloque la boussole et les capteurs de mouvement pour tous les sites, donc le nord ne peut pas être trouvé ; la page le détecte et propose « Ouvrir dans Chrome ». Le téléphone doit gérer ARCore (application « Services Google Play pour la RA », liste des appareils : https://developers.google.com/ar/devices).
1. À l'accueil, autoriser la position. Faire deux ou trois « 8 » avec le téléphone (calibration de la boussole), puis le tenir immobile une seconde et toucher « Lancer la réalité augmentée ». Si Chrome coupe la boussole pendant la réalité augmentée, l'app garde la mesure prise juste avant le lancement, d'où l'immobilité.
2. Balayer doucement le sol jusqu'à voir l'anneau blanc.
3. Tenir le téléphone à l'endroit voulu pour l'œilleton, dans n'importe quelle direction, puis toucher « Poser la méridienne » (ou l'écran).
4. Regarder le long de la ligne : les murs, y compris ceux de biais, les marches, les tables et les reliefs sont détectés au fur et à mesure. Un objet réel placé devant la ligne la masque, comme une vraie tache de lumière.

Une fois posée, la méridienne est accrochée à la pièce (ancre ARCore) : sa place, sa forme et son orientation ne bougent plus. Si le téléphone perd ses repères (objectif masqué, geste brusque, pièce trop sombre), la ligne disparaît et le message « Repère perdu » s'affiche ; il suffit de filmer à nouveau la pièce pour qu'elle revienne au même endroit.

**Le nord est toujours trouvé par l'app, jamais par l'utilisateur.** La direction dans laquelle on tient le téléphone n'a aucune influence : le téléphone ne donne que la place de l'œilleton. Le nord vient de la boussole du téléphone, corrigée de la déclinaison magnétique (modèle mondial WMM2025 : environ +2,1° à Paris en 2026). Les mesures prises pendant que le téléphone tourne vite sont écartées, les autres sont moyennées par endroit de la pièce et par direction visée, ce qui écarte un coin perturbé par du métal. Le nord est mesuré pendant le balayage, avant la pose ; **une fois posée, la ligne ne pivote plus**. Elle n'est recalée, en une fois et avec un message, que dans quatre cas : après des « 8 » de calibration (l'app les demande si la boussole semble mal calibrée), quand la boussole revient en direct après le lancement, quand la position GPS arrive après la pose (déclinaison), ou une seule fois si les mesures prises à plusieurs endroits de la pièce s'accordent sur un nord différent d'au moins 4° (métal près de l'endroit de la pose). Si le téléphone ne donne aucun nord, l'app n'affiche rien plutôt qu'une ligne fausse, et le dit.

La tache de soleil et les repères tiennent compte de la réfraction de l'atmosphère, comme sur une vraie méridienne.

Ce que l'on voit :
- **la ligne** : un fin filet de laiton, comme celui de Saint-Sulpice, avec de simples traits aux solstices, aux équinoxes et à l'entrée de chaque signe ; les signes sont gravés à côté, et celui du moment s'éclaire ; un petit cercle orange marque le jour ;
- **l'œilleton** : le petit disque doré, en l'air, là où était l'objectif du téléphone quand on a posé la méridienne, avec son fil à plomb pointillé jusqu'au sol ;
- **le Soleil** : le disque orange, dans sa vraie direction vue depuis l'œilleton (il reste visible même derrière un mur, puisqu'il est dans le ciel), relié à l'œilleton par l'axe de la lumière ; quand il est hors de l'écran, une pastille orange au bord indique de quel côté se tourner. La nuit, il reste affiché, voilé, sous l'horizon (on le voit « à travers » le sol) ; le badge indique « Soleil couché » et un message donne l'heure du lever. Pour voir la tache de jour à n'importe quelle heure : horloge, puis « Midi solaire » ;
- **la tache de lumière** : le disque blanc sur le sol ou le mur, là où la lumière passée par l'œilleton arrive (de jour seulement) ; elle avance avec l'heure, et à midi solaire elle se pose sur la ligne, au repère du jour. Si la surface n'a pas encore été vue, l'axe de la lumière continue au-delà de l'œilleton en s'effaçant.

Sur un mur, un sol, un dessus de table ou une marche, la ligne est rendue parfaitement droite : les mesures sont regroupées par surface et ajustées sur une droite ; un point de mesure isolé et bruité (au ras d'une arête, par exemple) est ramené sur la droite, et un point à moins de 2,5 cm du sol est posé exactement sur le sol.

**iPhone (Safari) et autres navigateurs** : mode boussole. Safari ne donne pas accès à la réalité augmentée du web, donc :
- le sol est supposé plat, 1,40 m sous le téléphone (réglable dans Réglages) ;
- les murs se placent à la main : Réglages → « Ajouter un mur », puis viser deux points du pied du mur.

## Si le message « Chrome coupe la boussole » apparaît

Chrome met les capteurs du téléphone en pause dès que la page n'est plus au premier plan, ce qui semble être le cas pendant la réalité augmentée. L'app reprend alors le nord mesuré juste avant le lancement, à condition que le téléphone soit resté immobile entre la dernière mesure et l'apparition de l'image. Sinon, elle affiche ce message avec la raison (téléphone en mouvement, téléphone tourné de tant de degrés, délai) et un bouton **Relancer** : un seul toucher quitte la réalité augmentée, reprend la boussole et relance. Il suffit de garder le téléphone immobile jusqu'à ce que l'image réapparaisse.

Sur l'accueil, la ligne « Boussole : prête ✓ » confirme que le navigateur transmet bien la boussole. Si elle indique « aucune donnée », il faut autoriser les capteurs de mouvement du site dans Chrome : ⋮ → Paramètres → Paramètres des sites → Capteurs de mouvement.

## Réglages utiles

- **Horloge** : simuler une date et une heure. « Midi solaire » fait tomber la tache sur la ligne, pratique la nuit ou par temps gris.
- **Réglages → Ajustement fin du nord (facultatif)** : rien à faire en temps normal. Sert seulement à caler la ligne au degré près sur une vraie méridienne, par exemple la ligne de laiton de Saint-Sulpice, car à l'intérieur une boussole peut être déviée par le métal.
- Ajouter `?debug` à la fin de l'adresse affiche l'état : source du nord (boussole ou mesure avant lancement), nombre de mesures de boussole reçues sur l'accueil et pendant la réalité augmentée, résultat de la reprise du nord au lancement, déclinaison, ancre, suivi, carte de profondeur, murs détectés.
- Ajouter `?mode=boussole` force le mode boussole sur Android.

## Limites connues

- Pas de détection automatique des murs sur iPhone.
- La précision du nord est celle de la boussole du téléphone : en général un ou deux degrés, davantage près d'une grosse masse de métal ou si la boussole n'a pas été calibrée. Un degré d'erreur décale le repère d'hiver d'environ 8 cm à 4,4 m.
- Un mur blanc très lisse peut n'être vu qu'au moment où on le filme ; avant, la ligne passe « à travers », mais cette partie reste cachée par le mur à l'écran.
- Si ARCore ne retrouve pas la pièce après une perte de repères (on s'est trop éloigné, la lumière a changé), la ligne reste cachée : Réglages → « Reposer ».
- Cette version a été vérifiée avec un ARCore simulé réaliste (bruit du hit-test et de la carte de profondeur, flou aux bords des objets, dérive et sauts du repère, boussole bruitée, en retard, perturbée ou mal calibrée) dans une trentaine de situations : mur droit, mur en biais, obélisque, estrade, table, pilier devant la ligne, mur lisse, paysage, hémisphère sud, équateur, Tromsø, relances. Erreur typique des repères : 1 à 4 cm, venant surtout du nord de la boussole. Elle doit encore être essayée sur de vrais téléphones.

## Fichiers

- `index.html` : accueil, QR code et interface par-dessus la caméra.
- `app.js` : position du Soleil, géométrie de la méridienne, détection des surfaces, rendu WebGL.
- `wmm.js` : déclinaison magnétique (World Magnetic Model 2025 de la NOAA, domaine public, valable jusqu'en 2030).
- `qrcode.js` : génération du QR code (bibliothèque de Kazuhiko Arase, licence MIT).
- `fonts/` : polices Inter et Cormorant Garamond (licence SIL Open Font License, fichiers de licence inclus).
- `Caddyfile.exemple` : configuration d'exemple pour l'option 3.
