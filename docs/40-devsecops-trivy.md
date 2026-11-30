# SEC-03 — Trivy : sécurité des images de conteneurs (#181)

Le workflow DevSecOps Container Security complète le scan API de Bootstrap CI sans le remplacer. Il fonctionne sur PR vers main, push main, chaque lundi et sur déclenchement manuel. Pas de publication ni de déploiement.

## Inventaire de référence (21 cibles)
- 7 images applicatives : API, Gateway, Catalog, Marketplace, Commerce, Notification, Web.
- 5 cibles migration : API, Catalog, Marketplace, Commerce, Notification.
- 3 images infrastructure construites : Keycloak personnalisé, MinIO serveur et initialisation MinIO.
- JMeter : image de test de charge.
- 5 images tierces : PostgreSQL, RabbitMQ, Keycloak officiel, Prometheus et Grafana, selon Compose et les manifests Kubernetes du dépôt.

La matrice est explicite et doit être mise à jour lors de chaque ajout ou changement d'image. Elle ne prétend pas scanner toutes les images de l'environnement GitHub Actions, ni les composants installés par Minikube. Les builds utilisent les valeurs par défaut des Dockerfiles, sur le runner Linux AMD64 ; ils ne constituent pas une certification ARM64 ou de la production. Les références tierces suivent les tags actuellement utilisés dans les manifests ; l'identité réellement scannée est enregistrée.

## Politique
- Même version épinglée de Trivy Action que Bootstrap CI.
- Scan de l'image locale construite ou téléchargée ; vulnérabilités OS et bibliothèques HIGH/CRITICAL, y compris sans correctif.
- Erreur de build, de téléchargement, de scanner ou détection bloquante : job en échec.
- Tous les jobs sont exécutés indépendamment (fail-fast désactivé), 4 en parallèle au maximum.
- Le check agrégé Trivy all images gate exige le succès de toutes les cibles.
- Rapport JSON par image et identité Docker, conservés 30 jours ; aucun secret ou identifiant de registre nécessaire.
- SonarQube, CodeQL, Gitleaks et le contrôle Trivy de l'API restent inchangés.

## Recette
1. Ouvrir le run de la PR et vérifier les 21 jobs, leurs rapports et le check agrégé.
2. Examiner chaque CVE : paquet, version affectée, version corrigée, exploitabilité et responsabilité.
3. Corriger les bases ou dépendances avec tests de non-régression. Ne pas affaiblir le seuil, masquer les CVE sans correctif ou fusionner une PR rouge.
4. Si aucun correctif n'existe, documenter la situation et examiner une alternative ; toute acceptation de risque éventuelle nécessite une décision explicite et traçable.
5. Conserver les rapports comme preuves de soutenance. Après validation, configurer le check agrégé comme obligatoire dans les règles de main.

Le succès du scan n'est pas une garantie d'absence de vulnérabilités. Les résultats varient avec la base CVE et les images amont. Le premier verdict réel reste à établir.

## Remédiation 1 — images applicatives et migrations

Le run #1 confirme que les dix occurrences Node.js de chacun des six runtimes hors API proviennent des modules de npm global, et les 43 occurrences Node.js de chaque cible migration proviennent de npm global et de la distribution Corepack/pnpm. Les CVE OS concernent notamment musl, zlib et OpenSSL. Les images runtime sont reconstruites sur Alpine avec Node copié depuis le build, comme l'API existante, et mise à jour des paquets OS. Les migrations conservent le workspace installé et appellent directement Prisma CLI avec le même schéma, sans transporter les gestionnaires de paquets globaux. Les stages de build gardent la version pnpm du projet. Les tests de construction vérifient Node et la présence du CLI et du schéma pour les migrations ; la recette Compose/Kubernetes doit confirmer les migrations réelles. Aucun changement de seuil, aucune exclusion. Les CVE infrastructure et celles sans correctif restent à traiter séparément. Les résultats après modification restent à confirmer par CI.

