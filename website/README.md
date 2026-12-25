# Vitrine KerAI Desktop

La [page publique](https://mattdevbzh.github.io/KerAI/) utilise les visuels de l’application et des captures réalisées sur des données de démonstration. La police DM Sans est servie localement avec sa licence.

Depuis la racine du dépôt, avec Node.js 24 et `cwebp` dans le PATH, lance les commandes suivantes.

```sh
node --test website/site.test.mjs
node website/build.mjs
python3 -m http.server 8080 --directory artifacts/site
```

Le script consulte la dernière version stable de MattDevBzh/KerAI et vérifie les noms et les URL des trois installateurs et du fichier SHA256SUMS. Pour le tester hors ligne, passe en argument le chemin d’une réponse JSON de l’API GitHub Releases. Le site généré ne contacte pas cette API.

GitHub Pages déploie la vitrine à chaque modification de ses sources sur main et lors de la publication d’une version. Si une version est publiée avec le jeton automatique de GitHub Actions, relance manuellement le workflow **KerAI Pages** sur main.
