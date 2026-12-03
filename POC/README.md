# a11y-audit-poc

POC d'un outil de **pré-audit d'accessibilité RGAA 4.1** : navigateur réel (Playwright) + axe-core + jugement par IA,
avec un rapport organisé par critère RGAA.

> Ce n'est **pas** un audit RGAA officiel. Une seule page à la fois, des critères volontairement limités,
> et les verdicts de l'IA sont des **propositions à valider par un humain**.

## Installation

```bash
npm install
npx playwright install chromium
cp .env.example .env        # puis configurer un fournisseur d'IA (optionnel, voir ci-dessous)
```

Prérequis : Node 20 ou plus.

## Fournisseur d'IA (optionnel)

Sans configuration, l'outil tourne sans IA. Deux modes, à choisir dans `.env` :

- **Anthropic** (`ANTHROPIC_API_KEY`) : payant.
- **Compatible OpenAI** (`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`) : Mistral, Gemini, Groq, Ollama en local, etc.
  Plusieurs ont un palier gratuit, mais **les offres et quotas changent** : vérifier chez le fournisseur,
  ainsi que l'usage éventuel des données pour l'entraînement. Ne pas envoyer de contenu client sur un palier gratuit
  sans avoir lu ses conditions. Les petits modèles jugent moins bien : si la sortie JSON est invalide après un réessai,
  le critère est signalé « à vérifier » avec la cause de l'échec dans les avertissements.

## Utilisation

```bash
# Test rapide, sans IA, sur une page volontairement défectueuse fournie dans le projet
npm run demo

# Audit d'une ou plusieurs pages (avec IA si la clé API est renseignée)
npm run audit -- https://exemple.fr https://exemple.fr/contact

# Sans IA
npm run audit -- https://exemple.fr --no-ai

# Sans tests dynamiques (plus rapide)
npm run audit -- https://exemple.fr --no-dynamic

# Vérifier que l'outil relève bien les défauts des pages de test, et uniquement ceux-là
npm run selftest
```

Chaque audit crée un dossier `reports/<page>-<date>/` contenant `report.html`, `report.json` et `screenshot.png`.

## Ce que fait le POC

| Étape | Fichier | Rôle |
|---|---|---|
| Collecte | `src/collect.ts`, `src/browser-extract.ts` | Charge la page (DOM rendu), extrait images, liens, champs, titres, lance axe-core |
| Détection | `src/detect.ts` | Convertit les résultats axe-core en constats ; vérifications maison (doctype) |
| Cartographie | `src/rgaa.ts` | Table règle axe-core → critère RGAA, intitulés des critères, checklist manuelle |
| Tests dynamiques | `src/dynamic/*` | Parcours clavier (pièges 12.9, éléments non atteints 7.3), lien d'évitement (12.7), rendu à 320 px (10.11) |
| Jugement IA | `src/ai/*` | Pertinence des alt (1.3), liens (6.1), étiquettes (11.2), titre de page (8.6) |
| Orchestration | `src/audit.ts` | Assemble les constats par critère, avec niveau de confiance |
| Sortie | `src/report.ts`, `src/cli.ts` | Rapport HTML + JSON, résumé en console |

### Niveaux de confiance d'un constat

- **Détecté par un outil** : règle déterministe (axe-core, vérifications maison).
- **Proposé par l'IA — à valider** : jugement de pertinence, toujours à relire.
- **Outil : vérification demandée** : cas que axe-core classe « incomplete ».

## Limites connues

- **Une seule page, un seul état** : pas de parcours, pas de pages derrière un login.
- **Tests dynamiques limités** : clavier (pièges, éléments non atteints), lien d'évitement et rendu à 320 px seulement.
  Restent manuels : focus visible (10.7), zoom 200 % (10.4), espacement du texte, ordre de tabulation visuel (seuls les `tabindex`
  positifs sont détectés), usage des composants (menus, modales, onglets), contenu des iframes et du shadow DOM.
- **Les constats dynamiques sont souvent « à vérifier »** : un piège clavier peut être une boîte de dialogue modale légitime,
  un élément non atteint peut relever d'une navigation par flèches, un défilement horizontal peut être admis pour un tableau de données.
- **L'IA ne voit pas les images** : elle juge l'alt d'après le nom de fichier et le contexte. Étape suivante naturelle : envoyer des captures à un modèle avec vision.
- **Cartographie axe-core → RGAA approximative** (`src/rgaa.ts`) : à valider critère par critère avec le référentiel officiel. Les règles non rattachées remontent avec le critère `?`.
- **Messages axe-core en anglais** (la localisation française existe dans axe-core, non activée ici).
- **Données envoyées à l'API** : des extraits de la page (textes d'alt, intitulés, titres, URL) partent chez le fournisseur d'IA. À cadrer (RGPD, préproduction) avant usage client ; `--no-ai` désactive tout envoi.
- **Coût** : au plus 4 appels au modèle par page, 40 éléments maximum par appel (`MAX_ITEMS` dans `src/ai/checks.ts`).

## Pistes pour la suite

1. Valider et compléter `AXE_TO_RGAA` avec le référentiel officiel, ajouter les critères manquants.
2. Autres tests dynamiques : focus visible (10.7), zoom 200 % (10.4), espacement du texte (10.12), activation des composants (aria-expanded, Échap).
3. Vision : captures d'écran envoyées au modèle pour 1.3, 3.1 et la cohérence visuelle.
4. Échantillon de pages et agrégation du taux de conformité sur plusieurs pages.
5. Valider les sorties du modèle contre un corpus d'audits d'experts pour mesurer faux positifs et faux négatifs.
6. Interface de relecture (Next.js) : valider/corriger chaque verdict, enregistrer qui a décidé.