## Remédiation 2 — Prisma isolé et mises à jour OS MinIO

Run #2 : 8/21 cibles validées (tous les runtimes applicatifs et RabbitMQ) ; les sept autres workflows passent. Les 13 cibles restantes totalisent 551 occurrences HIGH/CRITICAL dans les rapports JSON, contre 850 initialement. Les cinq migrations n'ont plus que deux CVE CRITICAL chacune (CVE-2026-106445 et CVE-2026-106446, Handlebars 4.7.9 via ts-jest). Le package de migration dédié déploie exclusivement Prisma 6.19.3 et son graphe de dépendances verrouillé, avec TypeScript 5.9.3 pour conserver le peer existant, et le schéma/migrations de chaque service. Le verrou ajoute uniquement l'importer, sans modifier les versions résolues. Le build vérifie hors réseau que le CLI fonctionne et que Handlebars n'est pas embarqué. Aucun retrait d'une dépendance nécessaire à Prisma ni exclusion du scanner. Le correctif ne prétend pas résoudre Handlebars dans l'environnement de développement ; ce suivi appartient aussi à SEC-04.

MinIO et MC : apk upgrade traite les cinq occurrences OS de chaque image ; les CVE des binaires Go restent à traiter. Les rapports indiquent six CVE MinIO serveur sans version corrigée, quatre occurrences sans fix pour Prometheus, huit pour les deux images Keycloak et une pour Grafana. Pas de modification aveugle des binaires ni acceptation de risque. Les validations de build et d'intégration restent à confirmer par CI.

## Remédiation 3 — infrastructure : Keycloak et observabilité

Le run #3 (46441301960) valide les 7 runtimes, les 5 migrations et RabbitMQ : 13/21 cibles. Les 8 rapports restants contiennent 531 occurrences (490 HIGH, 41 CRITICAL ; 19 sans version corrigée indiquée). Les CVE OS de MinIO/MC ont disparu ; les binaires Go restent affectés.

| Cible | Occurrences run #3 | Action |
| --- | ---: | --- |
| Keycloak upstream + personnalisé | 70 | passage 26.7.4 vers 26.8.2 (Compose, Dockerfile, matrice) |
| Prometheus | 116 | passage 2.55.1 vers 3.16.0 (manifest et matrice) |
| Grafana | 157 | passage 11.2.2 vers 13.3.2 (manifest et matrice) |
| PostgreSQL | 33 | 7 libxml2, 26 dans gosu ; à traiter avec une image compatible PG16 |
| MinIO + MC | 129 | binaires Go ; 6 CVE serveur sans fix indiqué, étudier mise à niveau ou alternative S3 |
| JMeter | 26 | JAR ; version officielle 5.6.3 toujours publiée, étudier alternative ou build maintenu |

Sources des versions candidates : https://github.com/keycloak/keycloak/releases/tag/26.8.2 ; https://github.com/prometheus/prometheus/releases/tag/v3.16.0 ; https://github.com/grafana/grafana/releases/tag/v13.3.2 . Les versions sont des candidates de remédiation, pas une preuve de correction des CVE. Les montées majeures Prometheus/Grafana nécessitent une recette de monitoring (targets UP, requêtes PromQL, datasource et dashboard). Keycloak nécessite une recette OIDC, rôles, thème et compte ; ne pas appliquer ces versions directement à une base persistante hors environnement de test sans sauvegarde et procédure de migration. Références historiques non réécrites. Pas de changement de seuil ni de déploiement.

## Remédiation 4 — PostgreSQL 16 et résilience DNS

