# Architecture cible : outil de pré-audit RGAA

> **Statut : premier jet (brouillon), à corriger au fil des specs.**
> Ce document décrit l'architecture visée pour le projet final (`Auditor/`), pas le POC. L'ordre de construction est dans `plan.md`. Les diagrammes sont en Mermaid : GitHub, GitLab et VS Code (extension *Markdown Preview Mermaid Support*) les affichent directement, et ils se corrigent en modifiant le texte.
>
> Documents associés : `plan.md` (étapes de construction), `rgaa-tools-matrix.md` (quel outil vérifie quel critère) et le POC (`../../POC/`, référence en lecture seule).

## Sommaire

1. [Principes](#1-principes)
2. [Vue d'ensemble](#2-vue-densemble)
3. [Organisation du dépôt](#3-organisation-du-dépôt)
4. [Le moteur d'audit](#4-le-moteur-daudit)
5. [Déroulé d'un audit](#5-déroulé-dun-audit)
6. [Modèle de données](#6-modèle-de-données)
7. [Règles de gestion](#7-règles-de-gestion)
8. [Modes d'exécution](#8-modes-dexécution)
9. [Passer du POC à la cible](#9-passer-du-poc-à-la-cible)
10. [Points ouverts](#10-points-ouverts)

---

## 1. Principes

- **Un outil d'assistance à l'auditeur, pas un auditeur.** Le résultat est un pré-audit : l'outil propose, un humain décide. Aucun verdict n'est « conforme » du seul fait qu'aucun constat n'a été remonté.
- **Les détecteurs ne concluent jamais.** Chaque détecteur (axe-core, sonde Playwright, jugement IA…) produit des *constats* avec leur source, leur niveau de confiance et une preuve. Une seule brique, l'agrégateur, transforme les constats en *verdicts proposés*.
- **Un moteur, plusieurs interfaces.** L'interface web, la CLI et le serveur MCP sont de fines couches au-dessus du même moteur (`packages/core`).
- **La relecture humaine est une étape du produit.** Chaque verdict peut être validé ou corrigé, et chaque changement est journalisé (qui, quand, pourquoi).
- **Ce qui n'est pas évalué le dit.** Un critère sans détecteur, ou dont le détecteur a échoué, reste « non évalué ».
- **Tout détecteur est un plugin.** Ajouter un moteur (Nu Html Checker, Asqatasun, IBM equal-access…) revient à écrire un adaptateur et une table de correspondance vers le RGAA.

## 2. Vue d'ensemble

```mermaid
flowchart TB
  subgraph INTERFACES["Interfaces"]
    CLI["CLI<br/>apps/cli"]
    MCP["Serveur MCP<br/>apps/mcp"]
    WEB["Interface web<br/>apps/web (Next.js)"]
    EXT["Extension navigateur<br/>(plus tard)"]
  end

  API["API web<br/>auth, projets, relecture"]
  QUEUE["File de tâches + worker<br/>BullMQ, Redis"]

  subgraph CORE["Moteur d'audit : packages/core"]
    ORCH["Orchestrateur"]
    COLLECT["Collecte"]
    DETECT["Détecteurs"]
    REF["Référentiel RGAA"]
    AGG["Agrégation"]
    LLMGW["Passerelle LLM"]
    REPORT["Rapports"]
    TYPES["Types et schémas"]
  end

  subgraph DATA["Données"]
    DB[("Base SQL<br/>Postgres ou SQLite")]
    FILES[("Fichiers<br/>captures, DOM")]
  end

  LLM["Fournisseur LLM<br/>Anthropic, Mistral, Ollama"]
  BROWSER["Navigateur<br/>Chromium via Playwright"]

  WEB --> API
  EXT -.-> API
  API --> QUEUE
  QUEUE --> CORE
  CLI --> CORE
  MCP --> CORE
  API --> DB
  CORE --> DB
  CORE --> FILES
  CORE --> LLM
  CORE --> BROWSER

  classDef iface fill:#EEEDFE,stroke:#534AB7,color:#3C3489
  classDef engine fill:#E1F5EE,stroke:#0F6E56,color:#085041
  class CLI,MCP,WEB,EXT iface
  class ORCH,COLLECT,DETECT,REF,AGG,LLMGW,REPORT,TYPES engine
```

**Deux chemins vers le moteur.**

| Chemin | Qui l'utilise | Particularité |
|---|---|---|
| Direct | CLI, serveur MCP | Appel du moteur dans le même processus. Base SQLite et fichiers locaux, aucun serveur. |
| Via l'API | Interface web, extension (plus tard) | L'API crée l'audit et enfile des jobs ; un worker exécute le moteur. Nécessaire car un audit dure de quelques dizaines de secondes à plusieurs minutes. |

Dans les deux cas, **le même code d'audit s'exécute**. Seuls changent le stockage et le mode de lancement (voir [§8](#8-modes-dexécution)).

## 3. Organisation du dépôt

Monorepo TypeScript (pnpm workspaces ou Turborepo). Proposition :

```
Auditor/
├── apps/
│   ├── web/             Interface web (Next.js) : projets, audits, relecture, exports
│   ├── cli/             Commande `a11y-audit` (audits locaux, intégration CI)
│   └── mcp/             Serveur MCP (agents de code)
├── packages/
│   ├── core/            Moteur d'audit (voir §4)
│   │   ├── orchestrator/
│   │   ├── collect/         Playwright : session, DOM rendu, captures, états
│   │   ├── detectors/
│   │   │   ├── static/      axe, nu-html, moteurs tiers, contrôles maison
│   │   │   ├── dynamic/     clavier, reflow, lien d'évitement, espacement…
│   │   │   └── ai/          jugement texte, jugement vision
│   │   ├── referential/     critères RGAA, mappings par détecteur, glossaire
│   │   ├── aggregate/       constats → verdicts proposés, couverture
│   │   ├── llm/             passerelle : fournisseur, cache, budget
│   │   └── reports/         HTML, XLSX (grille officielle), déclaration
│   ├── db/              Schéma, migrations, dépôts (SQLite et PostgreSQL)
│   └── shared/          Types et schémas Zod partagés (Finding, Verdict…)
├── fixtures/            Pages de test + attentes (tests d'intégration)
└── docs/                Ce document, le plan, la matrice, les specs
```

Règle de dépendance : `apps/*` dépendent de `packages/*`, jamais l'inverse ; `core` ne dépend pas de `db` directement (il passe par des interfaces, voir [§8](#8-modes-dexécution)).

Les paquets sont créés quand une étape du plan en a besoin : au départ, seul `packages/core` existe (les types y vivent tant que `apps/web` n'en a pas besoin) ; `apps/cli` arrive à l'étape 1.5, `packages/db` en phase 4.

## 4. Le moteur d'audit

```mermaid
flowchart TB
  PLAN["Plan d'audit<br/>pages, scénarios, options"] --> ORCH["Orchestrateur<br/>collecter, détecter, agréger"]
  ORCH --> COLLECT["Collecteur (Playwright)<br/>DOM rendu, captures, états"]

  subgraph DET["Détecteurs : même interface, sortie = constats"]
    direction LR
    subgraph STATIC["Statiques (sur le DOM)"]
      S1["axe-core"]
      S2["Nu Html Checker"]
      S3["Moteurs tiers (adaptateurs)"]
      S4["Contrôles maison"]
    end
    subgraph DYN["Dynamiques (page vivante)"]
      D1["Clavier et focus"]
      D2["Reflow et zoom"]
      D3["Lien d'évitement"]
      D4["Espacement du texte"]
    end
    subgraph AIJ["Jugement IA"]
      A1["Jugement sur le texte"]
      A2["Jugement par vision"]
      A3["Passerelle LLM"]
      A4["Cache et budget"]
    end
  end

  COLLECT --> DET
  DET -->|"Finding[]"| AGG["Agrégateur<br/>constats vers verdicts proposés"]
  REF["Référentiel RGAA<br/>critères, mappings, glossaire"] -.-> DET
  REF --> AGG
  AGG --> DB[("Base de données<br/>constats et verdicts")]
  AGG --> REPORT["Générateurs de rapports<br/>HTML, XLSX, déclaration"]

  classDef det fill:#E1F5EE,stroke:#0F6E56,color:#085041
  classDef ai fill:#EEEDFE,stroke:#534AB7,color:#3C3489
  class ORCH,COLLECT,AGG,S1,S2,S3,S4,D1,D2,D3,D4 det
  class A1,A2,A3,A4 ai
```

### 4.1 Responsabilités

| Brique | Rôle | Ne fait pas |
|---|---|---|
| **Orchestrateur** | Pour chaque page du plan : collecter, lancer les détecteurs, agréger. Gère l'isolation des erreurs (un détecteur qui plante ne bloque pas les autres) et enregistre un `DETECTOR_RUN` par détecteur. | Aucune logique RGAA. |
| **Collecteur** | Ouvre la page dans Playwright, applique la session ou le scénario (connexion, états), produit le DOM rendu et les captures. | Aucun jugement. |
| **Détecteurs** | Chacun évalue un sous-ensemble de critères et renvoie des `Finding[]`. | Ne produit jamais de verdict. |
| **Référentiel RGAA** | Liste des 106 critères, tests, glossaire, et table de correspondance *règle d'un détecteur → critères* (une règle peut concerner plusieurs critères, ex. `region` → 9.2 et 12.6 ; `AXE_TO_RGAA` du POC n'en autorisait qu'un). Sert aussi à calculer la couverture. | Aucune exécution. |
| **Agrégateur** | Regroupe les constats par page et par critère, dédoublonne, applique les règles de [§7](#7-règles-de-gestion) et produit les verdicts *proposés*. | Ne modifie jamais un verdict décidé par un humain. |
| **Passerelle LLM** | Seul point d'accès aux modèles : fournisseur interchangeable, validation Zod des réponses, nouvelle tentative, cache, plafond de coût. | Ne connaît pas le RGAA. |
| **Générateurs de rapports** | Produisent HTML, XLSX (grille officielle) et brouillon de déclaration d'accessibilité à partir des verdicts. | Ne recalculent pas les verdicts. |

### 4.2 Interfaces clés (proposition)

Fixées par la spec de l'étape 0.2 (`docs/specs/0.2-modele-constats-detecteurs.md`, qui fait foi pour le détail des règles de validation). Les données sont des schémas Zod dont les types sont déduits ; `Detector` et `DetectorContext` sont des interfaces.

```ts
type Level = 'certain' | 'ai' | 'review';

interface Finding {
  criterion: CriterionId;       // un seul critère : "1.1" ; "?" si la règle n'est pas encore rattachée
  test?: TestId;                // "1.1.1", si le détecteur le sait
  detector: string;             // identifiant du détecteur
  ruleId: string;               // règle interne au détecteur ("image-alt", "trap"…)
  level: Level;                 // certain = outil déterministe, ai = proposition IA, review = à examiner
  message: string;
  recommendation?: string;
  helpUrl?: string;
  evidence: Evidence[];         // element (sélecteur, html), excerpt, measure, screenshot ; au moins une preuve qui localise ou mesure
}
// Pas de status (déduit du niveau par l'agrégateur), pas d'id (attribué à l'enregistrement).
// Une règle liée à deux critères produit deux constats, regroupables par ruleId + sélecteur.

interface Detector {
  id: string;                   // "axe", "keyboard", "ai-text"…
  version: string;              // enregistrée avec chaque exécution
  kind: 'static' | 'dynamic' | 'ai';
  criteria: CriterionId[];      // critères RGAA que ce détecteur peut évaluer (alimente la couverture)
  run(ctx: DetectorContext): Promise<DetectorResult>;
}

interface DetectorContext {
  url: string;                  // URL finale de la page auditée
  page: Page;                   // page vivante (Playwright), chargée par le collecteur (depuis 1.3)
  // enrichi par les étapes suivantes : instantané (1.7), llm (3.1)
}

interface DetectorResult {
  findings: Finding[];
  notApplicable: CriterionId[]; // critères sans élément concerné sur la page (base de « non applicable »)
  warnings: string[];
}

// DetectorRun : detector, detectorVersion, criteria (couverture au moment de l'exécution), startedAt, durationMs,
// puis outcome 'succeeded' + result, ou outcome 'failed' + error.
```

Le champ `criteria` est la clé du statut « non évalué » : un critère n'est évaluable que si au moins un détecteur actif l'annonce. C'est ce que fait déjà `COVERED` dans le POC. Il est recopié dans chaque `DetectorRun`, pour que l'agrégateur n'ait besoin que des exécutions enregistrées.

## 5. Déroulé d'un audit

Mode serveur (interface web) :

```mermaid
sequenceDiagram
  actor U as Auditeur
  participant W as Interface web
  participant A as API
  participant Q as File de tâches
  participant K as Worker + moteur
  participant B as Navigateur
  participant L as Fournisseur LLM
  participant D as Base + fichiers

  U->>W: crée un audit (pages, options)
  W->>A: demande de création
  A->>D: enregistre l'audit (statut brouillon)
  A->>Q: enfile un job par page
  A-->>W: audit en cours
  Q->>K: job (une page)
  K->>B: charge la page, collecte, sondes dynamiques
  K->>L: jugements de pertinence (si activé)
  K->>D: constats, captures, verdicts proposés
  K->>D: page terminée
  Note over D: toutes les pages terminées : audit en relecture
  U->>W: relit les verdicts
  W->>A: valide ou corrige un verdict
  A->>D: met à jour le statut final + écrit la décision
  U->>W: exporte le rapport
```

Mode local (CLI) : même enchaînement sans API ni file de tâches : la CLI appelle l'orchestrateur, qui écrit dans SQLite et dans un dossier de fichiers. La relecture se fait alors dans l'interface web lancée en local sur la même base.

## 6. Modèle de données

```mermaid
erDiagram
  PROJECT ||--o{ AUDIT : contient
  PROJECT ||--o{ SCENARIO : definit
  SCENARIO |o--o{ SAMPLE_PAGE : "utilise par"
  AUDIT ||--o{ SAMPLE_PAGE : echantillon
  AUDIT ||--o{ REPORT : produit
  SAMPLE_PAGE ||--o{ SNAPSHOT : capture
  SAMPLE_PAGE ||--o{ DETECTOR_RUN : analyse
  DETECTOR_RUN ||--o{ FINDING : produit
  SNAPSHOT ||--o{ FINDING : "porte sur"
  FINDING ||--o{ EVIDENCE : "prouve par"
  RGAA_CRITERION ||--o{ FINDING : "rattache a"
  SAMPLE_PAGE ||--o{ CRITERION_VERDICT : evalue
  RGAA_CRITERION ||--o{ CRITERION_VERDICT : concerne
  CRITERION_VERDICT ||--o{ DECISION : historique
  USER ||--o{ DECISION : prend

  PROJECT {
    uuid id PK
    string name
    string root_url
    string rgaa_version
  }
  AUDIT {
    uuid id PK
    uuid project_id FK
    string status
    json config
  }
  SCENARIO {
    uuid id PK
    uuid project_id FK
    string name
    json steps
  }
  SAMPLE_PAGE {
    uuid id PK
    uuid audit_id FK
    uuid scenario_id FK
    string url
  }
  SNAPSHOT {
    uuid id PK
    uuid page_id FK
    string viewport
    string dom_ref
  }
  DETECTOR_RUN {
    uuid id PK
    uuid page_id FK
    string detector
    float llm_cost
  }
  FINDING {
    uuid id PK
    uuid run_id FK
    uuid snapshot_id FK
    string criterion_id FK
    string rule_id
    string level
  }
  EVIDENCE {
    uuid id PK
    uuid finding_id FK
    string kind
    string file_ref
  }
  CRITERION_VERDICT {
    uuid id PK
    uuid page_id FK
    string criterion_id FK
    string proposed_status
    string final_status
    string decided_by
  }
  DECISION {
    uuid id PK
    uuid verdict_id FK
    uuid user_id FK
    string from_status
    string to_status
  }
  USER {
    uuid id PK
    string name
    string role
  }
  RGAA_CRITERION {
    string id PK
    string theme
    string title
    string automation_level
  }
  REPORT {
    uuid id PK
    uuid audit_id FK
    string format
    string file_ref
  }
```

### 6.1 Entités

| Entité | Rôle | Champs et remarques |
|---|---|---|
| `PROJECT` | Un site à auditer. | `rgaa_version` (ex. `4.1.2`). À ajouter : `owner_id → USER`. |
| `AUDIT` | Une campagne datée sur un projet. | `status` ; `config` (JSON : IA activée, sondes activées, modèle, plafonds). À ajouter : `author_id → USER`, `created_at`, `finished_at`. |
| `SCENARIO` | Parcours scripté réutilisable (connexion, états). | `steps` en JSON. Les identifiants ne sont jamais stockés en clair (voir [§10](#10-points-ouverts)). |
| `SAMPLE_PAGE` | Une page de l'échantillon de l'audit. | `url`, `label`, `position`, `scenario_id` optionnel. |
| `SNAPSHOT` | État capturé d'une page : DOM rendu, captures. | `viewport` (1280, 320…), `state` (menu ouvert, etc.), `dom_ref` et `screenshot_ref` pointent vers des fichiers. |
| `DETECTOR_RUN` | Une exécution d'un détecteur sur une page. | `detector`, `version`, `criteria` (couverture déclarée), `started_at`, `duration_ms`, `outcome`, `error`, `not_applicable`, `warnings`, `llm_cost`, `llm_model`. Sert à la reproductibilité et au statut « non évalué ». |
| `FINDING` | Constat brut d'un détecteur. **Immuable.** Un seul critère par constat. | `level`, `detector`, `rule_id`, `test`, `message`, `recommendation`, `help_url`. `criterion_id` vaut `?` si la règle n'est pas rattachée. Pas de statut : il se déduit du niveau. Le sélecteur est porté par une preuve `element`. |
| `EVIDENCE` | Preuve attachée à un constat. | `kind` : capture, extrait de code, mesure ; `file_ref` ou valeur. |
| `CRITERION_VERDICT` | Verdict d'un critère **sur une page**. Couche de travail de l'auditeur. | `proposed_status` (moteur), `final_status`, `decided_by`, `comment`. Contrainte d'unicité : `(page_id, criterion_id)`. |
| `DECISION` | Journal des changements de statut (append-only). | `from_status`, `to_status`, `reason`, `user_id`, date. |
| `RGAA_CRITERION` | Référentiel (lecture seule, versionné). | `id` (`1.1`), `theme`, `title`, `automation_level` (🟢 🟡 🔴 de la matrice), `rgaa_version`. |
| `REPORT` | Export généré. | `format` (HTML, XLSX, déclaration), `version`, `file_ref`. |
| `USER` | Auditeur ou développeur. | `role`. Dépend du choix mono / multi-utilisateur ([§10](#10-points-ouverts)). |

### 6.2 Valeurs énumérées

| Champ | Valeurs |
|---|---|
| `AUDIT.status` | `draft`, `running`, `review`, `done`, `failed` |
| `FINDING.level` | `certain` (détecteur déterministe), `ai` (proposition IA), `review` (outil demande une vérification) |
| `EVIDENCE.kind` | `element`, `excerpt`, `measure`, `screenshot` |
| `CRITERION_VERDICT.proposed_status` | `non_conforme`, `a_verifier`, `aucun_probleme_detecte`, `non_applicable`, `non_evalue` |
| `CRITERION_VERDICT.final_status` | `C` (conforme), `NC` (non conforme), `NA` (non applicable) ; vide tant que l'auditeur n'a pas décidé (étape 4.3 : `non_evalue` n'est pas une décision) |
| `CRITERION_VERDICT.decided_by` | `tool`, `ai`, `human` |
| `SNAPSHOT.viewport` | `desktop` (1280 px), `mobile-320` (reflow), extensible |

## 7. Règles de gestion

1. **Granularité du verdict.** Un verdict est défini par page *et* par critère, comme dans la méthode officielle. Le taux de conformité d'un audit est calculé à la demande à partir de ces verdicts, jamais stocké.
2. **Pas de « conforme » par défaut.** Un critère sans constat est `aucun_probleme_detecte` seulement si au moins un détecteur actif le couvre (`Detector.criteria`) et s'est exécuté sans erreur ; sinon `non_evalue`. Il est `non_applicable` si un détecteur établit que la page ne contient aucun élément concerné (ex. règles axe-core `inapplicable`, inventaire du DOM) : c'est une proposition que l'auditeur confirme, comme les autres.
3. **Séparation proposé / final.** Le moteur n'écrit que `proposed_status`. `final_status` n'est modifié que par un humain, et `decided_by = ai` n'est jamais accepté pour un statut final.
4. **Un constat `certain` est un fait mesuré** (détecteur déterministe) ; il fait passer le verdict proposé à `non_conforme`. Un constat `ai` ou `review` fait passer le verdict à `a_verifier`.
5. **Preuve obligatoire.** Tout constat porte au moins un sélecteur, un extrait ou une mesure ; les sondes dynamiques joignent une capture quand c'est pertinent.
6. **Traçabilité.** Chaque changement de `final_status` écrit une `DECISION` (qui, quand, ancien, nouveau, motif). Le journal est en ajout seul.
7. **Isolation des erreurs.** L'échec d'un détecteur est enregistré dans `DETECTOR_RUN.error` et rend ses critères `non_evalue` pour cette page ; il ne bloque jamais l'audit.
8. **Constats non rattachés.** Une règle d'un détecteur absente de sa table de correspondance produit un constat avec `criterion_id = '?'` : le travail de cartographie restant reste visible.
9. **Données sortantes.** Seuls des extraits (alt, intitulés, titres, URL) partent vers un fournisseur LLM, et seulement si l'IA est activée pour l'audit. Le fournisseur et le modèle utilisés sont enregistrés par `DETECTOR_RUN`.
10. **Rapport = photographie.** Chaque `REPORT` est versionné et horodaté ; un nouvel export ne remplace pas les précédents.

## 8. Modes d'exécution

Pour que le même moteur fonctionne en local et en serveur, `core` ne dépend que d'interfaces (« ports ») que les applications implémentent :

```ts
interface AuditRepository {      // persistance des audits, pages, constats, verdicts, décisions
  /* … */
}
interface ArtifactStore {        // captures et DOM : dossier local ou stockage objet
  put(key: string, data: Uint8Array): Promise<string>;
  get(ref: string): Promise<Uint8Array>;
}
interface JobRunner {            // exécution des pages : séquentielle ou file de tâches
  enqueue(pageId: string): Promise<void>;
}
```

| | Local | Serveur |
|---|---|---|
| Lancement | CLI ou interface web locale | Interface web, API |
| Base | SQLite | PostgreSQL |
| Artefacts | Dossier `reports/` | Stockage objet (S3 compatible) |
| Jobs | Exécution directe dans le processus | BullMQ + Redis + workers |
| Utilisateurs | Un seul, sans authentification | Comptes, rôles, éventuellement organisations |

Le mode local est livrable en premier ; le mode serveur ajoute les implémentations manquantes sans toucher au moteur.

## 9. Passer du POC à la cible

| POC (`POC/src`) | Cible |
|---|---|
| `collect.ts`, `browser-extract.ts` | `core/collect` |
| `detect.ts` (conversion axe, doctype, placeholder) | `core/detectors/static` (un détecteur par moteur) |
| `dynamic/*` (clavier, reflow, lien d'évitement) | `core/detectors/dynamic` |
| `ai/*` (`llm.ts`, `judge.ts`, `checks.ts`) | `core/llm` (passerelle) et `core/detectors/ai` |
| `rgaa.ts` (`CRITERIA`, `AXE_TO_RGAA`, `COVERED`) | `core/referential` (+ `RGAA_CRITERION` en base) |
| `audit.ts` (`buildCriteriaRows`) | `core/aggregate` et `core/orchestrator` |
| `report.ts` | `core/reports` |
| `cli.ts`, `selftest.ts` | `apps/cli` et tests d'intégration (Vitest) sur `fixtures/` |

Le POC n'est pas déplacé : chaque brique est réécrite en TDD dans `Auditor/`, en s'en inspirant.

### Étapes

Voir `plan.md` : critères automatiques → tests dynamiques → IA → agrégation complète, persistance et rapports → interface web → mode serveur et extensions.

## 10. Points ouverts

À trancher avant ou pendant la phase 1 :

1. **Mono-utilisateur local ou multi-utilisateurs dès le départ ?** C'est la décision qui structure le plus : elle conditionne `USER`, les droits, PostgreSQL contre SQLite et la file de tâches. *Recommandation : local d'abord.*
2. **Pages protégées par une connexion.** Comment stocker et protéger les identifiants d'un `SCENARIO` (chiffrement, coffre, saisie à chaque audit) ?
3. **Méthode d'échantillonnage.** La méthode officielle impose un échantillon de pages représentatif ; l'outil doit-il aider à le constituer (crawl, suggestions) ?
4. **Calcul du taux de conformité.** *Décidé en partie (10 décembre 2026) :* le taux n'est calculé que sur des statuts finaux complets (chaque critère de chaque page décidé par l'auditeur), jamais sur les propositions de l'outil ; étape 5.5, après l'interface de relecture. Restent à trancher à cette étape : formule du taux d'une page, arrondi.
5. **Format de la grille et de la déclaration.** Reproduire la grille d'audit officielle en XLSX ; modèle de déclaration d'accessibilité à valider.
6. **Données et RGPD.** Hébergement, choix du fournisseur LLM, conservation des captures et du DOM de sites clients.
7. **Cache LLM.** Table dédiée ou cache de fichiers ; clé de cache (extrait + prompt + modèle).
8. **Versions du RGAA.** Gérer plusieurs versions du référentiel (4.1.2 aujourd'hui) sans casser les audits existants.
9. **Organisation.** Notion d'organisation ou d'équipe, partage d'un audit entre auditeurs.
10. **Extension navigateur.** Rôle exact (audit de la page ouverte, sessions authentifiées) et mode de communication avec l'API.

Points tranchés :

- **Nu Html Checker** : exécution locale uniquement (Java ou conteneur) ; le service en ligne du W3C est exclu car il recevrait le HTML des sites audités.
- **Proposer « non applicable »** : oui, `non_applicable` est ajouté à `proposed_status` (voir §6.2 et la règle 2 de §7).
- **API en mode local** (10 décembre 2026) : pas de service d'API séparé ; l'application Next.js porte l'API (Server Actions pour les écritures de l'interface, Route Handlers pour les fichiers, l'avancement et une future API JSON), au-dessus d'une couche de services indépendante de Next (cas d'usage), réutilisable par une API séparée en mode serveur. Le moteur s'exécute dans un processus de travail lancé par l'application (port `JobRunner`), jamais dans une requête.
- **Application d'audit** (10 décembre 2026) : fonctionnement inspiré d'Ara (DINUM), préremplie par le moteur ; 106 critères seulement ; pas de page d'éléments transverses ; voir `plan.md`, phase 5.

---

*Dernière mise à jour : 7 décembre 2026. Les numéros et intitulés de critères renvoient à `rgaa-tools-matrix.md` ; le libellé officiel du RGAA fait foi.*
