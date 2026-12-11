# J01.1 — Audit des quatre indicateurs qualité et dette technique

Parent [#279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279), exigences R01/R02 du [référentiel J01.0](48-j010-referentiel-cesi.md), consignes individuelles CESI p. 3 §1.1.1. Date : 11 décembre 2026. Baseline de lecture main `7ec24124e2927bf8f03e60528c5ebc3736dc6300`. Dernière baseline entièrement certifiée au début de l'audit : `d2fb9b482978b8030b0665af5efda703f3b23f96` (#278, 5/5 push PASS). Le diff entre ces deux SHA ajoute uniquement docs/48 ; les mesures ci-dessous sont attribuées au SHA d'exécution d2fb9b4, non au SHA plus récent. La CI post-fusion #280 est encore en cours à la rédaction.

## 1. Indicateurs et critères de décision

Les quatre indicateurs M1–M4 de [docs/02](02-quality-gates.md) sont conservés. Les dimensions qualité sont des rapprochements pratiques (ISO 25010 comme appui facultatif), pas une certification normative. Les statuts PROUVÉ/PARTIEL/À PROUVER du référentiel portent sur les preuves, non une note du jury.

| ID | Dimension / définition et unité | Seuil existant | Mesure, fréquence et source | Responsable proposé et action sur écart |
| --- | --- | --- | --- | --- |
| M1 | Maintenabilité/fiabilité : lignes et statements exécutés / lignes et statements mesurables × 100, calculés séparément | ≥ 80 % pour chacun des trois fichiers Catalog ciblés | Jest coverage, LCOV, CI Build et Sonar sur PR/main ; comparer périmètres identiques | Lead Dev : refuser gate rouge, ajouter tests métier ; traiter lacunes de mesure via #196 |
| M2 | Maintenabilité : nombre d'erreurs lint et typecheck, anomalies statiques bloquantes/critiques selon gate retenu | 0 erreur lint/typecheck, 0 anomalie bloquante/critique | ESLint, TypeScript, Sonar Quality Gate et analyse CodeQL ; PR/main, examiner alertes et tendances séparément | Lead Dev : corriger avant fusion ; ne pas neutraliser règles, suivre dette J05 |
| M3 | Sécurité : nombre d'occurrences HIGH/CRITICAL non acceptées dans les périmètres de scan définis | 0 dans les gates actifs, sans ignorer les CVE non corrigées | pnpm audit, Trivy OS/library et lockfile/SBOM, PR/main ; réévaluation périodique selon workflow | Référent sécurité : bloquer gate rouge, mettre à jour et tester, tracer risques #181/#182 dans J07 |
| M4 | Efficacité des performances : p95 des durées de réponse en ms, accompagné du débit, des erreurs et des réplicas | p95 < 500 ms sur scénario JMeter de référence | JMeter et historique HPA ; campagne de référence après changements significatifs et avant soutenance, laboratoire comparable | Référent exploitation : diagnostiquer saturation, erreurs et limites HPA ; rejouer sous J08, scénario oral J10 |

Rôles proposés pour l'exercice Lead Developer, pas des membres réels ou des interventions déjà réalisées. Une comparaison ne vaut que pour la même définition, le même périmètre et un protocole comparable. Une évolution de couverture par changement de dénominateur ne prouve pas une amélioration des tests.

## 2. M1 — Couverture ciblée

Source versionnée : apps/catalog-service/jest.config.cjs, vérifiée sur la baseline de lecture. Six fichiers inclus dans collectCoverageFrom ; trois fichiers ont chacun un seuil de lignes ET statements à 80 %. La couverture globale de l'application n'est pas attestée.

Preuve : [Build 48649732674](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48649732674), job 149521543268, main d2fb9b4, log du 10/12/2026 21:20:43 UTC. En-têtes Jest : statements, branches, functions, lines. 16 suites, 104 tests PASS.

| Fichier | Statements | Branches | Fonctions | Lignes | Gate lignes + statements |
| --- | ---: | ---: | ---: | ---: | --- |
| image-file.validator.ts | 100 % | 100 % | 100 % | 100 % | PASS |
| listing-images.service.ts | 94,38 % | 83,33 % | 100 % | 94,11 % | PASS |
| listings.service.ts | 90,09 % | 81,60 % | 88,46 % | 90 % | PASS |
| Tous les fichiers du rapport Catalog (6) | 88,26 % | 82,82 % | 88,57 % | 87,73 % | Valeur agrégée, pas le seuil individuel |

Les logs donnent les pourcentages ; aucun numérateur/dénominateur de couverture n'est inventé en l'absence de lecture du rapport JSON/LCOV brut. Le job Sonar 149521544868 importe les rapports backend et outils ; les logs de normalisation montrent un seul enregistrement de source pour chacun de Marketplace, Notification et Commerce sur cette exécution. Le 88,3 % de nouveau code de #277 et les 100 % de session-refresh.ts ne représentent pas la couverture générale. Le suivi #196 reste ouvert (Commerce, Web, Gateway ; étendre la mesure puis compléter les tests). Les résultats de #196 sont des essais historiques, pas des mesures actuelles.

Verdict M1 : PROUVÉ pour le seuil ciblé et le SHA mesuré ; PARTIEL pour une affirmation de couverture métier globale. Ne pas élargir les seuils dans ce lot.

## 3. M2 — Qualité statique

Sur le même SHA, Build job 149521543268 : étapes Lint active backend services, Typecheck microservices, Lint Web, Typecheck Web toutes SUCCESS. Commandes bloquantes : pnpm services:lint, pnpm services:typecheck, pnpm web:lint, pnpm web:typecheck. La réussite atteste le respect des règles configurées, pas l'absence de toute dette ou de tout avertissement.

[SAST 48649732742](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48649732742) : Sonar job 149521544868, QUALITY GATE STATUS: PASSED le 10/12/2026 à 21:20:43 UTC ; CodeQL job 149521544354 SUCCESS. Le gate Sonar et les contrôles de typage/lint sont réels. Aucun export du nombre global d'anomalies ou des alertes CodeQL ouvertes n'a été contrôlé ici ; le succès CodeQL ne signifie pas zéro alerte. Les zéros de nouvelles anomalies et duplication de #280 sont relatifs à un diff documentaire, pas au code global.

Verdict M2 : PROUVÉ pour l'exécution réussie des gates configurés ; PARTIEL pour la quantification globale des anomalies critiques/bloquantes et de la dette. J05 doit établir les compteurs globaux et tendances Sonar et J07 le triage CodeQL, sans masquer les alertes.

## 4. M3 — Vulnérabilités

Même SHA d2fb9b4 : [Build 48649732674](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48649732674) job 149521543268, étape audit production SUCCESS, étape scan strict SUCCESS. Script scripts/ci-scan-active-images.sh : Trivy HIGH,CRITICAL, os/library, ignore-unfixed=false, exit-code 1. Le TSV réel après 21:33:57 UTC contient 10 cibles Kind et 10 variantes Compose, 20/20 PASS, chacune avec digest image non fictif et révision d2fb9b4 exacte. Publication des 10 manifestes Kind vérifiée à 21:35:45 UTC. Les lignes de test de politique avec digests aaaa/bbbb et SHA synthétique ne sont pas comptées.

[SCA 48649732839](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48649732839) : pnpm audit prod/dev job 149521545731 rapporte high=0 et critical=0 ; Trivy lockfile et SBOM job 149521545220 SUCCESS, gate agrégé 149521749849 SUCCESS. Les jobs Secrets/IaC/SAST et DAST conditionnel fournissent d'autres preuves, pas un nombre supplémentaire à additionner à ces occurrences. Les rapports bruts ne sont pas réinspectés dans cet audit.

Le périmètre actif de 20 variantes applicatives/migrations ne se confond pas avec le périmètre historique de 21 cibles de #181/#182 (incluant images tierces/infrastructure et JMeter). #181 est ouvert et son journal documente des échecs historiques ; aucun nombre de risques actuels déduit de ces anciens scans. Pas de dérogation ni d'acceptation implicite. Ne pas annoncer zéro vulnérabilité du système complet.

Verdict M3 : PROUVÉ pour les gates ciblés au SHA mesuré ; PARTIEL pour l'ensemble des images et risques. J07 : réconcilier inventaire et rapports actuels, remédier ou escalader explicitement les risques, maintenir gate strict.

## 5. M4 — Performance

Source historique [docs/13](13-lot8-performance.md) §11–12, rapport JMeter/Minikube. Aucun nouveau test de charge exécuté dans J01.1 ; rapports bruts historiques non inspectés ici. Résultats documentés, pas de mesure sur main actuel.

| Date / scénario | Threads | Durée | p95 | Débit | Erreurs | Seuil p95 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 26/09/2026, baseline | 5 | 30 s | 83 ms | 126,782 req/s | 0 % | PASS historique |
| 26/09/2026, stress | 80 | 120 s | 965 ms | 133,387 req/s | 0 % | FAIL historique |
| 08/10/2026, M7 baseline | 5 | 30 s | 47 ms | 293,810 req/s | 0 % | PASS historique |
| 08/10/2026, M7 stress | 80 | 120 s | 399 ms | 299,726 req/s | 24/35 962 (0,067 %) | PASS historique |

Le p95 est le seuil sous lequel se situent approximativement 95 % des durées observées, calculé sur les échantillons du scénario, pas une moyenne. Le stress M7 respecte 500 ms avec 101 ms de marge, mais 24 erreurs NoHttpResponseException et un HPA atteignant 4 réplicas. La baseline avait déjà atteint 2 réplicas. Ne pas comparer les deux architectures/environnements comme un avant/après contrôlé, ni annoncer un SLA ou une capacité production. Le PASS du runner HPA ne suffit pas à valider le seuil de latence.

Verdict M4 : PARTIEL (mesures historiques et protocole documentés) ; À PROUVER sur la version actuelle. J08 : contrôler la compatibilité des commandes historiques (pnpm load:validate / load:run) avec la stack microservices après retrait Legacy, préparer une campagne isolée sur SHA exact avec paramètres, ressources, endpoint, p50/p95/p99, erreurs, HPA et rapport archivé. J10 : démonstration de charge en direct selon consignes CESI ; vidéo secours facultative. Aucune charge sur production ou données réelles.

## 6. Maîtrise de la dette et verdict R01/R02

R01 : quatre indicateurs, définitions, seuils et pistes de preuve identifiés. R02 : justification et actions documentées ci-dessous. Ces livrables d'audit ne ferment pas les écarts techniques.

| Indicateur | Dette prévenue | Action / preuve de fermeture |
| --- | --- | --- |
| M1 | Régressions non détectées, modules métier non exercés | Tests nouveaux/comportements négatifs ; mesurer numérateur/dénominateur sur sources réellement exercées, #196/J05 |
| M2 | Complexité, incohérences, code mort, régressions de type | Revue/refactoring KISS, DRY, SOLID, YAGNI selon besoin ; tendances et issues, gate vert après tests, J05 |
| M3 | Dépendances obsolètes et exposition CVE accumulée | Mise à jour raisonnée, SBOM, triage, re-scan exact et preuve de non-régression, #181/#182/J07 |
| M4 | Saturation et dégradation non observées | Mesurer avant/après à protocole identique, analyser erreurs et saturation avant optimisation, J08 |

Une baisse sous seuil sur gate existant bloque la fusion ; une dérive de tendance sous surveillance déclenche une issue et un plan priorisé, sans prétendre qu'un seuil nouveau est déjà configuré. Les seuils restent inchangés. La fermeture d'un écart nécessite une preuve reproductible et non un simple commentaire. La rationalisation #199 est coordonnée avec J05/J06 : ne pas supprimer un contrôle pour gagner du temps.

Conclusion : R01 et R02 documentés au stade candidat J01.1 ; trois gates ciblés prouvés sur baseline certifiée, M4 non revalidé sur la version actuelle, couverture globale et risque infrastructure non certifiés. Les actions d'écart sont affectées aux lots propriétaires, sans créer de doublons. J01.1 ne vaut ni conformité globale CESI ni fermeture de #196/#181/#199 ; grille annexe toujours manquante. Clôture documentaire après CI/Codex/GO et 5/5 push. J01.0 doit être certifié avant passage effectif.
