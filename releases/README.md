# Paquets KerAI

## KerAI Desktop

La version **v1.43.0** est disponible pour Windows x64 avec les Canvas. Les téléchargements macOS restent ceux de la préversion **v1.42.6-desktop.1**.

| Système             | Téléchargement                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Windows x64         | [Installateur EXE](https://github.com/MattDevBzh/KerAI/releases/download/v1.43.0/KerAI-1.43.0-win-x64.exe) |
| macOS Apple Silicon | [DMG arm64](https://github.com/MattDevBzh/KerAI/releases/download/v1.42.6-desktop.1/KerAI-1.42.6-desktop.1-mac-arm64.dmg)      |
| macOS Intel         | [DMG x64](https://github.com/MattDevBzh/KerAI/releases/download/v1.42.6-desktop.1/KerAI-1.42.6-desktop.1-mac-x64.dmg)          |

Les paquets macOS portent une signature ad hoc et sont distribués sans notarisation. L’installateur Windows est distribué sans signature publique. Gatekeeper ou SmartScreen peuvent afficher un avertissement. Cette préversion se met à jour manuellement depuis GitHub.

Vérifie les fichiers téléchargés avec le [SHA256SUMS Windows 1.43.0](https://github.com/MattDevBzh/KerAI/releases/download/v1.43.0/SHA256SUMS) ou le [SHA256SUMS macOS](https://github.com/MattDevBzh/KerAI/releases/download/v1.42.6-desktop.1/SHA256SUMS). Sur macOS, utilise `shasum -a 256` suivi du chemin du fichier. Sur Windows, utilise `Get-FileHash -Algorithm SHA256` suivi du chemin.

[Installer et migrer ses données](../docs/DESKTOP.md) · [Notes de version Windows](../docs/releases/v1.43.0.md) · [Version Windows](https://github.com/MattDevBzh/KerAI/releases/tag/v1.43.0)

## Extension Feature Studio pour VS Code

Pour préparer l’import dans KerAI Desktop, installe le paquet de transition dans ton profil VS Code d’origine. Recharge VS Code et lance la commande **Feature Studio : exporter les préférences vers KerAI Desktop**. [VSIX de transition](https://github.com/MattDevBzh/KerAI/releases/download/v1.42.6-desktop.1/KerAI-transition-1.42.6.vsix) · [Procédure d’import](../docs/DESKTOP.md#importer-depuis-feature-studio)

Les anciennes versions de l’extension sont disponibles dans l’historique GitHub. Utilise **Extensions → Installer à partir du VSIX…**, puis recharge la fenêtre. Les paquets et le `SHA256SUMS` suivis dans ce dossier concernent les versions historiques jusqu’à la v1.1.1. [Releases GitHub historiques](https://github.com/MattDevBzh/KerAI/releases)

Pour reconstruire le VSIX depuis les sources, utilise `npm run package`. Le `SHA256SUMS` d’une release couvre les fichiers distribués pour cette release. Un paquet construit localement peut avoir une autre empreinte.
