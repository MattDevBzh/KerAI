---
name: "devops-azure-preflight"
description: "Choisir et interpréter les contrôles d’une infrastructure Azure Bicep, Terraform ou azd et de ses droits. Ignorer un pipeline sans changement de ressources ou de droits Azure."
license: "MIT"
metadata: {"upstream-author": "Microsoft", "upstream-commit": "5aa6e04819634ca4945ef57d6aa059eb4f5944e7", "reviewed-upstream-commit": "2863dac2d3dfe067dfa7cee58fc202dc2044fe16", "adaptation": "KerAI"}
---

Applique [les contrôles Azure](references/checks.md) seulement aux fichiers et ressources concernés. L’adaptation conserve les recettes et limites déjà relues ; l’amont 1.2.5 a été comparé le 8 décembre 2026.

Choisis les contrôles selon la stack réellement observée. Le plan du parcours KerAI est l’entrée ; aucun besoin d’imposer azure-prepare, un fichier .azure ou des scripts amont. Ce skill prépare des contrôles et interprète des preuves, sans lancer de déploiement.

Distingue syntaxe, validation distante, aperçu, application réelle et droits effectifs. Les sources et la licence Microsoft accompagnent cette adaptation. Ne télécharge et n’exécute aucun contenu amont à l’invocation.

Pour chaque effet prévu, distingue l’identité qui prépare ou lit le plan de celle qui appliquerait le changement. Associe opération, ressource, portée et preuve de droit disponible. Si le test et la production partagent un état Terraform, un registre ou une cible, explicite le risque et ce qui démontrerait l’isolation avant l’essai.