Run #4 : 12/21 PASS, huit rapports CVE en échec et une migration Notification non construite (DNS Alpine transitoire, exit 99 ; PASS au run #3). Les huit rapports disponibles contiennent 215 occurrences (Keycloak 5+5, Prometheus 2, Grafana 15, PostgreSQL 33, MinIO 77+52, JMeter 26), dont 14 sans fix indiqué. Le total est partiel car une cible n'a pas été scannée. PostgreSQL présente sept occurrences libxml2 et 26 dans le Go stdlib du binaire gosu. La nouvelle image dérive de PostgreSQL 16 Alpine, met à jour les paquets Alpine et reconstruit gosu 1.19 à partir du commit upstream 6456aaa0f3c854d199d0f037f068eb97515b7513 avec Go 1.27.4 et vérification Go SumDB. Les sources et le compilateur ne sont pas copiés dans l'image finale. L'entrypoint officiel, le PGDATA et l'UID postgres sont conservés. Compose, Kubernetes, scripts de chargement, Bootstrap et matrice Trivy utilisent la même image dérivée. L'image amont PostgreSQL demeure une base de build et n'est plus une cible runtime indépendante. Pas de modification des volumes ou de déploiement. La CI doit confirmer les scans, les migrations et le démarrage de PostgreSQL.

Le workflow réessaie au plus deux fois un build uniquement si le journal signale une erreur DNS transitoire, sans contourner l'échec final ou les CVE. Les findings de Keycloak, Prometheus, Grafana, MinIO/MC et JMeter restent ouverts.

## Remédiation 5 — MinIO et MC, reconstruction depuis les sources

Run #5 (46446700523) : 14/21 PASS, toutes les migrations, les runtimes, RabbitMQ et PostgreSQL validés ; sept autres workflows SUCCESS. 182 occurrences sur les sept images en échec (MinIO 77, MC 52, Keycloak 5+5, Prometheus 2, Grafana 15, JMeter 26). Les rapports identifient notamment 53 occurrences dans les anciennes bibliothèques standard Go des deux binaires. Les dépôts communautaires MinIO/MC sont archivés ; la dernière release serveur officielle 2025-10-15 corrige GHSA-jjjj-jwhf-8rgr et remplace la version 2025-04-22. Sources figées par commit (serveur 9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a, client 7394ce0dd2a80935aded936b09fa12cbb3cb8096). Sources : https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z et https://github.com/minio/mc/releases/tag/RELEASE.2025-08-13T08-35-41Z.

Les deux Dockerfiles testent une reconstruction locale Go 1.27.4 et des versions de modules ciblées par les rapports. Les tags des modules ont été vérifiés en amont ; Go SumDB et go mod verify sont maintenus, build -mod=readonly après résolution. Les fichiers go.mod/go.sum résolus et métadonnées go version -m sont conservés dans l'image pour audit ; la résolution modifiée n'est pas encore figée dans un lockfile source du dépôt et devra être stabilisée après la validation du build. Les deux binaires ne sont pas présentés comme des distributions officielles. L'UID/GID, les points d'entrée et les volumes restent identiques. Les tests de compatibilité S3, politiques, création de compte, upload/download et les scans doivent passer avant fusion. Les six CVE serveur sans fix indiqué restent non résolues jusqu'à preuve contraire. L'archivage amont impose une décision de maintenance ou de remplacement à moyen terme ; aucun changement d'architecture ni déploiement n'est effectué ici. Vérifier les obligations AGPL avant toute distribution des images reconstruites ; conserver les sources correspondantes et instructions de build. Aucun seuil affaibli et aucun ignorefile ajouté.

## Remédiation 6 — correction des builds MinIO/MC

Run #6 (46501134656) : 14/21 PASS, 5 scans en échec CVE, 2 images non construites. MinIO : gRPC 1.83.2 exige OpenTelemetry SDK 1.44.0 ; MC : entrées go.sum manquantes pour les nouveaux modules transitifs YAML et regexp. Correction : alignement SDK 1.44.0 et go mod tidy avant download/verify et build readonly sur les deux composants. La validation statique LOT9B remplace les anciennes assertions SHA des binaires téléchargés par des assertions sur commits sources, SumDB, vérification modules, compilation readonly, métadonnées et UID. Les contrôles de politique S3, exposition et Kubernetes restent en place. Sonar #13 : Quality Gate FAILED, métrique exacte non exposée par le log ; ajout d'un diagnostic authentifié limité aux conditions échouées en cas d'échec, sans modifier la gate ni le périmètre. M8 E2E et recette jury ont échoué sur le build MinIO. Le correctif reste à valider ; ne pas assimiler une cible non construite à une image saine. Aucun déploiement, aucune exclusion CVE.

