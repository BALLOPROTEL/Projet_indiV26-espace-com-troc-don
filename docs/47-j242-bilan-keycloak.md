# #242-D — Bilan de qualification Keycloak

Date : 10 décembre 2026. Parent [#242](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/242), bilan J00 [#211](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/211) et [docs/46](46-j009-bilan-recette-v2.md). La décision du propriétaire du 08/12/2026 impose cette qualification après J00 et avant J01. Périmètre : stack CI jetable, Chrome réel et API réelles, comptes synthétiques. Ce bilan n'est ni une homologation production, ni une autorisation de release.

## 1. Traçabilité

| Lot | PR et head exact | Merge-test | Squash sur main |
| --- | --- | --- | --- |
| A | [#275](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/275) `7fad7845df199bfa161c2082f7dc2909f206965d` | `c70617b68c424bbf8c548a443cb021d2acfa24c5` | `c7d2671e78aa6416dd1488c9948cd8dd605acee1` |
| B | [#276](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/276) `80fe188ad27bb6f072cf86da35223344f8958b2a` | `8bf592d2ec7fc94a9301fd9f4cae553648aad6c8` | `34e4a6d6246d169db5f5b4661598ebcd6f9a8f35` |
| C | [#277](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/pull/277) `6f7c14ff247512e27b0f14519e80a450424f5d6c` | `ba28269931ce80ea20258946b14f19b8b8618309` | `8a9e75af76db06ceeedaedf7edbf548c1851c921` |

Chaque fusion a reçu un GO explicite. Pour chaque lot, l'arbre du squash est identique à l'arbre du merge-test et la branche source n'a plus été retrouvée. Arbres A `6a19a9af6fe2b5e511a0ce3e6b432261c5eefb48`, B `6dd0af7d1a3bb325848db73e1ce37d5dcbac485b`, C `66de8e13415a39beba323165e4dfab75fc80bf17`. La comparaison d'arbre ne transforme pas un run pull_request en run push ou workflow_dispatch.

## 2. Matrice fonctionnelle et défaut confirmé

| Scénario | Critères et observations | Verdict candidat final |
| --- | --- | --- |
| A — Expiration naturelle | JWT initial 60 s sur le seul client de test ; attente réelle, grant refresh_token réussi, nouveau JWT distinct, même sujet et rôle USER ; API 200 avant/après, ancien JWT expiré 401 ; interface authentifiée | PASS |
| B — Panne temporaire | Blocage du seul endpoint de renouvellement ; expiration réelle, ancien JWT 401 ; zéro GET panier pendant la panne, erreur explicite sans faux succès ; réseau rétabli, nouveau JWT, même document et même identité, panier réel 200, zéro rejet non géré | PASS |
| C — Session révoquée | Une session dédiée → zéro côté serveur ; refresh_token réellement refusé HTTP 400 invalid_grant, aucun jeton émis ; ancien JWT après expiration et API anonyme 401 ; ancienne identité masquée, gate anonyme dans le même document, zéro rejet non géré ; login interactif authorization_code, même USER, panier 200, ADMIN 403 | PASS |
| Nettoyage | Compte synthétique supprimé et attributs effectifs du client restaurés ; blocages et interception CDP retirés | PASS |

Le défaut initial de #242 était une promesse rejetée sans gestion dans onTokenExpired, observée sous panne réseau réelle : [run 48616795329](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48616795329), job 149403830383, head ac7582e748c37a557916b7e18424fe66d2373164, merge-test 5c10c4eafbd721cc5213c1b67feb8087a5c3c6b1. Compteur 1 ; autres critères B réussis. Après correction #276 : compteur 0, mêmes autres critères, verdict PASS. La correction ciblée `apps/web/lib/session-refresh.ts` est appelée par `apps/web/components/auth-provider.tsx` et synchronise l'identité réelle du SDK lors du succès ou du rejet automatique. La panne transitoire ne déclenche pas d'effacement forcé d'une session récupérable ; le refus définitif du SDK est traité par le retour à l'état anonyme constaté dans C. Aucun changement de validation JWT, RBAC, PKCE, durée de production, configuration Keycloak ou dépendance. Le rejet de getToken reste propagé aux appels protégés. Les échecs intermédiaires de restauration de fixture et de capture du corps HTTP sont des défauts de recette corrigés, pas des vulnérabilités applicatives supplémentaires démontrées.

C : les deux premières recettes n'ont pas capté le corps ; le diagnostic du deuxième run 48634912926 établissait sessions 1→0, une tentative, HTTP 400 sans erreur CORS observée, mais ne suffisait pas à prouver invalid_grant. Le candidat final utilise une interception CDP Fetch au stade de la réponse, sur le seul endpoint local, vérifie le corps réel puis reprend la réponse d'origine sans la réécrire. Aucun statut ni jeton simulé dans Chrome.

## 3. Contrôles qualité et preuves CI

| Contrôle | A #275 | B #276 | C #277 |
| --- | --- | --- | --- |
| Build, tests, runtime | 48608527670 PASS | 48621842974 PASS | 48640362387 PASS |
| SAST/Sonar/CodeQL | 48608527867 PASS | 48621843013 PASS | 48640362181 PASS |
| Secrets | 48608527655 PASS | 48621842993 PASS | 48640362481 PASS |
| IaC | 48608527900 PASS | 48621843054 PASS | 48640362190 PASS |
| SCA/SBOM | 48608527976 PASS | 48621843011 PASS | 48640362198 PASS |
| Intégration/Chrome | 48608528624 PASS | 48621843081 PASS | [48640362178](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48640362178) PASS |
| DAST | Non déclenché (tests seuls) | 48621842955 PASS, trois périmètres passifs | Non déclenché (tests seuls) |
| Codex exact | 7595156095, zéro finding | 7596998007, zéro finding | 7599525396, zéro finding restant, P2 résolu |
| Tests Node | 10/10 | 18/18 | 28/28 |
| Sonar nouveau code | 85,9 % | 88,0 % | 88,3 % |

Sur chaque candidat final : zéro nouvelle anomalie, hotspot, risque dépendance et duplication Sonar. Job C 149488007834 : module de recette 98,43 % lignes, 93,53 % branches, 93,75 % fonctions ; module applicatif session-refresh.ts 100 % lignes/branches/fonctions ; seuils non abaissés. Job intégration C 149488013522 : A/B/C PASS le 10/12/2026 à 20:45:01 UTC, J00.8-A/B PASS. Job jury 149488014374 : quatre annonces, vingt médias autorisés, DON refusé/terminé, TROC terminé et ADMIN/USER RBAC PASS. La campagne DAST B est passive et ne vaut pas audit de sécurité exhaustif.

### Certification post-fusion

| Main | Build | SAST | Secrets | IaC | SCA | État observé à la rédaction |
| --- | --- | --- | --- | --- | --- | --- |
| A c7d2671 | 48612449030 | 48612449009 | 48612449021 | 48612449251 | 48612449046 | 5/5 PASS |
| B 34e4a6d | 48628761207 | 48628760674 | 48628760818 | 48628760675 | 48628760700 | 5/5 PASS |
| C 8a9e75a | 48645285351 | 48645285428 | 48645285547 | 48645285240 | 48645285501 | 3/5 PASS, Build et SAST en cours |

Le journal #242 consignera la vérification définitive de C, puis la fusion documentaire D et son propre résultat post-fusion. Ne pas clôturer avant ces contrôles et la consignation du verdict dans #211.

## 4. Dossier de preuves

Archive privée : [preuves Keycloak](https://chatgpt.com/library/d/6b1ae9ebfae081918aebe3f7970d4c1e). Métadonnées GitHub et journaux de PR, téléchargements/archivages effectués pendant A–C. Empreintes ci-dessous telles que publiées par GitHub ; les constats de vérification binaire et lecture JSON sont consignés dans les commentaires de certification respectifs, sans nouvelle inspection individuelle des captures dans ce bilan.

| Preuve | Artifact ID | SHA-256 GitHub |
| --- | --- | --- |
| A final | 16434388858 | b3039e74b68025dbcc3b2ca571877d2b079c99c191b7db26949b19212e691ff5 |
| B avant correction | 16438009713 | dbd210ababd18c22bed645da4fac9bb8cab967027548581aa34ad3901cae4944 |
| B après correction | 16444837807 | f0b4cce50a49dbb5b5bf7367d89bd9575d093fb22c02c54382e2ae6aa9a47ff8 |
| C final | 16453889615 | 85833ffe7c4452d45ad33b8fd7968ac1ed7978a0bb68716f5c6d0186e0f8f689 |

Rapports `j242-expiry-refresh-report.json`, `j242-network-recovery-report.json`, `j242-revoked-session-report.json` du candidat C : verdict PASS dans les logs, SHA merge-test. Les captures n'ont pas été examinées individuellement pour #242 ; les archives jury sont référencées par métadonnées et les logs attestent leur verdict.

## 5. Limites et décision de passage

- Les trois scénarios sont ciblés et effectués en Chrome sur stack CI ; pas de recette manuelle spécifique de l'expiration sur Safari/iPhone, Android ou tous les navigateurs.
- Révocation serveur et refus de refresh prouvés ; aucune garantie de révocation instantanée d'un JWT autonome encore valide. Le test vérifie l'ancien JWT après expiration naturelle. Durée de 60 s réservée à la fixture.
- La récupération B est provoquée par une nouvelle navigation interne après rétablissement du réseau ; aucune affirmation de reprise proactive automatique hors de ce parcours.
- Pas de test exhaustif de toutes les courses concurrentes, tous les modes de révocation, ni de panne prolongée.
- J00 reste clos pour son périmètre accepté, sans modification de ses preuves historiques ni des déclarations manuelles M1–M4.
- #163 Stripe reste différé ; les autres risques résiduels de docs/46 ne sont ni clôturés ni acceptés implicitement.
- Pour toute release, exécuter les contrôles E2E/DAST requis sur le SHA main exact selon la politique de release. Aucun run de release ni déploiement production n'est autorisé par ce bilan.

Décision : A/B certifiés, C fonctionnel PASS et fusionné ; D documentaire candidat. Passage J01 conditionné à 5/5 post-fusion C, validation et GO de D, certification 5/5 post-fusion D, report dans #211, puis clôture #242. Ne pas ouvrir J01 sur la seule base de ce document.
