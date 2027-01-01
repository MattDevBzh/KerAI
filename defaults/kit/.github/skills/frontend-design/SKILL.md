---
name: "frontend-design"
description: "Concevoir ou réaliser un écran, une interaction ou une maquette à partir des usages et références du produit. Garder la recette indépendante dans web-quality."
---

# Une interface intentionnelle et utilisable

Observe le produit existant et les références fournies. Une capture ou une direction approuvée est la cible. Identifie l’action principale, les personnes concernées, les informations nécessaires et les contraintes de l’écran avant de choisir son style.

Propose une direction visuelle adaptée : hiérarchie, palette, typographie, espacement, densité et composant dominant. Réutilise les tokens et composants du produit. Le style sert le contenu réel ; évite d’ajouter décor, slogans ou cartes identiques sans fonction.

Conçois ensemble état nominal, vide, chargement, erreur, succès et accès restreint lorsque pertinents. Chaque action porte un libellé précis et un retour visible. Préserve les données saisies lors des erreurs et des transitions. Les choix techniques sans conséquence utilisateur restent hors de l’interface.

Implémente seulement dans le périmètre autorisé. Utilise HTML sémantique, libellés accessibles, focus visible, ordre clavier, contrastes et réduction des animations. Vérifie une largeur étroite, une largeur de travail et le zoom utile ; ne prétends pas connaître un appareil non testé.

Pour une maquette, découvre les capacités Canvas et travaille en HTML autonome sans réseau. Pour une réalisation, inspecte le rendu réel et le parcours principal. Une image générée n’est pas une capture de l’application. Livre ce qui change, les états traités, les observations réelles et les points encore à valider.

Éprouve la composition avec un libellé long, zéro élément puis une liste dense. Pour un tableau qui se met à jour, montre la destination d’une carte par son titre de colonne et son statut. Conserve le focus et la position de lecture pendant le déplacement. Une animation courte explique la transition. Avec réduction des mouvements, applique le changement immédiatement et laisse une indication textuelle accessible. Évite les annonces répétitives à chaque rafraîchissement.