## Remédiation 7 — résolution du graphe de production MinIO

Run #7 (46502615157) : 15/21 PASS, dont MC (52 occurrences HIGH/CRITICAL éliminées depuis le run #5). MinIO serveur non construit : go mod tidy charge les tests de go-openapi/swag/loading, lesquels dépendent de github.com/go-openapi/testify/v2/assert/yaml, absent de la version résolue. Le serveur utilise maintenant go list -mod=mod -deps -tags kqueue . pour résoudre le graphe du binaire produit, puis go mod download/verify et build readonly ; aucune dépendance de production ignorée. Les tests fonctionnels S3 restent obligatoires. Le Dockerfile MC validé est inchangé. Le pipeline extrait go.mod/go.sum et les métadonnées des deux images construites sans démarrer de conteneur, afin de permettre le verrouillage des sources résolues après validation. Sonar #14 : new_security_rating=3 (C), seuil 1 (A). Le diagnostic est étendu aux règles et emplacements des issues de sécurité de la PR ; aucune modification du Quality Gate. Bootstrap #855, M8 E2E et recette jury bloqués par le build serveur. Cinq autres scans échouent sur les CVE précédemment identifiées. Pas de fusion ni de déploiement.

## Remédiation 8 — Grafana réduit au périmètre Prometheus

Run #8 (46504327866) : 15/21 PASS, toutes les images construites ; 59 occurrences (six MinIO serveur, dix Keycloak, deux Prometheus, quinze Grafana, vingt-six JMeter). Réduction de 791 occurrences sur 850, soit 93,1 %. Les six findings MinIO concernent le composant serveur, dont deux CRITICAL et quatre HIGH, sans version corrigée dans le rapport. M8 E2E et recette navigateur SUCCESS, Bootstrap #856 encore en cours lors de la vérification. Sonar #15 : deux issues docker:S8545 sur les RUN go get des Dockerfiles MinIO ; résolution de dépendances non verrouillée. Les quatre manifests Go du run #8 ont été récupérés et leurs SHA256 vérifiés ; ils doivent être versionnés et copiés dans les Dockerfiles pour remplacer la résolution dynamique. Ce verrouillage n'est pas encore poussé.

Grafana : les quinze détections restantes se trouvent exclusivement dans huit plugins backend non utilisés par le dashboard LOT 7, qui ne provisionne que Prometheus. L'image dérivée 13.3.2 retire les répertoires complets de ces huit plugins, conserve le serveur, les visualisations et la source Prometheus, restaure l'utilisateur 472. Aucun filtre Trivy. Le manifest Kubernetes, les scripts de build/chargement Minikube et la matrice Trivy utilisent l'image dérivée. L'option M7_SKIP_OBSERVABILITY conserve le comportement sans monitoring en Kind. Le contrôle statique vérifie l'image et le type de datasource ; la recette live LOT 7 reste nécessaire pour confirmer le fonctionnement. Les connecteurs PostgreSQL, Pyroscope, Jaeger, Loki, MSSQL, MySQL, OpenTSDB et Tempo ne seront plus disponibles dans cette image dédiée ; une extension future de l'observabilité demandera une image revue. Les données persistantes ne sont pas touchées et aucun déploiement n'est effectué.

## Remédiation 9 — verrouillage MinIO validé et correction Grafana

