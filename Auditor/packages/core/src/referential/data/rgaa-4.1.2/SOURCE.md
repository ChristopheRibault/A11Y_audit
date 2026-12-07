# Source du référentiel RGAA 4.1.2

`criteres.json` est une **copie conforme, non modifiée**, du fichier officiel publié par la DINUM (DISIC) :

- Dépôt : https://github.com/DISIC/accessibilite.numerique.gouv.fr (site officiel du RGAA)
- Fichier : `RGAA/criteres.json` (le README du dépôt indique : « La version 4.1.2 a été publiée le 18 avril 2023 »)
- Commit épinglé : `95d5ef33df9efe7c862da02ea98c6b8c02909007`
- URL exacte : https://raw.githubusercontent.com/DISIC/accessibilite.numerique.gouv.fr/95d5ef33df9efe7c862da02ea98c6b8c02909007/RGAA/criteres.json
- SHA-256 : `25f71c18150d15514253badd883d0c62e329bc3928814779dc4b41497002a13a`
- Récupéré le : 2026-12-07
- Licence : Licence Ouverte 2.0 (Etalab), contenus réutilisables avec mention de la source.

## Règles

- Ne jamais modifier ni reformater ce fichier (il est exclu de Prettier). Un test vérifie son empreinte.
- Mise à jour : télécharger le fichier à l'URL d'un nouveau commit, recalculer l'empreinte (`shasum -a 256 criteres.json`), mettre à jour ce document et l'empreinte attendue par les tests, relire les écarts (`git diff`).
