# Paquets KerAI

## KerAI Desktop

La version **v2.11.0** reprend les pages de ton modèle PowerPoint, remplit leurs zones et tableaux modifiables et permet de contrôler le résultat avant l’export. Les optimisations de la [version 2.8.2](../docs/releases/v2.8.2.md) sont incluses.

| Système             | Téléchargement                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| Windows x64         | [Installateur EXE](https://github.com/MattDevBzh/KerAI/releases/download/v2.11.0/KerAI-2.11.0-win-x64.exe) |
| macOS Apple Silicon | [DMG arm64](https://github.com/MattDevBzh/KerAI/releases/download/v2.11.0/KerAI-2.11.0-mac-arm64.dmg)      |
| macOS Intel         | [DMG x64](https://github.com/MattDevBzh/KerAI/releases/download/v2.11.0/KerAI-2.11.0-mac-x64.dmg)          |

Les paquets macOS portent une signature ad hoc et sont distribués sans notarisation. L’installateur Windows est distribué sans signature publique. Gatekeeper ou SmartScreen peuvent afficher un avertissement. La mise à jour est automatique depuis la version Windows installée 2.7.0. Sur macOS, télécharge et installe le DMG.

Vérifie les fichiers téléchargés avec le [SHA256SUMS 2.11.0](https://github.com/MattDevBzh/KerAI/releases/download/v2.11.0/SHA256SUMS). Sur macOS, utilise `shasum -a 256` suivi du chemin du fichier. Sur Windows, utilise `Get-FileHash -Algorithm SHA256` suivi du chemin.

[Installer et migrer ses données](../docs/DESKTOP.md) · [Notes de version](../docs/releases/v2.11.0.md) · [Version 2.11.0](https://github.com/MattDevBzh/KerAI/releases/tag/v2.11.0)

## Extension Feature Studio pour VS Code

Pour préparer l’import dans KerAI Desktop, installe le paquet de transition dans ton profil VS Code d’origine. Recharge VS Code et lance la commande **Feature Studio : exporter les préférences vers KerAI Desktop**. [VSIX de transition](https://github.com/MattDevBzh/KerAI/releases/download/v2.11.0/feature-studio-2.11.0.vsix) · [Procédure d’import](../docs/DESKTOP.md#importer-depuis-feature-studio)

Les anciennes versions de l’extension sont disponibles dans l’historique GitHub. Utilise **Extensions → Installer à partir du VSIX…**, puis recharge la fenêtre. Les paquets et le `SHA256SUMS` suivis dans ce dossier concernent les versions historiques jusqu’à la v1.1.1. [Releases GitHub historiques](https://github.com/MattDevBzh/KerAI/releases)

Pour reconstruire le VSIX depuis les sources, utilise `npm run package`. Le `SHA256SUMS` d’une release couvre les fichiers distribués pour cette release. Un paquet construit localement peut avoir une autre empreinte.
