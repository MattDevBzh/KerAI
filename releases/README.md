# Paquets KerAI

## KerAI Desktop

**Compatible exclusivement avec GitHub Copilot.** Les agents utilisent GitHub Copilot CLI.

Dans la **v3.2.0**, prépare plusieurs sessions avec le Superviseur, suis leur avancement dans Supervision et ouvre Mon atelier pour examiner une intervention. [Guide de supervision](../docs/KERAI-V3.md)

| Système             | Téléchargement                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| Windows x64         | [Installateur EXE](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/KerAI-3.2.0-win-x64.exe) |
| macOS Apple Silicon | [DMG arm64](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/KerAI-3.2.0-mac-arm64.dmg)      |
| macOS Intel         | [DMG x64](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/KerAI-3.2.0-mac-x64.dmg)          |

**Le téléchargement est public, sans connexion à GitHub.** Pour travailler avec les agents, il te faut [Git, GitHub Copilot CLI et un compte avec accès à Copilot](../docs/DESKTOP.md#outils-requis). Ferme KerAI avant de lancer une mise à jour manuelle.

Les paquets macOS portent une signature ad hoc et sont distribués sans notarisation. L’installateur Windows est distribué sans signature publique. Gatekeeper ou SmartScreen peuvent afficher un avertissement.

Vérifie les fichiers téléchargés avec le [SHA256SUMS 3.2.0](https://github.com/MattDevBzh/KerAI/releases/download/v3.2.0/SHA256SUMS). Sur macOS, utilise `shasum -a 256` suivi du chemin du fichier. Sur Windows, utilise `Get-FileHash -Algorithm SHA256` suivi du chemin.

[Installer et migrer ses données](../docs/DESKTOP.md) · [Notes de version](../docs/releases/v3.2.0.md) · [Version 3.2.0](https://github.com/MattDevBzh/KerAI/releases/tag/v3.2.0)

## Extension Feature Studio pour VS Code

Tu peux [importer les sessions dans KerAI Desktop](../docs/DESKTOP.md#importer-depuis-feature-studio) directement depuis le stockage du profil VS Code d’origine.

Pour construire l’extension depuis un clone à jour de la branche `main`, utilise Node.js **22.13+** et npm. Exécute ces commandes à la racine du dépôt.

```sh
npm ci
npm run package
```

Dans VS Code **1.110+**, ouvre **Extensions → … → Installer à partir du VSIX…**, sélectionne le fichier `feature-studio-<version>.vsix` produit dans `releases/`, puis recharge la fenêtre. Pour exporter les préférences et les sélections de tes vues, utilise le profil d’origine et la commande **Feature Studio : exporter les préférences vers KerAI Desktop**.

Le fichier `SHA256SUMS` couvre les téléchargements Desktop. Un VSIX construit sur ton poste a sa propre empreinte.
