# Essai en séance : du bureau A2-05 à une salle de l'étage 2

**Version :** 5.1.1 · **Public :** le professeur (essai libre) et l'équipe (préparation)

Un vrai trajet, que le professeur peut faire seul : départ de **son bureau
(A2-05)**, arrivée dans une salle du **même étage**. Le PC reste au bureau et
montre, dans la vue 3D, un personnage qui marche avec le téléphone ; le
téléphone, en réalité augmentée (WebXR, rendu WebGPU), envoie sa position et
reçoit les consignes.

## 1. Les trajets prêts

| Trajet | Distance | Lien à ouvrir **sur le PC** |
|---|---|---|
| **A2-05 → A2-20** (petit local, 13 m²) | 26 m, ≈ 1 min | <https://indoor-wayfinder-lyart.vercel.app/?depart=A2-05&destination=A2-20> |
| **A2-05 → A2-12** (salle de cours, 69 m², QR au mur disponible : `docs/qr-codes/A2-12.png`) | 24 m, ≈ 1 min | <https://indoor-wayfinder-lyart.vercel.app/?depart=A2-05&destination=A2-12> |
| A2-05 → A2-15 (salle de cours, 67 m², trajet plus long) | 42 m, ≈ 1 min 30 | <https://indoor-wayfinder-lyart.vercel.app/?depart=A2-05&destination=A2-15> |

Le premier trajet A2-05 → A2-20 : sortir du bureau, tourner à droite,
environ 12 m dans le couloir (nord-ouest), puis 6 m vers l'ouest jusqu'à la
porte du local.

## 2. La veille (l'équipe)

1. **Vérifier que « A2-05 » de l'application est bien la porte du bureau.**
   Les numéros de salles viennent de l'import des plans (numérotés dans le
   sens horaire, `src/scripts/tools/import-plans.mjs`) et n'ont pas tous été
   relevés sur place. Ouvrir le lien sur le PC, choisir *Visite 3D*, et
   comparer la porte affichée (plaque « A2-05 ») à la vraie. Si ce n'est pas
   la bonne, choisir dans le menu *Départ* le local qui correspond et noter
   son numéro ici.
2. **Tester le relais sur le Wi-Fi de l'école depuis le bureau** : sur le
   PC, *Relier un téléphone* doit afficher « Relais prêt ». Le relais passe
   par les ports 8084 (EMQX) ou 8884 (HiveMQ). S'ils sont bloqués, mettre le
   PC et le téléphone sur un **partage de connexion 4G**.
3. **Téléphone** : suivre [demo-phone-setup.md](demo-phone-setup.md)
   (Chrome à jour, ARCore, `chrome://flags/#webxr-webgpu-binding`).
   Avant l'essai : Chrome → ⋮ → Paramètres → Paramètres des sites →
   *indoor-wayfinder-lyart.vercel.app* → **Effacer les données** (pour être
   sûr d'avoir la dernière version).
4. Ouvrir les liens sur le **lien Vercel** (pas en local) : le QR de
   jumelage reprend l'adresse de la page du PC.

### Variante : placé par la plaque de la porte (v4.7.0)

Sur le téléphone, **Scanner**, puis viser la plaque « A2-05 » du bureau à
1 m environ : « Vous êtes ici : Local A2-05 ». À essayer la veille sur la
vraie plaque (taille, reflets) ; le lecteur se charge une fois (connexion).

### Variante : le téléphone seul, placé par un QR code

Sur n'importe quel écran : choisir le départ **Local A2-05** (et la
destination), puis **QR** dans la pastille *Départ* : le QR code du bureau
s'affiche (ou s'imprime avec *Imprimer pour la porte*). Le téléphone le
scanne (appareil photo ou *Scanner* dans l'application) : il est placé au
bureau, destination choisie, prêt pour **Guidage**.

## 3. Le déroulé (le professeur)

1. **PC** (dans le bureau) : ouvrir le lien du trajet, puis sur la carte du
   trajet **Relier un téléphone (AR)**. Un QR code s'affiche. (Ou, sans lien :
   menu ☰ → **Relier un téléphone**, puis choisir le départ et la
   destination sur le téléphone, v5.1.0.)
