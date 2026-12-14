# Paquets KerAI

## KerAI Desktop

La version **v2.8.2** accélère le démarrage et le changement de projet. La recherche reste disponible pendant les réponses de Copilot. La relecture des grandes PR est incluse.

| Système             | Téléchargement                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| Windows x64         | [Installateur EXE](https://github.com/MattDevBzh/KerAI/releases/download/v2.8.2/KerAI-2.8.2-win-x64.exe) |
| macOS Apple Silicon | [DMG arm64](https://github.com/MattDevBzh/KerAI/releases/download/v2.8.2/KerAI-2.8.2-mac-arm64.dmg)      |
| macOS Intel         | [DMG x64](https://github.com/MattDevBzh/KerAI/releases/download/v2.8.2/KerAI-2.8.2-mac-x64.dmg)          |

Les paquets macOS portent une signature ad hoc et sont distribués sans notarisation. L’installateur Windows est distribué sans signature publique. Gatekeeper ou SmartScreen peuvent afficher un avertissement. La mise à jour est automatique depuis la version Windows installée 2.7.0. Sur macOS, télécharge et installe le DMG.

Vérifie les fichiers téléchargés avec le [SHA256SUMS 2.8.2](https://github.com/MattDevBzh/KerAI/releases/download/v2.8.2/SHA256SUMS). Sur macOS, utilise `shasum -a 256` suivi du chemin du fichier. Sur Windows, utilise `Get-FileHash -Algorithm SHA256` suivi du chemin.

[Installer et migrer ses données](../docs/DESKTOP.md) · [Notes de version](../docs/releases/v2.8.2.md) · [Version 2.8.2](https://github.com/MattDevBzh/KerAI/releases/tag/v2.8.2)

## Extension Feature Studio pour VS Code

Pour préparer l’import dans KerAI Desktop, installe le paquet de transition dans ton profil VS Code d’origine. Recharge VS Code et lance la commande **Feature Studio : exporter les préférences vers KerAI Desktop**. [VSIX de transition](https://github.com/MattDevBzh/KerAI/releases/download/v2.8.2/feature-studio-2.8.2.vsix) · [Procédure d’import](../docs/DESKTOP.md#importer-depuis-feature-studio)

Les anciennes versions de l’extension sont disponibles dans l’historique GitHub. Utilise **Extensions → Installer à partir du VSIX…**, puis recharge la fenêtre. Les paquets et le `SHA256SUMS` suivis dans ce dossier concernent les versions historiques jusqu’à la v1.1.1. [Releases GitHub historiques](https://github.com/MattDevBzh/KerAI/releases)

Pour reconstruire le VSIX depuis les sources, utilise `npm run package`. Le `SHA256SUMS` d’une release couvre les fichiers distribués pour cette release. Un paquet construit localement peut avoir une autre empreinte.
