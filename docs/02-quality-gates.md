# Quality Gates et preuves

## M1 — Couverture

Objectif initial : **≥ 80 % de couverture de lignes sur le backend métier**.

Preuve actuelle : Jest impose 80 % minimum de lignes ET de statements pour chacun des trois fichiers Catalog `listings.service.ts`, `listing-images.service.ts`, `image-file.validator.ts`. Ce gate est exécuté dans Build et Sonar. Les autres services produisent leurs LCOV pour Sonar ; ne pas assimiler le seuil M1 ciblé à une couverture globale de 80 %. Les rapports CI sont conservés 30 jours ; la couverture historique reste dans Git et les preuves disponibles.

## M2 — Qualité statique

Objectif :
- lint : 0 erreur ;
- typecheck : 0 erreur ;
- 0 anomalie bloquante/critique dans l'outil d'analyse statique retenu.

Preuve : ESLint et TypeScript sont exécutés comme étapes bloquantes de la CI ; leurs logs GitHub Actions constituent la preuve d'exécution.

## M3 — Vulnérabilités

Objectif : **0 vulnérabilité Critical/High non acceptée** sur les dépendances et l'image livrée.

Preuves actuelles : audit prod dans Build, SCA pnpm prod/dev et Trivy lockfile/SBOM, 20 cibles d'images applicatives/migrations (10 Kind, 10 Compose), Trivy HIGH/CRITICAL strict, sans ignorer les vulnérabilités non corrigées. IaC, Gitleaks, CodeQL, Sonar et DAST gardent leurs propres gates. Les 10 images Kind publiées sont vérifiées par identité et digest. Les rapports restent conservés 30 jours. SEC-03 #181/#182 traite les risques résiduels des autres images ; aucun PASS de production global n'est revendiqué.

## M4 — Performance

Objectif initial : **p95 < 500 ms** sur le scénario JMeter de référence.

Le protocole de charge doit documenter :
- environnement ;
- nombre d'utilisateurs/threads ;
- ramp-up ;
- durée ;
- endpoints ;
- débit ;
- taux d'erreur ;
- p50/p95/p99 si disponibles ;
- limites de l'interprétation.

## Dette technique

Toute dérogation à un Quality Gate doit être explicite, justifiée et rattachée à une issue de remédiation. Une dégradation répétée doit être traitée avant l'ajout de nouvelles fonctionnalités.

## Politique de preuve

Une affirmation de soutenance doit être accompagnée d'au moins un des éléments suivants :

- test reproductible ;
- rapport CI ;
- log ;
- métrique ;
- capture d'état ;
- configuration versionnée ;
- démonstration ;
- décision d'architecture documentée.

## Carte des preuves actuelles

| Contrôle | Commande ou workflow de référence |
| --- | --- |
| Métier et M1 | `pnpm marketplace:validate`, `pnpm publication:validate`, `pnpm --filter catalog-service test:coverage` |
| Qualité backend / Web | `pnpm services:lint`, `pnpm services:typecheck`, `pnpm web:quality`, Sonar/CodeQL |
| Stockage / migration historique | `pnpm storage:validate` (fixture locale isolée), Build hosted PG/MinIO et copie SQL synthétique |
| Runtime et contrats | Build, `pnpm m8:contracts:validate`, Compose/Kind isolés CI |
| Résilience / UI | Integration & Browser E2E, Chrome réel ; recette J00 distincte |
| Sécurité dynamique | DAST ZAP isolé |
| Livraison V2 | Workflow manuel, 7 contrôles réussis sur SHA main exact, preuve ci-evidence.json |

Baseline main [0c8ab2d](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/commit/0c8ab2da799b1e6802cfe0bc4b0563b2ce5376f8) : [Build 47836599417](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/47836599417), 65 étapes, 20 scans et 10 manifestes vérifiés. [PR #238](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/238) : 7/7 CI et preuve E2E/DAST sur son merge-test. Aucun nouveau verdict sur un autre SHA ne doit être déduit de ces résultats. Les preuves synthétiques ne démontrent pas la migration d'une installation utilisateur réelle.
