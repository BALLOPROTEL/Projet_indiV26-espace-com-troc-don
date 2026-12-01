# SEC-04 — Analyse de composition logicielle (SCA) et SBOM

## Périmètre et état

Démarrage indépendant de SEC-03 (#181) sur une branche issue de main protégée. Ne pas considérer SEC-03 terminé : au run #21, 19 occurrences HIGH/CRITICAL restent sur 4 images, dont 14 sans fix indiqué. SEC-04 couvre les dépendances npm/pnpm directes et transitives verrouillées, production et développement, de tous les workspaces du monorepo. Les images et leurs dépendances OS/Java/Go restent suivies par SEC-03. Ce document décrit l'implémentation initiale ; les résultats réels, la couverture et les remédiations restent à valider.

## Contrôles

- Audit pnpm 10.24.0 en JSON au seuil HIGH/CRITICAL, sans flag d'ignorance des erreurs du registre ni des CVE sans fix. Le code de sortie et la structure du rapport sont vérifiés. Le gate production déjà présent dans Bootstrap est conservé.
- Trivy v0.70.0, installé par une action épinglée, analyse le lockfile pnpm v9 avec les dépendances de développement (option include-dev-deps) et sans liste d'ignorance. Le gate échoue sur HIGH/CRITICAL, même sans fix, ou erreur du scanner.
- SBOM CycloneDX JSON du même lockfile, avec empreinte SHA256 du lockfile et version du scanner. Vérifications de présence de React, ts-jest et Handlebars dans le SBOM et l'inventaire Trivy pour éviter un résultat vide ou une exclusion accidentelle des devDependencies. Ces témoins ne prouvent pas à eux seuls une couverture exhaustive ; rapprocher l'inventaire des importers et des packages du lockfile au premier run.
- Rapports GitHub Actions par SHA, rétention 30 jours, upload même après échec. Aucun token tiers, pas de publication de package ou d'image, permissions contents:read. PR/main, lancement manuel, hebdomadaire. Gate agrégé toujours exécuté et bloquant en cas d'échec/skip/cancel. Son caractère obligatoire pour fusionner doit être configuré après validation.

## Triage à réaliser

1. Vérifier les premiers rapports, échecs de scanner et périmètre exact des workspaces ; confirmer présence des dépendances transitoires et de développement.
2. Traiter les alertes, notamment Handlebars 4.7.9 via ts-jest (CVE-2026-106445 et CVE-2026-106446, version corrigée 4.7.10 selon le rapport SEC-03). Ne pas modifier le lockfile manuellement ni déclarer la dépendance corrigée par sa seule isolation d'une image.
3. Mettre à jour avec pnpm et lockfile gelé, tester compilation, lint, qualité, non-régression. Documenter les éventuelles divergences entre registres et Trivy.
4. Valider le SBOM et le gate réel avant fusion. Évaluer ensuite l'obligation du check dans la protection main.

## Références

- https://pnpm.io/10.x/cli/audit
- https://trivy.dev/docs/latest/coverage/language/nodejs/
- https://trivy.dev/docs/latest/guide/supply-chain/sbom/

Aucune modification de dépendance à ce stade. Pas de service payant supplémentaire. Stripe, déploiement et migration MinIO hors périmètre.