Run #10 (46509941108), commit adfbfb3 : SonarQube Quality Gate #17 et CodeQL SUCCESS, Gitleaks, M8 Contracts/E2E, M9 et recette jury SUCCESS. Les deux binaires MinIO sont construits avec leurs quatre manifests Go versionnés. MC PASS ; six occurrences serveur sans correctif indiqué restent détectées. 15/21 images PASS, cinq échecs CVE totalisant 44 occurrences (37 HIGH, 7 CRITICAL), 14 sans fix indiqué ; Grafana n'a pas été scanné, car le build a échoué. Les 44 occurrences ne sont donc pas comparables à un scan complet. Bootstrap #858 en cours au contrôle.

Le rapport Grafana du run #8 (artifact 15421030701) confirme le répertoire exact /usr/share/grafana/data/plugins-bundled/opentsdb. Le nom précédent était erroné. Correction du chemin, message d'erreur explicite si un plugin attendu manque, maintien des huit retraits et du contrôle final. Ajout d'une recette éphémère CI avec l'image exacte scannée, UID 472, filesystem en lecture seule, capabilities retirées et publication uniquement sur loopback : chargement du ConfigMap LOT7, santé Grafana, présence du datasource Prometheus et du dashboard. La recette ne simule pas les métriques du Gateway ; le test Kubernetes complet reste requis. Le gate Trivy reste inchangé. Pas de déploiement ni d'acceptation de risque. Les rapports Keycloak (10), Prometheus (2) et JMeter (26) restent ouverts.

## Remédiation 10 — Grafana validé, transport TLS et intégrité JMeter

Run #11 (46512832070) : 21/21 construites/scannées, 16 PASS, 5 FAIL, dont 44 occurrences (37 HIGH, 7 CRITICAL) dans MinIO serveur (6), Keycloak (10), Prometheus (2) et JMeter (26). Grafana zéro HIGH/CRITICAL et recette health, datasource Prometheus et dashboard LOT7 PASS. Réduction de 806/850 (94,8 %). M8 Contracts/E2E, M9, Gitleaks, CodeQL et jury SUCCESS. Sonar #18 : new_security_rating=2 (B), seuil 1 (A), trois issues shell:S5332 sur HTTP dans le smoke-test loopback. Correction : certificat éphémère avec SAN IP 127.0.0.1, Grafana HTTPS, curl avec CA explicite et protocole HTTPS uniquement, pas de -k ni exclusion Sonar. Aucun changement de TLS du déploiement Kubernetes.

