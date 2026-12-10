# Auditor

Le projet de l'outil de pré-audit RGAA. Présentation générale, avertissements et licence : voir le [README du dépôt](../README.md).

## Prérequis

- **Node.js 24** (version fixée dans [`.nvmrc`](.nvmrc) ; l'installation est refusée avec une autre version). Avec nvm : `nvm install 24 && nvm use`.
- **pnpm**, fourni par **Corepack** (livré avec Node 24) à la version fixée dans `package.json` (`packageManager`) :

  ```sh
  corepack enable pnpm
  ```

  Inutile d'installer pnpm globalement : Corepack utilise automatiquement la bonne version dans ce projet.

- **Chromium** pour les tests d'intégration et la ligne de commande, à la version fixée par Playwright (une fois, puis à chaque mise à jour de Playwright) :

  ```sh
  pnpm setup:browsers
  ```

- **Java 11 ou plus** (commande `java`), pour le Nu Html Checker (validation du code, critère 8.2), exécuté en local et jamais via le service en ligne du W3C. Le validateur lui-même (`vnu.jar`) est fourni par la dépendance `vnu-jar` ; son script d'installation, qui téléchargerait un Java, est désactivé (`pnpm-workspace.yaml`). Sans Java, le critère 8.2 reste « non évalué » et les tests d'intégration du validateur échouent. Sur macOS : `brew install openjdk`.

## Installation

Toutes les commandes se lancent depuis le dossier `Auditor/` :

```sh
cd Auditor
pnpm install
```

## Commandes

| Commande                                | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                             | Tous les tests (Vitest) : unitaires et intégration                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm test:unit`                        | Tests unitaires seuls (sans navigateur, instantanés)                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `pnpm test:int`                         | Tests d'intégration seuls (navigateur Chromium, pages de `fixtures/`)                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pnpm test:watch`                       | Tests en mode surveillance                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pnpm typecheck`                        | Vérification des types (TypeScript strict)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pnpm lint`                             | ESLint (avec règles fondées sur les types) et vérification du formatage (Prettier)                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm a11y-audit <url> [<url>…]`        | Pré-audit d'une page, ou d'un échantillon si plusieurs adresses : résumé en français ; `--json` pour le rapport complet, `--out <dossier>` pour enregistrer les captures de preuve (dossier absent ou vide ; un sous-dossier par page), `--no-ai` pour n'envoyer aucune donnée au modèle de langage, `--ai-budget <dollars>` (plafond de tout l'audit, défaut 0,25 $ par page, au moins 1 $), `--no-cache`, `--data <dossier>` pour enregistrer l'audit (voir plus bas), `--help` pour l'aide |
| `pnpm a11y-audit --plan <fichier.json>` | Pré-audit d'un échantillon décrit par un plan : `{ "pages": [{ "url": "…", "label": "Accueil", "type": "accueil" }] }` (libellé, type et ensemble `group` facultatifs, 50 pages au plus) ; un échantillon évalue aussi les critères qui se comparent d'une page à l'autre (11.3, 12.1, 12.2, 12.4, 12.5) ; mêmes options                                                                                                                                                                      |
| `pnpm web`                              | Application d'audit : construit puis démarre sur http://127.0.0.1:3000 ; lit et crée les audits dans `A11Y_DATA_DIR` (variable d'environnement ou `Auditor/.env`)                                                                                                                                                                                                                                                                                                                             |
| `pnpm web:dev`                          | Application en mode développement (rechargement à chaud)                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm format`                           | Formatage automatique (Prettier)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm check`                            | Typage, lint et tests à la suite : à lancer avant chaque commit. C'est aussi ce que lance l'intégration continue.                                                                                                                                                                                                                                                                                                                                                                             |

## Jugements par IA

Les critères 1.3, 6.1, 8.6 et 11.2 (pertinence des alternatives, liens, titre de page, étiquettes) sont jugés par un modèle de langage dès qu'un fournisseur est configuré par l'environnement ; sans configuration, ou avec `--no-ai`, rien n'est envoyé et ces critères restent « non évalués ». Seuls des extraits partent (alternative, intitulé, étiquette, titre, contexte proche), jamais la page entière ni les valeurs saisies.

| Variable                                        | Rôle                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                             | Clé Anthropic ; suffit à activer l'IA (modèle par défaut `claude-opus-5-5`)     |
| `A11Y_LLM_PROVIDER`                             | `anthropic` ou `openai-compatible` (Mistral, Gemini, Groq, Ollama…)             |
| `A11Y_LLM_MODEL`, `A11Y_LLM_BASE_URL`           | Modèle et adresse du fournisseur (adresse obligatoire en `openai-compatible`)   |
| `A11Y_LLM_API_KEY`, `A11Y_LLM_EFFORT`           | Clé (prioritaire sur `ANTHROPIC_API_KEY`) ; effort Anthropic                    |
| `A11Y_LLM_PRICE_INPUT`, `A11Y_LLM_PRICE_OUTPUT` | Prix en dollars par million de jetons, pour un modèle hors table (Ollama : `0`) |
| `A11Y_LLM_CACHE_DIR`                            | Dossier du cache des réponses (défaut `~/.cache/a11y-auditor/llm`)              |

Ces variables peuvent aussi être placées dans un fichier `Auditor/.env` (ignoré par git), lu par `pnpm a11y-audit` : copier `.env.example` en `.env` et y mettre la clé. Ne jamais commiter de clé.

## Enregistrement des audits

Avec `--data <dossier>` (ou la variable `A11Y_DATA_DIR`), l'audit est enregistré à la fin dans `<dossier>/audits.db` (base SQLite, ouverte par `node:sqlite`, sans dépendance) et ses preuves dans `<dossier>/artifacts/<id>/` : DOM rendu et capture pleine page de chaque page (`page-1/snapshot/`), captures des détecteurs. `--name <texte>` nomme l'audit. L'identifiant s'affiche sur la sortie d'erreur (« Audit enregistré : … »). Sans dossier de données, rien n'est enregistré ; `--data` ne se combine pas avec `--out`. La base garde aussi les décisions de l'auditeur (statut final par page et par critère, journal en ajout seul), qu'écrira l'interface de relecture.

L'application (`pnpm web`) lit la même base : liste des audits et vue d'ensemble de chacun (pages, propositions de l'outil, avancement). Elle permet aussi de créer un audit (« Nouvel audit » : nom, auditeur, pages de l'échantillon), de le modifier tant qu'il n'est pas lancé, puis de lancer le moteur : un processus Node séparé audite les pages avec les mêmes détecteurs que la CLI (IA comprise si elle est configurée, sauf case « Ne pas utiliser l'IA »), l'avancement s'affiche en direct, et l'audit passe « À relire » à la fin. Un seul audit tourne à la fois ; « Arrêter l'audit » l'interrompt. Le dossier et la base sont créés au premier brouillon ; le journal de chaque lancement est dans `<A11Y_DATA_DIR>/logs/`. Chromium (`pnpm setup:browsers`) et Java sont requis comme pour la CLI. L'application ne s'ouvre qu'en local (127.0.0.1, sans authentification). La saisie des décisions arrive en 5.3.

Le coût de l'audit est plafonné (`--ai-budget` ; par défaut 0,25 $ par page, au moins 1 $) ; la dépense s'affiche dans le résumé et dans le bloc `ai` du rapport JSON. Les verdicts de l'IA sont toujours « à vérifier ».

## Structure

```
Auditor/
├── apps/
│   ├── cli/               Ligne de commande a11y-audit
│   └── web/               Application d'audit (Next.js) : src/app (écrans), src/server (accès à la base,
│                          services indépendants de Next, lancement et déroulé du processus de travail),
│                          src/worker (script du processus de travail), src/ui (design system), test (intégration)
├── packages/
│   └── core/              Moteur d'audit
│       └── src/
│           ├── artifacts/     Entrepôt des fichiers de preuve (captures) : mémoire ou dossier local
│           ├── aggregate/     Agrégateur : exécutions des détecteurs → verdicts proposés par critère
│           ├── collect/       Collecteur : ouverture d'une page et instantané (DOM, capture…)
│           ├── engine/        Moteur standard partagé par la CLI et l'application : détecteurs, configuration de l'IA
│           ├── detectors/     Détecteurs dynamiques : keyboard (parcours au clavier, 12.9 et 7.3),
│           │                  skip-link (lien d'évitement, 12.7), reflow (défilement à 320 px, 10.11),
│           │                  focus-visible (prise de focus visible, 10.7),
│           │                  text-fit (texte à 200 %, 10.4, et espacement du texte, 10.12),
│           │                  new-window (13.2), orientation (13.9), autoplay (son automatique, 4.10),
│           │                  focus-tool et frames (outils de page communs) ;
│           │                  statiques : axe (axe-core et sa correspondance RGAA),
│           │                  html-checks (contrôles maison), nu-html (Nu Html Checker),
│           │                  dom-inventory (« non applicable ») ;
│           │                  ai/extract : extraits des éléments à juger par l'IA (images, liens, champs,
│           │                  contexte de la page) ; ai/text : détecteurs IA 1.3, 6.1, 8.6, 11.2
│           │                  (consignes, demande, conversion des verdicts en constats) ;
│           │                  sample/site-consistency : détecteur d'échantillon 11.3, 12.1, 12.2, 12.4, 12.5
│           │                  (relevé sur chaque page, comparaison des pages)
│           ├── llm/           Passerelle LLM : clients Anthropic et compatible OpenAI, client factice,
│           │                  réponse validée par Zod, nouvelles tentatives, plafond de coût,
│           │                  cache des réponses (mémoire ou fichiers)
│           ├── model/         Constats, preuves, détecteurs, exécutions (schémas Zod)
│           ├── orchestrate/   Orchestrateur : collecte, détecteurs isolés (statiques puis dynamiques,
│           │                  page neuve pour chaque dynamique), agrégation d'une page
│           ├── referential/   Référentiel RGAA 4.1.2 officiel et son chargement
│           ├── report/        Rapports JSON d'une page et d'un échantillon (formats versionnés)
│           ├── sample/        Audit de plusieurs pages : plan d'audit, pages l'une après l'autre,
│           │                  détecteurs d'échantillon, verdict de l'échantillon par critère
│           ├── store/         Persistance SQLite : schéma et migrations, enregistrement et relecture
│           │                  d'un audit, statuts finaux et journal des décisions
│           └── test-support/  Outils de test (harnais navigateur : serveur des fixtures, openFixture,
│                              useDetectorContext ; serveur HTTP qui imite un fournisseur LLM)
├── fixtures/
│   └── pages/             Pages HTML servies en local aux tests d'intégration (un dossier par famille)
└── docs/
    ├── plan.md            Plan de travail et avancement
    ├── architecture.md    Architecture cible, modèle de données, règles de gestion
    ├── rgaa-tools-matrix.md  Critères RGAA × outils de détection
    └── specs/             Une spécification par étape
```

D'autres paquets seront ajoutés au fil du plan.

## Méthode de travail

Le développement suit [`docs/plan.md`](docs/plan.md), une étape à la fois, en TDD :

1. **Spécification** de l'étape dans `docs/specs/` ;
2. **Fixtures et tests**, qui doivent d'abord échouer pour la bonne raison ;
3. **Code** minimal qui les fait passer, puis remaniement.

Chaque phase est relue et validée avant de passer à la suivante. Les tests n'appellent jamais le réseau (ni site distant ni fournisseur d'IA) : le harnais navigateur bloque toute requête hors du serveur local des fixtures.

## Conventions

- Dépendances en **versions exactes** (pas de `^` ni de `latest`) : la version de chaque outil de détection est enregistrée avec ses résultats.
- Documentation, specs et messages en français ; code et identifiants en anglais.
