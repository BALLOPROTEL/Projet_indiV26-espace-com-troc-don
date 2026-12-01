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

## Premier run — 1 décembre 2026

[Run SCA #1](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46599540765) : les deux jobs d'audit et le gate agrégé échouent sur des vulnérabilités réelles, pas sur une erreur de génération. CycloneDX 1.6 : 979 composants ; inventaire Trivy : 978 entrées, avec les témoins React, ts-jest et Handlebars présents. Le compteur pnpm annonce 983 dépendances ; les périmètres et méthodes de comptage diffèrent, donc aucune affirmation de couverture exhaustive. Rapports JSON réellement examinés : artifact pnpm 15462204739 et lockfile/SBOM 15463042549. Bootstrap #870, Sonar/CodeQL #29 et Gitleaks #26 SUCCESS.

| Paquet | Version | Correctif minimum | Alertes pnpm |
| --- | --- | --- | --- |
| handlebars via ts-jest | 4.7.9 | 4.7.10 | CVE-2026-106445 et CVE-2026-106446 CRITICAL |
| cross-spawn via eslint | 7.0.6 | 7.1.0 | CVE-2026-137199 CRITICAL |
| vite via vitest | 8.3.1 | 8.3.3 | CVE-2026-112942 HIGH |
| zod via eslint-config-next / eslint-plugin-react-hooks | 4.6.5 | 4.6.6 | CVE-2023-54404 HIGH |

pnpm : 3 CRITICAL, 2 HIGH, 14 MODERATE et 3 LOW. Trivy : 2 CRITICAL Handlebars, 1 HIGH Vite. Conserver les deux scanners. Les correctifs proposés sont des overrides ciblés sur les versions vulnérables, à confirmer par la résolution effective de pnpm et les tests. Le registre npm est inaccessible depuis l'environnement de travail local (DNS), donc ajout d'un job temporaire de préparation sur la seule PR SEC-04 : génère avec pnpm 10.24.0 sans scripts d'installation, vérifie le lockfile gelé, produit les deux fichiers, leur diff et empreintes SHA256, puis audite séparément le candidat. Aucun write token, aucune mutation automatique du dépôt, aucun remplacement des vrais rapports SCA par un rapport candidat. Le manifeste et le lockfile commis restent inchangés jusqu'à revue et application atomique des fichiers générés. Le job permanent d'audit vérifie aussi la cohérence du lockfile gelé. Retirer le job candidat après intégration du patch. Les tests applicatifs sont obligatoires avant fusion ; aucun seuil abaissé. SEC-03 demeure indépendant et ouvert (19 occurrences, 14 sans fix indiqué).

## Run SCA #2 — candidat partiellement validé

Run 46602992228 : le gate du commit reste rouge. Artifact 15464911335 téléchargé, SHA256 des trois fichiers vérifiés : package.json e96e46a09d8f27d4ab563c48b9d85397b81f0aa0a961ac0948a8eb2d684c180e, pnpm-lock.yaml e00c4b85915a4824d900b1708ceb5ab0a65f83e5747b46f38455a2ca5e47600b, remediation.patch 75612ade1ba2e7fe8dc10480cc15f343090ea7b3f7442b029e3113071c00bc80. Le candidat (non commis) passe de 3 CRITICAL/2 HIGH à 0 CRITICAL/1 HIGH, 13 MODERATE et 3 LOW. Handlebars, cross-spawn et zod mis à niveau ; Vite CVE-2026-112942 reste sur 8.3.1 dans apps__web>vitest>vite. Le diff montre que l'override ciblé modifie les déclarations peerDependencies de Vitest mais ne renouvelle pas la résolution effective. Le workspace web n'avait pas de dépendance directe Vite. Nouveau candidat : override exact global Vite 8.3.3 (une seule version Vite vulnérable inventoriée), ajout explicite de Vite 8.3.3 en devDependency du workspace web via pnpm, autres overrides ciblés conservés. Le candidat comporte trois fichiers source (package.json, apps/web/package.json, pnpm-lock.yaml) avec empreintes et diff ; aucun fichier de dépendance commis tant que le candidat n'est pas vérifié. Réécriture du générateur temporaire en jq avec objet littéral ; aucun remplacement des vrais rapports SCA par l'audit candidat. Le job permanent vérifie également les manifests des apps.

SonarQube #30 a échoué au Quality Gate (job 142488644558, code scanner 3), CodeQL et Gitleaks SUCCESS. Le log ne donne pas les conditions détaillées. Ajout du diagnostic déjà utilisé sur SEC-03 : conditions du gate et métadonnées des issues, sans extraits de code ni secrets. La cause exacte reste à déterminer ; pas d'affaiblissement du gate. Le job temporaire sera retiré après intégration du candidat. SEC-03 reste ouvert et inchangé.

## Run SCA #3 — intégration du candidat vérifié

Run 46604713360 : candidat artifact 15465970084, audit complet 0 CRITICAL / 0 HIGH / 9 MODERATE / 2 LOW. SHA256 des quatre fichiers vérifiés sur l'archive téléchargée : package.json 5e3f8c7653ab5f2c930220e60d428dd3c06a1789dd840178a9500453d1f7ca3f ; apps/web/package.json 285223ebc4ccd4f949a04bf0be112483e5d3e446846e1c38c68e64f65264d583 ; pnpm-lock.yaml 514a01d7e18b6a32546d92dba520524a3fa58d85fc1261d9f9604adaad5cba15 ; remediation.patch acb26071dbb4141afcbd80d016255512c83ddd5cdffcc7f657ba7613c0c3e0d6. Le diff produit par pnpm a été appliqué aux fichiers du commit f58e20e avec vérification de chaque ligne de contexte ; les trois blobs Git créés correspondent exactement aux SHA Git calculés sur l'archive (80c2831394342029c720ae25303f7953aaafecb2, 777c3214b6435e508a3426d7d5df269a42db2f77, b97a0e2c9cb2a9ddbf88509cf126776eb2809efb). Mise à jour atomique des trois fichiers, aucune empreinte inventée. Le diff inclut des réajustements des résolutions peer ESLint générés par pnpm, à valider par les tests web. Le candidat ne remplace pas le scan réel du commit.

Le job candidat échouait sur le dernier test du code de sortie de pnpm (1 malgré zéro HIGH/CRITICAL). Le gate permanent vérifie désormais un rapport JSON complet, non vide et sans objet error, avec compteurs entiers non négatifs et totalDependencies positif ; HIGH/CRITICAL restent bloquants, tout code >1 reste bloquant, code 1 accepté uniquement en présence d'advisories de criticité inférieure et aucune advisory HIGH/CRITICAL. Pas de changement du seuil ni d'ignore CVE. Les 11 alertes inférieures restent documentées, à trier séparément. Sonar #31 : new_security_rating 3 (seuil 1), githubactions:S8543 ligne 153 du workflow temporaire. Retrait du job candidat après intégration du patch ; la résolution Sonar doit être confirmée par le nouveau run. Bootstrap #872, CodeQL et Gitleaks SUCCESS. Validation réelle pnpm/Trivy/SBOM, qualité web, backends et Sonar obligatoire avant fusion. SEC-03 demeure indépendant et inchangé.
