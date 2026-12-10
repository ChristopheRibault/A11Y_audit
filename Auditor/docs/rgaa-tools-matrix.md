# Matrice critères RGAA × outils de vérification

Document de travail du projet : pour chacun des 106 critères du RGAA 4.1, quels outils peuvent contribuer à le vérifier, et à quel niveau de fiabilité.

> **À lire avant d’utiliser ce tableau.**
> - La liste des 106 critères et leurs intitulés vient de la table de correspondance RGAA ↔ WCAG de la DINUM (intitulés de la version 4.0, formulés en 4.1.2 de façon parfois légèrement différente). Les intitulés ci-dessous sont des reformulations abrégées : le libellé officiel fait foi.
> - Les colonnes **axe**, **Playwright**, **IA** et **Nu HTML** sont mon analyse du périmètre de chaque outil ; les identifiants de règles axe-core sont issus de ma connaissance d’axe-core 4.x (voir la commande de vérification plus bas).
> - Les colonnes **Asqatasun** et **Autres moteurs WCAG** sont des **présomptions** : `?` signifie « probablement couvert, à confirmer en lançant l’outil sur une fixture », `—` « probablement non couvert ». Je n’ai pas lu les listes de tests de ces outils critère par critère.
> - La correspondance avec les critères WCAG est indicative. Les cas particuliers du RGAA (« hors cas particuliers ») ne sont pas détaillés ici.

## Légende

**Niveau d’automatisation d’un critère**

| | Signification |
|---|---|
| 🟢 | Une non-conformité peut être détectée de façon fiable par un outil (le test peut être conclu automatiquement, sauf cas particuliers). |
| 🟡 | Un outil détecte des indices ou tranche une partie du test ; un humain doit conclure (pertinence, heuristique, plusieurs pages, cas particuliers). |
| 🔴 | Vérification surtout manuelle ; les outils peuvent au mieux préparer le terrain (liste d’éléments, captures). |

**Symboles des colonnes**

| Colonne | `●` | `◐` | `○` | `—` | autre |
|---|---|---|---|---|---|
| axe, Nu HTML | bien couvert | partiel (présence, validité, indice) | | non couvert | |
| Playwright | implémenté dans le POC | implémenté partiellement | prévu ou possible, pas encore fait | non pertinent | |
| IA | bon candidat (jugement sur le texte/DOM) | aide possible, fiabilité moyenne | | pas d’apport attendu | `v` : nécessite la vision (captures d’écran) |
| Asqatasun, autres moteurs | | | | probablement non couvert | `?` probablement couvert, à confirmer |

## Les outils (colonnes)

| Colonne | Outil | Rôle dans le projet |
|---|---|---|
| **axe** | axe-core (via `@axe-core/playwright`) | Moteur de règles WCAG exécuté sur la page rendue. Déjà branché. Les identifiants de règles sont listés plus bas. |
| **Playwright** | Navigateur piloté : collecte du DOM, contrôles maison, sondes dynamiques | Mesures que seul un navigateur permet : clavier, focus, fenêtre de 320 px, zoom, états. Déjà branché pour 4.10, 8.1, 11.1 (partiel), 7.3 (partiel), 10.4, 10.7, 10.11, 10.12, 12.7, 12.9, 13.2, 13.9 ; et, sur un échantillon de pages, 11.3, 12.1, 12.2, 12.4, 12.5 (comparaison des pages). |
| **IA** | LLM (Anthropic, Mistral, etc.) | Jugement de pertinence sur des extraits de page ; avec vision, sur des captures. Déjà branché pour 1.3, 6.1, 8.6, 11.2 (texte seulement). |
| **Nu HTML** | Nu Html Checker (validateur W3C) | Validité du code source (8.1, 8.2) et erreurs de structure. Pas encore branché. |
| **Asqatasun** | Moteur libre d’audit RGAA (tests RGAA natifs) | Utilisé par l’observatoire de l’accessibilité numérique, qui annonce couvrir 45 % du RGAA (117 tests sur 257). Bon candidat comme second avis RGAA. Pas encore branché. |
| **Autres moteurs WCAG** | IBM equal-access, Siteimprove Alfa, HTML_CodeSniffer, WAVE (API payante) | Moteurs de règles WCAG qui recoupent axe-core et en complètent quelques règles. L’apport principal est la redondance (un second avis) plutôt que de nouveaux critères. Pas encore branchés. |

Non retenus en colonne : **Lighthouse** (son volet accessibilité utilise un sous-ensemble des règles axe-core), **Colour Contrast Analyser** et **Assistant RGAA** (outils d’appoint pour l’auditeur humain, pas des moteurs automatisables).

