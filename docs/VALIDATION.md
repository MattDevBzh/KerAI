# Vérifier une livraison de KerAI Desktop

## Contrôler le projet en local

Utilise un clone propre avec Node.js 22.13 ou une version ultérieure compatible. Relève le commit avec `git rev-parse HEAD`, puis lance les commandes à la racine du dépôt.

```sh
npm ci
npx playwright install chromium
npm run check
npm run test:ui
npm run build:desktop
node scripts/verify-desktop.mjs
npm run test:desktop
npm run test:supervision
```

Le premier contrôle regroupe la vérification TypeScript, les tests et la compilation. Les tests Chromium et le lancement d’Electron contrôlent séparément l’interface et l’application autonome.

## Vérifier les paquets

1. Vérifie que la [CI générale](../.github/workflows/ci.yml) et le [workflow Desktop](../.github/workflows/desktop.yml) ont réussi sur le même commit de `main`. La CI teste aussi la compatibilité avec VS Code. L’extension reste locale au travail de vérification.
2. Contrôle les paquets Windows x64, macOS Apple Silicon et macOS Intel. Pour chaque architecture, compare `sourceCommit` et `version` de `BUILD.json` au commit et à `package.json`. Le workflow teste le binaire empaqueté. Sur Windows, il vérifie aussi l’installation, le redémarrage et la reprise de deux onglets avec un canal de test.
3. Vérifie les empreintes des trois constructions, puis [fusionne les manifestes macOS](TABS-AND-UPDATES.md#publication-dune-version). Confirme la présence de l’EXE, des deux DMG et des trois ZIP. Vérifie que les notes de version et le manifeste `SHA256SUMS` couvrent les fichiers à distribuer.
4. Télécharge les fichiers du brouillon, compare les empreintes avec les originaux et vérifie de nouveau le commit avant publication. Répète le contrôle sur la version publiée depuis un compte autorisé.

## Contrôler le téléchargement

Dans un dossier contenant les fichiers de la version et `SHA256SUMS`, lance `shasum -a 256 -c SHA256SUMS` sur Mac ou `sha256sum -c SHA256SUMS` sous Linux. Pour un seul installateur sous Windows, lance `Get-FileHash -Algorithm SHA256` suivi de son chemin et compare la valeur à la ligne correspondante.

[Installation et migration](DESKTOP.md) · [Vérifications fonctionnelles](STABILISATION-2X.md) · [Notes de version](releases/v3.2.0.md)
