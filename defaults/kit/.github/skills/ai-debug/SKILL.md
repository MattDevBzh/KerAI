---
name: "ai-debug"
description: "Diagnostiquer un bug, un test rouge ou une panne par reproduction et hypothèses réfutables avant de proposer la correction."
---


# Diagnostic causal

Note attendu, observé, fréquence, environnement et dernière version connue correcte. Lis l’erreur complète utile et les changements récents. Consulte la carte du dépôt .ai/project.md si présente et le [journal de diagnostic](../../../templates/debug.md).

Construis la plus petite reproduction qui distingue le défaut d’une erreur de fixture ou d’environnement. Exécute-la seulement si le rôle et la session autorisent cette commande ; sinon indique précisément la preuve manquante. Pour un parcours dépendant de l’historique, conserve état initial, identités et paramètres.

Formule quelques hypothèses concurrentes. Pour chacune, donne une observation attendue si elle est vraie, ce qui l’invaliderait et l’expérience minimale. Examine aussi les preuves contraires. Suis la donnée entre ses points d’entrée et le symptôme ; lis les contrats des appelants. Une corrélation ou une intuition ne démontre pas la cause.

Teste une hypothèse à la fois. Après des essais infructueux répétés, reviens au modèle causal au lieu d’empiler des correctifs ; conserve le journal des essais. Un incident externe, un problème de timing et un défaut du produit demandent des remèdes différents.

Livre : reproduction réellement observée ou non établie, cause démontrée/probable, preuves et contradictions, correctif minimal proposé, régression qui le prouvera. Le diagnostic ne modifie pas le code de production. Une instrumentation locale doit rester autorisée, bornée et sans secrets.