## Synthèse

Sur les 106 critères : **9 🟢**, **63 🟡**, **34 🔴**.

| Thème | Critères | 🟢 | 🟡 | 🔴 |
|---|---:|---:|---:|---:|
| 1. Images | 9 | 1 | 4 | 4 |
| 2. Cadres | 2 | 1 | 1 | 0 |
| 3. Couleurs | 3 | 0 | 1 | 2 |
| 4. Multimédia | 13 | 0 | 2 | 11 |
| 5. Tableaux | 8 | 0 | 7 | 1 |
| 6. Liens | 2 | 1 | 1 | 0 |
| 7. Scripts | 5 | 0 | 2 | 3 |
| 8. Éléments obligatoires | 10 | 4 | 5 | 1 |
| 9. Structuration de l’information | 4 | 0 | 4 | 0 |
| 10. Présentation de l’information | 14 | 1 | 8 | 5 |
| 11. Formulaires | 13 | 1 | 11 | 1 |
| 12. Navigation | 11 | 0 | 9 | 2 |
| 13. Consultation | 12 | 0 | 8 | 4 |

## La matrice

### 1. Images

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 1.1 | Image informative : alternative textuelle présente | 1.1.1 | 🟢 | ● | — | — | — | ? | ? | Un alt vide marque une image décorative (voir 1.2), pas une erreur ici. |
| 1.2 | Image de décoration ignorée par les technologies d’assistance | 1.1.1 · 4.1.2 | 🟡 | ◐ | ○ | ◐ v | — | ? | ? |  |
| 1.3 | Alternative d’une image informative pertinente | 1.1.1 | 🟡 | ◐ | — | ● | — | ? | ? | Détecteur `ai-image-alt` (3.4) : l’IA juge l’alternative d’après le nom de fichier, le texte voisin, la légende, le lien et le contexte de la page ; non pertinente ou incertaine → « à vérifier » (proposition de l’IA). Test RGAA selon le type d’image (1.3.1, 1.3.2, 1.3.3, 1.3.6). La vision (3.5) fiabiliserait. |
| 1.4 | Image CAPTCHA / image-test : l’alternative en identifie nature et fonction | 1.1.1 | 🔴 | — | — | ◐ v | — | ? | — |  |
| 1.5 | CAPTCHA : solution d’accès alternatif présente | 1.1.1 | 🔴 | — | — | — | — | — | — |  |
| 1.6 | Image informative : description détaillée si nécessaire | 1.1.1 | 🔴 | — | — | ◐ v | — | ? | — |  |
| 1.7 | Description détaillée pertinente | 1.1.1 | 🔴 | — | — | — | — | — | — |  |
| 1.8 | Image-texte remplacée par du texte stylé si possible | 1.4.5 | 🟡 | — | — | ● v | — | — | — |  |
| 1.9 | Légende d’image correctement reliée à l’image | 1.3.1 | 🟡 | — | ○ | ◐ | — | ? | — |  |

### 2. Cadres

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 2.1 | Cadre (iframe) : titre de cadre présent | 4.1.2 | 🟢 | ● | — | — | — | ? | ? |  |
| 2.2 | Titre de cadre pertinent | 4.1.2 | 🟡 | ◐ | — | ● | — | ? | ? |  |

### 3. Couleurs

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 3.1 | Information non donnée uniquement par la couleur | 1.4.1 | 🔴 | — | — | ◐ v | — | — | — |  |
| 3.2 | Contraste texte / arrière-plan suffisant | 1.4.3 | 🟡 | ● | — | — | — | — | ? | axe renvoie des « incomplete » (fond image, dégradé) à relire. |
| 3.3 | Contraste des composants d’interface et graphiques informatifs | 1.4.11 | 🔴 | — | ○ | ◐ v | — | — | — | Aucun outil standard : calcul du contraste des bordures/icônes à prototyper. |

