# J01.3 — Cartographie des compétences et proposition d'action de formation

Parent [#279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279). Date : 11 décembre 2026. Baseline main certifiée #282 : `868a173f35abfd6ab63dff89cfb0665a4983de51` (5/5 push PASS). Référentiel [J01.0](48-j010-referentiel-cesi.md) : C05, R05/R06. Source primaire : « Consignes eval bloc Superviser et Assurer Développment.pdf », p. 4 §1.1.3, relue avant cet audit. Source de contexte : « contexte_PetiteMaisonEpouvante.pdf », V1 du 06/03/2025, p. 1–2. La consigne demande une cartographie des compétences nécessaires et une proposition d'action de formation ; pas de plafond de budget ni d'effectif, mais des profils réalistes. La grille d'évaluation annexe demeure manquante.

## 1. Contexte et organisation proposée

Le cas fictif indique un SI hétérogène géré par un technicien, un architecte logiciel ancien Lead Developer et deux développeurs juniors ayant cinq années d'expérience en alternance. De nouvelles embauches sont possibles. Le rôle de Lead Developer est celui du candidat dans l'exercice individuel. L'affectation des juniors à des dominantes front/back est une proposition, pas une information donnée par l'entreprise. Aucun nom, niveau individuel mesuré, recrutement supplémentaire ni formation réalisée n'est inventé.

| Profil | Statut dans le cas / proposition | Responsabilité principale et limites |
| --- | --- | --- |
| Lead Developer (LD) | Rôle du candidat dans la simulation | Arbitrages, standards, qualité, supervision technique, accompagnement ; ne se substitue pas au métier, à la sécurité spécialisée ou à l'exploitation |
| Architecte logiciel (AR) | Prévu dans le contexte | Frontières de domaines, contrats, ADR, cohérence des données et décisions de conception |
| Junior frontend (FE) | L'un des deux juniors, dominante proposée | Next.js, TypeScript, composants, UX/accessibilité, intégration OIDC côté client, tests Web ; mentorat pour tâches complexes |
| Junior backend (BE) | Second junior, dominante proposée | NestJS, API, Prisma/PostgreSQL, RabbitMQ, logique métier, tests ; appui architecte pour concurrence et migrations |
| Ingénieur DevSecOps/plateforme (DP) | Renfort proposé | GitHub Actions, Docker, Kubernetes, GHCR, supply chain, exploitation de laboratoire et observabilité |
| Ingénieur QA/automatisation (QA) | Renfort proposé | Stratégie de tests, recette, tests négatifs, Chrome, preuves et mesure de charge avec plateforme |
| Technicien SI (SI) | Prévu dans le contexte ; interface partagée | Support Ubuntu/WSL, postes et environnements, coordination exploitation et sauvegardes avec plateforme |
| Référent métier / Product Owner (PO) | Désignation proposée côté métier | Priorités, règles DON/TROC et boutique, critères d'acceptation et validation fonctionnelle |
| Expert AppSec (AS) | Appui ponctuel proposé | Revue des menaces, IAM, CSP, CVE, TLS, remédiation ; avis de sécurité indépendant de la livraison |
| Référent données (DB) | Appui ponctuel proposé | Modélisation, permissions SQL, migration, sauvegarde/restauration ; expertise distincte de la conformité juridique |
| Référent juridique/RGPD (RG) | Appui ponctuel proposé | Validation juridique et données personnelles avec le responsable de traitement ; ne certifie pas le code |

Le PO et les appuis ponctuels ne sont pas assimilés à des développeurs supplémentaires à temps plein. La taille cible n'est pas une décision de recrutement. Aucun budget engagé.

## 2. Matrice des niveaux cibles par rôle

Échelle proposée : 0 = non requis pour le rôle ; 1 = notions, exécution accompagnée ; 2 = autonomie sur une tâche bornée ; 3 = référent capable de concevoir, revoir et transmettre. NE = niveau réel non évalué. Tous les niveaux ci-dessous sont **cibles** ; pour les personnes du cas fictif, le niveau réel est NE. Les juniors visent l'autonomie sur leur dominante, sans leur imposer une expertise senior. Les référents seniors et spécialistes sont des exigences de profil, pas des évaluations individuelles.

| Compétence | LD | AR | FE | BE | DP | QA | SI | PO | AS | DB | RG |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Pilotage technique / mentorat | 3 | 2 | 1 | 1 | 2 | 2 | 1 | 2 | 1 | 1 | 0 |
| Backlog et validation métier | 2 | 2 | 2 | 2 | 1 | 2 | 1 | 3 | 1 | 1 | 1 |
| Architecture et contrats microservices | 2 | 3 | 1 | 2 | 2 | 1 | 0 | 0 | 2 | 2 | 0 |
| Frontend Next.js/TS | 2 | 2 | 2 | 1 | 1 | 2 | 0 | 0 | 1 | 0 | 0 |
| UX et accessibilité | 1 | 1 | 2 | 1 | 0 | 3 | 0 | 2 | 0 | 0 | 0 |
| Backend NestJS/API et événements | 2 | 3 | 1 | 2 | 1 | 2 | 0 | 0 | 2 | 1 | 0 |
| PostgreSQL/Prisma, migrations, stockage | 2 | 2 | 0 | 2 | 2 | 1 | 1 | 0 | 1 | 3 | 0 |
| IAM Keycloak/OIDC/JWT/RBAC | 2 | 2 | 2 | 2 | 2 | 2 | 1 | 0 | 3 | 0 | 0 |
| Git, revues et CI/CD | 2 | 2 | 2 | 2 | 3 | 2 | 1 | 0 | 2 | 0 | 0 |
| Docker/Kubernetes et livraison | 1 | 2 | 1 | 1 | 3 | 2 | 2 | 0 | 1 | 1 | 0 |
| Tests, couverture et qualité | 3 | 2 | 2 | 2 | 2 | 3 | 1 | 1 | 2 | 1 | 0 |
| AppSec, SCA/SBOM, secrets et IaC | 2 | 2 | 1 | 2 | 3 | 2 | 1 | 0 | 3 | 1 | 0 |
| Observabilité, charge et reprise | 2 | 2 | 1 | 2 | 3 | 2 | 2 | 0 | 1 | 2 | 0 |
| Protection des données / RGPD | 2 | 2 | 1 | 2 | 1 | 2 | 1 | 2 | 2 | 2 | 3 |

Le niveau 2 des juniors ne constitue pas un acquis présumé. L'écart individuel cible moins actuel sera calculable seulement après un diagnostic. Pour les tâches UI complexes, le Lead/architecte apporte la revue technique ; QA apporte l'accessibilité et le test, pas une expertise de développement frontend universelle. En cas de besoin spécialisé supplémentaire, recourir à un mentor frontend expérimenté.

### Répartition des responsabilités et continuité

| Activité | Responsable opérationnel proposé | Revue / suppléance |
| --- | --- | --- |
| Priorisation et critères métier | PO | LD + QA |
| Architecture et contrats | AR | LD + BE + DP |
| Développement Web | FE | LD/AR, QA pour acceptation |
| Développement services et données | BE | AR + DB |
| Pipeline, images et exploitation | DP | LD + SI pour procédures bornées |
| Stratégie de tests et non-régression | QA | LD + FE/BE |
| Décision technique de livraison | LD | DP + QA ; avis AS si risque sécurité |
| Sécurité et risques résiduels | AS | DP + AR ; escalade au responsable de décision |
| Protection des données | RG | PO + DB + AS |
| Formation et suivi | LD | DP/QA/AS selon module |

La suppléance signifie revue ou continuité sur des tâches bornées, pas équivalence complète des expertises. En l'absence d'une compétence critique, différer la décision et solliciter le spécialiste.

## 3. Preuves du projet et besoins de compétences

Les preuves attestent des capacités techniques du prototype, non un niveau personnel ou une certification professionnelle du candidat. L'évaluation individuelle nécessiterait de reproduire, expliquer et justifier les choix sans confondre contribution humaine et assistance automatisée.

| Domaine | Preuve versionnée ou résultat | Besoin à renforcer / lot |
| --- | --- | --- |
| Architecture distribuée et données | [docs/01](01-architecture.md), architecture actuelle sans Legacy, quatre schémas Prisma, Commerce inclus ; pas d'isolation SQL physique certifiée | J04 : frontières et décisions ; J07/J08 : droits et données persistantes |
| Frontend, backend et métier | [#211](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/211) clos, [docs/46](46-j009-bilan-recette-v2.md), Chrome/API en laboratoire ; Stripe réel non certifié | J02/J04 : exigences et critères ; J05 : qualité |
| IAM et résilience | [#242](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/242) clos, [docs/47](47-j242-bilan-keycloak.md), run Chrome [48640362178](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48640362178) ; panne réelle, refus refresh et reconnexion qualifiés | J07 : reproduire diagnostic et expliquer modèle JWT/RBAC ; ne pas prétendre révocation immédiate de tout JWT |
| Tests et couverture | [docs/49](49-j011-indicateurs-qualite.md), Build 48749573361 : 104/104 Catalog, 87,73 % lignes ciblées | J05/[#196](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/196) : mesure globale non établie |
| DevSecOps et livraison | [docs/50](50-j012-cycle-devsecops-tests-cicd.md), #282 push 5/5 sur SHA de baseline ; 8 workflows et six checks requis | J06/[#199](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/199) : rationalisation, gates conditionnels, protection détaillée à vérifier |
| Sécurité supply chain et AppSec | Trivy strict sur périmètre actif, DAST passif historique ; [#181](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/181)/[#182](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/182) ouverts | J07 : triage CVE, CSP, TLS et périmètre tiers ; aucune absence globale de vulnérabilité |
| Exploitation et performance | Kind/Compose, JMeter historique p95 399 ms avec 24 erreurs | J08 : nouvelle mesure sur SHA actuel, observabilité et reprise ; pas de SLA |
| Données personnelles | Parcours techniques de recette, [#112](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/112) ouvert | J07/J10 : validation juridique réelle avant publication |

Les documents d'architecture M10 et de soutenance anciens ne sont pas des preuves du runtime actuel ; notamment le Legacy a été retiré. L'accès détaillé aux règles GitHub reste limité. Aucune nouvelle campagne de tests ou formation n'est exécutée dans cet audit.

## 4. Action de formation F01 — DevSecOps appliqué

**Titre :** Diagnostiquer un gate et livrer une correction sûre. **Justification :** #196, #199 et #181/#182 imposent de comprendre la portée des mesures, les échecs CI et les décisions de remédiation sans affaiblir les garanties. Le retour #242 fournit un cas concret de diagnostic et de test négatif. La formation vise une compétence transversale utile aux deux juniors ; elle n'est pas une formation exhaustive Kubernetes/AppSec.

**Public :** deux juniors en priorité ; QA et DP pour les activités relevant de leur rôle. **Animateur proposé :** DP avec LD, QA et appui AS. **Durée :** une journée, 7 heures hors pauses. **Prérequis :** Git, TypeScript de base, lecture d'un test et d'une PR ; Node 24, pnpm 10.24.0, environnement jetable préparé par le formateur. Supports de référence : [docs/04](04-local-environment.md), docs/49, docs/50, rapports expurgés et exercice synthétique. Aucun paiement, accès production, secret réel ni modification de main.

### Objectifs opérationnels

À la fin, le participant doit savoir distinguer un test unitaire d'une recette réelle, identifier le job et le SHA d'un échec, interpréter couverture et scan dans leur périmètre, corriger une anomalie bornée avec test négatif, préserver les gates et présenter une preuve de décision PR/main. Il doit expliquer pourquoi une image publiée ou une analyse CodeQL réussie ne suffit pas à certifier une production.

| Séquence | Durée | Activité / résultat attendu |
| --- | ---: | --- |
| Diagnostic initial | 30 min | QCM 10 questions et bref entretien ; niveau de départ consigné |
| Cycle DevSecOps | 60 min | Lire le schéma CI, distinguer checks obligatoires, workflows conditionnels, SHA PR/merge-test/main et risques |
| Tests et couverture | 90 min | Jest et test négatif JWT/RBAC sur fixture ; lire lignes/statements et seuil individuel |
| Qualité et sécurité | 90 min | Lire Sonar, rapport SCA/Trivy et SBOM synthétiques ou expurgés ; prioriser un écart sans masquer les résultats |
| Atelier de correction | 90 min | Diagnostiquer un échec volontaire dans bac à sable, corriger, ajouter un test, soumettre une PR d'exercice et justifier les preuves |
| Évaluation et restitution | 60 min | QCM post, démonstration et feedback ; plan de rattrapage si nécessaire |
| Total | 420 min | 7 heures hors pauses |

Exercice proposé : fournir un test de politique RBAC qui échoue sur une fixture locale ; le participant identifie la régression, corrige uniquement la fixture ou le code d'exercice prévu, ajoute le test négatif, vérifie les contrôles et documente le SHA exact. Les rapports de sécurité servent à l'interprétation, pas à l'exploitation d'une vulnérabilité sur un système tiers. Utiliser un dépôt/branche de formation isolé, sans credentials ni données réelles ; aucun merge main du projet. Si la CI externe n'est pas disponible, conserver les résultats locaux et signaler la limite, ne pas fabriquer de run.

### Évaluation et suivi proposés

- QCM pré/post de difficulté comparable : 10 questions ; objectif post >=8/10. Mesurer la progression en points sans exiger une hausse impossible pour un score initial maximal.
- Grille pratique binaire, 1 point par critère : diagnostic exact ; correction ciblée ; test négatif pertinent ; contrôles/gates intacts ; preuve SHA et restitution. Objectif 5/5. Toute désactivation de gate, fuite de secret ou action hors bac à sable impose un rattrapage avant validation.
- À J+30 : revoir une PR d'exercice ou une PR réelle explicitement autorisée, appliquer la même grille et apprécier l'autonomie sur le périmètre du rôle. Si absence d'occasion réelle, proposer un exercice équivalent et noter sa nature.
- Mesures à collecter : participants évalués / participants inscrits, réussites / participants évalués, résultats pré/post par personne, répétition d'erreurs sur cas comparables et délai de diagnostic sur exercices comparables. Cible proposée : 100 % des participants évalués, réussite individuelle selon critères ci-dessus. Aucun résultat actuel, taux de satisfaction, économie ou compétence acquise n'est déclaré.
- Conservation : supports, réponses anonymisées/pseudonymisées si nécessaire, grille, liens vers PR d'exercice et bilan formateur dans un espace contrôlé ; ne pas publier de données personnelles dans le dépôt public.

J09 : valider la fiche, préparer les questions et fixtures, organiser une session si souhaitée, collecter les résultats réellement observés et établir le plan individuel de progression. Pas de réservation de cours ni d'inscription payante.

## 5. Verdict d'audit et écarts

| Exigence | Verdict au stade candidat | Action restante |
| --- | --- | --- |
| R05 — Cartographier les compétences | PROUVÉ pour la cartographie proposée, cohérente avec l'effectif du cas et les besoins du prototype | J09 : validation propriétaire et diagnostic des niveaux réels si équipe/participants disponibles |
| R06 — Proposer une formation | PROUVÉ pour la proposition motivée, public, objectifs, déroulé, évaluation et suivi | J09 : supports, éventuelle réalisation et preuves ; aucune formation dispensée attestée |
| C05 — Faciliter la montée en compétences | PARTIEL : démarche de progression proposée, aucun transfert de compétences réellement mesuré | J09 : démontrer une action ou expliquer la simulation et ses limites |

Ces verdicts sont des qualifications documentaires, pas une note officielle CESI. L'annexe de critères demeure manquante. Les choix de profils, cibles et durée sont proposés pour validation propriétaire. Aucun changement de fonctionnalité, workflow, seuil, environnement, permission, ni fermeture de #196/#199/#181/#182/#112. Clôture de J01.3 après CI, Codex, GO explicite et 5/5 push ; puis J01.4.
