# CI/CD — audit et plan d'optimisation (#199)

## Baseline mesurée le 3 décembre 2026

Référence main : `c3c87a9b27e07376729cfd71b4cfdb30aa17a7b9`.
Échantillon Build & Test #951 (PR #214, SHA 1d8eee7), run 47118396839, job 144295716170.
Les intervalles sont calculés entre les débuts des étapes dans les logs, hors file d'attente et sans prétendre mesurer les minutes facturées.

| Groupe | Durée indicative |
|---|---:|
| Checkout, contrôles, tests, compilation et SEO | 4 min 27 s |
| Smoke Docker Compose | 5 min 33 s |
| Smoke Kubernetes Kind | 7 min 51 s |
| Audit final, image, Trivy et nettoyage | 50 s |

Total observé ~18 min 40 s. Compose + Kind ~72 % du total. Les échantillons historiques de #199 montrent une variabilité importante ; comparer plusieurs exécutions équivalentes, pas uniquement un avant/après isolé.

## Organisation des workflows

Conserver les huit fichiers actifs et leur historique. Les noms d'affichage décrivent leur responsabilité ; les noms des jobs requis et leurs identifiants restent inchangés à ce stade.

- CI - Build, Tests & Runtime Validation : validations, tests API/Web, contrats, migrations, smoke Compose et Kind, audit et image API.
- CI - Microservice Integration & Browser E2E : intégration, résilience et parcours Chrome dans deux stacks séparées.
- CI - Code Quality & SAST : couverture réelle, SonarQube et CodeQL.
- CI - Secrets & Git History : Gitleaks.
- CI - Dependency Security & SBOM : SCA pnpm, lockfile, SBOM CycloneDX et gate.
- CI - Infrastructure Security (IaC) : Dockerfile, Kubernetes, Compose.
- CI - Dynamic Application Security (DAST) : ZAP dans une stack isolée.
- Delivery - Controlled GitHub Release : publication manuelle de tags et releases, pas un déploiement.

Le workflow Container Security exhaustif de SEC-03 (#181/#182) n'est pas encore intégré ; son périmètre de 21 images et ses gates ne doivent pas être réduits.

## Premier incrément

Jest découvre par défaut jest.config.cjs ; api:test:coverage exécute la même sélection src/**/*.spec.ts avec le même runner et ajoute la couverture et les seuils existants. Garder un seul appel dans la CI, avant intégration et E2E ; les commandes locales restent disponibles. La liste et le nombre des suites doivent être vérifiés avant/après.

Trivy : les deux appels visaient la même image, les mêmes sévérités et types de vulnérabilités. Un seul appel JSON bloquant (exit-code 1, HIGH/CRITICAL, os/library, ignore-unfixed false), artefact JSON conservé même si le scan échoue. Le rapport table redondant n'est plus produit. Aucun autre scan supprimé.

## Suite, par petits incréments

1. Mesurer les temps de build, cache et chargement des images de Compose et Kind sur au moins trois exécutions comparables.
2. Mutualiser les builds compatibles sur le même SHA, avec un cache BuildKit correctement isolé. Ne jamais réutiliser une image Web compilée pour un autre issuer/origin. Mesurer le coût d'export/import avant de séparer les jobs lourds.
3. Décomposer le job monolithique en validation rapide, tests/build, smoke Compose, smoke Kind et sécurité d'image. Conserver un gate agrégateur obligatoire qui échoue si un job nécessaire échoue, est annulé ou manque. Ne pas augmenter les minutes cumulées sans justification.
4. Étudier une classification des changements testée et fail-closed : validations rapides pour chaque PR, suites runtime obligatoires quand le code, la configuration, les dépendances, les images ou les scripts concernés changent. Toute classification inconnue déclenche la suite complète ; aucun filtre ne doit bloquer ou contourner un check requis. Comparer les contrôles réellement équivalents entre Bootstrap, E2E, Sonar et SCA.
5. Migrer les noms des checks requis seulement après inventaire de la protection réelle et vérification des nouveaux contextes. Ne jamais retirer l'ancien gate avant présence du remplaçant. Le script historique github-main-protection.sh doit être réconcilié avec la protection réellement active avant tout --apply.
6. CD : aujourd'hui publication API GHCR sur main et release manuelle. Les stacks CI sont éphémères. Concevoir une livraison de toutes les images applicatives et de migration par SHA/digest, SBOM et contrôle de sécurité, puis un déploiement de préproduction avec approbation si nécessaire, migrations compatibles, smoke tests, vérification readiness et rollback vers le dernier digest validé. Choisir et autoriser une cible durable avant de configurer accès ou déploiement. Aucun déploiement production par défaut.

## Critères d'acceptation

Sur le SHA exact : CI et revue Codex vertes, mêmes suites unitaires API, intégration/E2E inchangées, Compose et Kind réels, rapport Trivy valide et blocage HIGH/CRITICAL, couverture inchangée, checks requis conservés, mesures avant/après documentées. Ne pas annoncer de réduction globale tant qu'elle n'a pas été mesurée. Aucune fusion automatique.

## Livraison contrôlée — preuve du SHA exact

Pour une nouvelle release V2, le workflow doit être lancé depuis main et conserve le SHA du déclenchement (pas un main relu plus tard). Il exige les cinq workflows push main et les deux campagnes E2E / DAST déclenchées manuellement sur le même SHA main. Un résultat PR sur un autre SHA ne suffit pas. Le dernier run de chaque contrôle doit être terminé avec succès ; un ancien succès ne masque pas un échec récent. Le fichier ci-evidence.json attaché à la release contient le SHA et les identifiants de runs, sans secret. Aucun nouveau workflow ni déploiement. La release historique jury-final-2026-11-19 garde son chemin distinct et son SHA figé ; elle n'est pas une nouvelle certification au regard de ce gate. SEC-03 multi-images reste à intégrer après résolution de #182. Aucun tag n'est créé pour tester cette modification.
