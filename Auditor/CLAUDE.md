# Contexte du projet : outil de pré-audit RGAA

## Objectif
Outil d'aide à l'audit d'accessibilité selon le **RGAA 4.1(.2)**. Cible principale : **l'auditeur** (gain de temps, préremplissage de la grille, preuves, relecture). Cible secondaire : le **développeur** (même moteur, vue « correctifs », CLI/CI/MCP).
Ce n'est PAS un audit officiel : l'outil propose, un humain décide.

## Principes non négociables
- Les détecteurs (axe-core, sondes Playwright, IA) produisent des **constats** ; seul l'agrégateur produit des **verdicts proposés**.
- Jamais « conforme » par défaut : un critère sans détecteur actif, ou dont le détecteur a échoué, est **« non évalué »**.
- Les verdicts de l'IA sont des propositions à valider (`level: 'ai'`), jamais un statut final.
- Chaque constat a une preuve (sélecteur, extrait, mesure, capture).
- Le LLM est derrière une abstraction (`LlmClient`) : fournisseurs interchangeables (Anthropic, compatible OpenAI : Mistral, Gemini, Groq, Ollama).
- Données envoyées au LLM = extraits seulement (alt, intitulés, titres, URL) ; `--no-ai` supprime tout envoi.

## Stack
TypeScript, Node >= 20, Playwright, axe-core (`@axe-core/playwright`), Zod, SDK Anthropic. Cible : monorepo pnpm/Turborepo, Next.js pour l'interface de relecture, SQLite puis PostgreSQL, BullMQ pour le mode serveur.
Le développeur travaille en JS/TS, React, Next.js.

## État actuel : POC `a11y-audit-poc`
- `src/collect.ts` + `browser-extract.ts` : collecte du DOM rendu, axe-core.
- `src/detect.ts` : conversion axe → constats ; contrôles maison (doctype 8.1, placeholder seul 11.1).
- `src/rgaa.ts` : `CRITERIA`, `AXE_TO_RGAA` (cartographie **approximative**, à valider), `COVERED`, `MANUAL_CHECKLIST`.
- `src/dynamic/*` : clavier (12.9 pièges, 7.3 éléments non atteints), lien d'évitement (12.7), reflow 320 px (10.11).
- `src/ai/*` : jugement de pertinence 1.3 (alt), 6.1 (liens), 8.6 (titre), 11.2 (étiquettes).
- `src/report.ts`, `src/cli.ts` : rapport HTML/JSON ; options `--no-ai`, `--no-dynamic`, `--out`.
- `src/selftest.ts` + `fixtures/` (bad, trap, loop, good) : `npm run selftest` passe entièrement (confirmé sur la machine du développeur). À relancer après chaque modification.
- Les scripts exécutés dans la page sont écrits en JS brut dans des chaînes (évite les helpers injectés par esbuild/tsx).

## Documents à lire
- `docs/architecture.md` : architecture cible (brouillon à corriger), modèle de données, règles de gestion, phases.
- `docs/rgaa-tools-matrix.md` : 106 critères × outils (axe, Playwright, IA, Nu HTML, Asqatasun, autres). Les colonnes Asqatasun / autres moteurs sont des **présomptions** (`?`).

## Décisions prises
- Un moteur commun, plusieurs interfaces (web, CLI, MCP, extension plus tard).
- Verdict **par page et par critère** ; taux de conformité calculé à la demande, jamais stocké.
- Séparation `proposed_status` / `final_status` ; journal `DECISION` en ajout seul.

## Décisions ouvertes (voir architecture.md §10)
1. Mono-utilisateur local d'abord (recommandé) ou multi-utilisateurs dès le départ ?
2. Stockage des identifiants pour les pages protégées. 3. Échantillonnage. 4. Calcul du taux. 5. Format grille/déclaration. 6. RGPD / fournisseur LLM.

## Prochaines étapes prévues
1. Extraire `packages/core` du POC ; interface `Detector` (champ `criteria` → couverture) ; brancher Nu Html Checker ; rattacher les 46 règles axe-core non cartographiées (voir la matrice).
2. Persistance SQLite, échantillon multi-pages, verdicts proposés.
3. Interface web de relecture.
4. Sondes restantes : focus visible 10.7, zoom 10.4, espacement 10.12 ; puis vision, moteurs tiers.
Validation prévue sur de vrais sites : pages W3C « Before/After », démos Deque, sites publics avec déclaration d'accessibilité (info.gouv.fr, cnil.fr…). Beaucoup de sites sont derrière Cloudflare : ne pas contourner les protections.

## Points d'attention connus
- Numéros/intitulés de critères : issus de la table RGAA↔WCAG de la DINUM (version 4.0) ; le libellé officiel 4.1.2 fait foi.
- `region` et `landmark-one-main` → 9.2 est discutable (le RGAA traite aussi 12.6).
- Le critère 1.2 n'a pas encore de détecteur.
- Le statut d'un critère jugé non conforme par l'IA s'affiche « À vérifier » (prudence volontaire).
- Les tests ont été exécutés sur fixtures propres : les faux positifs sur vrais sites restent à mesurer.

## Conventions
- Français pour les messages, rapports et documentation ; code et identifiants en anglais.
- Toute nouvelle sonde ou règle : ajouter une fixture + une attente dans `src/selftest.ts`.
- Ne jamais ajouter un critère à `CRITERIA` sans détecteur : il doit rester « non évalué ».
