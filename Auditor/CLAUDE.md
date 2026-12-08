# Contexte du projet : outil de pré-audit RGAA

## Objectif
Outil d'aide à l'audit d'accessibilité selon le **RGAA 4.1.2**. Cible principale : **l'auditeur** (gain de temps, préremplissage de la grille, preuves, relecture). Cible secondaire : le **développeur** (même moteur, vue « correctifs », CLI/CI/MCP).
Ce n'est PAS un audit officiel : l'outil propose, un humain décide.

## Organisation du dépôt
```
A11YAuditor/
├── POC/       Prototype jetable écrit rapidement par l'IA. LECTURE SEULE : ne jamais le modifier.
│              Sert de référence (idées, scripts navigateur, fixtures) ; il sera supprimé à terme.
└── Auditor/   Le projet final. C'est le SEUL dossier que l'on modifie.
```
- Le périmètre est rappelé dans `../CLAUDE.md` (racine, qui importe ce fichier) et protégé par `../.claude/settings.json` (écriture refusée dans `POC/`). Les sessions s'ouvrent à la racine du dépôt ; les commandes du projet se lancent depuis `Auditor/`.
- On ne copie pas le POC en bloc : chaque brique est réécrite en TDD (voir ci-dessous). On peut s'inspirer de son code, en citant le fichier source (`POC/src/...`) dans la spec de l'étape.
- Le POC n'a aucun test unitaire : son `selftest` (audit des fixtures, attentes par critère) est une bonne idée à reprendre, mais sous forme de tests automatisés.

## Méthode de travail (obligatoire)
Le développeur veut **comprendre et vérifier chaque étape**. Le travail suit `docs/plan.md`, une étape à la fois.