JMeter 5.6.3 demeure la version officielle publiée (https://jmeter.apache.org/download_jmeter.cgi). Les 26 findings Java concernent Jackson, XStream, dnsjava, Netty, json-smart, HTTP Core, Tika, Batik, FreeMarker et jsoup. Le Dockerfile vérifie maintenant le SHA512 publié par Apache avant extraction (https://downloads.apache.org/jmeter/binaries/apache-jmeter-5.6.3.tgz.sha512 et https://archive.apache.org/dist/jmeter/binaries/apache-jmeter-5.6.3.tgz.sha512, identiques), met à jour Alpine et conserve le plan JMX. Ce contrôle d'intégrité ne corrige pas les CVE Java. Le plan LOT8 utilise uniquement un GET HTTP et une assertion 200, mais le remplacement de JMeter ou la reconstruction de sa distribution nécessite une recette de charge et une décision explicite ; pas de suppression aveugle de JARs. Prometheus 3.16.0 : deux findings x/net 0.61.0, fix 0.62.0, sur prometheus et promtool ; mise à jour ou reconstruction complète avec assets UI et graphes verrouillés à étudier. Keycloak : 2 Guava corrigibles et 8 OS sans fix indiqué ; MinIO : 6 serveur sans fix. Aucun seuil affaibli. Aucun déploiement.

## Remédiation 11 — dépendances JMeter ciblées

Run #12 (46515216759) : 21/21 construites/scannées, 16 PASS, 5 FAIL et 44 occurrences (37 HIGH, 7 CRITICAL). Bootstrap #860, Sonar/CodeQL #19, Gitleaks, M8, M9 et recette jury SUCCESS. Grafana HTTPS et provisioning PASS. JMeter conserve 26 findings Java ; aucun problème de build ni d'intégrité de l'archive.

Mises à jour ciblées de XStream 1.4.20 -> 1.4.21, json-smart/accessors-smart 2.5.0 -> 2.5.2, ASM 9.6 -> 9.7.1 (dépendance déclarée par accessors-smart), FreeMarker 2.3.32 -> 2.3.35. Les JARs Maven Central sont épinglés par SHA256 provenant des rapports de dépendances publiés (https://psi-probe.github.io/psi-probe/psi-probe-tomcat10/dependency-check-report.html ; https://software.internet2.edu/grouper/doc/5.x/grouper-parent/dependency-check-report.html ; https://cloudsmith.io/~scandit/repos/maven/packages/detail/maven/asm/9.7.1/a%3Dnoarch%3Bxg%3Dorg.ow2.asm/). L'archive FreeMarker est vérifiée par SHA512 officiel Apache (https://downloads.apache.org/freemarker/engine/2.3.35/binaries/apache-freemarker-bin-2.3.35.tgz.sha512). Aucun ancien JAR retiré avant validation de son remplacement ; le plan LOT8 et la version JMeter sont conservés. Trois occurrences ciblées (XStream, JSON Smart, FreeMarker), non présumées résolues avant scan. Les autres JARs nécessitent une analyse de compatibilité et des empreintes vérifiées ; Netty est embarqué dans neo4j-java-driver et n'est pas remplaçable par simple ajout de JAR.

Recette CI avec le vrai plan JMX sur une fixture locale isolée, HTTP 200 et 503, contrôle des samples CSV et de l'assertion de statut. Aucun endpoint externe ni authentification ; exécution même lorsque Trivy détecte des CVE, sans rendre le gate vert. Le test HPA réel reste nécessaire. Aucun déploiement, aucun changement de seuil, aucune suppression de fonctionnalité présumée. MinIO/Keycloak (14 occurrences sans fix) et Prometheus restent ouverts.

## Remédiation 12 — alignement Jackson dans JMeter

Run #13 (46519543264) : 21/21 construites/scannées, 16 PASS et 5 FAIL. Les rapports JSON des cinq échecs (15427341166, 15426861566, 15426831403, 15426428317, 15425714256) totalisent 41 occurrences (34 HIGH, 7 CRITICAL). JMeter passe de 26 à 23 ; la recette réelle du plan JMX sur fixture locale valide 3 886 réponses 200 et détecte correctement 3 936 réponses 503. Sonar/CodeQL #20, Gitleaks, M8, M9 et jury SUCCESS. Bootstrap #861 en cours lors du contrôle.

Inventaire JMeter : jackson-annotations, jackson-core et jackson-databind 2.16.1 ; jmespath-jackson 0.6.0 est un autre composant conservé. Deux CVE core et cinq databind ciblées par la montée cohérente des trois modules vers 2.18.11 (branche corrigée indiquée par Trivy). Les trois SHA256 sont issus du rapport public OWASP Dependency-Check GovWay : https://jenkins.link.it/govway-testsuite/owasp_dependency_check/dependency-check-report.html (sections des JARs exacts 2.18.11). Ce sont des empreintes publiées par un tiers, pas des signatures éditeur. Les endpoints SHA256 Maven Central n'étaient pas consultables lors de cette vérification ; le build téléchargera depuis Maven Central et échouera si l'empreinte ne correspond pas. Les anciens JARs ne sont retirés qu'après vérification du remplacement. Les sept occurrences ne sont pas déclarées corrigées avant le scan et la recette JMX. Aucun retrait de fonction, aucune exclusion de vulnérabilité.

Prometheus 3.16.0 reste la dernière release stable publiée (https://prometheus.io/download/) ; x/net 0.62.0 nécessaire pour les deux binaires. Quatorze occurrences MinIO/Keycloak restent sans correctif indiqué. La recette HPA Kubernetes et le suivi de ces risques demeurent obligatoires avant clôture.
