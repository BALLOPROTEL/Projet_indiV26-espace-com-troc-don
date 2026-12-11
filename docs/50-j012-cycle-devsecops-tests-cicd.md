# J01.2 — Audit du cycle DevSecOps, de la politique de tests et de la CI/CD

Parent [#279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279). Date : 11 décembre 2026. Référentiel [J01.0](48-j010-referentiel-cesi.md), R03/R04 (consignes p. 4 §1.1.2) et R13 (p. 3 §1 et p. 5 §1.2.3). Baseline main certifiée #281 : `9bb8f592e4f5c38518cf6f081db3aca366651e5b`. Audit des huit workflows sur ce SHA ; aucune modification d'application, de seuil, de workflow ni de déploiement. La grille d'évaluation annexe demeure manquante. Les verdicts concernent les preuves, non une note CESI.

## 1. Cycle DevSecOps et contrôles par phase

| Phase | Pratique actuelle et preuve | Sécurité / décision / limite |
| --- | --- | --- |
| Planifier | Backlog GitHub, exigences docs/48, indicateurs docs/49, risques #181/#182/#196/#199 | Prioriser selon risque et critères d'acceptation ; traçabilité systématique à consolider J02/J03/J07 |
| Concevoir | Architecture docs/24–25, contrats M8, Keycloak/RBAC, segmentation Compose/K8s | Revoir flux, droits, stockage et frontières de confiance ; modèle de menace et HTTPS durable à qualifier J04/J07 |
| Développer | Branche dédiée, PR, revue Codex du SHA exact, lint, typage, tests locaux | Pas de secrets réels versionnés ; tests négatifs JWT/RBAC ; revue humaine/GO explicite selon procédure du projet, pas preuve d'une équipe réelle |
| Construire et tester | pnpm frozen lockfile, Jest, contrats, migrations synthétiques, intégration et smoke tests | Sonar, CodeQL, Gitleaks, SCA/SBOM, Trivy IaC et images ; E2E/DAST conditionnels ; aucune dérogation implicite |
| Livrer | Fusion autorisée après gates et revue ; cinq workflows push main ; publication GHCR des dix images Kind validées | Relier SHA/digests et rapports ; release manuelle contrôlée facultative ; publication n'est pas déploiement |
| Déployer / exploiter | Stacks Compose et Kind jetables, probes et smoke ; observabilité et JMeter documentés | Aucun environnement permanent ni SLA certifié ; disponibilité/charge et procédure rollback à revalider J08 |
| Améliorer | Résultats CI, écarts et issues ; seuils M1–M4 | Échec d'un gate applicable bloque la décision de fusion ; analyser cause, corriger sur PR et rejouer ; risque résiduel à tracer sans le déclarer corrigé |

## 2. Schéma logique CI/CD (état constaté, non ordonnancement strict)

```mermaid
flowchart TD
  A["Plan / exigences / risques"] --> B["Branche / PR vers main"]
  B --> C["Revue Codex sur SHA exact"]
  B --> D["Build / tests / Compose / Kind / scan images"]
  B --> E["Sonar / CodeQL"]
  B --> F["Gitleaks"]
  B --> G["SCA / SBOM"]
  B --> H["IaC"]
  B --> I["E2E / DAST si chemins concernés"]
  C --> J{"Contrôles applicables verts et GO explicite ?"}
  D --> J
  E --> J
  F --> J
  G --> J
  H --> J
  I --> J
  J -->|Non| K["Corriger sur la branche / rejouer"]
  K --> B
  J -->|Oui| L["Fusion main / nouveau SHA"]
  L --> M["5 workflows push en parallèle"]
  M --> N["Certification post-fusion 5/5"]
  M --> O["GHCR : publication dans Build après scan strict"]
  O --> P["Images de laboratoire par SHA / digest"]
  N --> Q["Release contrôlée optionnelle"]
  P -.-> R["Déploiement durable à qualifier J08"]
  R -.-> S["Observabilité / charge / remédiation"]
  S -.-> A
```

Le contrôle des images et leur publication sont des étapes du Build push main, pas une barrière d'attente des quatre autres workflows. La certification 5/5 est un verdict après exécution ; elle ne prétend pas empêcher techniquement une publication GHCR si un autre workflow échoue. La revue Codex et le GO sont des règles de conduite, pas deux checks GitHub requis supplémentaires. Les workflows E2E/DAST ne sont pas exécutés sur chaque push main.

## 3. Inventaire des huit workflows

Sources : [.github/workflows](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/9bb8f592e4f5c38518cf6f081db3aca366651e5b/.github/workflows). Les quatre workflows SAST, Secrets, SCA, IaC sont aussi planifiés chaque semaine (lundi UTC). Aucun nouveau pipeline nécessaire pour cet audit.

| Fichier | Déclencheurs | Gates et preuves |
| --- | --- | --- |
| bootstrap-ci.yml | PR, push main, manuel | Validation repo, lint/typecheck, build, Jest, contrats, DB, HTTP, SEO, smoke Compose/Kind, Trivy strict ; GHCR uniquement push main ; [48749573361](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48749573361) SUCCESS |
| devsecops-security.yml | PR main, push main, manuel, hebdomadaire | Couverture backend et outillage, Sonar Quality Gate et CodeQL ; [48749573440](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48749573440) SUCCESS |
| secret-scanning.yml | PR main, push main, manuel, hebdomadaire | Gitleaks snapshot et historique complet, tests du détecteur, métadonnées expurgées ; [48749573446](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48749573446) SUCCESS |
| dependency-security.yml | PR main, push main, manuel, hebdomadaire | pnpm audit prod/dev, Trivy lockfile, CycloneDX SBOM et gate agrégé ; [48749573428](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48749573428) SUCCESS |
| infrastructure-security.yml | PR main, push main, manuel, hebdomadaire | Trivy Dockerfile et K8s, audit variantes Compose, gate agrégé ; [48749573465](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48749573465) SUCCESS |
| m8-real-integration.yml | PR main filtrée par chemins, manuel | Intégration/résilience et recette Chrome dans deux stacks séparées ; preuve historique [48640362178](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48640362178), 2 jobs SUCCESS |
| dynamic-security.yml | PR main filtrée par chemins, manuel | ZAP passif Web/API/USER, assertions RBAC et politique de rapport ; preuve historique [46845484026](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46845484026) SUCCESS |
| manual-controlled-release.yml | Manuel uniquement | Tag/release immuable, preuve CI exacte pour V2 ; configuration inspectée, pas de lancement dans cet audit |

### Protection et décision

API GET branche main : protected=true, enforcement_level=everyone et six contextes requis : Validate repository structure ; SonarQube Quality Gate ; CodeQL JavaScript TypeScript ; Gitleaks secret scanning ; SCA all dependencies gate ; IaC infrastructure security gate. L'endpoint administratif détaillé /protection renvoie 403 ; approbations, strict, force-push et règles détaillées non attestés séparément. Ne pas appliquer le script historique de protection sans réconciliation des noms de checks ([docs/44](44-ci-cd-optimization.md)). E2E/DAST absents des six contextes : contrôle procédural des runs applicables, et étude d'un gate conditionnel fail-closed dans J06/#199 ; rendre un workflow filtré globalement requis sans traitement des absences peut bloquer les PR documentaires. Aucun changement de protection effectué.

## 4. Politique de tests et critères de suivi

| Type / périmètre | Outil et moment | Critère / preuve | Limite / action |
| --- | --- | --- | --- |
| Unitaire métier backend | Jest, Build et SAST | Catalog 104/104, trois gates M1 individuels >=80 % lignes et statements ; Marketplace/Notification/Gateway et Commerce via couverture SAST | #196 : couverture globale et cas négatifs à consolider |
| Unitaire Web et outillage | Jest Web, Node test, Python unittest | Build Web unit tests et SAST tests des helpers de recette/politiques | Un test de helper simulé n'est pas un parcours navigateur réel |
| Contrats et API | M8, assertions HTTP/JWT/RBAC | Contrats et smoke HTTP réussis au Build | Réconcilier routes et cas limites J02/J04 |
| Intégration | PostgreSQL, MinIO, RabbitMQ, migrations, Compose | Build : stockage, migration synthétique, broker, transaction, smoke Compose | Pas de validation des données réelles existantes ; copie contrôlée avant migration persistante |
| Système/orchestration | Kind, manifests Kustomize et probes | Build : déploiement et smoke Kind SUCCESS | Environnement éphémère, non HA/SLA production |
| E2E / non-régression | Chrome réel, M8/M9, J00, #242 | Run 48640362178, jobs 149488013522/149488014374, artefacts 16453889615/16453836851, head 6f7c14ff, merge-test ba282699 ; SUCCESS historique | Pas de nouvelle exécution navigateur sur ce SHA documentaire ; vérifier déclencheurs à J06 |
| Sécurité statique / supply chain | Sonar, CodeQL, Gitleaks, pnpm, Trivy, SBOM | 5/5 push PASS, scan strict de 20 variantes actives | CodeQL vert ne signifie pas zéro alerte ; #181/#182 et J07 |
| Sécurité dynamique | ZAP, RBAC synthétique | Run 46845484026, head 214c59fbd6bbee4a43795d1100caf55ad8f4ec45, job 143336556266 ; logs des 3 scopes PASS, artefact 15587091856 | CSP 10055-5/6 résiduelle ; passif, pas exhaustif ni HTTPS production ; J07 |
| Performance | JMeter / HPA, exécution de charge isolée | M4 historique p95 399 ms avec 24 erreurs ; validation des scénarios dans Build | Pas une nouvelle charge ; J08 sur SHA actuel, démo J10 |

Politique proposée : tests rapides à chaque modification, tests d'intégration et sécurité sur les changements pertinents, vérification post-fusion systématique, campagne de charge sur modifications significatives et avant soutenance. Critères d'acceptation métier reliés aux tests positifs et négatifs (J02). En cas d'échec : conserver rapport, ouvrir ou rattacher un écart, identifier cause, corriger sans abaisser le seuil, rejouer sur SHA exact et certifier après fusion. Ne pas inventer un taux de réussite global ni une fréquence de revue humaine déjà réalisée.

## 5. Indicateurs et preuves sur la baseline certifiée

Build 48749573361 job 149861660676 : 65 étapes, aucune failure, publication GHCR SUCCESS. Logs 11/12/2026 08:59:59 UTC : 104/104 Catalog, 87,73 % lignes agrégées sur six fichiers ; validator 100 %, listing-images 94,11 %, listings 90 % ; statements respectifs 100/94,38/90,09 %. À 09:10:17–24 UTC, 20 lignes de scan PASS portant SHA exact (10 Kind et 10 Compose, digests réels). SAST 48749573440 jobs 149861661017 Sonar et 149861660575 CodeQL SUCCESS. Ces preuves actualisent les mesures ciblées de [J01.1](49-j011-indicateurs-qualite.md).

| Indicateur | Suivi / décision |
| --- | --- |
| M1 couverture | >=80 % lignes et statements chacun des trois fichiers Catalog ; PASS ciblé, pas couverture globale |
| M2 qualité statique | lint/typecheck et Sonar/CodeQL PASS ; inventaire global des anomalies à J05/J07 |
| M3 vulnérabilités | gate HIGH/CRITICAL sur périmètre actif, 20/20 scans PASS ; risques tiers à qualifier J07 |
| M4 performance | p95 <500 ms scénario de référence ; mesure historique uniquement, revalidation J08 |

## 6. Matrice de conformité et écarts

| Exigence | Verdict d'audit | Écart / propriétaire et preuve de fermeture |
| --- | --- | --- |
| R03, cycle DevSecOps et schéma détaillé | PARTIEL : schéma et contrôles CI prouvés, cycle durable incomplet | J06/J07 : politique conditionnelle E2E/DAST, décisions sécurité, revue protection ; J08 : cible, livraison et rollback vérifiés |
| R04, types de tests, outils et indicateurs | PROUVÉ pour l'inventaire et les tests existants ; PARTIEL pour exhaustivité et suivi global | J05/#196 : couverture par périmètre, tendances et tests manquants ; J06/#199 : efficacité des pipelines sans perte de contrôle ; J08 : M4 |
| R13, pipeline >=2 types de tests et orchestration | PROUVÉ sur prototype isolé : unitaires, contrats, intégration, smoke Compose/Kind | J08 : démonstration reproductible et clarification de la cible durable, si retenue ; aucune obligation de prétendre à une production |

Les consignes référencées dans docs/48 permettent l'absence de déploiement CI en (pré)production lorsqu'il n'est pas réalisable ; le déploiement via orchestrateur/cloud doit néanmoins être démontré. Kind satisfait la preuve de laboratoire, pas une disponibilité permanente. Les rapports bruts complets et les alertes globales ne sont pas tous réinspectés ; les preuves historiques sont explicitement datées. #196/#181/#182/#199 restent ouverts. La grille annexe manque. Aucun seuil, workflow, contrôle, secret ou environnement n'a été changé. J01.2 est un candidat documentaire ; clôture après CI/Codex/GO et 5/5 post-fusion, puis J01.3 (compétences et formation).
