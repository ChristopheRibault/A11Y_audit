# Dépôt A11YAuditor

Ouvrir les sessions à la racine du dépôt : elles ont ainsi accès aux deux dossiers.

## Périmètre (obligatoire)
- `Auditor/` : le projet final. C'est le **seul** dossier que l'on modifie (code, tests, docs, configuration).
- `POC/` : prototype de référence, en **lecture seule**. On le lit pour s'en inspirer, on ne le modifie jamais, on n'y lance pas de commande qui y écrit (`npm install`, génération de rapports…). Il sera supprimé à terme.
- Les fichiers de la racine (ce fichier, `.claude/`) ne changent que sur demande explicite.
- Exceptions autorisées : `.github/` (étape 0.4 : workflow CI d'`Auditor/`, Dependabot), que GitHub n'accepte qu'à la racine du dépôt ; `README.md` (présentation du dépôt), `LICENSE` (MIT), `axe-linter.yml` et `.vscode/settings.json` (fixtures exclues de l'analyse des extensions axe Linter et SonarQube dans l'éditeur).
- Les commandes du projet se lancent depuis `Auditor/`.

Les instructions du projet sont dans `Auditor/CLAUDE.md`, importé ci-dessous :

@Auditor/CLAUDE.md
