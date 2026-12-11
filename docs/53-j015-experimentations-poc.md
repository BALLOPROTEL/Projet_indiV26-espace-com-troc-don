# J01.5 — Protocoles d'expérimentation et preuve de concept (POC)

Parent [#279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279). Date : 11 décembre 2026. Baseline main certifiée #284 : `31afe3a857eb7c33246febf115852a7415737fd9` (5/5 push PASS). Référentiel [J01.0](48-j010-referentiel-cesi.md), R08/R10, C07/C08. Source primaire : « Consignes eval bloc Superviser et Assurer Développment.pdf », p. 4–5 §1.2.2–1.2.3. La consigne demande de sélectionner des technologies critiques, tester leur mise en œuvre en bac à sable et synthétiser environnement, étapes reproductibles, difficultés, limites et adoption motivée. Le POC métier est évalué séparément contre le backlog. L'annexe de critères demeure manquante.

## 1. Méthode et périmètre

Huit axes sont retenus pour leur risque d'intégration et leur rôle dans l'architecture [J01.4](52-j014-exigences-backlog-architecture.md). Un simple test unitaire local, un langage, une communication REST frontend/backend ou l'implémentation d'un composant avec un framework/ORM ne constituent pas, seuls, une expérimentation de plateforme. Les preuves ci-dessous portent donc sur l'intégration réelle de l'identité, de la messagerie, des données, du stockage, de l'orchestration, de l'observabilité, de la charge et de la CI.

Distinguer :
- **Expérimentation historique** : résultat observé à une date et sur une topologie déterminées, parfois documenté sans artefact brut disponible.
- **Requalification** : scénario réel exécuté ultérieurement (notamment J00 et #242), avec SHA/run vérifiables ; ce n'est pas nécessairement une expérience antérieure au développement.
- **Protocole de rejeu proposé** : étapes et critères à appliquer dans un futur bac à sable ; aucun résultat nouveau revendiqué.
- **Non-régression CI** : preuve bornée aux contrôles exécutés, pas un benchmark comparatif ni une homologation.

Aucun nouvel essai de charge, E2E ou DAST n'est déclenché dans cette PR documentaire. Les choix d'adoption sont justifiés par les comportements observés et les contraintes du prototype ; aucune comparaison d'alternative non testée n'est inventée.

## 2. Conditions communes de reproduction et conservation des preuves

1. Choisir le SHA exact à reproduire, relever versions, digests, ressources CPU/RAM/disque, topologie, date, commande et paramètres. Node 24 et pnpm 10.24.0 selon le dépôt ; utiliser le lockfile figé. Les versions historiques peuvent différer.
2. Préparer un runner ou un bac à sable local explicitement isolé : projet Compose unique, fixtures synthétiques, cluster/kubeconfig dédiés, ports non conflictuels, stockage suffisant. Ne pas utiliser les volumes utilisateur, le cluster de démo existant ou une cible de production pour des injections de panne ou de charge.
3. Vérifier les commandes et scripts dans package.json et .github/workflows au SHA choisi. Les documents LOT/M historiques décrivent parfois l'ancien monolithe : ne pas rejouer leurs chemins apps/api sur la V2 actuelle. Voir [docs/01](01-architecture.md), [docs/04](04-local-environment.md), [docs/50](50-j012-cycle-devsecops-tests-cicd.md).
4. Définir avant l'essai les hypothèses, critères de succès/échec et cas négatifs ; mesurer les résultats réellement obtenus, y compris les échecs. Ne pas masquer les erreurs par des seuils abaissés ou des retries non tracés.
5. Conserver les logs expurgés, résultats bruts, captures pertinentes, SHA de code, identifiant du run et empreintes des artefacts ; anonymiser les données. Ne jamais journaliser de token/secret. Noter explicitement si une preuve est déclarative, si le rapport brut est indisponible ou si la version exacte de l'expérience n'est pas établie.
6. Nettoyer uniquement les ressources de la fixture jetable après collecte et vérifier la restauration des paramètres modifiés. Ne pas supprimer de volume utilisateur, PVC ou image non liée à l'expérience. Si les préconditions ne sont pas réunies, arrêter et consigner BLOCKED.

Références de preuve :
- **P1** : [Build PR #284, run 48764288545](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48764288545), merge-test `a26b7e1e60bd7ebe9a61e9fc152ece1a5b0bfd13`, job 149911914946. Logs relus (Compose, Kind, migrations, stockage, métriques, scans).
- **P2** : [Intégration et Chrome J00, run 48560423753](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48560423753), merge-test `e6cbc07cf05704d510fd1c357bb9ada7aa1dfe19`, jobs 149200958513 et 149200959183 SUCCESS ; logs du second relus, synthèse et archives privées dans [docs/46](46-j009-bilan-recette-v2.md).
- **P3** : [Keycloak #277, run 48640362178](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48640362178), merge-test `ba28269931ce80ea20258946b14f19b8b8618309`, jobs 149488013522/149488014374 SUCCESS, bilan [docs/47](47-j242-bilan-keycloak.md).
- **P4** : [Build push #284, run 48767780968](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48767780968), main `31afe3a857eb7c33246febf115852a7415737fd9`, job 149923812645, 65 étapes sans échec, 104/104 tests Catalog, 87,73 % lignes agrégées du périmètre de six fichiers, 20 scans stricts réels au SHA exact, 10 manifestes GHCR vérifiés. Les autres workflows push sont SUCCESS (SAST 48767781036, Secrets 48767781021, IaC 48767780995, SCA 48767780932).

## 3. EXP01 — Keycloak : identité et résilience de session

**Hypothèse.** Déléguer l'identité à un IdP OIDC et maintenir des contrôles JWT/RBAC indépendants côté services ; une panne temporaire ne doit pas produire de faux succès ni une déconnexion irréversible, un refus définitif doit retirer l'identité affichée.

**Environnement.** LOT2 historique [docs/06](06-lot2-keycloak-rbac.md), puis vrai Keycloak, Web et API dans stack CI isolée, Chrome et compte synthétique dédié (#242). L'ancien client CLI de smoke test n'est pas le flux utilisateur : le frontend utilise Authorization Code/PKCE S256.

**Protocole.**
1. Vérifier JWKS, issuer, audience et rôles ; sans token 401, USER autorisé 200, USER sur route ADMIN 403.
2. Régler la durée du jeton de la seule fixture à 60 s ; attendre expiration réelle, observer refresh accepté, nouveau jeton distinct, même identité, requête API 200.
3. Interrompre temporairement le seul endpoint de refresh ; vérifier l'ancien JWT expiré refusé, état d'erreur explicite et absence de rejet non géré ; restaurer le réseau, vérifier la reprise dans le même document.
4. Révoquer la session synthétique côté serveur ; observer refus réel HTTP 400 invalid_grant et retour anonyme ; reconnexion interactive, USER 200/ADMIN 403. Restaurer les paramètres et nettoyer la fixture.

**Résultats et difficultés.** P3 et docs/47 : A/B/C PASS. Le défaut de promesse rejetée sans gestion a été reproduit (1 rejet), corrigé dans #276, puis 0 rejet observé. La capture du corps de réponse du refresh refusé a nécessité une adaptation CDP de l'outil de recette, distincte du défaut applicatif. La session révoquée est bien refusée au renouvellement ; ce résultat ne signifie pas que tout JWT déjà émis est immédiatement invalidé.

**Décision.** Retenir Keycloak/PKCE/JWT/RBAC et la gestion ciblée de refresh ; pas de stockage applicatif de mots de passe. Limites : pas de HA IdP, charge IdP ou homologation production. [Protocole de charge Keycloak séparé](../tests/load/keycloak-experimentation.md) (1/5/10 utilisateurs virtuels) proposé mais aucun résultat démontré dans les sources relues. #242 clos ; J07/J08 pour les qualifications complémentaires.

## 4. EXP02 — RabbitMQ : messagerie et résilience

**Hypothèse.** Découpler Marketplace et Notification par événements durables, tolérer une interruption ciblée et éviter la duplication visible pour un même identifiant.

**Environnement.** M8-B/C historique [docs/21](21-m8-microservices-contracts-e2e.md) : run 37993733843 (c13ab4a) et run 37995054517 (8f14b77) selon la documentation. Requalification réelle P2 sur Compose jetable, PostgreSQL, RabbitMQ, services NestJS et comptes de test. Utiliser les scripts d'intégration actuels du workflow .github/workflows/m8-real-integration.yml sur la fixture CI isolée.

**Protocole.**
1. Publier une proposition et l'accepter/refuser, puis confirmer une transaction ; corréler les événements et les notifications par identifiant.
2. Publier deux fois le même eventId dans la fixture et vérifier une seule notification persistée.
3. Arrêter Notification dans la stack jetable, publier un message persistant, redémarrer, vérifier la récupération.
4. Tester deux consommateurs concurrents, puis la panne temporaire du broker lors d'un refus ; vérifier écriture métier/outbox atomique, reprise et notification unique.

**Résultats.** P2 : duplication, interruption/reprise, deux réplicas consommateurs, unicité inbox et refus/outbox atomique PASS. Le broker rétabli délivre l'événement du refus. P1 : smoke RabbitMQ vers Notification PASS.

**Difficultés et décision.** Les limitations Docker Hub de la CI historique ont été traitées par préchargement depuis ECR selon docs/21. Retenir AMQP et déduplication pour découpler les services ; le modèle n'apporte pas de garantie générale exactly-once. [#197](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/197) reste ouvert pour création/acceptation/clôture, où la publication après commit n'est pas entièrement couverte par l'outbox. J04/J07/J08 : compléter la résilience, sans prétendre au clustering broker ou à la HA.

## 5. EXP03 — PostgreSQL / Prisma : données et concurrence

**Hypothèse.** Des migrations versionnées et contraintes transactionnelles relationnelles, intégrées à des services séparés, doivent protéger les invariants de disponibilité et de réservation. Le test porte sur PostgreSQL réel, pas seulement sur l'utilisation de Prisma.

**Environnement.** P1 : PostgreSQL de CI, migrations réelles et fixture historique synthétique ; P2 : stack complète, appels API et acteurs distincts. Quatre schémas métier sur une instance partagée (Catalog, Marketplace, Commerce, Notification).

**Protocole.**
1. Appliquer les migrations dans une base jetable et vérifier les tables ; initialiser la fixture historique et contrôler les invariants de transfert.
2. Rejouer la migration, comparer les enregistrements et vérifier que la source historique reste inchangée.
3. Lancer deux demandes concurrentes de réservation du même stock limité ; vérifier un seul succès, le conflit de l'autre et une seule réservation ACTIVE.
4. Annuler/expirer la réservation et comparer exactement la restitution ; tester deux acceptations concurrentes d'une proposition et les confirmations des participants.

**Résultats.** P1 : migrations initiales/rejeu et source inchangée PASS, deux exécutions d'intégration PostgreSQL/MinIO PASS. P2 : réservation concurrente 201/409, une réservation ACTIVE, restitution exacte RELEASED, concurrence d'acceptation et double confirmation PASS. Les résultats démontrent les invariants testés, pas tous les entrelacements possibles.

**Difficultés et décision.** Séparer les migrations et protéger les données historiques pendant le retrait du Legacy (#238). Retenir PostgreSQL et Prisma pour contraintes, intégrité, migrations et ownership logique des services ; pas d'atomicité distribuée générale ni de benchmark SQL concurrentiel complet. L'audit d'une copie utilisateur historique (#216/#199), droits SQL séparés, sauvegardes/restauration et HA restent à qualifier. Aucune migration de données utilisateur autorisée ici.

## 6. EXP04 — MinIO : stockage objet privé

**Hypothèse.** Séparer le binaire des métadonnées SQL par une API S3 compatible, avec accès privé, contrôle du propriétaire et publication via l'API uniquement.

**Environnement.** [docs/16](16-lot9b-b-object-storage.md) décrit le LOT9B-B historique ; P1 exécute Catalog et MinIO/PostgreSQL réels ; P2 inclut le parcours Chrome et médias de la recette jury. Le SDK et le stockage sont intégrés dans la V2 sans monolithe.

**Protocole.**
1. Vérifier les manifestes de stockage (commande actuelle `pnpm storage:validate:manifests`), puis lancer `pnpm storage:validate` uniquement après lecture de son isolation au SHA choisi.
2. Initialiser un bucket privé et ses droits limités. Vérifier refus de l'accès anonyme direct.
3. Publier une fixture de cinq images valides (règle 5–8, maximum 5 MiB par image selon docs/16), comparer métadonnées SQL et contenu binaire ; tester contrôle MIME/signature et propriétaire.
4. Vérifier la visibilité privée avant approbation, publique via API après approbation, absence d'objectKey exposée ; contrôler rejet/correction et nettoyage.

**Résultats.** P1 : object-storage.integration-spec.ts PASS deux fois, dont validation locale isolée du stockage Catalog. P2/docs/46 : 4 annonces, 20/20 médias identiques aux originaux ; J00.3 refus, correction, mêmes images et visibilité privée jusqu'à approbation PASS. Les contrôles négatifs sont qualifiés dans les suites et la recette, pas une preuve d'antivirus ou d'analyse exhaustive de fichiers.

**Difficultés et décision.** PostgreSQL et S3 ne partagent pas une transaction ; compensation en best effort, objets orphelins possibles. Retenir MinIO compatible S3 pour séparer données et objets, faciliter le laboratoire sans dépendance à un compte cloud ; aucune comparaison de service managé exécutée. Mono-instance, EXIF/antivirus/chiffrement KMS/HA non attestés ; J07/J08.

## 7. EXP05 — Kubernetes : orchestration et migration

**Hypothèse.** Déployer des workloads indépendants et des migrations reproductibles ; conserver les routes utiles et retirer réellement les dépendances Legacy.

**Environnement.** Minikube historique M7 [docs/20](20-m7-kubernetes-microservices.md), #14/#44 ; requalification Kind et Compose sur runner CI isolé P1/P4. Le document M7 ancien contient encore le Legacy ; la topologie actuelle est dans docs/01 et docs/52.

**Protocole.**
1. Valider le rendu Kustomize et les manifestes (`pnpm k8s:validate:manifests`), vérifier services, probes, ressources et HPA.
2. Créer un cluster Kind jetable avec kubeconfig isolé et exécuter `pnpm m7:k8s:smoke` avec les préconditions du workflow ; images construites pour le SHA.
3. Vérifier migrations et bootstrap, rollouts, health endpoints, routage Gateway, identité, accès interservices et absence du workload/job Legacy.
4. Contrôler que les anciennes routes non supportées répondent 404 sur la stack fraîche et que les images/migrations effectivement déployées sont celles attendues. Exporter le bilan avant nettoyage.

**Résultats.** P1 : Compose multi-services, JWT issuer/audience et Gateway vers Marketplace, bootstrap/migrations, absence Legacy et smoke Kind PASS. P4 : Build push, scans actifs et publication des images de laboratoire SUCCESS. Ce sont des exécutions réelles d'orchestration, pas uniquement une lecture YAML.

**Difficultés et décision.** Migration incrémentale, dépendances historiques et contraintes de ressources ; TLS local .test configuré, pas preuve de certificat public sur la V2. Retenir Kubernetes pour orchestration et contrôles de disponibilité, Kind pour la CI et Minikube pour démonstration. Mono-nœud, HA et reprise après sinistre non attestées ; J04/J08.

## 8. EXP06 — Prometheus / Grafana : observabilité

**Hypothèse.** Des métriques HTTP et logs corrélés permettent de diagnostiquer une dégradation sans mettre en place une plateforme de logs disproportionnée.

**Environnement.** [docs/12](12-lot7-observability.md) et [#15](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/15) : validation historique Minikube de l'API monolithique. Actuellement, les métriques du Gateway sont scrutées par Prometheus (gateway-pods, HTTP avec bearer) et Grafana est configuré pour le laboratoire. P1 valide manifestes et métriques Gateway.

**Protocole.**
1. Contrôler les manifestes (`pnpm obs:validate:manifests`), puis `pnpm obs:validate` sur un cluster de test dédié déjà configuré.
2. Générer des appels synthétiques de succès et d'erreur ; vérifier request-id et logs JSON, endpoint métriques refusé sans jeton lorsque configuré.
3. Vérifier cible gateway-pods UP, métriques normalisées et santé Grafana ; corréler débit, erreurs, p95, CPU/mémoire et pods avec le trafic de test.
4. Conserver captures/exports horodatés et configuration ; distinguer un test d'endpoint de métriques d'un scraping effectif et d'une visualisation réelle.

**Résultats.** #15 documente historiquement cible API UP, Grafana health/dashboard, protection métriques et validation live. P1 : validation des manifestes et Gateway observability metrics PASS. Pas de nouvelle vérification indépendante du dashboard live V2 dans cet audit.

**Difficultés et décision.** #15 consigne des problèmes initiaux de syntaxe logger, PATH kubectl et dépendance dépréciée, corrigés à l'époque. Retenir Prometheus/Grafana et logs structurés, proportionnés au POC ; aucun comparatif Loki/ELK/OpenTelemetry exécuté. Couverture actuelle Gateway seulement, pas d'alerting/SLO production établi ; J08 doit renouveler les preuves live.

## 9. EXP07 — JMeter / HPA : charge et montée en charge

**Hypothèse.** Un orchestrateur peut augmenter les répliques du point d'entrée sous charge ; le scaling ne suffit pas à lui seul à garantir débit, latence ou disponibilité. M4 : p95 strictement inférieur à 500 ms sur le scénario de référence ; erreurs, débit et état HPA à analyser séparément.

**Environnement et protocole historique.** [docs/13](13-lot8-performance.md), [#16](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/16). JMeter 5.6.3 dans un Job Kubernetes vers GET /api/listings, baseline 5 threads, ramp 5 s, durée 30 s ; stress 80 threads, ramp 10 s, durée 120 s ; HPA cible CPU 60 %, min 1/max 4. Deux campagnes sur des topologies différentes :

| Mesure | 26/09/2026 monolithe baseline | Monolithe stress | 08/10/2026 M7 baseline | M7 stress |
| --- | ---: | ---: | ---: | ---: |
| Échantillons | 3771 | 15659 | 8767 | 35962 |
| Débit req/s | 126,782 | 133,387 | 293,810 | 299,726 |
| p95 ms | 83 | 965 | 47 | 399 |
| p99 ms | 172 | 1547 | 65 | 440 |
| Taux d'erreur | 0 % | 0 % | 0 % | 0,067 % |
| Erreurs M7 | — | — | 0 | 24 |

Monolithe : Minikube local, scale-up jusqu'à 4, seuil M4 non respecté sous stress. M7 : Codespaces 4 vCPU, 15 Gio RAM, disque 32 Go, Minikube mono-nœud, Gateway 4/4 prêts après stress, 4 répliques courantes/désirées atteintes. Seuil p95 historiquement atteint sous stress M7, mais 24 NoHttpResponseException et baseline passée à 2 répliques sans retour à 1 avant stress. Ces chiffres ne constituent pas une comparaison contrôlée entre architectures : versions, données, topologies et ressources ne sont pas toutes identiques.

**Difficultés.** #16 : kubectl cp impossible sur un pod JMeter Succeeded ; correction historique par maintien temporaire du conteneur après JMeter avec récupération des résultats et contrôle exit-code. M7 : 93 % disque occupé, 2,4 Go libres. Rapport brut M7 référencé dans docs/13 (reports/load/20261008-185806/report.md, ignoré Git) non relu, SHA exact de la campagne non établi. Les chiffres ci-dessus proviennent de la synthèse versionnée, pas d'un nouveau calcul des JTL.

**Protocole de rejeu J08 (non exécuté ici).**
1. Préparer un cluster dédié avec Gateway, Catalogue, PostgreSQL, Prometheus/Grafana et metrics-server ; relever SHA, versions, ressources, tailles de fixture, répliques avant test et capacité disque. Vérifier la cible du script : gateway.projet-indiv26.svc.cluster.local. Arrêter si cible non isolée, quotas insuffisants ou health rouge.
2. Lire scripts/lot8-load-run.sh et tests/load/lot8-api-hpa.jmx ; `pnpm load:validate` vérifie le plan, ne génère pas de mesure. Le script `pnpm load:run` exécute réellement la charge ; commencer par les paramètres ci-dessus sur le seul laboratoire.
3. Capturer baseline/stress, état HPA toutes les 5 s, état des pods, métriques et erreurs HTTP/transport. Noter tout écart de répliques au départ ; ne pas corriger les mesures a posteriori.
4. Conserver JTL, résumé JSON, CSV HPA, rapport, logs et paramètres ; calculer p50/p95/p99, débit et taux d'erreur. Examiner séparément le seuil M4, les erreurs, le scale-up et le retour à l'état stable. Proposer une répétition comparable si ressources/état initial diffèrent.
5. Arrêter et expliquer tout incident ; conserver les preuves, ne pas purger les volumes ou images d'autres projets pour libérer du disque.

**Décision.** Retenir JMeter/HPA comme dispositif de mesure et de démonstration. Le verdict du runner historique PASS ne certifie pas zéro erreur, ni dimensionnement cloud, HA ou SLA. M4 actuel reste à mesurer en J08 et à préparer pour l'oral J10.

## 10. EXP08 — GitHub Actions / DevSecOps : intégration de contrôles

**Hypothèse.** Intégrer tests, analyse qualité et sécurité, construction et exécution de conteneurs dans une CI reproductible, bloquer les défauts de politique sans affaiblir les seuils.

**Environnement.** Workflows versionnés sur GitHub Actions, runners isolés, outils et images du dépôt ; huit workflows recensés dans [docs/50](50-j012-cycle-devsecops-tests-cicd.md), cinq push principaux. Tests de politiques positifs/négatifs sur fixtures ; exécutions d'intégration et scans réels distincts. [docs/49](49-j011-indicateurs-qualite.md) pour M1–M4.

**Protocole.**
1. Identifier un SHA et ouvrir une PR de test autorisée dans un dépôt/bac à sable dédié ou utiliser les suites existantes de validation des politiques sans modifier main.
2. Vérifier un cas autorisé et un cas rejeté par les contrôles (IaC, secrets synthétiques, politique de preuve d'image ou seuil qualité) ; le rejet attendu est un résultat positif de la recette de politique, non une autorisation de livrer avec un gate rouge.
3. Exécuter Build, SAST, Secrets, IaC, SCA ; vérifier jobs et résultats, LCOV, scans réels séparés des lignes de test fictives. E2E/DAST conditionnels selon périmètre.
4. Corriger la cause d'un échec réel sans changer la politique pour obtenir du vert, rejouer sur SHA exact et certifier après fusion autorisée. En cas d'incident externe, conserver la première tentative et la relance.

**Résultats.** P1 et P4 : cinq workflows PASS, 104/104 Catalog, 87,73 % lignes agrégées six fichiers, trois seuils ciblés satisfaits, 20/20 scans stricts réels ; P4 : 10 manifestes GHCR vérifiés. #283 : Sonar HTTP 503 à la lecture des paramètres, relance du job en échec réussie sans changement de code/gate. Les fixtures de politique testent les décisions, elles ne sont pas des rapports réels de vulnérabilité.

**Décision.** Retenir GitHub Actions et les contrôles configurés (Sonar, CodeQL, Gitleaks, SCA/SBOM, Trivy et IaC) : intégration de plateforme éprouvée, pas de nouveau benchmark entre CI concurrentes. #196 couverture non exhaustive, #199 optimisation et #181/#182 risques résiduels restent ouverts. Un CodeQL SUCCESS n'est pas un compteur d'alertes nul ; une publication GHCR n'est pas une production. J05/J06/J07.

## 11. POC métier R10 — de l'hypothèse technique à la preuve utilisateur

Le backlog [docs/52](52-j014-exigences-backlog-architecture.md) US01–05 relie le besoin DON/TROC aux critères d'acceptation. Le POC doit prouver le parcours réel, pas seulement les health checks des composants.

| Étape | Critère observé | Preuve |
| --- | --- | --- |
| US01 Authentifier | USER autorisé, anonyme/ADMIN non autorisé selon rôle, refresh/reprise | #242, P3 |
| US02 Publier | PENDING, médias et correction privée | P2 J00.3 ; docs/46 |
| US03 Modérer | refus/correction puis approbation, accès et décisions selon rôle | P2 J00.3 |
| US04 Consulter | visibilité publique APPROVED et filtres | P2 J00.1/J00.3 |
| US05 Proposer/réserver | DON/TROC, refus/acceptation, conflit concurrent 409 | P2 M8-C, M9 |
| US05 Confirmer | deux participants, COMPLETED, pas de double transaction, persistance après rechargement | P2 Real Chrome DON/TROC, J00.4 |
| Extension US07 Notifier | notification unique sur scénarios exercés, isolation destinataire | P2 M8-C/J00.5 ; #197 non clos |

La recette J00/Chrome réalise effectivement publication/modération ; les anciens scénarios M8 avec fixtures pré-approuvées démontrent seulement les contrats/transactions. Les deux sont utiles, mais non interchangeables. Docs/46 conserve la provenance des archives jury (4 annonces/20 médias), les limites manuelles et historiques ; #242 actualise le point session anciennement BLOCKED. Stripe #163 différé. Aucune nouvelle recette métier effectuée sur la baseline documentaire.

## 12. Verdict et travaux restants

| Exigence / compétence | Verdict d'audit | Travaux restants |
| --- | --- | --- |
| R08 — expérimentation des technologies critiques | PROUVÉ pour l'existence de protocoles et de preuves réelles ciblées d'intégration ; PARTIEL global pour traçabilité historique complète, nouvelles mesures V2 et limites identifiées | J04 décisions et rejeux nécessaires ; J08 charge/observabilité live ; J07 sécurité ; J09/J10 restitution |
| R10 — POC métier conforme au backlog | PROUVÉ pour la verticale DON/TROC et ses critères exercés en laboratoire | J02 matrice exhaustive, J10 démonstration ; pas de conformité globale au contexte commercial |
| C07 / C08 — expérimentation et faisabilité | Démarche documentée et preuves techniques ciblées disponibles ; pas une note officielle ni une preuve exhaustive de maîtrise individuelle | Justifier oralement protocoles, décisions, anomalies et limites avec preuves réelles |

Les huit axes constituent une sélection de présentation, pas huit nouveaux tests réalisés, ni huit technologies évaluées par un jury. Les preuves les plus anciennes ne sont pas toutes rattachées à un SHA ou un rapport brut contrôlé ; ne pas les présenter comme des résultats de la V2 actuelle. Le test de charge reste à rejouer sous J08, pas de nouvelle charge pendant l'audit J01.5. Tous les écarts et décisions précédents sont conservés. Grille annexe CESI toujours manquante. Clôture de J01.5 après CI, Codex, GO explicite et 5/5 push ; puis J01.6.
