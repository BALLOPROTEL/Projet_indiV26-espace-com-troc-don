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


## SIMP-01 — Préparer le retrait du Legacy (04/12/2026)

Le premier incrément remplace les contrôles de diagnostic historiques par des appels métier réels dans les scripts existants : listings/me (identité et propriétaire), moderation/listings (MODERATOR/ADMIN), admin/products (ADMIN). La campagne M8 vérifie 401 sans jeton et jeton invalide, 403 rôle insuffisant, 200 rôles autorisés, et la propriété après création des deux annonces synthétiques : le propriétaire retrouve les deux IDs, les autres acteurs ne les reçoivent pas. Le helper est testé avec réponses manquantes, fuites et erreurs HTTP, et sa couverture est intégrée à Sonar. Le smoke historique Keycloak de LOT 2 reste compatible avec l’API autonome et sera retiré seulement au retrait effectif du monolithe. Les mutations métier, contrats de routage, vérification JWT dans chaque service et contrôles historiques non migrés restent inchangés. Aucun nouveau workflow. La compatibilité /api/auth et la readiness Legacy restent présentes à ce stade ; leur retrait nécessite validation de ce remplacement, inventaire des consommateurs et décision explicite de compatibilité. Les migrations historiques et toutes les données sont préservées. Aucun gain CI revendiqué pour cet incrément.


Deuxième incrément SIMP-01 : retrait explicite de /api/auth* (404 via Gateway), des références LEGACY_API_URL, du démarrage conditionné par legacy-api et de la dépendance readiness. Les diagnostics LOT 2 restent disponibles uniquement sur l'ancien backend autonome jusqu'à son retrait ; aucun appel frontend explicite trouvé dans la recherche du dépôt, mais les consommateurs externes éventuels ne sont pas inventoriés. Les endpoints métier restent inchangés. La politique de readiness conserve Catalog et Marketplace pour ne pas rendre toute l'application indisponible lors d'une panne du broker ; Commerce et Notification conservent leurs propres probes et checks d'intégration. Le smoke Compose isolé arrête Legacy après les vérifications historiques, exige readiness 200 et routes retirées 404, puis exécute les parcours opt-in existants sans Legacy. Aucune suppression de service, schéma, migration ou volume dans cet incrément. La documentation d'architecture historique décrit le Strangler avant ce retrait et sera consolidée à SIMP-05. Les preuves attendues ne sont acquises qu'après CI réelle.


## SIMP-02 — Retrait des ressources d'exécution historiques

Nouvelles installations : Compose et Kustomize ne déclarent plus legacy-api/legacy-migrate, les deux images ne sont plus construites/importées par M7. Les scripts de démarrage et contrôles d'infrastructure sont adaptés ; contrôles de sécurité des services actifs conservés (Commerce inclus). Les tests CI vérifient un démarrage neuf sans public.Listing et sans services Legacy, readiness/404 puis parcours métier ; Kind vérifie l'absence de workload et job Legacy. Les migrations SQL historiques ne sont pas modifiées. L'ancien package, ses tests et son scan/publication CI restent temporairement présents pour SIMP-03. Le script de smoke LOT2 reste historique et autonome.

Installation existante : ne pas lancer de nettoyage destructif, ne pas supprimer public, PVC, volumes, images, objets MinIO ou historique Prisma. Le retrait des déclarations Compose/Kustomize ne supprime pas automatiquement les ressources anciennes. Avant leur retrait, sauvegarder et comparer sur une copie les cinq tables historiques public (Listing, ListingImage, ListingTradeWish, Proposal, MarketplaceTransaction) à leurs schémas propriétaires, examiner les IDs manquants et différences légitimes liées aux suppressions/anonymisations, vérifier les objets MinIO et les sujets Keycloak. Si des données doivent être reprises, établir une migration dédiée et testée ; ne pas recopier aveuglément. Le script M7 refuse d'appliquer la version sur un cluster qui possède encore les objets Legacy détectés. Aucun cluster utilisateur modifié dans cette PR. Les preuves de démarrage neuf ne prouvent pas la concordance des données historiques. La validation sur copie existante reste requise avant retrait réel sur une installation persistante.


