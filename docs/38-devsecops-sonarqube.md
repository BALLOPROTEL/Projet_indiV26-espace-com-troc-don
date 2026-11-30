# DevSecOps — SonarQube et CodeQL (#177)

## Objectif et périmètre

Le workflow `DevSecOps Security` complète Bootstrap CI, M8, M9, pnpm audit et Trivy.
Il se déclenche sur PR vers main, push main, chaque lundi et manuellement.
Il ne remplace aucun contrôle existant.

| Contrôle | Fonction | Verdict |
| --- | --- | --- |
| SonarQube Cloud | SAST, bugs, maintenabilité, duplication, hotspots, couverture | Quality Gate bloquant |
| CodeQL | Analyse de sécurité JavaScript/TypeScript, security-extended | Résultats dans Security / Code scanning ; le succès du job seul ne signifie pas zéro alerte |
| pnpm audit | Vulnérabilités des dépendances de production | Gate HIGH/CRITICAL existant |
| Trivy | Vulnérabilités de l'image API | Gate HIGH/CRITICAL existant |
| LOT9 | Contrôles de sécurité statiques et RBAC | Bootstrap existant |

## Activation (sans serveur Sonar permanent)

1. Ouvrir https://sonarcloud.io/ et se connecter avec GitHub.
2. Importer uniquement le dépôt public BALLOPROTEL/Projet_indiV26-espace-com-troc-don.
3. Vérifier l'éligibilité du projet à une offre gratuite OSS. Ne pas activer de plan payant.
4. Si nécessaire effectuer l'analyse initiale de main avec l'analyse automatique, puis la désactiver dans Administration > Analysis Method avant de passer au CI GitHub Actions. Sonar Cloud nécessite une analyse initiale de la branche principale avant les analyses PR.
5. Dans SonarQube, générer un token d'analyse (permission minimale disponible). Le copier exclusivement dans GitHub Settings > Secrets and variables > Actions > Secrets, nom SONAR_TOKEN.
6. Dans le même écran, onglet Variables, créer SONAR_ORGANIZATION et SONAR_PROJECT_KEY avec les valeurs exactes de SonarQube.
7. Si GitHub CodeQL default setup est déjà activé, passer à advanced setup avant d'utiliser notre workflow ; vérifier Security > Code scanning.
8. Relancer le job de PR après configuration. Vérifier le résultat réel dans Actions et dans SonarQube.

Les actions tierces sont épinglées à des SHA. Aucun secret de production ne doit être transmis dans les variables du projet, les logs ou les rapports. Les PR de forks ne reçoivent pas SONAR_TOKEN : le gate échoue explicitement si le secret est indisponible. Un mainteneur peut examiner la modification puis la reproduire sur une branche de confiance. Ne pas utiliser pull_request_target pour exécuter le code d'un fork avec des secrets.

## Couverture

Les tests Jest produisent des rapports LCOV réels pour API legacy, Catalog, Marketplace, Notification et Commerce. Le script normalise les chemins des sources vers la racine du dépôt et refuse les rapports absents, vides ou incohérents. Les configurations de couverture ciblées existantes sont conservées ; les fichiers non mesurés ne sont pas déclarés couverts. Le frontend Vitest et les tests Node du Gateway n'ont pas encore de rapport LCOV importé. Ne pas présenter ces rapports comme une couverture exhaustive.

## Quality Gate

Conserver le gate Sonar way (ou un gate plus strict après revue), et examiner les conditions sur le nouveau code et le code global. Les hotspots exigent une revue humaine ; un hotspot n'est pas nécessairement une vulnérabilité confirmée. Ne pas abaisser les seuils pour masquer une anomalie. Un gate rouge ou une configuration manquante échoue réellement ; aucun continue-on-error.

Une fois l'analyse initiale et une PR vérifiées, ajouter le check stable SonarQube Quality Gate aux règles de protection main, sans supprimer les checks existants. Pour CodeQL, configurer séparément la protection par résultats de code scanning si disponible ; une exécution réussie n'est pas un verdict absence de vulnérabilité.

## Preuves pour soutenance

- URL et SHA du run Actions, résultat Sonar et rapport LCOV téléchargeable.
- Dashboard Sonar : ratings, bugs, vulnérabilités, hotspots, dette, duplication, couverture et Quality Gate.
- Code scanning GitHub : alertes, sévérité, statut et corrections.
- Bootstrap : rapports pnpm audit et Trivy.
- Rejouer une PR de démonstration non fusionnée avec un échec contrôlé de gate, puis correction ; ne jamais injecter de défaut dans main.

Restent hors périmètre : DAST OWASP ZAP, SBOM, scan de toutes les images, couverture LCOV Web/Gateway et règles de merge CodeQL. Le projet reste un laboratoire ; aucun scanner ne garantit à lui seul une sécurité exhaustive.

Références : https://docs.sonarsource.com/sonarqube-cloud/ et https://docs.github.com/en/code-security/code-scanning.

## Remédiation du premier Quality Gate PR #178

L'analyse CI initiale a réellement échoué sur la couverture du nouveau code (0 %, seuil 80 %). Le normaliseur LCOV est désormais testé avec Node Test Runner, un seuil local de 80 % des lignes et un rapport `tools.lcov` importé dans Sonar. Les tests vérifient les chemins relatifs/absolus, les compteurs inchangés, les fichiers absents et les chemins hors service. Aucun seuil Sonar ni exclusion de couverture n'a été ajouté pour contourner le gate. Le verdict final reste celui de Sonar.