### 4. Multimédia

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 4.1 | Média temporel : transcription ou audiodescription si nécessaire | 1.2.1 · 1.2.3 | 🔴 | — | — | — | — | ? | — |  |
| 4.2 | Transcription / audiodescription pertinente | 1.2.1 · 1.2.3 | 🔴 | — | — | — | — | — | — |  |
| 4.3 | Média synchronisé : sous-titres synchronisés si nécessaire | 1.2.2 | 🟡 | ◐ | ○ | — | — | ? | ? | Détecte une piste \<track>, pas la qualité ni la synchronisation. |
| 4.4 | Sous-titres pertinents | 1.2.2 | 🔴 | — | — | — | — | — | — |  |
| 4.5 | Audiodescription synchronisée si nécessaire | 1.2.5 | 🔴 | — | — | — | — | — | — |  |
| 4.6 | Audiodescription pertinente | 1.2.5 | 🔴 | — | — | — | — | — | — |  |
| 4.7 | Média temporel clairement identifiable | 1.1.1 | 🔴 | — | ○ | ◐ | — | — | — |  |
| 4.8 | Média non temporel : alternative si nécessaire | 1.1.1 | 🔴 | — | — | — | — | — | — |  |
| 4.9 | Alternative du média non temporel pertinente | 1.1.1 | 🔴 | — | — | — | — | — | — |  |
| 4.10 | Son déclenché automatiquement contrôlable | 1.4.2 | 🟡 | ◐ | ◐ v | — | — | — | ? | Règle axe `no-autoplay-audio` (attribut `autoplay`) ; détecteur `autoplay` (2.7) : relevé installé avant la page (appels de `play()`, même `new Audio()` hors du DOM), rechargement, 2 s d'observation ; son de plus de 3 s ou en boucle, ni muet ni arrêtable par des contrôles natifs visibles → « à vérifier » (la demande de lecture : Chromium bloque la lecture sans action). Web Audio et lecteurs dans des cadres non vus. |
| 4.11 | Média temporel contrôlable au clavier et au pointeur | 2.1.1 · 2.1.2 | 🔴 | — | ○ | — | — | — | — |  |
| 4.12 | Média non temporel contrôlable au clavier et au pointeur | 2.1.1 · 2.1.2 | 🔴 | — | ○ | — | — | — | — |  |
| 4.13 | Média compatible avec les technologies d’assistance | 4.1.2 | 🔴 | — | — | — | — | — | — |  |

### 5. Tableaux

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 5.1 | Tableau de données complexe : résumé présent | 1.3.1 | 🟡 | — | ○ | ◐ | — | ? | — | Distinguer tableau de données / de mise en forme demande du jugement (5.x). |
| 5.2 | Résumé de tableau pertinent | 1.3.1 | 🟡 | ◐ | — | ● | — | ? | — |  |
| 5.3 | Tableau de mise en forme : contenu linéarisé compréhensible | 1.3.2 | 🔴 | — | — | ◐ | — | — | — |  |
| 5.4 | Titre de tableau correctement associé au tableau | 1.3.1 | 🟡 | ◐ | ○ | — | — | ? | ? |  |
| 5.5 | Titre de tableau pertinent | 1.3.1 | 🟡 | — | — | ● | — | ? | — |  |
| 5.6 | En-têtes de colonnes et de lignes correctement déclarés | 1.3.1 | 🟡 | ◐ | — | — | ◐ | ? | ? |  |
| 5.7 | Technique appropriée pour associer cellules et en-têtes | 1.3.1 | 🟡 | ◐ | — | — | ◐ | ? | ? |  |
| 5.8 | Tableau de mise en forme sans éléments de tableau de données | 1.3.1 | 🟡 | — | ○ | ◐ | — | ? | — |  |

### 6. Liens

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 6.1 | Lien explicite | 2.4.4 | 🟡 | ◐ | ○ | ● | — | ? | ? | Détecteur `ai-link` (3.4) : l’IA reçoit l’intitulé, l’adresse sans paramètres, le texte du bloc parent, le titre de section, les en-têtes de cellule et le contexte de la page ; intitulé non explicite ou incertain → « à vérifier ». Au-delà de 40 liens distincts, les autres → « à vérifier » (non jugés). |
| 6.2 | Lien avec intitulé | 1.1.1 · 2.4.4 | 🟢 | ● | — | — | — | ? | ? |  |

### 7. Scripts

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 7.1 | Script compatible avec les technologies d’assistance | 4.1.2 · 2.5.3 | 🟡 | ◐ | — | — | — | — | ? | Les règles ARIA d’axe vérifient la validité, pas la restitution réelle. |
| 7.2 | Alternative de script pertinente | 1.1.1 · 4.1.2 | 🔴 | — | — | — | — | — | — |  |
| 7.3 | Script contrôlable au clavier et au pointeur | 2.1.1 | 🟡 | ◐ | ◐ | — | — | — | ? | Détecteur `keyboard` (2.2) : constats indicatifs « à vérifier » (élément focalisable jamais atteint à Tab, 7.3.1 ; focus retiré par un script, 7.3.2) ; critère non couvert, l’usage des composants reste manuel. |
| 7.4 | Changement de contexte : utilisateur averti ou en contrôle | 3.2.1 · 3.2.2 | 🔴 | — | ○ | — | — | — | — |  |
| 7.5 | Messages de statut restitués par les technologies d’assistance | 4.1.3 | 🔴 | — | ○ | — | — | — | — |  |

