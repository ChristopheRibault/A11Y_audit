# Fixtures de test

Pages locales servant à vérifier que l'outil relève bien ce qu'il doit relever, et seulement cela.
`npm run selftest` audite ces quatre pages (sans IA) et contrôle les attentes ci-dessous.

| Fichier | Rôle | Attentes principales |
|---|---|---|
| `bad.html` | Cumule des défauts statiques et dynamiques | 10.11 (largeur fixe 600 px), 12.7 (aucun lien d'évitement), 7.3 (bouton « Sauté » jamais atteint), 12.8 (tabindex positif, via axe-core), 1.1, 3.2, 6.2, 8.1, 8.3, 9.1, 9.2, 11.9… ; **pas** de 12.9 |
| `trap.html` | Piège clavier + lien d'évitement cassé | 12.9 (le focus reste sur la zone de saisie), 12.7 certain (cible `#contenu` introuvable) |
| `loop.html` | Boucle de focus (type bandeau de cookies) | 12.9 (le parcours revient sur « Accepter » sans repasser par le premier élément) |
| `good.html` | Page saine (contrôle des faux positifs) | Aucun constat dynamique, aucun constat « certain » |

Pour ajouter un cas : créer la page, puis déclarer ses attentes dans `src/selftest.ts`.
