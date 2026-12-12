# Charge, performance et HPA — exécution en laboratoire

Le scénario JMeter mesure GET /api/listings via le Gateway dans un Minikube de test. Il ne charge pas Keycloak ; son protocole séparé est dans [tests/load/keycloak-experimentation.md](../tests/load/keycloak-experimentation.md). Aucun test sur production.

## Prérequis et commandes

Utiliser un environnement Minikube dédié, sans données utilisateur. Vérifier contexte kubectl, ressources CPU/RAM/disque, état des pods, metrics-server, Gateway et HPA avant de lancer une charge. Lire les scripts au SHA choisi.

```bash
pnpm obs:up
pnpm obs:validate
pnpm load:validate
pnpm load:run
```

`load:validate` vérifie uniquement le plan et ses fichiers. `load:run` construit ou réutilise JMeter 5.6.3, exécute deux phases depuis un Job Kubernetes vers gateway.projet-indiv26.svc.cluster.local et collecte les résultats. Le runner impose des gardes disque (3 Gio libres avant build ; réserve de 2 Gio plus la taille déclarée de l'image avant chargement), sans purge automatique. Si une garde bloque, augmenter le stockage ou changer de laboratoire ; ne pas supprimer volumes/PVC ou images d'autres projets. `LOT8_REUSE_JMETER_IMAGE=true pnpm load:run` permet de réutiliser l'image existante si elle correspond au protocole.

| Phase | Threads | Ramp-up | Durée |
| --- | ---: | ---: | ---: |
| Baseline | 5 | 5 s | 30 s |
| Stress | 80 | 10 s | 120 s |

HPA Gateway : CPU cible 60 %, min 1/max 4 répliques ; historique échantillonné toutes les 5 s. Les paramètres `LOT8_BASELINE_THREADS`, `LOT8_BASELINE_RAMP_SECONDS`, `LOT8_BASELINE_DURATION_SECONDS`, `LOT8_STRESS_THREADS`, `LOT8_STRESS_RAMP_SECONDS`, `LOT8_STRESS_DURATION_SECONDS`, `LOT8_REPORT_ROOT` et `LOT8_RUN_ID` permettent de configurer un essai isolé.

## Résultats à contrôler

Dans reports/load/<timestamp>/ : JTL baseline/stress, résumés JSON, hpa-history.csv, états HPA avant/après, report.md et logs. Relever p50/p95/p99, débit, erreurs HTTP/transport et répliques. M4 : p95 strictement inférieur à 500 ms sur le scénario de référence ; ne pas confondre seuil de latence, succès du script et absence d'erreurs. Noter état initial des répliques, ressources, topologie, fixtures, SHA, et limites. Vérifier scale-up observé, pas simplement configuration HPA.

Les campagnes historiques et leurs anomalies sont conservées dans Drive PROJET_INDIV_M2 ; aucune mesure historique ne vaut benchmark de production ni résultat d'un nouveau SHA. Voir [Quality Gates](02-quality-gates.md).