Pour chaque étape, en TDD :
1. **Spécification** : rédiger la spec de la brique (rôle, entrées/sorties, règles, cas limites, hors périmètre) dans `docs/specs/<n°>-<nom>.md`. → **PAUSE : validation de la spec.**
2. **Fixtures et tests** : écrire les fixtures (pages HTML, résultats bruts enregistrés en JSON…) et les tests qui expriment la spec. Lancer les tests : ils doivent **échouer pour la bonne raison** (rouge). → **PAUSE : validation des tests.**
3. **Code** : écrire le code minimal qui fait passer les tests (vert), puis remanier sans changer le comportement. Lancer toute la suite, le typage et le lint. → **PAUSE : validation du code.** Mettre à jour `docs/plan.md` (étape cochée), la section « État actuel » ci-dessous et, si l'étape change l'usage, les commandes, les prérequis ou la structure, les README (`../README.md` pour la présentation et l'avancement, `README.md` pour le développeur).

Règles :
- Ne jamais enchaîner deux étapes (ni deux phases d'une étape) sans validation explicite du développeur.
- Ne jamais écrire de code de production sans test qui l'exige ; ne jamais modifier un test pour le faire passer sans le signaler.
- À chaque pause : résumer ce qui a été fait, ce qu'il faut regarder en priorité, les choix faits et les alternatives écartées.
- Conseiller : signaler une erreur de conception, un oubli ou un risque dès qu'on le voit, même hors de l'étape en cours (sans pour autant le traiter sans accord).
- Pas de commit sans demande du développeur.

### Organisation des tests
- **Tests unitaires** (rapides, sans navigateur) : logique pure (correspondances, agrégation, analyse de résultats bruts). Les résultats d'outils (axe-core, parcours clavier…) sont enregistrés en JSON dans les fixtures et rejoués.
- **Tests d'intégration** (navigateur Playwright) : une page HTML de fixture par cas, servie en HTTP local (pas de `file://`), avec ses constats attendus **et** ses constats interdits (contrôle des faux positifs).
- Une page « saine » par famille de détecteurs : aucun constat `certain` attendu.
- **Jamais d'appel réseau réel dans les tests** (ni site distant, ni fournisseur LLM : on utilise un `LlmClient` factice). Les essais sur de vrais sites sont des vérifications manuelles, hors suite de tests.
- Toute séparation « collecte navigateur » / « analyse pure » est à privilégier : elle rend la logique testable sans navigateur.

## Principes non négociables
- Les détecteurs (axe-core, sondes Playwright, IA) produisent des **constats** ; seul l'agrégateur produit des **verdicts proposés**.
- Jamais « conforme » par défaut : un critère sans détecteur actif, ou dont le détecteur a échoué, est **« non évalué »**.
- Les verdicts de l'IA sont des propositions à valider (`level: 'ai'`), jamais un statut final.
- Chaque constat a une preuve (sélecteur, extrait, mesure, capture).
- Le LLM est derrière une abstraction (`LlmClient`) : fournisseurs interchangeables (Anthropic, compatible OpenAI : Mistral, Gemini, Groq, Ollama).
- Données envoyées au LLM = extraits seulement (alt, intitulés, titres, URL) ; `--no-ai` supprime tout envoi.

## Stack
TypeScript strict, Node 24 LTS, monorepo pnpm, Vitest, Playwright, axe-core (`@axe-core/playwright`), Zod, SDK Anthropic. Plus tard : Next.js pour l'interface de relecture, SQLite puis PostgreSQL, BullMQ pour le mode serveur.
Versions des dépendances figées (pas de `latest`) : la version de chaque détecteur est enregistrée avec ses résultats.
Le développeur travaille en JS/TS, React, Next.js.

## État actuel
- Étape **0.1 Socle du monorepo** terminée (spec : `docs/specs/0.1-socle-monorepo.md`) : workspace pnpm (`packages/core` seul), TypeScript 6 strict sans build, Vitest, ESLint (règles typées) + Prettier.
- Commandes depuis `Auditor/` : `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm check` (typage, lint, tests à la suite), `pnpm a11y-audit <url> [--json]` (depuis 1.5).
- Outillage : Node 24 (`.nvmrc`, `engineStrict`), pnpm 12.26.0 via Corepack (`packageManager`), dépendances en versions exactes (`saveExact`), scripts d'installation des dépendances refusés sauf accord (`allowBuilds`), Java 11+ pour le Nu Html Checker.
- Étape **0.2 Modèle de constats et de détecteurs** terminée (spec : `docs/specs/0.2-modele-constats-detecteurs.md`) : schémas Zod 4 dans `packages/core/src/model/` (`Finding`, `Evidence`, `Level`, `CriterionId`, `TestId`, `DetectorResult`, `DetectorRun`, `ProposedStatus`), interfaces `Detector` et `DetectorContext` (minimal : `page.url`). Un critère par constat, `ruleId` obligatoire, ni `status` ni `id` dans le constat, objets stricts, preuve qui localise ou mesure obligatoire. Fixtures JSON des cas refusés avec chemin d'erreur attendu ; helper `src/test-support/zod.ts`.
- Étape **0.3 Référentiel RGAA 4.1.2** terminée (spec : `docs/specs/0.3-referentiel-rgaa.md`) : fichier officiel `criteres.json` (dépôt DISIC, commit épinglé, SHA-256 vérifié par test, exclu de Prettier) copié dans `packages/core/src/referential/data/rgaa-4.1.2/` avec `SOURCE.md` ; `loadRgaaReferential('4.1.2')` (mémoïsé dans le processus), `buildReferential`, `has`/`get` (`UnknownCriterionError`), `RgaaFormatError`, `compareCriterionIds`/`compareTestIds`. Textes officiels en Markdown mot pour mot (espaces insécables conservées, listes `{ ul }` mises à plat).
- Étape **0.4 Intégration continue** terminée (spec : `docs/specs/0.4-integration-continue.md`) : `.github/workflows/auditor-ci.yml` à la racine du dépôt (push et PR sur `main` touchant `Auditor/**`, lancement manuel ; Node de `.nvmrc`, pnpm de `packageManager`, `pnpm install --frozen-lockfile`, `pnpm check`), actions épinglées par empreinte, `permissions: contents: read`, Dependabot pour les actions seulement. Dépôt public `ChristopheRibault/A11Y_audit`.
- Phase 0 terminée.
- Étape **1.1 Harnais de test navigateur** terminée (spec : `docs/specs/1.1-harnais-navigateur.md`) : Playwright 1.65.2 (Chromium seul) piloté par Vitest. Deux projets Vitest : `core` (unitaires, `*.test.ts`) et `core-integration` (`*.int.test.ts`, `globalSetup` qui démarre un serveur HTTP local des fixtures `Auditor/fixtures/pages/` et un navigateur partagé `launchServer`). `openFixture` / `useFixture` (`src/test-support/browser/`) : contexte neuf par ouverture, 1280 × 800, `fr-FR`, **requêtes hors serveur local bloquées** (`blockedRequests`). Scripts `test:unit`, `test:int`, `setup:browsers`. Types `DOM` ajoutés à `core`. CI : installation de Chromium avec cache indexé sur la version de Playwright.
- Étape **1.2 Collecteur** terminée (spec : `docs/specs/1.2-collecteur.md`) : `collectPage(context, url, options)` dans `packages/core/src/collect/` reçoit un `BrowserContext` (ne lance pas le navigateur), renvoie `{ ok: true, snapshot, page }` (page laissée ouverte pour les détecteurs) ou `{ ok: false, error }` (`invalid_url`, `unreachable`, `timeout`, `http_status`, `not_html` ; page fermée). `PageSnapshot` : URL demandée/finale, statut, type, doctype, `lang` brut, titre (`null` si absent), DOM rendu (doctype compris), capture PNG pleine page en mémoire, viewport, version du navigateur, avertissements. `createAuditContext(browser)` (1280 × 800, `fr-FR`). `classifyNavigationError` (pure, messages enregistrés). Harnais : routes `/__test/status|delay|redirect`, `newGuardedContext`, `fixtureUrl`.
- Étape **1.3 Détecteur axe-core** terminée (spec : `docs/specs/1.3-detecteur-axe.md`) : `createAxeDetector()` dans `packages/core/src/detectors/static/axe/` (id `axe`, version = axe-core installé 4.14.1, `@axe-core/playwright` 4.14.1, messages en français via `axeSource` + `axe.configure({ locale })`). `DetectorContext` devient `{ url, page }` (`Page` de `playwright-core`). Exécution (`runAxe`) séparée de la conversion pure (`axeResultsToDetectorResult`) : `violations` → `certain` sauf règles `best-practice`/`experimental` → `review` ; `incomplete` → `review` ; un constat par élément et par critère ; règle non rattachée → `?` ; 10 éléments par règle au plus (total dans le message) ; sélecteurs d'iframe joints par ` >> ` ; `notApplicable` vide. Table `AXE_RULE_CRITERIA` : 35 règles, 19 critères, test RGAA repris des étiquettes `RGAA-x.y.z` d'axe ; test de concordance avec ces étiquettes (désaccords déclarés dans `AXE_RGAA_TAG_EXCEPTIONS`), avec axe installé (règle active, ni dépréciée ni expérimentale) et avec le référentiel. Fixtures `fixtures/pages/axe/` (une page par famille + page saine).
- Étape **1.4 Agrégateur minimal** terminée (spec : `docs/specs/1.4-agregateur-minimal.md`) : `aggregatePage(runs, referential)` dans `packages/core/src/aggregate/`, pure. Entrée : `DetectorRun[]` (couverture enregistrée à l'exécution). Sortie : 106 `CriterionVerdict` dans l'ordre du référentiel (`proposedStatus`, `findings`, `coveredBy`, `failedDetectors`, `notApplicableBy`), `unmapped` (constats `?` ou critère hors référentiel), `warnings` (sans doublon). Cascade : constat `certain` → `non_conforme` ; `review`/`ai` → `a_verifier` ; non couvert → `non_evalue` ; détecteur couvrant en échec → `non_evalue` (même si un autre a réussi) ; « non applicable » proposé → `non_applicable` ; sinon `aucun_probleme_detecte`. Aucun détecteur ne produit encore de « non applicable » (inventaire du DOM, 1.7).
- Étape **1.5 Orchestrateur et CLI minimale** terminée (spec : `docs/specs/1.5-orchestrateur-cli.md`) : `auditPage(context, url, { detectors, referential, collect?, detectorTimeoutMs? })` dans `packages/core/src/orchestrate/` : collecte, détecteurs l'un après l'autre et isolés (plantage, délai de 60 s, résultat refusé par Zod → exécution `failed`), agrégation, page toujours fermée ; `{ ok: true, snapshot, runs, aggregation }` ou `{ ok: false, requestedUrl, error }`. `buildJsonReport` (`packages/core/src/report/`, format `a11y-auditor/page-audit` version 1 : en-têtes, page sans DOM ni capture, détecteurs sans constats, `summary`, 106 verdicts avec intitulé officiel, `unmapped`, `warnings`). `core/src/index.ts` exporte l'API publique ; harnais exporté par `@a11y-auditor/core/testing`. Paquet `apps/cli` (`@a11y-auditor/cli`) : `pnpm a11y-audit <url> [--json]` (résumé français ou JSON seul sur la sortie standard ; progression et erreurs sur la sortie d'erreur ; codes 0 audit, 1 page non auditable, 2 usage, 3 erreur imprévue) ; `runCli(argv, io, deps)` testable, `main.ts` exécuté par Node sans compilation (test de bout en bout en processus séparé).
- Étape **1.6 Cartographie axe-core complète** terminée (spec : `docs/specs/1.6-cartographie-axe.md`) : chacune des 105 règles d'axe-core 4.14.1 a une décision, vérifiée par test (y compris après montée de version). `AXE_RULE_CRITERIA` : 92 règles rattachées (les 67 étiquettes `RGAA-x.y.z` de Deque reprises, 25 règles sans étiquette rattachées par analyse) ; `AXE_IGNORED_RULES` : 12 règles écartées avec raison (dépréciées, AAA, WCAG 2.2, `hidden-content`, `accesskeys`, `label-title-only` car le RGAA accepte `title`), désactivées à l'exécution ; `AXE_EXPERIMENTAL_RULES` : 5 règles expérimentales activées (constats `review`) ; `AXE_INCOMPLETE_AS_WARNING` : un « incomplete » de `frame-tested` ou `css-orientation-lock` devient un avertissement, pas un constat. Cible **indicative** (`indicative: true`) : constats comptés mais critère non couvert (1.2, 1.3, 6.1, 11.2, 13.9). Couverture : **32 critères**. L'agrégateur n'avertit plus d'un constat hors couverture. Serveur de fixtures : type `audio/wav`.
- Étape **1.7 Contrôles maison statiques** terminée (spec : `docs/specs/1.7-controles-maison.md`) : `DetectorContext` devient `{ url, page, snapshot }` (instantané du collecteur, passé par l'orchestrateur). Détecteur `html-checks` (`packages/core/src/detectors/static/html-checks/`, version 1.0.0, couvre 8.1) : doctype absent ou mal placé → `certain` 8.1 ; doctype hors de `KNOWN_DOCTYPES` (HTML5, HTML 4.01, XHTML 1.0/1.1/Basic 1.1) → `review` 8.1.2 ; champ affiché étiqueté par son seul placeholder → `certain` 11.1.1 (relevé brut dans la page `extractPlaceholderFields`, décision pure `selectPlaceholderOnly` ; un champ sans placeholder ni étiquette reste à axe). Détecteur `dom-inventory` (`.../dom-inventory/`, version 1.0.0, ne couvre rien) : propose « non applicable » pour six familles (`INVENTORY_FAMILIES` : images 1.1–1.9, cadres 2.1–2.2, médias temporels 4.1–4.7/4.10/4.11, tableaux 5.x, liens 6.x, formulaires 11.x) quand aucun élément n'existe, masqué ou non, dans tous les cadres et racines fantômes ouvertes ; un sous-cadre illisible → aucune proposition (avertissement). La CLI lance `axe`, `html-checks`, `dom-inventory`. Outil de test `useDetectorContext` (collecte une fixture et fournit le contexte complet). Troncature commune des extraits : `detectors/excerpt.ts`.
- Étape **1.8 Nu Html Checker (8.2)** terminée (spec : `docs/specs/1.8-nu-html-checker.md`) : détecteur `nu-html` (`packages/core/src/detectors/static/nu-html/`, version = paquet `vnu-jar` 26.11.28, couvre 8.2). `runNuHtml` lance `java -jar vnu.jar --format json --stdout -` (DOM rendu de l'instantané sur l'entrée standard, aucun fichier ni réseau, délai propre de 50 s avec arrêt du processus) ; Java introuvable, sortie illisible ou `non-document-error` → détecteur en échec (8.2 « non évalué »). `nuResultsToDetectorResult` (pure) : `error` → constat 8.2.1 `nu-html-error`, message « Code source invalide : » + texte anglais du validateur, preuve = extrait et position dans le DOM rendu ; erreurs CSS et de doctype écartées, `info` ignorés ; doctype non HTML5 → `review` + avertissement ; 100 constats au plus. Défauts réparés par le navigateur (attribut doublé, `div` dans `p`) non vus : limite documentée par test. **Java 11+ requis** (prérequis comme Chromium ; CI : `actions/setup-java`, Temurin 21) ; script d'installation de `vnu-jar` refusé (`allowBuilds` dans `pnpm-workspace.yaml`). CLI : `axe`, `html-checks`, `nu-html`, `dom-inventory`.
- **Phase 1 terminée**, Jalon A compris (pages W3C BAD « Before/After » : défauts documentés retrouvés, aucun « non conforme » sur « After » ; détail dans `docs/plan.md`).
- Point d'attention : après un `pnpm install` qui crée des liens entre paquets, redémarrer le serveur ESLint de l'éditeur (erreurs « unsafe » fantômes sinon).
- Étape **2.1 Socle des détecteurs dynamiques** terminée (spec : `docs/specs/2.1-socle-dynamique.md`) : l'orchestrateur exécute les détecteurs `static`, puis `dynamic`, puis `ai`, dans l'ordre reçu au sein d'un type (tri stable). Chaque détecteur dynamique reçoit une **page neuve** du même contexte, chargée à `snapshot.finalUrl` par `loadPage` (exportée du collecteur, qui l'utilise ; mêmes erreurs `CollectError`), fermée après lui quelle que soit l'issue ; chargement impossible → exécution `failed` « Page propre impossible : … ». `ArtifactStore` (`packages/core/src/artifacts/`) : `put(key, data)` → référence, `get(ref)` ; clés en segments `[a-z0-9._-]+` (`InvalidArtifactKeyError`), écriture unique (`ArtifactExistsError`), `UnknownArtifactError` ; `createMemoryArtifactStore`, `createDirectoryArtifactStore(dir)` (écriture `wx`, rien hors du dossier), `scopeArtifactStore(store, prefix)`. `DetectorContext` devient `{ url, page, snapshot, artifacts }` : chaque détecteur reçoit une vue préfixée par son id (référence `<id>/<clé>`) ; option `artifacts` d'`auditPage` (défaut : mémoire). Un id de détecteur hors du format des segments est refusé avant la collecte. Harnais : route `/__test/once/<id>/<chemin>` (fixture la 1re fois, 503 ensuite). CLI inchangée (option `--out` décidée en 2.2).
- Prochaine étape : **2.2 Parcours clavier : pièges (12.9) et éléments non atteints (7.3)** (voir `docs/plan.md`).

### Ce que contient le POC (référence, `POC/src/`)
- `collect.ts` + `browser-extract.ts` : collecte du DOM rendu, axe-core.
- `detect.ts` : conversion axe → constats ; contrôles maison (doctype 8.1, placeholder seul 11.1).
- `rgaa.ts` : `CRITERIA` (26 critères seulement), `AXE_TO_RGAA` (cartographie **approximative**, une règle → un seul critère), `COVERED`, `MANUAL_CHECKLIST`.
- `dynamic/*` : clavier (12.9 pièges, 7.3 éléments non atteints), lien d'évitement (12.7), reflow 320 px (10.11). Bonne séparation déjà présente entre parcours (navigateur) et analyse (pure).
- `ai/*` : jugement de pertinence 1.3 (alt), 6.1 (liens), 8.6 (titre), 11.2 (étiquettes).
- `audit.ts` (agrégation par critère), `report.ts`, `cli.ts` : rapport HTML/JSON ; options `--no-ai`, `--no-dynamic`, `--out`.
- `selftest.ts` + `fixtures/` (bad, trap, loop, good) : audit des fixtures sans IA, attentes par critère.
- Les scripts exécutés dans la page sont écrits en JS brut dans des chaînes (évite les helpers injectés par esbuild/tsx). À reconsidérer : voir le point d'attention correspondant.

## Documents à lire
- `docs/plan.md` : **plan de travail**, étapes dans l'ordre, état d'avancement.
- `docs/architecture.md` : architecture cible, modèle de données, règles de gestion.
- `docs/rgaa-tools-matrix.md` : 106 critères × outils (axe, Playwright, IA, Nu HTML, Asqatasun, autres). Les colonnes Asqatasun / autres moteurs sont des **présomptions** (`?`).
- `docs/specs/` : une spec par étape (créées au fil du plan).

## Décisions prises
- Un moteur commun, plusieurs interfaces (web, CLI, MCP, extension plus tard).
- Verdict **par page et par critère** ; taux de conformité calculé à la demande, jamais stocké.
- Séparation `proposed_status` / `final_status` ; journal `DECISION` en ajout seul.
- Ordre de construction : critères automatiques (axe-core et outils statiques) → tests dynamiques → IA → agrégation complète, persistance et rapports → interface web.
- Développement en TDD, étape par étape, avec validation du développeur à chaque phase.
- Tranche verticale minimale dès la phase 1 (collecteur + axe-core + agrégateur d'une page + CLI JSON) ; agrégation complète en phase 4.
- Persistance SQLite en phase 4, avant l'interface de relecture.
- Correspondance « règle d'outil → **liste** de critères ».
- Référentiel importé depuis la source officielle du RGAA 4.1.2 (106 critères et leurs tests).
- L'outil peut **proposer « non applicable »** (`non_applicable` dans `proposed_status`), à partir des règles axe-core `inapplicable` et de l'inventaire du DOM ; toujours une proposition, jamais un statut final.
- Node 24 LTS, dépendances en versions figées.
- Nu Html Checker exécuté **en local** (Java ou conteneur), jamais via le service en ligne du W3C.
- Qualité des jugements IA mesurée hors suite de tests, sur un corpus annoté (précision / rappel par critère).

## Décisions ouvertes (voir architecture.md §10)
1. Mono-utilisateur local d'abord (recommandé) ou multi-utilisateurs dès le départ ?
2. Stockage des identifiants pour les pages protégées. 3. Échantillonnage. 4. Calcul du taux. 5. Format grille/déclaration. 6. RGPD / fournisseur LLM. 7. Cache LLM. 8. Versions du RGAA. 9. Organisation / équipes. 10. Extension navigateur.

## Points d'attention connus
- Référentiel : chargé depuis la source officielle (étape 0.3). Le libellé officiel fait foi ; il contient des espaces insécables (U+00A0) avant `?`, `;`, `:` : en tenir compte dans toute comparaison de textes.
- Une règle d'outil peut concerner **plusieurs** critères : la correspondance est « règle → liste de critères » (en place depuis 1.3). `region` et les règles `landmark-*` ne relèvent que du 9.2 (décidé en 1.6 : elles ne vérifient pas le 12.6).
- Règles axe-core `best-practice` et expérimentales : ce ne sont pas des exigences WCAG/RGAA ; leurs violations sont `review`. Les AAA sont ignorées (1.6).
- axe-core 4.14.1 étiquette 67 règles `RGAA-x.y.z` (une par règle), toutes reprises. 6 règles n'ont pas de traduction française (messages en anglais). À surveiller sur vrais sites : `aria-required-children`/`-parent` rangées au 9.3 par Deque (valent aussi pour menus et onglets) ; `no-autoplay-audio` répond toujours « incomplete ».
- Couverture partielle : un critère « couvert » par axe n'est pas vérifié dans tous ses tests (ex. 1.1 : ni `canvas` ni `embed`) ; « aucun problème détecté » ne veut pas dire conforme.
- Types `DOM` actifs dans tout `core` (1.1) : TypeScript ne signale plus `document`/`window` utilisés par erreur dans du code Node ; vigilance en relecture.
- Scripts injectés dans la page : le POC les écrit en chaînes JS non typées et non testables. Depuis 1.2, on passe des fonctions TypeScript à `page.evaluate` (`extractPageInfo`) : fonctionne pour un script simple ; à réévaluer pour des scripts plus gros (sondes dynamiques), où l'outil de transformation pourrait injecter des helpers absents du navigateur.
- Garde-fou réseau du harnais : il bloque toute origine autre que le serveur de fixtures, y compris un autre port de `127.0.0.1`. Un test qui vise un autre port local doit utiliser un contexte sans garde-fou (`createAuditContext`).
- Collecteur : une réponse sans `Content-Type` est refusée (`not_html`) ; à surveiller lors des essais sur de vrais sites.
- Les sondes dynamiques modifient la page (focus, défilement) : depuis 2.1, elles passent après les statiques, chacune sur une page neuve. Coût : un chargement de plus par détecteur dynamique (à revoir pour l'audit multi-pages).
- « Non applicable » : seul `dom-inventory` le propose. Limites connues : racines fantômes fermées invisibles, images CSS non inventoriées ; le `<label>` englobant sans `for` (lecture stricte du test 11.1.1) n'est pas signalé, à confirmer avec la FAQ du RGAA.
- Le statut d'un critère jugé non conforme par l'IA s'affiche « À vérifier » (prudence volontaire).
- Un même défaut peut apparaître sous deux critères (ex. image sans `alt` : 1.1 par axe, 8.2 par le Nu Html Checker) : conforme au RGAA, à présenter clairement dans le rapport.
- Les faux positifs sur vrais sites restent à mesurer. Validation manuelle prévue sur : pages W3C « Before/After » (défauts documentés : bonne vérité terrain), démos Deque, sites publics avec déclaration d'accessibilité (info.gouv.fr, cnil.fr…). Beaucoup de sites sont derrière Cloudflare : ne pas contourner les protections.

## Conventions
- Français pour les messages, rapports, specs et documentation ; code, identifiants et noms de tests en anglais (descriptions de tests en français acceptées).
- Toute nouvelle sonde ou règle : une fixture qui la déclenche, une fixture saine qui ne la déclenche pas, et les tests correspondants.
- Ne jamais déclarer un critère couvert (`Detector.criteria`) sans détecteur testé : il doit rester « non évalué ».
- Les constats d'une règle non rattachée portent le critère `?` (travail de cartographie restant visible).