## SIMP-03 — Transfert des garanties avant suppression du package historique

Premier incrément : le seuil Jest historique de 80 % des lignes et statements, par fichier listings.service.ts, listing-images.service.ts et image-file.validator.ts, est répliqué dans Catalog, sans abaisser le seuil Legacy. Les mesures réelles de #220 (Sonar job 145258332558) sont respectivement 90 %, 94,11 % et 100 % des lignes côté Catalog ; les seuils sont désormais imposés par la configuration test:coverage exécutée dans le workflow Sonar existant. Les six tests unitaires JWT/RBAC historiques sont repris à l'identique sur les gardes Catalog dont les implémentations et les types ont été comparés. Les cas limites de publication (ordre, normalisation, tailles, souhaits) et de transaction (contreparties, disponibilité, confirmation) sont complétés dans les services propriétaires. Aucun code applicatif, seuil ni workflow n'est retiré dans cet incrément. La correspondance des tests HTTP/intégration et des tests de migration historique, l'archivage des preuves et le remplacement du scan/publication de l'image API restent des prérequis distincts avant suppression de apps/api. Les tests ajoutés sont à valider sur la CI réelle.


Deuxième incrément SIMP-03 : les quatre familles de contrôles HTTP historiques non explicitement couvertes sont intégrées à LOT9BF sur Compose jetable (création sans JWT 401, données invalides 400, multipart insuffisant et PNG falsifiés 400 sans métadonnées résiduelles, révisions de modération obsolètes 409). Une décision de rejet sur révision actualisée est contrôlée par relecture du propriétaire et absence publique. Réutilisation des identités et fonctions de la campagne existante ; aucune nouvelle CI. Le helper est testé avec réponses simulées et couverture LCOV, les assertions HTTP réelles doivent être confirmées sur la CI d'intégration. Aucune suppression des tests historiques à ce stade. Les six cas de migration corrective de septembre restent des preuves distinctes à préserver.

Troisième incrément SIMP-03 : vérifier explicitement les relations métier après double confirmation du TROC enrichi et jury. Les relectures des API propriétaires (Catalog et Marketplace) comparent les deux vues des participants, l'unicité de la proposition/transaction pour la cible synthétique, les IDs, propriétaires, contrepartie, état et confirmations persistés, images et souhaits. Les deux tests Chrome existants sont réutilisés ; ce n'est pas une interrogation SQL directe des bases. Le helper bénéficie de tests de contrat simulés et LCOV, les preuves réelles doivent être confirmées sur CI.

Conservation des migrations historiques : les six tests correctifs et migrations Legacy sont encore présents au SHA main `a15a0e7768a1038c66d9186d1fe5a3a89618d704`. Les migrations conditionnelles des schémas Catalog/Marketplace restent inchangées. Avant suppression du package, conserver une référence Git durable et un protocole reproductible pour réexécuter les tests historiques sur une base jetable ; ne pas assimiler ces tests à une migration de données utilisateur validée. SEC-03 : les 13 images locales Kind sont déjà construites au cours du Build actuel, dont six applications actives et quatre migrations. Le gate Trivy historique de l'API et sa publication restent inchangés jusqu'à validation d'un remplacement sur les images réellement livrées. La PR #182 a un inventaire plus large et ancien (21 cibles), à réconcilier sans réintroduire Legacy ni dupliquer les builds ; aucun scan supplémentaire ou publication déclenchée ici.


SIMP-03 — premier incrément de remplacement du scan image : le job Build réutilise les six applications et quatre migrations Kind effectivement construites dans ce job, marquées avec le SHA GitHub Actions. Inventaire partagé avec le chargement Kind, aucune reconstruction pour le scan, Trivy déjà installé par le gate API. Scan strict HIGH/CRITICAL OS/bibliothèques, ignore-unfixed=false, source Docker locale, rapport JSON vérifié contre l'ID image et le résultat du scanner, tableau par cible ; toute cible absente, rapport invalide, erreur ou finding bloque la CI. Tests hors ligne de la politique. Le gate/publication API reste en place. Ce premier incrément ne certifie pas Keycloak, MinIO, bootstrap, les images upstream, JMeter ni les variantes Compose ; réconcilier #181/#182 sans abaisser les exigences. La CI réelle doit confirmer les scans et le coût ; aucun gain global revendiqué.