### 8. Éléments obligatoires

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 8.1 | Type de document défini (doctype) | 4.1.1 | 🟢 | — | ● | — | ● | ? | — | Détecteur `html-checks` (1.7) : doctype absent ou mal placé (certain), inhabituel (à vérifier) ; axe ne le vérifie pas. |
| 8.2 | Code source valide | 4.1.1 | 🟢 | ◐ | — | — | ● | ? | ? | Détecteur `nu-html` (1.8) : Nu Html Checker local sur le DOM rendu ; erreurs CSS et de doctype écartées ; défauts réparés par le navigateur (attribut doublé…) non vus. |
| 8.3 | Langue par défaut présente | 3.1.1 | 🟢 | ● | — | — | — | ? | ? |  |
| 8.4 | Code de langue par défaut pertinent | 3.1.1 | 🟡 | ● | — | ◐ | ◐ | ? | ? | Comparer la langue détectée du texte à l’attribut lang (IA ou bibliothèque de détection). |
| 8.5 | Titre de page présent | 2.4.2 | 🟢 | ● | — | — | — | ? | ? |  |
| 8.6 | Titre de page pertinent | 2.4.2 | 🟡 | — | — | ● | — | ? | — | Détecteur `ai-page-title` (3.4) : titre comparé à l’adresse, au nom du site et au plan des titres ; page sans titre → « non applicable » proposé (l’absence relève du 8.5). |
| 8.7 | Changements de langue indiqués dans le code | 3.1.2 | 🟡 | — | — | ◐ | — | ? | — |  |
| 8.8 | Code de langue des changements valide et pertinent | 3.1.2 | 🟡 | ● | — | ◐ | ◐ | ? | ? |  |
| 8.9 | Balises non utilisées uniquement à des fins de présentation | 1.3.1 | 🟡 | — | — | ◐ | — | ? | — |  |
| 8.10 | Changements de sens de lecture signalés | 1.3.2 | 🔴 | — | — | — | — | — | — |  |

### 9. Structuration de l’information

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 9.1 | Information structurée par des titres appropriés | 1.3.1 · 2.4.6 | 🟡 | ◐ | — | ◐ | — | ? | ? |  |
| 9.2 | Structure du document cohérente | 1.3.1 | 🟡 | ◐ | — | ◐ | — | ? | ? |  |
| 9.3 | Listes correctement structurées | 1.3.1 | 🟡 | ● | — | ◐ | ◐ | ? | ? |  |
| 9.4 | Citations correctement indiquées | 1.3.1 | 🟡 | — | — | ◐ | — | ? | — |  |

