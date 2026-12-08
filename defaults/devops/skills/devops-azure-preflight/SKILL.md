---
name: "devops-azure-preflight"
description: "Préparer ou relire les contrôles Bicep, Terraform, azd et RBAC d’un changement Azure ; ne s’active pas pour un simple pipeline sans IaC."
license: "MIT"
metadata: {"upstream-author": "Microsoft", "upstream-commit": "5aa6e04819634ca4945ef57d6aa059eb4f5944e7", "reviewed-upstream-commit": "2863dac2d3dfe067dfa7cee58fc202dc2044fe16", "adaptation": "KerAI"}
---

Applique [les contrôles Azure](references/checks.md) seulement aux fichiers et ressources concernés. L’adaptation conserve les recettes et limites déjà relues ; l’amont 1.2.5 a été comparé le 8 décembre 2026.

Choisis les contrôles selon la stack réellement observée. Le plan du parcours KerAI est l’entrée ; aucun besoin d’imposer azure-prepare, un fichier .azure ou des scripts amont. Ce skill prépare des contrôles et interprète des preuves, sans lancer de déploiement.

Distingue syntaxe, validation distante, aperçu, application réelle et droits effectifs. Les sources et la licence Microsoft accompagnent cette adaptation. Ne télécharge et n’exécute aucun contenu amont à l’invocation.
