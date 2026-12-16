# Préparer le téléphone de démo (AR WebGPU)

**Version :** 5.0.0 · **Public :** l'équipe, avant chaque test terrain et avant la soutenance

L'AR de l'application est rendue en **WebGPU** (exigence du superviseur) :
la session `immersive-ar` est demandée avec la fonctionnalité `webgpu`, et
Three.js r187 dessine dans une couche `XRGPUBinding`. Chaque maillon doit
fonctionner sur le téléphone. La page **`diagnostic.html`** les vérifie tous.
Pour l'ouvrir : menu ☰ → **Diagnostic AR**.

## 1. Réglages (une seule fois par téléphone)

| # | Étape | Comment vérifier |
|---|---|---|
| 1 | Mettre **Chrome** à jour (Play Store) | Diagnostic : « Chrome sur Android » ✓ |
| 2 | Installer / mettre à jour **Google Play Services for AR** (Play Store) | « Session immersive-ar (ARCore) » ✓ |
| 3 | Ouvrir `chrome://flags/#webxr-webgpu-binding` → **Enabled** → **Relaunch** | « Liaison WebXR ↔ WebGPU » ✓ |
| 4 | Ouvrir l'application **en HTTPS** (lien Vercel / GitHub Pages) | « Connexion HTTPS » ✓ |
| 5 | Autoriser la **caméra** pour le site (cadenas → Autorisations) | « Autorisation caméra » ✓ |
| 6 | Laisser l'application se charger en entier : « ✓ Application gardée sur l'appareil » s'affiche (sinon **recharger une fois**) | « Fichiers en cache pour le hors-ligne » ✓ |
| 6 bis | **Installer l'application** : menu ☰ → **Installer l'application** | Icône sur l'écran d'accueil ; appui long : **Sortie de secours** et **Scanner** |
| 7 | Désactiver l'**économie d'énergie** et mettre la luminosité au maximum | Fluidité du test AR ≥ 24 img/s |
| 8 | **Calibrer la boussole** (geste en 8) | « Boussole en direct » ≥ 5 mesures/s |

> Le lien `chrome://flags/...` ne peut pas s'ouvrir depuis une page web : le
> diagnostic propose un bouton **Copier l'adresse** à coller dans la barre
> d'adresse.

## 1 bis. Laboratoire WebXR (étape 0 : ce que le téléphone sait faire)

Menu ☰ → **Laboratoire WebXR** (`xr-lab.html`). Pour les fonctions encore en
incubation dans Chrome, activez aussi `chrome://flags/#webxr-incubations` →
**Enabled** → **Relaunch**.

1. Vérifiez les prérequis (tout en vert), puis touchez **Démarrer la réalité
   augmentée** : une session `immersive-ar` (rendu WebGPU obligatoire) demande
   toutes les fonctions WebXR à la fois.
2. Sans limite de temps, suivez la liste « À faire » sur la caméra (elle se
   coche toute seule). Restez à **1–2 m** de ce que vous visez : en AR la
   caméra garde une mise au point fixe, rien n'est net à moins de 50 cm.
   - **Sol** : visez-le à 1–2 m (teinte verte, une ancre se pose) ;
   - **Mur** : visez un mur avec des détails (porte, affiche ; un mur tout
     blanc est difficile) et bougez doucement le téléphone de gauche à droite
     pendant 5 s ;
   - **Profondeur** : visez un meuble, une porte ou une personne à 1–2 m ;
   - **Image** : sur le PC, **Afficher en plein écran** sous la carte repère,
     puis visez l'écran à 50 cm–1 m, sans bouger, 2–3 s (teinte bleue).
   Le détail de chaque fonction et la pose 6-DoF sont sous « Détail ».
3. **Terminer et voir le bilan** : une ligne par fonction (✓ fonctionne, !
   accordée sans résultat, ✕ refusée) avec la correction à faire.
4. **Copier le rapport** et envoyez-le à l'équipe : il décide des fonctions
   utilisées dans l'étape suivante (lien PC ↔ téléphone).

Si la requête complète est refusée, touchez à nouveau le bouton : le
laboratoire essaie une requête plus simple (sans les fonctions en incubation,
puis de base).

## 2. Tests en direct (dans le diagnostic)

1. **Tester caméra + QR** : montrez un QR imprimé (`docs/qr-codes.html`) à
   30–50 cm. Attendu : QR lu en moins de 3 s.
2. **Tester la boussole** : téléphone à plat, tournez lentement.
3. **Lancer le test AR réel (60 s, ou « Arrêter le test » avant)** : visez le sol du couloir et bougez
   lentement. L'écran se **teinte en vert** quand le sol est détecté. Attendu :
   - suivi ≥ 90 %, sol trouvé en moins de 5 s, ancre **ok** ;
   - fluidité ≥ 24 img/s (idéalement ~30) ;
   - fonctions : `webgpu, hit-test, local-floor, anchors, dom-overlay`.
4. Le verdict en haut doit indiquer **« AR WebGPU fonctionnelle : prêt pour la démo »**.
5. **Copier le rapport** et le coller dans le journal de test ci-dessous.

## 3. Le jour de la soutenance

- [ ] Deux téléphones préparés (principal + secours), chargés à 100 %.
- [ ] Diagnostic vert sur les deux, le matin même (une mise à jour de Chrome
      peut réinitialiser le flag).
- [ ] Application ouverte une fois en ligne (cache hors ligne prêt) et
      installée sur les deux téléphones.
- [ ] QR codes imprimés (menu ☰ → **Cartes QR à imprimer**) et fixés sur
      l'étage de démo.
- [ ] Vidéo de secours de l'AR enregistrée sur le téléphone.

## 4. Journal de test

| Date | Téléphone | Chrome | Verdict | Img/s | Sol trouvé en | Remarques |
|---|---|---|---|---|---|---|
| | | | | | | |

### Essais de la version 5.0.0 sur le téléphone

Vérifiés seulement dans Chrome sur PC : à refaire sur le téléphone de démo.

| Essai | Attendu | Résultat |
|---|---|---|
| Menu ☰ → **Installer l'application** | La fenêtre de Chrome s'ouvre ; une fois installée, l'entrée disparaît | |
| Appui long sur l'icône → **Scanner** | L'application s'ouvre directement sur le scan | |
| Appui long sur l'icône → **Sortie de secours** | Itinéraire rouge vers la sortie la plus proche (ou le scan si la position est inconnue) | |
| Mode avion, application ouverte | Étiquette **Hors ligne** ; plan, itinéraires et sortie de secours marchent | |
| Mode avion, **Relier un téléphone** | Message « Hors ligne : la liaison … passe par Internet » | |
| Réseau revenu | « De nouveau en ligne » | |
| Mode caméra : **Quitter**, puis rouvrir | La caméra se rouvre (échoue dans Chrome sans écran avec sa fausse caméra) | |
| Mode caméra devant une carte QR du trajet | La position repart de la carte lue | |
| **Visite de plusieurs lieux** (3 lieux) | Ordre calculé ; chaque arrivée lance le lieu suivant | |
| Rouvrir l'application après un trajet | Bandeau « Dernière position » : **Continuer** / **Rescanner** | |