### 10. Présentation de l’information

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 10.1 | Feuilles de styles utilisées pour la présentation | 1.3.1 · 1.3.2 | 🟡 | — | ○ | — | ◐ | ? | — |  |
| 10.2 | Contenu visible présent quand les CSS sont désactivées | 1.3.2 | 🟡 | — | ○ | ◐ v | — | — | — |  |
| 10.3 | Information compréhensible quand les CSS sont désactivées | 1.3.2 | 🔴 | — | ○ | ◐ v | — | — | — |  |
| 10.4 | Texte lisible à 200 % de taille de caractères | 1.4.4 | 🟡 | ◐ | ◐ v | — | — | — | ? | Règles axe `meta-viewport`, `meta-viewport-large` ; détecteur `text-zoom` (2.6) : fenêtre ramenée de 1280 à 640 px sans rechargement (zoom graphique de 200 %), boîtes de texte mesurées avant et après ; texte nouvellement coupé (`overflow: hidden`) ou qui déborde de sa boîte → « à vérifier » (toujours `review`) ; depuis 2.8, élément apparu avec la mise en page étroite et débordement horizontal visible (relève du 10.11) ignorés, fin des transitions attendue, excédent ramené au texte visible (contenu invisible, images et marges ne comptent plus). Zoom du texte seul non simulé ; la vérification finale reste manuelle. |
| 10.5 | Déclarations CSS de couleurs de fond et de police correctes | 1.4.3 | 🟡 | — | ○ | — | — | ? | — |  |
| 10.6 | Liens non évidents visibles par rapport au texte environnant | 1.4.1 | 🟡 | ◐ | — | — | — | — | ? |  |
| 10.7 | Prise de focus visible | 2.4.7 · 1.4.1 | 🟡 | — | ○ | ◐ v | — | — | — | Détecteur `focus-visible` (2.5) : parcours au clavier, zone de l'élément (agrandie de 32 px) capturée avec et sans focus, comparée octet pour octet ; captures identiques (zone, puis fenêtre entière depuis 2.8) ou élément invisible au focus → « à vérifier » (toujours `review`) ; élément recouvert par un élément fixé ou collant (bandeau de cookies) → `focus-covered`, qui le nomme (2.8). Contraste de l'indicateur non mesuré. |
| 10.8 | Contenus cachés ignorés par les technologies d’assistance (si c’est voulu) | 1.3.2 | 🟡 | ◐ | ○ | — | — | — | — |  |
| 10.9 | Information non donnée uniquement par la forme, la taille ou la position | 1.3.3 · 1.4.1 | 🔴 | — | — | ◐ v | — | — | — |  |
| 10.10 | Idem 10.9, mise en œuvre pertinente | 1.3.3 · 1.4.1 | 🔴 | — | — | ◐ v | — | — | — |  |
| 10.11 | Contenus sans défilement horizontal à 320 px (vertical à 256 px de haut) | 1.4.10 | 🟢 | — | ● | — | — | — | — | Détecteur `reflow` (2.4) : fenêtre réduite à 320 × 256 sans rechargement (agrandissement à 400 %), défilement horizontal mesuré, éléments responsables désignés ; hors exceptions → non conforme ; tableau, image, vidéo, contenu intégré, code → à vérifier ; fenêtre qui coupe (`overflow-x: hidden`) → à vérifier. 10.11.2 (lecture verticale) non mesuré. |
| 10.12 | Espacement du texte redéfinissable sans perte | 1.4.12 | 🟡 | ◐ | ◐ v | — | — | — | — | Règle axe `avoid-inline-spacing` ; détecteur `text-spacing` (2.6) : feuille d'espacement du WCAG (interlignage 1,5, paragraphes 2, lettres 0,12, mots 0,16) ajoutée au document et aux racines fantômes, y compris sous CSP stricte ; texte nouvellement coupé ou qui déborde → « à vérifier » (toujours `review`) ; depuis 2.8, fin des transitions attendue et excédent ramené au texte visible. Chevauchement réel non mesuré. |
| 10.13 | Contenus additionnels au survol/focus contrôlables | 1.4.13 | 🔴 | — | ○ | — | — | — | — |  |
| 10.14 | Contenus additionnels en CSS seul accessibles au clavier et au pointeur | 2.1.1 | 🔴 | — | ○ | — | — | — | — |  |

### 11. Formulaires

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 11.1 | Champ de formulaire avec étiquette | 1.3.1 · 2.4.6 · 3.3.2 · 4.1.2 | 🟢 | ● | ◐ | — | — | ? | ? | Détecteur `html-checks` (1.7) : un placeholder seul est non conforme (test 11.1.1) ; axe l’accepte comme nom accessible. |
| 11.2 | Étiquette de champ pertinente | 2.4.6 · 2.5.3 · 3.3.2 | 🟡 | ◐ | — | ● | — | ? | — | Détecteur `ai-field-label` (3.4) : étiquette jugée avec le type de champ, l’étiquette visible, le groupe, la description, le formulaire et le titre de section (jamais la valeur saisie). 11.2.5 (nom accessible qui contient l’intitulé visible) : contrôle déterministe, pas d’IA. |
| 11.3 | Étiquettes cohérentes pour des champs de même fonction | 3.2.4 | 🟡 | — | ● | ◐ | — | ? | — | Détecteur d’échantillon `site-consistency` (4.2) : champs regroupés par fonction (`autocomplete`, type, `name`), étiquettes comparées dans la page et d’une page à l’autre de l’ensemble ; toujours à vérifier. |
| 11.4 | Étiquette et champ accolés | 3.3.2 | 🟡 | — | ○ | ◐ v | — | — | — |  |
| 11.5 | Champs de même nature regroupés si nécessaire | 1.3.1 | 🟡 | — | ○ | ◐ | — | ? | — |  |
| 11.6 | Regroupement de champs avec légende | 1.3.1 | 🟡 | — | ○ | — | — | ? | — |  |
| 11.7 | Légende de regroupement pertinente | 3.3.2 | 🟡 | — | — | ● | — | ? | — |  |
| 11.8 | Items d’une liste de choix regroupés de façon pertinente | 1.3.1 | 🟡 | — | ○ | ◐ | — | ? | — |  |
| 11.9 | Intitulé de bouton pertinent | 2.5.3 · 4.1.2 | 🟡 | ◐ | — | ● | — | ? | ? |  |
| 11.10 | Contrôle de saisie utilisé de façon pertinente | 3.3.1 · 3.3.2 | 🟡 | — | ○ | ◐ | — | — | — |  |
| 11.11 | Suggestions pour corriger les erreurs de saisie | 3.3.3 | 🟡 | — | ○ | ◐ | — | — | — |  |
| 11.12 | Saisies à enjeu (données, finances, examen) : vérification, annulation ou confirmation | 3.3.4 | 🔴 | — | — | — | — | — | — |  |
| 11.13 | Finalité du champ déductible (remplissage automatique) | 1.3.5 | 🟡 | ◐ | ○ | — | — | ? | ? |  |

