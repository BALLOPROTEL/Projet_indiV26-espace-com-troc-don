# SEC-05 — Sécurité de l'infrastructure déclarative

## Périmètre initial

Branche dédiée depuis main fd0189b, après intégration de SEC-04. SEC-03 (#181) reste ouvert, 19 occurrences d'images HIGH/CRITICAL et conflit de lockfile à réconcilier avec main. L'issue SEC-04 reste ouverte jusqu'au required check SCA, bien que son run main #5 soit SUCCESS.

- Tous les Dockerfiles/Containerfiles suivis par Git, y compris les suffixes .k8s, .server, .mc-bootstrap et .jmeter. Inventaire initial : 11 Dockerfiles, copie dans des chemins canoniques numérotés et association explicite aux sources.
- Manifestes Kubernetes de infra/k8s/minikube : fichiers source (y compris les exemples/anciens manifestes), et rendu actif de kustomize. Deux analyses distinctes, occurrences susceptibles de se répéter. Aucun cluster contacté.
- Compose : base locale, superposition Codespaces et superposition jury, rendues via docker compose config en JSON avec valeurs fictives, sans fichier .env réel. Aucun service démarré.
- Gitleaks continue à traiter les secrets et SEC-03 les vulnérabilités des images ; SEC-05 traite la configuration.

## Contrôles et preuves

Trivy 0.70.0 épinglé, scanner misconfig Dockerfile/Kubernetes, toutes sévérités et succès de règles pour contrôler l'inventaire. Pas de fichier d'ignorance. Le gate exige les rapports structurés, la présence de résultats Dockerfile pour chaque fichier inventorié et de résultats Kubernetes source/rendu, puis échoue sur les règles HIGH/CRITICAL en échec. Les erreurs des commandes sont également bloquantes. Les résultats de rendu ne prouvent pas à eux seuls la couverture de chaque ressource ni la sécurité du cluster réel. Vérifier les cibles/ressources au premier run et traiter les résultats hors périmètre actif sans effacer les preuves.

Trivy ne supporte pas nativement Compose (documentation officielle : https://trivy.dev/docs/dev/coverage/iac/docker/). Politique spécifique sur JSON normalisé avec tests unitaires :
- HIGH : privileged, namespaces hôte, capabilities dangereuses ajoutées, devices, protections désactivées, socket Docker, montages hôte sensibles, ports publiés non-loopback, utilisateur root explicite.
- MEDIUM : UID hérité (à vérifier dans l'image, pas présumé root), filesystem writable, no-new-privileges et drop ALL non explicites, ressources CPU/mémoire absentes, noms de variables sensibles non vides. Les valeurs d'environnement ne sont pas publiées. La détection des montages/capabilities/variables est ciblée, pas une preuve exhaustive de sécurité. Les variables locales fictives et ports loopback sont distingués d'une exposition production.

Rapports par SHA, 30 jours ; seules les configurations statiques déjà suivies alimentent Trivy, aucun secret Kubernetes généré ni rendu Compose brut uploadé. Gate agrégé bloquant sur HIGH/CRITICAL et erreurs. PR/main, hebdomadaire, manuel. Les nouveaux checks ne sont pas ajoutés à la protection main avant validation. Aucune modification des manifests ou du comportement runtime dans ce premier commit.

## Plan de remédiation

1. Vérifier la détection et les résultats CI (versions, inventaire et tests négatifs).
2. Prioriser les risques Kubernetes et Dockerfile HIGH/CRITICAL, puis durcir les workloads Compose en conservant les recettes de développement et jury.
3. Étudier UID/GID, capabilities, accès volumes et probes des images tierces avec tests fonctionnels avant modification ; ne pas rendre PostgreSQL ou RabbitMQ non démarrables.
4. Traiter réseau, RBAC, TLS, secrets et limites de ressources selon le contexte réel ; aucun déploiement public avec paramètres de laboratoire. Réconcilier les changements avec SEC-03 avant fusion ; tester LOT7/LOT8 en environnement isolé.
5. Conserver les preuves, documenter les risques restants et vérifier les gates avant fusion.

Références : https://trivy.dev/docs/latest/guide/scanner/misconfiguration/ ; https://trivy.dev/docs/latest/references/configuration/cli/trivy_config/ ; https://docs.docker.com/reference/cli/docker/compose/config/ .

Stripe et déploiement hors périmètre.

## Run #1 et remédiation 1 — 1 décembre 2026

[Run #1](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46616219215) : 11 Dockerfiles, source Kubernetes et rendu Kustomize analysés. Artifact 15471581149 : 189 occurrences FAIL (39 HIGH, 47 MEDIUM, 103 LOW, 0 CRITICAL). HIGH : DS-0002 Dockerfile Keycloak (1), KSV-0014 filesystem non read-only (11 source + 11 rendu), KSV-0118 contexte de sécurité par défaut (8 source + 8 rendu). Les deux rapports Kubernetes répètent les mêmes constats ; 20 occurrences HIGH uniques au niveau des sources/scans, pas 39 vulnérabilités distinctes. Compose artifact 15470332421 : 17 services par variante, 130 MEDIUM par variante, aucun HIGH/CRITICAL, 6 tests PASS. Bootstrap #875, SCA #6, Gitleaks #31, CodeQL SUCCESS. Sonar #34 : new_security_rating 3 (seuil 1), new_coverage 0 % (seuil 80 %), deux pythonsecurity:S8707 aux lignes 99 et 101 (chemins issus des arguments CLI).

Remédiation : CLI Compose via stdin/stdout, aucun chemin contrôlé par argument ; diagnostics stderr, JSON toujours analysable. Deux nouveaux tests (sortie et code de retour CLI ; configuration par défaut), coverage.py 7.6.12 épinglé, seuil 80 % et rapport Cobertura XML transmis à Sonar. Aucun changement de règle ni exclusion. Dockerfile Keycloak USER 1000 explicite (UID déjà déclaré dans le manifeste). Commerce et cinq jobs Prisma : UID/GID/fsGroup 1000, runAsNonRoot, seccomp RuntimeDefault, root filesystem read-only, emptyDir /tmp ; Web read-only et volumes /tmp et /app/.next/cache. Les images Node existantes exécutent déjà USER node. Le contrôle cible 25 occurrences HIGH (1 Dockerfile, 7+7 filesystem, 6+6 securityContext) ; résultat réel et démarrage à confirmer via CI, notamment smoke Kubernetes Kind de Bootstrap. Aucun changement de Compose runtime ni déploiement. PostgreSQL, RabbitMQ, MinIO et Keycloak (filesystem et contexte) restent à durcir après vérification des besoins d'écriture/permissions ; ne pas supposer leurs recettes validées. SEC-04 sur main SUCCESS, check obligatoire encore absent. SEC-03 ouvert et conflit de lockfile à traiter séparément.
