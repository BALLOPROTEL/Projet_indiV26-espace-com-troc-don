# DT-01 — Audit de la dette technique

**La Petite Maison de l’Épouvante · 1er décembre 2026 · [Issue #190][issue] · [Commit de référence `7f82afd`][commit]**

**Décision à prendre.** Valider cette baseline et commencer par le triage des alertes CodeQL et la restauration des tests Web dans le parcours CI habituel. Le premier risque métier à traiter ensuite est la perte possible de notifications après une création, une acceptation ou une double confirmation DON/TROC. Les lots d’implémentation attendent la revue du propriétaire.

## 1. Ce que montrent les preuves

- Les **six contrôles obligatoires** de `main` réussissent. GitHub Code Scanning recense néanmoins **8 alertes CodeQL ouvertes**, dont **3 critiques, 2 élevées et 3 moyennes**. Elles ont été ouvertes le 30 novembre. Leur qualification technique reste à faire. [Protection de main][protection] · [Contrôles du commit][checks] · [Code Scanning, branche main][codeql]
- Sonar mesure **94,7 %** de couverture sur le nouveau code et **17,3 %** au global. Les 115 lignes nouvelles à couvrir appartiennent à **deux scripts d’outillage**. La duplication atteint **6,8 %** au global. Les notes globales sont **A en maintenabilité, D en fiabilité, C en sécurité**. [Résumé de l’analyse][sonar-gate] · [Mesures][sonar-measures]
- Six tests écrits pour les cartes d’annonce et la file de modération échappent à la sélection Vitest. Les **72 tests Web habituels** et les **6 cas omis** réussissent lors de deux exécutions distinctes. [Sélection Vitest][vitest] · [Cartes d’annonce][cards] · [File de modération][queue]
- Marketplace possède déjà une table outbox, un worker de reprise et une déduplication côté Notification. Le refus les utilise. Les trois autres types d’événements dépendent du succès d’une publication après l’écriture métier. [Création et refus][proposal] · [Acceptation][accept] · [Double confirmation][transaction] · [Publication][publisher]

## 2. Périmètre et état GitHub

L’analyse statique porte sur l’arbre Git complet. La revue manuelle suit les entrées publiques, les transitions métier, la persistance et les contrôles CI. Les vérifications locales utilisent Node 24, pnpm 10.24.0 et le lockfile figé. Les tests de navigateur avec services réels, Docker et Kubernetes sont identifiés par leurs exécutions GitHub. Les essais de DT-01 n’utilisent ni comptes clients, ni environnement déployé.

| Partie | Architecture et fonctions vérifiées | Preuve |
|---|---|---|
| Web | Next.js/React, 30 routes `page.tsx`. Parcours publics, espace personnel, administration, boutique, annonces, messagerie et éditorial. | [Pages][pages] · [Tests Web][vitest] |
| Identité et accès | Keycloak/OIDC, gestion du compte et profil. L’inscription libre est désactivée dans le realm versionné. Autorisations JWT, rôles et appartenance contrôlés dans les services. Le Legacy porte encore le routage public d’authentification. | [Realm][realm] · [Auth Web][web-auth] · [Gateway][routes] |
| Catalogue et stockage | Catalog traite annonces, modération, produits/variantes/stock, favoris, contacts, demandes de confidentialité, fanzines et festival. MinIO gère les objets privés. Le Legacy embarque encore les modules historiques. | [Catalogue][catalog-src] · [Éditorial][editorial] · [Stockage][storage] · [Legacy][legacy-module] |
| Échanges, conversations et notifications | Marketplace gère propositions DON/TROC, conversations, acceptation et double confirmation. Les notifications passent par RabbitMQ et une boîte de réception persistante. | [Propositions][proposal] · [Transactions][transaction] · [Outbox][outbox] · [Inbox][inbox] |
| Commerce | Panier, commandes idempotentes, réservations, paiement Stripe en mode test, webhook et restitution des statuts. Le paiement réel conserve son suivi dédié. | [Panier][cart] · [Tests Commerce][commerce-src] · [Contrat de paiement][stripe] · [#163][i163] |
| Données et exploitation | 5 schémas Prisma d’application et 22 migrations SQL versionnées. Compose contient 17 services, tâches d’initialisation et de migration comprises. 11 Dockerfiles, 55 fichiers YAML Minikube. Prometheus collecte le Gateway et Grafana consomme ses métriques. | [Compose][compose] · [Kubernetes][kube] · [Collecte Prometheus][prom] · [Limites documentées][ops] |
| Qualité et livraison | 7 workspaces applicatifs en TypeScript strict. Jest, Vitest, Node Test Runner, unittest Python, contrats M8, scénarios navigateur, lint Web/Legacy, typage et builds. Sonar, CodeQL, Gitleaks, SCA/SBOM, Trivy et contrôle IaC déjà intégrés. | [Scripts pnpm][package] · [Workflows au SHA][workflows] |

**Photo avant l’ouverture de DT-01.** 675 fichiers suivis, 12 workflows, 6 branches distantes, 2 PR ouvertes et 8 issues ouvertes. Les branches étaient `main`, `feat/sec-03-trivy-images`, `feat/sec-06-dast`, `docs/github-state-20261130`, `design/plateforme-2en1-maquette-20261120` et `BALLOPROTEL-patch-1`. Les autres issues ouvertes étaient #112, #139, #163, #167 et #171, en plus de #181, #185 et #187. Le travail de gouvernance existant recoupe DT-11. [Liste des branches][branches] · [Gouvernance #167][i167] · [Hardening et releases #171][i171]

| Chantier | État vérifié au relevé | Dépendance pour DT |
|---|---|---|
| SEC-01 et SEC-02 | PR #178 et #180 fusionnées. Jobs Sonar, CodeQL et Gitleaks réussis sur le SHA de référence. | Utiliser leurs sorties et le registre d’alertes. [#178][p178] · [#180][p180] |
| SEC-03 Trivy Images | Issue #181 et PR #182 ouvertes. Sur `95133ef`, le gate « Trivy all images » est en échec. La matrice de 21 cibles est sur cette branche. Le scan d’image API de Bootstrap existe déjà sur `main`. | Coordonner tout changement Dockerfile, image ou Bootstrap avec #181. [PR #182][p182] · [Run Trivy du SHA][trivy-run] |
| SEC-04 SCA et SEC-05 IaC | PR #186 et #188 fusionnées. Les deux gates font partie des six contrôles obligatoires. #187 suit les dépendances MODERATE/LOW. | Réutiliser les contrôles et les preuves avant de proposer un changement. [#186][p186] · [#188][p188] · [#187][i187] |
| SEC-06 DAST | Issue #185 et PR #189 ouvertes. Le job ZAP passif anonyme a réussi sur `a300a2e`. Cette exécution appartient à la PR. | Laisser la campagne et ses rapports dans SEC-06. [PR #189][p189] · [Contrôles du SHA][dast-checks] |

Les six contrôles obligatoires sont **Validate repository structure**, **SonarQube Quality Gate**, **CodeQL JavaScript TypeScript**, **Gitleaks secret scanning**, **SCA all dependencies gate** et **IaC infrastructure security gate**. La règle GitHub exige une PR, une branche à jour et la résolution des conversations. Elle s’applique aussi aux administrateurs et interdit le force-push et la suppression. Le réglage GitHub « Require approvals » est décoché. L’accord explicite du propriétaire avant fusion relève de la règle de contribution du dépôt. [Branche][protection] · [Configuration des branches][branch-settings] · [Conventions][agents]

## 3. Baseline avant/après

La colonne « après » sera renseignée sur un SHA fusionné lors du lot concerné, puis à DT-12. Une PR de documentation ne mesure aucun gain logiciel. Les métriques Sonar ci-dessous proviennent de l’analyse `7f82afd`, affichée dans le résumé de branche. Le nouveau code commence le **30 novembre 2026**.

| Indicateur | Avant, ensemble du périmètre indiqué | Nouveau code ou contrôle du SHA | Après / lot de comparaison |
|---|---:|---|---|
| Taille Sonar | 50 379 lignes de code, 454 fichiers | 923 lignes de code nouvelles | À relever à DT-12 |
| Dette estimée Sonar / ratio | 336 min (5 h 36) / 0,0 % affiché après arrondi | 0 min / 0,0 % | DT-12 |
| Code smells / bugs / vulnérabilités | 147 / 3 / 27, compteurs historiques de l’API Sonar | 0 nouvelle issue dans le panneau « New Code » | DT-06, DT-10 |
| Issues ouvertes Sonar | 177 au total. Par impact qualité, 2 maintenabilité, 150 fiabilité, 27 sécurité. Ces catégories peuvent se recouper. | 0 nouvelle issue dans le résumé Sonar | DT-10 |
| Notes de maintenabilité / fiabilité / sécurité | A / D / C | A / A / A | DT-10 |
| Duplication Sonar | 6,8 %, 3 875 lignes, 74 blocs dans 52 fichiers | 0,0 % ; seuil affiché ≤ 3 % | DT-03 |
| Complexité cyclomatique / cognitive | 4 641 / 2 917, agrégats Sonar du projet | Valeur par diff non publiée dans le résumé | DT-02, DT-04 |
| Couverture Sonar | 17,3 % ; 7 035 lignes à couvrir, dont 6 151 non couvertes | 94,66 % sur 115 lignes à couvrir et 16 conditions ; seuil ≥ 80 % | DT-07 |
| Tests relancés localement | 392/392 dans les suites détaillées ci-dessous ; 6/6 supplémentaires en sélection diagnostique | 0 échec, 0 cas omis dans ces exécutions explicites | DT-07 |
| Dépendances | SBOM CycloneDX de 979 composants ; audit pnpm toutes dépendances, 0 critique, 0 élevée, 9 modérées, 2 faibles (occurrences) | Nombre de dépendances réellement inutilisées indéterminé | DT-05 / #187 |
| CodeQL et secrets | 8 alertes CodeQL ouvertes sur `main` ; Gitleaks a classé 7 détections sur l’instantané et 7 sur l’historique, 0 non résolue dans chaque scan | Jobs réussis | DT-10 / SEC-01–02 |
| IaC | 89 occurrences LOW et 19 MEDIUM dans la synthèse Trivy de configuration, sources et rendu inclus ; 0 HIGH/CRITICAL | Gate IaC réussi | DT-08 / SEC-05 |
| CI et durée | 9 succès sur les 10 derniers Bootstrap en push sur `main`. Médiane des **9 réussites** 13 min 58 s | Bootstrap 18 min 18 s. Les 5 workflows déclenchés ont réussi, dont les 6 contrôles exigés | DT-09 |
| Quality Gate / régressions | Sonar PASS. Aucune régression observée dans les suites exécutées ; le nombre exhaustif de régressions en usage réel n’est pas mesuré. | PASS | DT-12 |

**Lecture des mesures.** Les 336 minutes sont l’estimation de remédiation Sonar pour la maintenabilité. Les estimations d’effort des tickets ci-dessous ont un périmètre plus large. L’annotation GitHub de Sonar affiche « 177 New issues », alors que les vues Sonar rattachées au même SHA affichent **177 globales et 0 nouvelle**. Le rapport retient les vues de branche pour la période et garde les deux preuves. Les alertes CodeQL, Sonar et Trivy ont des périmètres différents. [Annotation du commit][sonar-check] · [Résumé Sonar][sonar-gate] · [API des compteurs historiques][sonar-api] · [Mesures détaillées][sonar-measures]

**Conditions effectivement appliquées par Sonar.** L’analyse `9209ac04-651c-47ec-a261-e31140131621`, liée à `7f82afd`, publie **six conditions** sur le nouveau code. Fiabilité, sécurité et maintenabilité doivent chacune obtenir A. La couverture doit atteindre 80 %, la duplication rester à 3 % ou moins et 100 % des nouveaux hotspots de sécurité doivent être revus. L’API renvoie `OK` pour chaque condition et `ignoredConditions=false`. Cette analyse a recensé zéro nouveau hotspot. Le mode « version précédente » remonte au 30 novembre à 12 h 24, heure de Paris. [Historique rattaché au commit][sonar-history] · [Verdict immuable et seuils][fixed-gate]

**Preuves CI.** [Tests et smokes Bootstrap][bootstrap] · [Historique Bootstrap utilisé][bootstrap-history] · [Couverture et gate Sonar][sonar-job] · [SCA pnpm][sca-job] · [SBOM][sbom-job] · [Gitleaks][secret-job] · [Trivy IaC][iac-job]. Les compteurs de vulnérabilités sont des résultats d’outils. Une alerte ouverte nécessite une qualification individuelle.

## 4. Registre de dette priorisé

La criticité indique le risque pour le projet. Le risque de régression concerne la **correction proposée**. Les efforts sont des estimations pour une personne, tests compris, hors attente CI et validation. Les liens de code pointent vers le commit audité.

| ID et criticité | Constat, preuve et impact | Principe / lot | Risque de correction et effort | Correction proposée et preuve d’acceptation |
|---|---|---|---|---|
| D-01 · Critique à trier | Huit alertes CodeQL ouvertes. Les trois critiques concernent du code applicatif, deux élevées et trois moyennes de l’outillage. Un job d’analyse vert coexiste avec ces alertes. Le détail par fichier et ligne reste dans [Code Scanning][codeql]. | Security Gate, DT-10 / SEC-01 | Triage faible, ½–1 j ; correction à estimer après qualification | Examiner d’abord les 3 critiques puis les 2 élevées. Pour chaque alerte, conserver analyse, décision, propriétaire, test défensif si correction et scan du SHA. Toute exception a une justification, un périmètre et une échéance. |
| D-02 · Élevée | Création, acceptation et clôture publient après écriture métier. Le publisher peut renvoyer `false` après ses essais. Une notification peut manquer alors que l’action membre a réussi. Le refus possède déjà une écriture outbox atomique. [Création/refus][proposal] · [Acceptation][accept] · [Clôture][transaction] · [Publisher][publisher] | Fiabilité, cohérence transactionnelle, DT-04 | Élevé, 2–4 j | Réutiliser l’outbox et l’ID stable pour ces trois événements. Prouver sur DB et broker isolés la reprise après indisponibilité, la déduplication d’une relivraison et le maintien de la double confirmation. [Worker][outbox] · [Inbox][inbox] |
| D-03 · Élevée | Le filtre Vitest ne sélectionne que les tests TypeScript de `lib/`. Deux fichiers TSX, six cas portant notamment sur la visibilité d’images en attente et la modération, échappent à `web:test`. [Filtre][vitest] · [4 cas][cards] · [2 cas][queue] | Prévention des régressions, DT-07 | Faible, ¼–½ j | Étendre la découverte. Au SHA de départ, la commande standard doit afficher **14 fichiers et 78 tests Web**, incluant les deux fichiers de composants. Vérifier Web et Bootstrap. |
| D-04 · Élevée | Sonar importe des LCOV backend et outillage, aucun du Web ou du Gateway. Le périmètre Jest Commerce énumère deux fichiers, avec **40/103 lignes couvertes (38,83 %)**. Commandes et paiements ont des tests mais ne figurent pas dans cette liste. [LCOV][sonar-config] · [CI de couverture][coverage-ci] · [Commerce][commerce-jest] · [Job][sonar-job] | Tests mesurables, DT-07 | Moyen, 1–3 j | Importer Web et Gateway par étapes, étendre les sources Commerce, contrôler la présence des chemins de production dans les rapports et leur lecture par Sonar. Conserver les seuils existants. |
| D-05 · Moyenne | Le check historique Bootstrap ignore le code retour de l’audit puis remplace des compteurs absents par zéro. Une réponse JSON d’erreur peut produire un PASS local à cette étape. Le gate SCA obligatoire vérifie déjà la structure et le résultat. [Bootstrap][bootstrap-audit] · [SCA][sca-impl] | Fiabilité CI, DRY, DT-09 | Moyen, ½–1 j | Aligner la validation du rapport et conserver la distinction production/toutes dépendances. Tests attendus avec rapport valide, méta absente et erreur technique. Une erreur de collecte doit faire échouer le contrôle correspondant. Coordonner avec #181. |
| D-06 · Moyenne | Le Gateway route vers Commerce et Notification, mais son diagnostic agrégé ne sonde que Catalog, Marketplace et Legacy. Prometheus collecte le seul Gateway. Une panne de boutique ou d’inbox peut échapper à cet indicateur. [Routes][routes] · [Santé][health] · [Scrape][prom] | Observabilité, DT-08 | Moyen, ½–1 j | Documenter les dépendances obligatoires et dégradables, les exposer dans le diagnostic ou un contrôle ciblé. Simuler indépendamment l’indisponibilité des deux services et vérifier que les autres parcours restent servis. Préserver la sonde de pod volontairement locale. [Sonde][pod] |
| D-07 · Moyenne | Catalogue admin (1 056 lignes) et espace personnel (1 036) concentrent état, appels réseau, validation, mutations et rendu. L’admin contient notamment création, variantes, images et archivage. [Catalogue admin][admin-ui] · [Espace personnel][space-ui] | KISS, responsabilité unique, DT-02 | Moyen à élevé, 1–2 j par extraction | Commencer par une responsabilité, par exemple la saisie des variantes. Caractériser succès, erreur et annulation avant extraction ; contrôler clavier, rendu et requêtes sur le même scénario. |
| D-08 · Faible | Six composants Web reconstruisent un formatteur monétaire français et divisent les centimes par 100. La devise est paramétrée ou fixée à EUR selon le composant. Une modification de présentation peut diverger entre panier et commande. [Panier][money] · [Catalogue][money-catalog] · [Commande][money-order] | DRY dans un workspace, DT-03 | Faible, ½ j | Utiliser une fonction Web commune en conservant les devises et valeurs par défaut de chaque appelant. Tests sur zéro, centimes, paramètres et affichage actuel des six écrans. |
| D-09 · Moyenne, héritage connu | Legacy et Catalog contiennent des copies identiques de l’adaptateur MinIO (205 lignes), du contrôleur d’images (173) et du validateur (95). Les modules historiques sont toujours enregistrés côté Legacy. Les corrections d’images peuvent diverger. [Legacy][legacy-module] · [Adaptateur Legacy][old-storage] · [Adaptateur Catalog][storage] · [Routage][routes] | DRY et autonomie des services, DT-05 | Élevé si retrait, 1–2 j d’inventaire | Cartographier appels directs, scripts, smokes, droits et dépendances de démonstration ; définir le propriétaire de chaque contrat. Tester l’accès aux images par rôle. Toute suppression d’API ou décision de retrait demande validation. |
| D-10 · Faible | Après génération Prisma, Git présente **54 fichiers non suivis** sous Commerce et Notification sur cet environnement Linux. Les deux générateurs ciblent `generated/prisma` ; seuls Catalog et Marketplace ont une règle correspondante. [Gitignore][ignore] · [Commerce][schema-commerce] · [Notification][schema-notification] | Reproductibilité, DT-08 | Faible, ¼ j | Aligner les chemins d’artefacts générés. Après génération dans un checkout neuf, aucun nouveau client Prisma n’apparaît dans Git ; schémas, migrations, builds et tests restent suivis et utilisables. |
| D-11 · Moyenne | La lecture du panier appelle Catalog une fois par ligne via `Promise.all`. Un essai local du vrai `CartService.get` avec client instrumenté donne 0/1/10/25 appels pour 0/1/10/25 lignes. L’amplification des appels est mesurée ; la latence en production reste inconnue. [Chargement][cart] · [Hydratation][hydrate] | Performance mesurable, YAGNI, DT-04 | Moyen, ½–1 j de mesure ; évolution à chiffrer | Mesurer volume et p95 sur données de test représentatives. Si le coût est significatif, borner ou grouper les lectures ; comparer appels et p95, préserver ordre, montants et indisponibilités. |
| D-12 · Faible | ESLint Web remonte deux avertissements de dépendances de hooks. Le premier concerne `getToken` dans le tableau de bord, le second le tableau de produits utilisé par `useMemo`. [Dashboard][hook-dash] · [Catalogue][hook-catalog] | Clean Code, DT-06 | Faible à moyen, ½ j | Stabiliser les dépendances après tests de reconnexion et de changement des filtres. Exécuter lint, tests et build ; zéro avertissement sur ces deux emplacements. |
| D-13 · Moyenne | La roadmap indique que #166 doit encore être certifiée et que l’éditorial reste à décider. #166 a été fusionnée le 23 novembre et Catalog expose fanzines/festival. Une lecture du document seul conduirait à replanifier du travail livré. [Roadmap][roadmap-old] · [PR #166][p166] · [Contrôleur][editorial] | Source de référence, DT-11 | Faible, ½ j | Dater le jalon historique, référencer l’état courant et les tickets ouverts. Réconcilier la branche documentaire existante avec #167/#171 ; vérifier chaque lien et statut. |
| D-14 · Élevée avant production, acceptée en laboratoire | Le déploiement de démonstration utilise une instance PostgreSQL partagée. Les schémas applicatifs sont distincts et les identités SQL restent partagées dans les configurations documentées. Le périmètre de panne et de droits dépasse un seul service. [Architecture et périmètre][sql-scope] · [Compose][compose] | Moindre privilège, configuration, DT-08 | Élevé, 2–4 j sur environnement jetable | Conserver la décision labo. Avant toute cible de production, valider une matrice des droits par service, migrations, sauvegarde/restauration et fonctionnement Keycloak. Exiger une décision explicite avant modification d’une instance ou d’un volume. |
| D-15 · Moyenne | Sonar impose déjà les trois notes A, la couverture et la duplication sur le nouveau code. La condition « nombre de nouvelles issues » est absente. Le job CodeQL mesure la réussite de l’analyse et son encours doit être consulté séparément. [Conditions au SHA][fixed-gate] · [Conditions de branche][sonar-gate] · [Alertes][codeql] | Clean as You Code, DT-10 | Moyen, ½–1 j d’étude | Vérifier sur une PR de validation la politique de blocage des nouvelles alertes CodeQL critiques/élevées et la traçabilité du triage. Conserver les six conditions Sonar existantes et leurs seuils. |

**Triage Sonar.** Le compteur historique « bugs » contient trois résultats vérifiables. L’un applique une recommandation PL/SQL à une migration PostgreSQL, un autre vise le retour du processus dans un test E2E et le troisième un tri utilisé pour l’exposition des métriques Gateway. Chaque décision porte sur le fichier et la règle concernés. Les migrations déjà appliquées gardent leur historique. [Trois résultats Sonar][sonar-bugs] · [Dialecte PostgreSQL][schema-catalog] · [Test E2E][e2e-probe] · [Exposition des métriques][sort]

## 5. Parcours, tests et reproduction

| Parcours | Preuve disponible à la baseline | Vérification à conserver avant de modifier le parcours |
|---|---|---|
| Connexion, compte, rôles | Realm versionné, Auth Web, suites d’auth et contrats Gateway ; recette navigateur multi-acteurs disponible sur PR ciblée | Connexion et retour OIDC, profil, refus hors rôle et propriété. L’inscription publique demanderait une décision produit. |
| Publication, images, modération, boutique | Tests Catalog et Legacy, tests de produits/stock, scénarios de galerie ; six cas TSX isolés localement | Couverture publique/privée, changement de statut, validation des images et accès admin. |
| Panier, commande, paiement | 20 tests Commerce, contrats de routage, tests du client Stripe et du traitement des événements | Montants et stock, reprise d’une commande idempotente, échec et réception du webhook en mode test. Le paiement réel relève de #163. |
| DON/TROC, messages, notifications | 55 tests Marketplace, 17 Notification et contrat M8 ; scénarios isolés existants avec sessions utilisateur et broker | Propriété de la conversation, double confirmation, reprise et déduplication de chaque type d’événement. |
| Confidentialité, fanzines et festival | Tests `privacy-execution`, `contact`, `privacy` et `editorial` dans les suites backend. Pages Web connectées. | Autorisations, reprise partielle d’anonymisation, séparation brouillon/publié et affichage public. #112 suit les décisions juridiques. |

**Contrôles locaux au SHA audité.** API 64, Catalog 84, Marketplace 55, Notification 17 et Commerce 20 tests unitaires. Web 72. Gateway 15 et contrats M8 5. Scripts Node 52 et politique IaC Python 8. Total **392** sans double comptage. Les 6 tests TSX supplémentaires portent le total diagnostique à **398/398**. Lint API sans erreur, lint Web sans erreur avec deux avertissements. Le typage et les builds des sept workspaces passent. GitHub a en outre exécuté **11 tests d’intégration** et **6 E2E** Legacy, avec les smokes Compose et Kubernetes dans Bootstrap. Aucun essai de charge en production ni débit/p95 applicatif n’est revendiqué. [Journal Bootstrap][bootstrap] · [Recette M8 configurée][m8ci] · [Recette navigateur configurée][juryci]

Pour reproduire les contrôles JS, utiliser les scripts du dépôt avec pnpm 10.24.0 (lockfile figé) et générer les clients Prisma. Avec la Gateway compilée, `node --test apps/gateway/test/*.test.mjs tests/contracts/m8-contracts.test.mjs` exécute les 20 cas Gateway/M8. `node --test scripts/*.test.mjs` et `python3 -m unittest discover -s tests/iac -p 'test_*.py'` exécutent les 60 cas d’outillage. Pour reproduire le diagnostic TSX, exécuter Vitest depuis `apps/web` avec une configuration temporaire contenant uniquement `test.include = ['components/*.test.tsx']` et `test.environment = 'node'`. Pour le panier, compter les appels d’un double de `getProductVariant` renvoyant une variante publiée, en injectant dans le vrai service une lecture Prisma qui fournit N lignes de quantité 1. [Scripts du dépôt][package] · [Config Web][vitest] · [Panier][cart]

**Lecture statique reproductible.** Sur les chemins suivis par `git ls-files` sous `apps/`, garder les extensions `.ts` et `.tsx`, hors déclarations `.d.ts`, répertoires `/test/` et noms `.spec.`/`.test.`. On obtient **282 fichiers et 29 357 lignes physiques**. En groupant leurs octets par SHA-256, 24 groupes contiennent 60 fichiers identiques, soit 1 152 lignes en copies supplémentaires (taille physique × copies au-delà de la première). Ce comptage repère les copies intégrales, y compris les petites entrées de framework. Sonar mesure également les blocs dupliqués à l’intérieur des fichiers selon sa propre définition. Côté dépendances, l’inspection des manifestes et des imports repère des dépendances de runtime et de génération résolues indirectement. Aucune suppression de paquet n’est justifiée par cette inspection seule.

## 6. Roadmap proposée

| Ordre | Lot | Première livraison et critère de sortie | Dépendances |
|---:|---|---|---|
| 1 | DT-01 · Audit et baseline | Faire valider les mesures, le registre et l’ordre proposé dans #190. | Revue propriétaire et CI de la PR documentaire |
| 2 | DT-10 · Prévention et triage | Qualifier D-01 en priorité, puis D-15. Tracer les alertes dans GitHub Security et confirmer les conditions bloquantes réellement disponibles. | SEC-01/02/04/05 ; préserve les six checks |
| 3 | DT-07 · Tests et couverture | D-03 en première petite PR, puis D-04 par workspace. Vérifier 78 tests Web au périmètre actuel et des rapports de couverture exploitables. | Avant tout refactoring de parcours |
| 4 | DT-04 · Conception et fiabilité | D-02 par type d’événement, preuve de reprise à chaque étape ; D-11 d’abord en mesure. | DT-07 ; contrats M8, DB/RabbitMQ |
| 5 | DT-02 · KISS | D-07, une responsabilité d’écran sous tests dans une PR. | DT-07 ; parcours jury et design actuel |
| 6 | DT-03 · DRY | D-08 dans le Web ; mesurer l’effet et respecter les frontières interservices. | Tests de présentation ; coordination DT-02 |
| 7 | DT-06 · Typage et conventions | D-12 et triage ciblé des résultats Sonar. Vérifier lint, typage et comportements. | DT-07 ; décisions D-01 si périmètre commun |
| 8 | DT-05 · YAGNI | D-09, inventaire du Legacy, usages directs et dépendances indirectes. Une conservation justifiée est une sortie acceptable. | Validation propriétaire avant retrait |
| 9 | DT-08 · Infrastructure | D-10 en premier, D-06 en environnement isolé ; D-14 conditionnel à une cible de production. | SEC-03/05/06 pour tout fichier partagé |
| 10 | DT-09 · CI/CD | D-05, puis mesurer les étapes répétées de Bootstrap avant consolidation. Vérifier mêmes scénarios exécutés et comparer dix runs comparables. | Coordination #181 et #187 |
| 11 | DT-11 · Documentation et gouvernance | D-13, compléter `CONTRIBUTING.md`, `AGENTS.md` et le modèle de PR existants avec règles qualité, checklist, DoD et références aux décisions d’architecture. | #167/#171 et branche documentaire existante |
| 12 | DT-12 · Validation finale | Refaire les mêmes mesures sur le SHA fusionné, publier l’évolution, les risques acceptés et les preuves des parcours ; aligner issues et Kanban. | Lots acceptés, contrôles et revue propriétaire |

**Traçabilité.** [Issue DT-01][issue] · [Kanban natif][board]. Le registre ci-dessus porte les actions proposées. Chaque lot autorisé pourra réutiliser les tickets existants ou ouvrir son propre ticket avec critères et tests avant intervention. La validation du rapport constitue le point de décision pour DT-02 à DT-12.

[pages]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/app
[realm]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/infra/keycloak/projet-indiv26-realm.json#L5
[web-auth]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/auth-provider.tsx#L141
[routes]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/gateway/src/routes.ts#L19-L152
[catalog-src]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/catalog-service/src
[editorial]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/catalog-service/src/editorial/editorial.controller.ts#L23-L55
[storage]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/catalog-service/src/storage/object-storage.service.ts#L1-L205
[old-storage]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/api/src/storage/object-storage.service.ts#L1-L205
[legacy-module]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/api/src/app.module.ts#L5-L22
[proposal]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/marketplace-service/src/proposals/proposals.service.ts#L64-L175
[accept]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/marketplace-service/src/proposals/proposals.service.ts#L217-L305
[transaction]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/marketplace-service/src/transactions/transactions.service.ts#L65-L111
[publisher]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/marketplace-service/src/events/event-publisher.service.ts#L97-L163
[outbox]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/marketplace-service/src/events/outbox.worker.ts#L54-L85
[inbox]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/notification-service/src/notifications/notification.store.ts#L28-L54
[cart]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/commerce-service/src/cart/cart.service.ts#L52-L81
[hydrate]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/commerce-service/src/cart/cart.service.ts#L195-L224
[commerce-src]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/commerce-service/src
[stripe]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/docs/30-l5c2-stripe-checkout.md#L79-L104
[compose]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/compose.yaml
[kube]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/7f82afd573295a7c60c0c8a93bfaa919d220263b/infra/k8s/minikube
[prom]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/infra/k8s/minikube/prometheus-configmap.yaml#L15-L44
[ops]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/docs/25-m10-operations-limits.md#L55-L80
[package]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/package.json
[workflows]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/7f82afd573295a7c60c0c8a93bfaa919d220263b/.github/workflows
[agents]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/AGENTS.md#L5-L10
[vitest]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/vitest.config.mts#L3-L7
[cards]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/listing-card.test.tsx#L21-L75
[queue]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/moderation-queue-row.test.tsx#L24-L53
[sonar-config]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/sonar-project.properties#L4-L9
[coverage-ci]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/.github/workflows/devsecops-security.yml#L44-L75
[commerce-jest]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/commerce-service/jest.config.cjs#L14-L19
[bootstrap-audit]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/.github/workflows/bootstrap-ci.yml#L610-L637
[sca-impl]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/.github/workflows/dependency-security.yml#L40-L74
[health]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/gateway/src/health.controller.ts#L14-L27
[pod]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/infra/k8s/minikube/gateway-deployment.yaml#L54-L64
[admin-ui]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/admin-product-catalog.tsx#L95-L425
[space-ui]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/personal-space.tsx#L38-L280
[money]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/cart-page.tsx#L18-L24
[money-catalog]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/product-catalog.tsx#L21-L26
[money-order]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/order-confirmation-page.tsx#L10-L16
[ignore]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/.gitignore#L7-L13
[schema-commerce]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/commerce-service/prisma/schema.prisma#L1-L8
[schema-notification]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/notification-service/prisma/schema.prisma#L1-L8
[hook-dash]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/marketplace-dashboard.tsx#L59-L72
[hook-catalog]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/web/components/product-catalog.tsx#L217-L227
[roadmap-old]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/docs/03-roadmap.md#L5-L43
[sql-scope]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/docs/24-m10-architecture-finale.md#L53-L59
[schema-catalog]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/catalog-service/prisma/schema.prisma#L1-L8
[e2e-probe]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/scripts/m8-compose-e2e.mjs#L409-L415
[sort]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/apps/gateway/src/observability.ts#L172-L186
[m8ci]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/.github/workflows/m8-real-integration.yml
[juryci]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/blob/7f82afd573295a7c60c0c8a93bfaa919d220263b/.github/workflows/jury-final-browser.yml
[issue]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/190
[commit]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/commit/7f82afd573295a7c60c0c8a93bfaa919d220263b
[protection]: https://api.github.com/repos/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/branches/main
[checks]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/commit/7f82afd573295a7c60c0c8a93bfaa919d220263b/checks
[codeql]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/security/code-scanning?query=is%3Aopen+branch%3Amain+tool%3ACodeQL
[sonar-gate]: https://sonarcloud.io/summary/new_code?id=BALLOPROTEL_Projet_indiV26-espace-com-troc-don&branch=main
[sonar-measures]: https://sonarcloud.io/component_measures?id=BALLOPROTEL_Projet_indiV26-espace-com-troc-don&branch=main&metric=new_coverage&view=list
[sonar-api]: https://sonarcloud.io/api/measures/component?component=BALLOPROTEL_Projet_indiV26-espace-com-troc-don&branch=main&metricKeys=bugs,code_smells,vulnerabilities,sqale_debt_ratio,sqale_index,coverage,complexity,cognitive_complexity,duplicated_lines_density,ncloc
[sonar-bugs]: https://sonarcloud.io/api/issues/search?componentKeys=BALLOPROTEL_Projet_indiV26-espace-com-troc-don&branch=main&types=BUG&resolved=false&ps=10
[sonar-check]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/runs/142629622444
[branches]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/branches
[board]: https://github.com/users/BALLOPROTEL/projects/3
[trivy-run]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46716657335
[dast-checks]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/commit/a300a2e05ecfd5f5e2d8350f116b73b6619f976f/checks
[bootstrap]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46643363144/job/142628052261
[bootstrap-history]: https://api.github.com/repos/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/workflows/bootstrap-ci.yml/runs?branch=main&event=push&created=%3C2026-12-01T12%3A10%3A00Z&per_page=10
[sonar-job]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46643362175/job/142628049688
[sca-job]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46643362367/job/142628050112
[sbom-job]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46643362367/job/142628049650
[secret-job]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46643362361/job/142628049304
[iac-job]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46643362438/job/142628049086
[i163]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/163
[i167]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/167
[i171]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/171
[i187]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/187
[p178]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/178
[p180]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/180
[p182]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/182
[p186]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/186
[p188]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/188
[p189]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/189
[p166]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/166
[branch-settings]: https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/settings/branches
[sonar-history]: https://sonarcloud.io/api/project_analyses/search?project=BALLOPROTEL_Projet_indiV26-espace-com-troc-don&branch=main&from=2026-12-01&to=2026-12-01&ps=10
[fixed-gate]: https://sonarcloud.io/api/qualitygates/project_status?analysisId=9209ac04-651c-47ec-a261-e31140131621