### 12. Navigation

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 12.1 | Au moins deux systèmes de navigation par ensemble de pages | 2.4.5 | 🟡 | — | ● | ◐ | — | — | — | Détecteur d’échantillon `site-consistency` (4.2) : menu (`nav`), moteur de recherche, plan du site repérés sur chaque page ; moins de deux → à vérifier (un menu sans `nav` n’est pas repéré). Page de connexion exclue. |
| 12.2 | Menu et barres de navigation toujours à la même place | 3.2.3 | 🟡 | — | ● | — | — | — | — | `site-consistency` (4.2) : menus, fils d’Ariane, évitements reconnus d’une page à l’autre (nom, liens communs) ; place (16 px de tolérance), ordre dans le code, menu absent → à vérifier. Accueil : « non applicable » proposé. |
| 12.3 | Page « plan du site » pertinente | 2.4.5 | 🟡 | — | ○ | ◐ | — | — | — | Liens du plan du site fonctionnels (12.3.2) : possible en visitant chaque lien, reporté (4.2). |
| 12.4 | Plan du site atteignable de manière identique | 2.4.5 · 3.2.3 | 🟡 | — | ● | — | — | — | — | `site-consistency` (4.2) : accès présent, même nature, même place (région, position), même ordre relatif aux menus ; à vérifier. |
| 12.5 | Moteur de recherche atteignable de manière identique | 3.2.3 | 🟡 | — | ● | — | — | — | — | `site-consistency` (4.2) : même règle que le 12.4 pour l’accès à la recherche (champ, bouton ou lien). |
| 12.6 | Zones de regroupement (en-tête, nav, contenu, pied…) atteignables ou évitables | 1.3.1 · 2.4.1 | 🟡 | ◐ | ○ | — | — | ? | ? |  |
| 12.7 | Lien d’évitement ou d’accès rapide au contenu principal | 2.4.1 | 🟡 | ◐ | ● | — | — | ? | ? | Détecteur `skip-link` (2.3) : lien d’ancre parmi les 5 premiers éléments atteints à Tab ; cible absente ou Tab qui ne part pas de la cible après activation → non conforme ; absent, invisible au focus, cible hors de `main` → à vérifier. La règle axe `bypass` passe avec un simple titre ou `main` : seule, elle ne suffit pas au 12.7. 12.7.2 sur l’ensemble des pages : phase 4. |
| 12.8 | Ordre de tabulation cohérent | 2.4.3 | 🟡 | ◐ | ○ | — | — | — | ? | axe détecte les tabindex positifs ; l’ordre visuel/logique reste manuel. |
| 12.9 | Pas de piège au clavier | 2.1.2 | 🟡 | — | ● | — | — | — | — | Détecteur `keyboard` (2.2), couvre le critère : piège sans sortie (ni Maj+Tab ni Échap) → non conforme ; sortie par Maj+Tab ou Échap, boucle de focus → à vérifier ; modale ouverte au chargement → seul son contenu est parcouru (avertissement). |
| 12.10 | Raccourcis clavier à touche unique contrôlables | 2.1.4 | 🔴 | — | ○ | — | — | — | — |  |
| 12.11 | Contenus additionnels atteignables au clavier | 2.1.1 | 🔴 | — | ○ | — | — | — | — |  |

### 13. Consultation