SIMP-03 — remédiation ciblée #224 : campagne 47420859066, head `950bed6`, merge SHA CI `5d504e2`, artefact 15888602622 (SHA256 `64b4159e1f940212762c08b9b67e991b7cf9a78330ab1590903ece5dd5f1d04e`). Les dix rapports correspondent aux dix identités Docker ; 510 occurrences HIGH/CRITICAL (502 HIGH, 8 CRITICAL, 60 IDs distincts). Les 17 scénarios du test de politique et le gate API passent ; le gate des images actives échoue légitimement. Les composants signalés appartiennent aux paquets Alpine et aux outils npm/Corepack/pnpm embarqués. Reprise bornée des six Dockerfiles durcis de SEC-03 (PR #182, SHA 565af66) et du package Prisma minimal verrouillé, sans reprendre les modifications d'infrastructure ni réintroduire Legacy dans le runtime. Les résolutions et snapshots du lockfile sont strictement identiques, seul l'importer existant de SEC-03 est ajouté. Node copié depuis le build dans un runtime Alpine mis à jour; migrations exécutées directement avec Prisma CLI 6.19.3 et TypeScript 5.9.3, schémas/migrations inchangés. La validation de la CI actuelle reste obligatoire, notamment démarrage Compose/Kind, Prisma et les dix scans. Aucun résultat de réduction revendiqué avant nouveaux rapports. Le périmètre résiduel SEC-03 reste ouvert.

SIMP-03 — campagne cbab86f (merge CI c6d0279), Build 47525043271 : 10/10 images Kind applicatives/migrations PASS, 0 HIGH/CRITICAL dans les dix rapports, SHA256 archive 425500e0e7db2fd6b650458df37b2b60f3f93fd971db9363d95d75cb3a91d324, artefact 15935735754. Compose/Kind, Chrome et DAST PASS ; Codex sans nouvelle anomalie. SCA complet bloque séparément (run 47525043206, artefact 15934997507) : cross-spawn 7.1.0, GHSA-w3gc-668g-rf8f / CVE-2026-137197 HIGH, 14 MODERATE et 2 LOW. L'avis éditeur confirme 7.1.1 corrigée (https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-w3gc-668g-rf8f). Mise à jour minimale de l'override existant et du lockfile à partir des métadonnées officielles https://registry.npmjs.org/cross-spawn/7.1.1 (dist.integrity, engines et dépendances inchangées en plage). Vérification textuelle réversible : aucune autre résolution modifiée. Lockfile édité de manière ciblée, pas de prétention à une régénération locale pnpm; install frozen et audit complets obligatoires sur nouvelle CI, aucune exception Windows ou baisse de seuil. Les MODERATE/LOW restent suivis par #187. Le périmètre des infrastructures et variantes Compose reste ouvert.

SIMP-03 — après fusion #224 (main e381db9), capture des dix IDs d'images des conteneurs Compose de la recette isolée avant son nettoyage existant. Les migrations doivent être terminées avec code 0, les applications running, les labels projet/service/oneoff exacts. Manifeste lié au SHA, run et tentative; validation exhaustive des lignes et du tag local avant/après scan. Le même gate Trivy strict analyse Kind et Compose, en réutilisant un rapport validé dans le même processus uniquement en cas d'identité Docker exacte. Les IDs peuvent différer même pour une même recette de build (labels et arguments Web) ; aucune économie présumée. Les rapports et verdicts Compose sont séparés dans l'artefact existant. Aucun nouveau workflow, aucun rebuild pour les scans, aucun changement de volume, pas de publication supplémentaire ni retrait du contrôle Legacy. Infrastructure et autres cibles SEC-03 restent ouvertes. CI et revue requises.
