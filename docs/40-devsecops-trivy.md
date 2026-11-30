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
