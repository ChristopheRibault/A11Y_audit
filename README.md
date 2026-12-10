# A11Y Auditor : outil de pré-audit RGAA

[![Auditor CI](https://github.com/ChristopheRibault/A11Y_audit/actions/workflows/auditor-ci.yml/badge.svg)](https://github.com/ChristopheRibault/A11Y_audit/actions/workflows/auditor-ci.yml)

Outil d'aide à l'audit d'accessibilité numérique selon le **RGAA 4.1.2** (Référentiel général d'amélioration de l'accessibilité).

Il analyse des pages web (axe-core, sondes dans un navigateur, jugements assistés par IA), rattache chaque constat à un critère du RGAA avec sa preuve, et **propose** un statut par critère et par page pour préremplir la grille d'audit.

> **Ce n'est pas un audit officiel.** L'outil propose, un humain décide. Une grande partie des critères du RGAA ne peut pas être évaluée automatiquement : un critère sans détecteur, ou dont le détecteur a échoué, est affiché « non évalué », jamais « conforme ». Les propositions de l'IA sont toujours à valider.

Publics visés :

- **l'auditeur** : gain de temps, préremplissage de la grille, preuves (sélecteurs, extraits, mesures, captures), relecture et validation des statuts ;
- **le développeur** : le même moteur, en ligne de commande et en intégration continue, avec une vue orientée correctifs.

## État d'avancement

**En développement.** Une première version fonctionne de bout en bout en ligne de commande : `pnpm a11y-audit <url>` analyse une page avec axe-core, le Nu Html Checker (validation du code, exécuté en local) des contrôles maison (doctype, champ étiqueté par son seul placeholder) un parcours de la page au clavier (pièges, éléments jamais atteints ; captures enregistrées avec `--out`) et un contrôle du lien d'évitement (présence, fonctionnement, visibilité au focus) et une mesure du défilement horizontal dans une fenêtre de 320 px (éléments responsables désignés, capture enregistrée avec `--out`) et une vérification de la prise de focus visible (captures avec et sans focus comparées, éléments cachés sous un bandeau fixé signalés) et une simulation du texte agrandi à 200 % et des espacements de texte agrandis (textes coupés ou qui débordent de leur boîte) et trois sondes rapides (nouvelle fenêtre ouverte sans action, contenu masqué ou pivoté selon l'orientation, son lancé automatiquement), et propose un statut pour chacun des 106 critères (résumé en français, ou rapport complet avec `--json`). 38 critères sont couverts pour l'instant (5 autres reçoivent des constats indicatifs) ; un inventaire de la page propose « non applicable » pour les images, cadres, médias, tableaux, liens et formulaires absents ; les autres critères restent « non évalués ». Voir le [README d'Auditor](Auditor/README.md) pour l'installation.

Quand un fournisseur de modèle de langage est configuré (Anthropic ou compatible OpenAI : Mistral, Ollama…), l'outil fait aussi juger la pertinence des alternatives d'images, des intitulés de liens, du titre de page et des étiquettes de champs (critères 1.3, 6.1, 8.6, 11.2 : 42 critères couverts en tout). Seuls des extraits sont envoyés, avec leur contexte et celui du site, jamais le reste de la page (valeurs saisies, paramètres d'adresse, contenu masqué) ; le coût est plafonné, les réponses sont mises en cache, et `--no-ai` supprime tout envoi. Les jugements de l'IA sont toujours des propositions « à vérifier ». Plusieurs pages d'un même site peuvent être auditées en une commande (plusieurs adresses, ou un plan avec libellés et types de pages : `--plan`) : chaque critère reçoit alors un statut pour l'échantillon (non conforme dès qu'une page l'est, non applicable seulement s'il l'est partout), en plus du statut par page. Sur un échantillon, l'outil compare aussi les pages entre elles : deux systèmes de navigation au moins, menus à la même place, accès au plan du site et à la recherche identiques, étiquettes cohérentes pour des champs de même fonction (47 critères couverts avec l'IA). Un audit peut être enregistré dans une base locale (`--data <dossier>`) avec ses preuves. Une application web locale (`pnpm web`) en affiche la liste et la vue d'ensemble de chacun, et permet de créer un audit (nom, auditeur, pages) puis de lancer le moteur, avec l'avancement en direct ; ses écrans sont eux-mêmes passés au moteur de l'outil, sans constat « non conforme ». Prochaine étape : la grille de saisie, où l'auditeur valide ou corrige chaque proposition ; les rapports (grille d'audit officielle, HTML) et le taux de conformité viendront ensuite, une fois tous les critères décidés par l'auditeur. La qualité des jugements de l'IA sera mesurée plus tard, à partir des décisions de relecture.

Le plan de travail et l'avancement détaillé sont dans [`Auditor/docs/plan.md`](Auditor/docs/plan.md).

## Organisation du dépôt

| Dossier                | Rôle                                                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`Auditor/`](Auditor/) | Le projet : moteur d'audit, puis ligne de commande et interface web. Voir son [README](Auditor/README.md) pour l'installation et le développement. |
| [`POC/`](POC/)         | Prototype initial, conservé comme référence en lecture seule. Il sera supprimé.                                                                    |

## Licence et crédits

- Code sous licence [MIT](LICENSE).
- Le référentiel **RGAA 4.1.2** (critères, tests et références) provient du dépôt officiel de la DINUM, [DISIC/accessibilite.numerique.gouv.fr](https://github.com/DISIC/accessibilite.numerique.gouv.fr), publié sous [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Il est intégré sans modification ; sa provenance exacte est consignée dans [`SOURCE.md`](Auditor/packages/core/src/referential/data/rgaa-4.1.2/SOURCE.md).
- Les analyses automatiques s'appuient sur [axe-core](https://github.com/dequelabs/axe-core) de Deque Systems (licence MPL-2.0), utilisé comme dépendance sans modification.
- Cet outil n'est ni produit ni approuvé par la DINUM.
