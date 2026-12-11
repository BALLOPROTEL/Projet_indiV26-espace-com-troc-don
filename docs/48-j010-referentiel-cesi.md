# J01.0 — Référentiel de conformité CESI

Parent [#279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279). Baseline main `d2fb9b482978b8030b0665af5efda703f3b23f96`, 11 décembre 2026. #211 et #242 clos et certifiés. Ce document est un inventaire de travail, non une attestation de conformité ni une notation du jury.

## Sources et portée

Source primaire consultée : « Consignes eval bloc Superviser et Assurer Développment.pdf », 6 pages, évaluation individuelle du bloc *Superviser et assurer le développement des applications logicielles*. Source de contexte : « contexte_PetiteMaisonEpouvante.pdf », contexte partagé du cas entreprise, V1 du 06/03/2025. Les références ci-dessous indiquent les pages physiques du PDF de consignes, et ses sections. Le document annexe « Critères d’évaluation du bloc » mentionné p. 6 n'a pas été retrouvé : aucune pondération, note, grille officielle ou critère éliminatoire supplémentaire n'est inféré. La consigne collaborative n'est pas le référentiel d'évaluation individuelle.

Périmètre : prototype, au moins une fonctionnalité métier, présentation des preuves techniques. La V2 plus large du dépôt n'oblige pas à implémenter toutes les fonctionnalités du contexte. Distinguer exigences de l'exercice et besoins métier futurs. Aucun paiement réel exigé ; #163 reste différé. Le rôle Lead Developer dans le cas fictif ne signifie pas qu'une équipe réelle a été formée ou qu'une mise en production a eu lieu.

## Compétences évaluées (p. 2)

Les identifiants C01–C09 sont locaux, pas des codes officiels CESI. L'association avec les contrôles ci-après est une proposition de traçabilité, pas un barème.

| ID | Compétence reformulée | Exigences locales associées |
| --- | --- | --- |
| C01 | Évaluer la qualité du développement | R01, R02 |
| C02 | Définir la politique de tests | R04, R10, R13 |
| C03 | Définir la politique de sécurité | R03, R09, R11, R16 |
| C04 | Superviser la chaîne de livraison continue | R03, R04, R13 |
| C05 | Faciliter la montée en compétences des développeurs | R05, R06 |
| C06 | Orchestrer la mise en production, disponibilité et montée en charge | R13, R14, R15 |
| C07 | Expérimenter des technologies innovantes en bac à sable | R08 |
| C08 | Démontrer la faisabilité par un POC | R08, R10, R11, R12, R14 |
| C09 | Développer des applications complexes | R07, R09, R10, R11 |

## Inventaire des exigences explicites

Les pistes de preuve sont à qualifier dans J01.1–J01.8 ; les noms des fichiers ne suffisent pas à établir un PASS. Les références historiques devront être reliées au SHA, run, résultat et limites réels. Tous les contrôles sont à qualifier à ce stade. Ne pas dupliquer les réalisations des futurs jalons.

| ID | Source | Attendu à vérifier | Piste de preuve / question ouverte | Audit / lot propriétaire |
| --- | --- | --- | --- | --- |
| R01 | p. 3 §1.1.1 | Quatre indicateurs qualité définis | docs/02 : M1 couverture, M2 statique, M3 vulnérabilités, M4 performance ; périmètres et mesures à établir | J01.1 / J05 |
| R02 | p. 3 §1.1.1 | Justifier leur contribution à la maîtrise de la dette | docs/02, #196, #199 ; relier mesures, seuils et actions | J01.1 / J05 |
| R03 | p. 4 §1.1.2 | Cycle DevSecOps avec sécurité à chaque étape ; schéma détaillé CI/CD | workflows actuels, docs/38–44 ; vérifier cohérence avec main | J01.2 / J06–J07 |
| R04 | p. 4 §1.1.2 | Types de tests, outils et suivi des indicateurs | docs/02, workflows et rapports ; distinguer contrôles et métriques | J01.2 / J05–J06 |
| R05 | p. 4 §1.1.3 | Cartographie réaliste des compétences nécessaires | vérifier profils, responsabilités et couverture des compétences ; pas de réalisation fictive présentée comme réelle | J01.3 / J09 |
| R06 | p. 4 §1.1.3 | Proposer une action de formation | objectif, public, déroulé, évaluation et justification ; proposition distincte d'une formation dispensée | J01.3 / J09 |
| R07 | p. 4 §1.2.1 | Exigences fonctionnelles reformulées, backlog US + critères d'acceptation | docs/00 (V1 historique), docs/46 (V2), issues ; réconcilier périmètre et preuves | J01.4 / J02 |
| R08 | p. 4–5 §1.2.2 | Expérimentations pertinentes sur technologies critiques : environnement, reproduction, difficultés, limites et adoption motivée | docs/06, 12, 13, 20, 21, 47 ; distinguer expérimentation de simple test unitaire | J01.5 / J04–J08 |
| R09 | p. 4 §1.2.1 et p. 5 §1.2.3 | Architecture technique sécurisée et conformité des composants aux choix | docs/01, 24–25, compose.yaml, K8s ; attention aux diagrammes historiques Legacy | J01.4 / J04 |
| R10 | p. 3 §1 et p. 5 §1.2.3 | Au moins une fonctionnalité métier réalisée et vérifiée contre le backlog | DON/TROC, publication/modération ; docs/46, recette jury et Chrome, SHA/run | J01.4–5 / J02 |
| R11 | p. 3 §1 et p. 5 §1.2.3 | Sécurité minimale : HTTPS, authentification/autorisation, scans ; vérifier portée réelle de TLS | docs/06, 38–43, 47 ; Keycloak prouvé sur stack isolée ; TLS/Ingress à vérifier distinctement | J01.7 / J07 |
| R12 | p. 5 §1.2.3 | Au moins une composante d'observabilité | docs/12, 25, métriques Gateway ; préciser services effectivement scrutés | J01.6 / J08 |
| R13 | p. 3 §1 et p. 5 §1.2.3 | Pipeline principal avec au moins deux types de tests, déploiement via orchestrateur/cloud | 5 workflows push, E2E et DAST conditionnels ; Kind, GHCR ; vérifier tests et preuves de déploiement, sans exiger une étape prod | J01.2–6 / J06–J08 |
| R14 | p. 5 §1.2.3 | Montrer la montée en charge lors de l'oral par lancement de tests | docs/13, JMeter, HPA historique ; vérifier reproductibilité version actuelle et scénario oral | J01.6 / J08–J10 |
| R15 | p. 2, p. 3 §1 et p. 5 §1.2.3 | Disponibilité et orchestration cohérentes avec le prototype | docs/20, 25, probes, smoke Kind ; distinguer disponibilité démontrée et HA/SLO prod | J01.6 / J08 |
| R16 | p. 5 §1.3 | Auditer V1 : analyser résultats, métriques et vulnérabilités ; recommander remédiations motivées | docs/14, 38–43, #181/#182, #242 et registre ; séparer traité, résiduel, non testé | J01.7 / J07 |
| R17 | p. 1, 3 et 6 | Oral technique 20 min + échange 15 min ; démo préparée, schémas lisibles | docs/27, 28, 33–36 ; support jury à actualiser, vidéo secours facultative | J01.8 / J10 |

La mention p. 5 dispense d'une étape CI de déploiement en (pré)production lorsqu'elle n'est pas réalisable : elle ne dispense pas de démontrer l'orchestration ou le cloud. Les tests de charge ne sont pas obligatoires dans le pipeline mais leur lancement est demandé à l'oral. La norme ISO 25010 est un appui proposé, pas une obligation de certification. Le prototype ne doit pas couvrir l'intégralité des besoins métier. La vidéo de secours est une possibilité, pas un livrable obligatoire.

## Méthode de qualification

- PROUVÉ : preuve vérifiable, périmètre et résultat concordants ; préciser historique ou actuel.
- PARTIEL : preuve réelle mais couverture, date, environnement ou partie de l'exigence limitée.
- À PROUVER : preuve absente ou non contrôlée.
- HORS PÉRIMÈTRE JUSTIFIÉ : option/fonction non obligatoire avec justification explicite ; ne jamais utiliser pour masquer un critère obligatoire.

J01.0 : inventaire des consignes principales terminé au stade candidat. La grille d'évaluation annexe demeure manquante. Avant le verdict J01.8, rechercher cette annexe, compléter les éventuels critères et demander la validation du propriétaire sur les écarts non résolus. Aucun résultat de conformité inventé. J01.1 commence après fusion/certification de ce document, en réutilisant les preuves J00 et #242 ; aucune modification runtime dans ce sous-lot.