| N° | Critère (abrégé) | WCAG | Niv. | axe | Playwright | IA | Nu HTML | Asqatasun | Autres moteurs | Notes |
|---|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| 13.1 | Limites de temps contrôlables par l’utilisateur | 2.2.1 | 🟡 | ◐ | ○ | — | — | ? | ? |  |
| 13.2 | Pas d’ouverture de nouvelle fenêtre sans action de l’utilisateur | 3.2.1 | 🟡 | — | ● | — | — | ? | — | Détecteur `new-window` (2.7) : fenêtres ouvertes pendant le chargement ou dans les 2 s qui suivent → non conforme ; parcours à Tab, fenêtre ouverte à la prise de focus → « à vérifier », élément désigné. Fenêtre refermée par la page avant le détecteur, ouverture au survol ou à la saisie non vues. |
| 13.3 | Document bureautique en téléchargement : version accessible si nécessaire | — | 🟡 | — | ○ | — | — | ? | — |  |
| 13.4 | Version accessible : même information | — | 🔴 | — | — | — | — | — | — |  |
| 13.5 | Contenu cryptique (art ASCII, émoticône…) : alternative | 1.1.1 | 🟡 | — | — | ● | — | — | — |  |
| 13.6 | Alternative du contenu cryptique pertinente | 1.1.1 | 🟡 | — | — | ● | — | — | — |  |
| 13.7 | Flashs et changements brusques de luminosité corrects | 2.3.1 | 🔴 | — | — | — | — | — | — |  |
| 13.8 | Contenu en mouvement ou clignotant contrôlable | 2.2.2 | 🟡 | ◐ | ○ | — | — | ? | ? |  |
| 13.9 | Contenu consultable quelle que soit l’orientation de l’écran | 1.3.4 | 🟡 | ◐ | ◐ v | — | — | — | ? | Règle axe `css-orientation-lock` (indicative) ; détecteur `orientation` (2.7) : fenêtre de téléphone en paysage (844 × 390) puis en portrait (390 × 844) ; texte visible réduit de plus de moitié dans une orientation, ou contenu pivoté d'un quart de tour → « à vérifier » (toujours `review`). `screen.orientation` non simulé. |
| 13.10 | Geste complexe : alternative en geste simple | 2.5.1 | 🔴 | — | — | — | — | — | — |  |
| 13.11 | Action au pointeur sur un point unique annulable | 2.5.2 | 🔴 | — | — | — | — | — | — |  |
| 13.12 | Mouvement de l’appareil : alternative disponible | 2.5.4 | 🟡 | — | ○ | ◐ | — | — | — |  |

## Règles axe-core par critère

Correspondance en place depuis l'étape 1.6 (axe-core 4.14.1). La source de vérité est `AXE_RULE_CRITERIA` (`packages/core/src/detectors/static/axe/mapping.ts`) ; ce tableau la résume. Chacune des 105 règles installées est **rattachée** (92), **ignorée** pour une raison écrite (12) ou traitée en **avertissement** (`frame-tested`) ; un test échoue si une montée de version d'axe ajoute une règle sans décision. *(i)* : cible **indicative** (la règle ne vérifie qu'un détail du critère : ses constats comptent, mais le critère n'est pas réputé couvert). *(exp.)* : règle expérimentale activée explicitement (constats toujours « à vérifier »).

| Critère | Règles axe-core |
|---|---|
| 1.1 | image-alt, role-img-alt, area-alt, input-image-alt, server-side-image-map, svg-img-alt, object-alt |
| 1.2 *(i)* | presentation-role-conflict |
| 1.3 *(i)* | image-redundant-alt |
| 2.1 | frame-title |
| 2.2 | frame-title-unique |
| 3.2 | color-contrast |
| 4.3 | video-caption |
| 4.10 | no-autoplay-audio |
| 5.2 | table-duplicate-name |
| 5.4 | table-fake-caption *(exp.)* |
| 5.6 | empty-table-header |
| 5.7 | th-has-data-cells, td-headers-attr, td-has-header *(exp.)*, scope-attr-valid |
| 6.1 *(i)* | label-content-name-mismatch |
| 6.2 | link-name |
| 7.1 | aria-allowed-attr, aria-conditional-attr, aria-deprecated-role, aria-prohibited-attr, aria-required-attr, aria-roles, aria-tab-name, aria-toggle-field-name, aria-valid-attr, aria-valid-attr-value, nested-interactive, aria-braille-equivalent, aria-tooltip-name, summary-name, aria-allowed-role, aria-dialog-name, aria-text, aria-treeitem-name |
| 7.3 | frame-focusable-content, scrollable-region-focusable |
| 8.2 | duplicate-id-aria |
| 8.3 | html-has-lang, html-xml-lang-mismatch |
| 8.4 | html-lang-valid |
| 8.5 | document-title |
| 8.8 | valid-lang |
| 9.1 | heading-order, empty-heading, page-has-heading-one, p-as-heading *(exp.)* |
| 9.2 | landmark-one-main, region, landmark-banner-is-top-level, landmark-contentinfo-is-top-level, landmark-main-is-top-level, landmark-no-duplicate-banner, landmark-no-duplicate-contentinfo, landmark-no-duplicate-main, landmark-unique |
| 9.3 | list, listitem, aria-required-children, aria-required-parent, definition-list, dlitem |
| 10.4 | meta-viewport, meta-viewport-large |
| 10.6 | link-in-text-block |
| 10.8 | aria-hidden-body, aria-hidden-focus |
| 10.12 | avoid-inline-spacing |
| 11.1 | label, select-name, aria-input-field-name, aria-meter-name, aria-progressbar-name |
| 11.2 *(i)* | form-field-multiple-labels |
| 11.9 | button-name, input-button-name, aria-command-name |
| 11.13 | autocomplete-valid |
| 12.7 | bypass, skip-link |
| 12.8 | tabindex, focus-order-semantics *(exp.)* |
| 13.1 | meta-refresh |
| 13.8 | blink, marquee |
| 13.9 *(i)* | css-orientation-lock *(exp.)* |

