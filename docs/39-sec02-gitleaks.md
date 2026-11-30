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
- Règles Gitleaks par défaut, commentaires de contournement ignorés. Toute détection est conservée dans les métadonnées ; seuls les littéraux publics exacts et explicitement revus peuvent être classés comme non-secrets.
- Conteneur sans réseau après téléchargement, dépôt monté en lecture seule.
- Toute détection non résolue ou erreur de scanner fait échouer le job.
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

## Première revue SEC-02

Le premier scan a détecté 7 occurrences dans l'arbre et 6 dans l'historique (possiblement les mêmes valeurs). Les emplacements signalés ont été consultés sur leurs commits respectifs : affectations JWKS vides dans les exemples, nom de realm public et références à des variables d'environnement, noms DNS réservés au laboratoire. Les métadonnées seules ne prouvent pas le contenu réellement capturé par la règle.

Le classificateur vérifie donc **la valeur exacte** de Secret dans le rapport temporaire, la règle generic-api-key et le chemin revu. Seuls des noms DNS de test, l'URL publique locale et des références littérales à l'environnement sont acceptables. Aucun mot de passe, token de démonstration ni valeur inconnue n'est accepté. Les valeurs vides ou absentes restent non résolues. Les détections restent visibles dans les rapports expurgés avec leur classification. Les rapports et logs bruts sont traités exclusivement dans un répertoire temporaire privé (umask 077), sans upload, puis supprimés. Les autotests du classificateur vérifient le refus des autres chemins, valeurs et règles. La prochaine CI établira si les détections correspondent réellement à ces littéraux ; aucune autre exception ne doit être introduite sans revue.
