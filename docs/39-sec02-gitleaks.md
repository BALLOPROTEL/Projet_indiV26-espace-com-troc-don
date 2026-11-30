# SEC-02 — Détection des secrets avec Gitleaks (#179)

## Objectif

Compléter SonarQube et CodeQL par une recherche de secrets accidentellement versionnés.
Le job `Gitleaks secret scanning` utilise le CLI open source dans l'image officielle
v8.30.1, épinglée à son digest Linux AMD64 (voir
https://github.com/gitleaks/gitleaks/pkgs/container/gitleaks/).
Aucun service payant ni token Gitleaks n'est nécessaire.

## Périmètre et contrôles

- PR vers main, push main, chaque lundi et déclenchement manuel.
- Checkout complet, sans conservation des identifiants GitHub.
- Tests positif et négatif avec fichier synthétique temporaire et token fictif généré à la volée.
- Scan de l'arbre Git exporté par git archive HEAD, puis de l'historique accessible depuis HEAD.
  Ce périmètre n'inclut pas les commits inaccessibles depuis HEAD ni toutes les branches distantes.
- Règles Gitleaks par défaut, aucune exception initiale, commentaires de contournement ignorés.
- Conteneur sans réseau après téléchargement, dépôt monté en lecture seule.
- Toute détection ou erreur de scanner fait échouer le job.
- Seules les métadonnées (règle, chemin, ligne, commit, compte) sont conservées en artefact.
  Les valeurs, extraits de code et rapports bruts ne sont jamais publiés et les fichiers temporaires sont supprimés.
- Un résultat propre ne prouve pas l'absence de tous les secrets possibles.

## Triage

Ne jamais copier une valeur suspecte dans une issue ou dans les logs.
Identifier si le résultat correspond à un véritable secret ou à une fixture de test.
Si réel : révoquer/faire tourner d'abord le secret, examiner les usages et l'historique, puis
déterminer la remédiation. Une suppression dans le dernier commit ne suffit pas.
Ne pas réécrire l'historique sans accord et coordination avec les utilisateurs du dépôt.
Pour une fixture réellement inoffensive, préférer une valeur non secrète explicite ou
une exception minimale, documentée, uniquement après revue. Aucun allowlist global
ni désactivation du gate pour faire passer la CI.
Les fixtures historiques peuvent nécessiter une décision documentée même après suppression
du fichier courant.

## Recette et soutenance

1. Vérifier le PASS des deux autotests et les deux verdicts du scanner.
2. Télécharger l'artefact gitleaks-evidence-SHA depuis Actions.
3. En cas d'échec, examiner les métadonnées et corriger le risque avant toute fusion.
4. Après validation réelle, rendre le check obligatoire via la protection de main.
5. Conserver les preuves SonarQube, CodeQL et Gitleaks séparément.