**Ignorées** (désactivées à l'exécution) : aria-roledescription, audio-caption, duplicate-id, duplicate-id-active, landmark-complementary-is-top-level (dépréciées) ; color-contrast-enhanced, identical-links-same-purpose, meta-refresh-no-exceptions (AAA) ; target-size (WCAG 2.2) ; hidden-content (informative) ; accesskeys (aucun critère) ; label-title-only (le RGAA accepte `title` comme étiquette).

**Avertissements** : un « incomplete » de `frame-tested` (cadre non analysé) ou de `css-orientation-lock` (feuilles de style illisibles) devient un avertissement du détecteur, pas un constat.

Bilan : **32 critères couverts** par axe, plus 5 critères indicatifs (1.2, 1.3, 6.1, 11.2, 13.9). Depuis l’étape 3.4, 1.3, 6.1 et 11.2 sont couverts par les détecteurs IA (couverture totale de l’outil : 42 critères avec l’IA, 38 sans). Couvert ne veut pas dire vérifié en entier : « aucun problème détecté » n'est jamais « conforme ».

Pour lister les règles de la version d'axe-core installée :

```bash
node -e "const a=require('axe-core');console.log(a.getRules().map(r=>r.ruleId+'  ['+r.tags.join(', ')+']').join('\n'))"
```

## Comment utiliser ce document

1. **Une colonne = un détecteur.** Pour chaque outil, filtrer la colonne (`●`, `◐`, `○`) : c’est la liste de critères à lui attribuer. Chaque détecteur produit des constats au format `Finding` avec son critère RGAA, sa source et son niveau de confiance.
2. **Une table de correspondance par outil**, sur le modèle de `AXE_TO_RGAA` : règle ou test de l’outil → critère RGAA. Toute règle non rattachée remonte avec le critère `?`, ce qui signale le travail restant.
3. **Plusieurs détecteurs sur un même critère** (par exemple axe + Asqatasun, ou axe + IA pour 1.x) : les constats s’additionnent ; un désaccord entre outils est un signal à faire relire, pas un verdict.
4. **Valider chaque case avec une fixture.** Les cases `?` (Asqatasun, autres moteurs) et les `○` (Playwright prévu) ne sont des hypothèses qu’à ce stade : une case n’est confirmée que lorsqu’une fixture de `fixtures/` déclenche l’outil et qu’un test automatisé le vérifie.
5. **Ne jamais conclure « conforme » à partir d’une absence de constat.** Un critère sans détecteur reste « Non évalué ». Même pour un critère 🟢, les cas particuliers du RGAA et l’échantillon de pages restent à la charge de l’auditeur.

## Pistes de priorisation

- **Gains rapides** : brancher Nu HTML Checker pour 8.2 (règles axe-core toutes rattachées depuis l'étape 1.6).
- **Sondes Playwright à fort rendement** : 10.4 (zoom), 10.7 (focus visible), 10.12 (espacement du texte), 13.9 (orientation), 13.2 (nouvelle fenêtre), 4.10 (son automatique).
- **Fonctionnalité transverse** : l’échantillon multi-pages (indispensable pour 11.3 et 12.1 à 12.5, et pour le taux de conformité global).
- **Second avis** : tester Asqatasun sur les mêmes fixtures pour transformer les `?` en `●`/`—`.
- **Vision** : envoyer des captures à un modèle pour 1.2, 1.8, 3.1, 10.9, 10.10 (toujours en proposition à valider).