2. **Téléphone** : scanner le QR (appareil photo). La page « Téléphone relié
   au PC » s'ouvre ; elle affiche le départ et la destination.
3. **PC** : la vue passe en troisième personne sur un **personnage** debout
   dans l'encadrement de la porte du bureau, dos à la salle, face au
   couloir, avec une **flèche au sol**.
4. **Téléphone** : *Démarrer la réalité augmentée*, autoriser la caméra.
   Se mettre **exactement comme le personnage** : dans la porte, dos au
   bureau, téléphone tenu droit devant soi.
5. Bouger doucement le téléphone une seconde, viser le sol : le bouton
   passe de « Bougez doucement le téléphone… » à **Je suis au départ —
   auto dans 3 s**. Le toucher, ou attendre : le départ se fait seul
   (v4.7.1 ; au plus ~9 s après le démarrage, même si le sol n'est pas
   vu). Sur le PC, la vue passe en **première personne** et suit le
   téléphone ; **🧍 Voir le personnage** le montre de dos (v5.1.1).
   Si « Le PC ne répond pas » : la page du PC doit rester ouverte et
   visible (pas en veille), puis toucher le bouton à nouveau.
6. **Marcher** normalement, téléphone devant soi. Sur la caméra : la
   **flèche 3D**, les **chevrons au sol** et l'**épingle verte** de la
   destination (v4.6.0) ; la consigne (« 12 m · Légèrement à gauche »), le
   local traversé et les mètres restants. Le personnage du PC avance et
   tourne avec lui, à l'échelle 1, avec la même flèche ; à chaque virage,
   « ✓ Étape n/3 atteinte » sur les deux (le téléphone vibre).
7. À l'arrivée devant la porte : « **Arrivé : Local A2-20** » sur le
   téléphone, « Vous êtes arrivé » sur le PC.
8. Si la direction dérive en chemin : se tourner dans l'axe du couloir et
   toucher **Recaler**.

**Qui regarde le PC ?** Il reste au bureau pendant la marche : soit une
personne reste devant, soit on porte l'ordinateur portable. Laisser
**l'onglet du PC au premier plan** (un onglet caché ne calcule plus les
consignes envoyées au téléphone).

## 4. Ce que l'essai montre (WebXR)

- Session `immersive-ar` demandée au toucher, rendu **WebGPU**
  (`XRGPUBinding`), suivi **illimité (unbounded)** en 6 degrés de liberté.
- Capteurs affichés sur la caméra : sol (hit-test), murs (plans), distance
  devant (profondeur), lumière estimée, boussole.
- Jumeau numérique : la pose du téléphone (10 par seconde) pilote la vue 3D
  du PC, qui renvoie la consigne, le local et l'étage.

## 5. Mesuré avant l'essai (téléphone simulé, relais réel)

| Mesure | Résultat |
|---|---|
| Trajet A2-05 → A2-20 depuis la porte | arrivée détectée, fin à 1 mm du point d'arrivée |
| Distance marchée → distance parcourue en 3D | 22,16 m → 22,12 m |
| Messages perdus par le relais à 15 poses/s | 22 % (trous de 0,4 s) → passé à **10 poses/s : 0 %** |
| Reconnexion après coupure du relais | automatique, en 2,5 s |

## 6. En cas de problème

| Ce qu'on voit | Que faire |
|---|---|
| « Relais injoignables » | Partage 4G pour le PC et le téléphone ; la liaison repart seule (essai toutes les 2 s) |
| « Lien avec le PC perdu — reconnexion… » | Attendre quelques secondes (reconnexion automatique) |
| Le bouton reste sur « Bougez doucement le téléphone… » | Viser le sol à 1–2 m, éviter un mur blanc uni, plus de lumière |
| « Suivi perdu » sur le PC | Le marcheur attend ; continuer lentement, le suivi revient |
| La vue 3D part en biais | Face au couloir → **Recaler** |
| AR indisponible sur le téléphone | Voir [demo-phone-setup.md](demo-phone-setup.md) (flag WebGPU, ARCore) |
