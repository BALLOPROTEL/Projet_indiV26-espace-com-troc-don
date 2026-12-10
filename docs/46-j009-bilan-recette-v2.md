# J00.9 — Bilan de recette V2 et décision de passage

Date : 10 décembre 2026. Parent [#211](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/211). Périmètre CESI : version laboratoire, parcours réellement implémentés, fixtures synthétiques. Rapport de recette ciblée : validation finale du propriétaire et certification documentaire attendues, ni homologation production, ni certification WCAG/RGPD exhaustive, ni autorisation de release.

## 1. Baseline finale et traçabilité

Main de référence `fc31d4f489b9594fbbd3629437abc4da676836c2` (squash #273). Candidat `f449c1e3b71cedbd1f181d4d9b9883ad0e48319d`, merge-test exécuté `e6cbc07cf05704d510fd1c357bb9ada7aa1dfe19`. Arbre Git identique `822e904204a3f8dd8c9c64c98def73582cd641fb` vérifié via Git commit API. Distinguer identité de contenu, SHA de run et preuve de livraison main.

| Contrôle | SHA de preuve | Run | Verdict |
| --- | --- | --- | --- |
| Build, tests, runtime, Kind et livraison GHCR | main fc31d4f | [48565258154](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48565258154) | PASS |
| SAST/Sonar/CodeQL | main fc31d4f | 48565258297 | PASS |
| Secrets | main fc31d4f | 48565258444 | PASS |
| IaC | main fc31d4f | 48565258341 | PASS |
| SCA/SBOM | main fc31d4f | 48565257999 | PASS |
| Intégration et Chrome | merge-test e6cbc07 | [48560423753](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48560423753) | PASS, deux jobs |
| DAST | merge-test e6cbc07 | [48560423774](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48560423774) | PASS, trois scopes |
| Codex | head f449c1e | #273, revue exacte terminée | PASS, zéro finding |
| Sonar candidat | merge-test e6cbc07 | 48560423918 | PASS, couverture nouveau code 80 %, duplication 2,5 %, 0 nouvelle anomalie/hotspot/risque dépendance |

5/5 push sur main et 7/7 PR sur le dernier candidat. Build job 149218162240 : 65 étapes ; TSV des scans réels : 10 images Kind + 10 variantes Compose, 20/20 PASS, révision exacte main ; journal et published.tsv : 10 manifestes GHCR vérifiés au SHA exact, distincts des tests unitaires avec références fictives. Les deux workflows E2E/DAST ne sont pas attestés sur le SHA main en workflow_dispatch ; l'identité de l'arbre justifie la non-régression de contenu mais ne remplace pas le gate de release exigeant des runs exacts. Aucun déclenchement de release.

## 2. Matrice de recette

Sauf indication, preuves observées dans le job intégration 149200959183 du run 48560423753 sur merge-test e6cbc07, stack Compose isolée avec comptes synthétiques et API réelles. UI = action réellement effectuée en Chrome ; API = requête/contrôle de persistance ; MIXTE = UI et API distinctes. Les résultats attendus correspondent aux critères ciblés de #211, non à tous les entrelacements possibles. Les références de lots et leurs SHA historiques sont dans le journal #211. Pour une nouvelle exécution, garder les fixtures dédiées, ne supprimer aucun volume utilisateur.

| ID / lot | Acteur et précondition | Action / attendu | Observé et preuve (marqueur) | Verdict |
| --- | --- | --- | --- | --- |
| J00.0 | CI, stack prête | Exécuter build, E2E, DAST | 5 push et 7 PR PASS ; arbre identique | PASS ciblé |
| J01-1 / J00.1 | Visiteur | Footer, six routes et pages légales | J00.1 Chrome six navigations PASS | PASS UI |
| J01-2 | Visiteur | Contact valide, référence persistée, demande RGPD anonyme protégée | J00.1 receipt matches persisted ADMIN API, anonymous gate PASS | PASS MIXTE |
| J01-3 | Visiteur | 404 réelle, retour accueil | Deux HTTP 404 et UI custom PASS | PASS MIXTE |
| J01-4 | Visiteur | Catalogue boutique, recherche, catégorie, variantes, image, garde achat | J00.1 Chrome real catalogue PASS | PASS UI |
| J01-5 | Visiteur | Annonces TROC, recherche, catégorie/ville/état, combinaison/reset | J00.1 Chrome filter et combined filters PASS | PASS UI |
| J02-1 / J00.2 | Anonyme, USER | Paramètres protégés, profil, reload, refus ADMIN | J00.2 anonymous gate/profile/direct ADMIN denied PASS | PASS UI |
| J02-2 | USER démo | Éditer profil Keycloak, vérifier et restaurer | J00.2 profile edited persisted restored PASS | PASS MIXTE |
| J02-3 | USER démo | Changer mot de passe, ancien refusé, restaurer, reconnecter | J00.2 password changed/obsolete refused/re-login PASS | PASS MIXTE |
| J02-4 | Session expirée / refus refresh | Expirer réellement et observer le navigateur | Non exécuté, #242 ; restart Keycloak M8-C ne prouve pas ce cas | BLOCKED, report explicite |
| J03-1 / J00.3 | USER/MODERATOR, annonce synthétique | Publication, 5 photos, rejet motif vide/valide, correction, privée jusqu'à approbation | J00.3 empty reason/refused/corrected/same images PASS ; jury 4 annonces/20 médias | PASS MIXTE |
| J03-2 | Propriétaire/tiers | Auto-signalement interdit, doublon 409 | J00.3 owner control absent, HTTP 403, no OPEN, duplicate rejected | PASS MIXTE |
| J03-3 | ADMIN | REVIEWED/DISMISSED/ACTIONED persistés, retrait public | Trois marqueurs J00.3 Chrome PASS | PASS MIXTE |
| J03-4 | ADMIN, annonce RESERVED/COMPLETED | Retrait interdit sans mutation | J00.3 API/Chrome deux états HTTP 409, données inchangées | PASS MIXTE |
| J04-1 / J00.4 | Deux USER, annonces approuvées | DON accepté/refusé, TROC, deux confirmations, COMPLETED | M9 Journey Real Chrome DON/TROC PASS | PASS MIXTE |
| J04-2 | Acteurs concurrents | Même proposition, dons distincts, confirmations simultanées, rejeu | M8-C 201/409, une transaction, deux 201, rejeu 409 | PASS API |
| J04-3 | Deux participants | Reload sans cache, cartes exactes, pas de boutons, états persistés | J00.4 Chrome Reloaded DON/TROC PASS | PASS MIXTE |
| J04-4 | Stack isolée | RabbitMQ doublon, restart Notification, deux replicas, panne Catalog/outbox | M8-C et M9 résilience PASS | PASS API/intégration |
| J05-1 / J00.5 | Deux USER | Favori ajout/liste/reload/retrait, isolation | J00.5 Favorite PASS | PASS MIXTE |
| J05-2 | Deux participants DON + tiers | Deux messages, accusés, reload, tiers isolé | J00.5 Private DON conversation PASS ; M8-C tiers 404 | PASS MIXTE |
| J05-3 | Trois USER | Notifications created/accepted/rejected/completed, destinataires et reload | J00.5 DON/TROC notifications PASS | PASS MIXTE |
| J06-1 / J00.6 | ADMIN/USER/MODERATOR | Brouillon produit, RBAC, formulaire invalide, variante et visibilité | J00.6 draft 201/private persistence PASS | PASS MIXTE |
| J06-2 | ADMIN | Métadonnées, image réelle, publication, stock 0, archivage et 404 | J00.6 Product metadata/variant edits PASS | PASS MIXTE |
| J06-3 | Deux USER | Panier, quantités, suppression/clear, isolation, stock inchangé | J00.6 Cart add/update/reload PASS | PASS MIXTE |
| J06-4 | USER/tiers | Commande DRAFT, snapshot figé, historique, tiers 404 | J00.6 Draft order form/201 PASS | PASS MIXTE |
| J06-5 | USER | Réserver, annuler, expirer à 60s en CI, restitution/rejeu | J00.6 Real reservation, natural expiry PASS | PASS MIXTE |
| J06-6 | Service interne | Token interne, deux réservations concurrentes, annulation et restitution exacte | J00.6-F 201/409, une ACTIVE puis RELEASED PASS | PASS API |
| J06-7 | Stripe test | Checkout/webhook signé et PAID | #163 volontairement différé, hors périmètre J00 | N/A pour J00 ; NON VALIDÉ |
| J07-1 / J00.7 | ADMIN et non-ADMIN | Listes éditoriales et RBAC, reload | J00.7 Editorial ADMIN lists PASS | PASS MIXTE |
| J07-2 | ADMIN/visiteur | Fanzine draft, modification API, doublon, publier/lire/archiver/404 | J00.7 Fanzine draft/201 PASS | PASS MIXTE (édition API) |
| J07-3 | ADMIN/visiteur | Festival dates invalides, édition API, publication/archivage | J00.7 Festival reversed dates 400 PASS | PASS MIXTE (édition API) |
| J07-4 | USER/ADMIN | Contact reçu, changement statut, réouverture, filtre, négatifs | J00.7 Contact receipt fixture PASS | PASS MIXTE |
| J07-5 | Deux USER | Export JSON réel, identité, données comparées, isolation, lecture seule | J00.7 Two real account JSON downloads PASS | PASS MIXTE |
| J07-6 | USER jetable/ADMIN | Trois refus préalables, anonymisation 4 domaines/MinIO, témoins, rejeu | J00.7 Dedicated privacy USER PASS | PASS MIXTE (états préalables synthétiques) |
| J08-1 / J00.8 | Chrome, six écrans | 320/390/640 CSS, contraste et focus ciblés, Tab/Shift+Tab | 18/18 J00.8-A, rapport JSON | PASS UI |
| J08-2 | Chrome, réseau ralenti | Slow 3G, galerie, reduced-motion, proxy zoom, récupération Catalog | F7 PASS | PASS UI, proxy uniquement |
| J08-3 | Visiteur/USER, pannes CDP | Fanzines/Festival, Contact brouillon et une demande, export zéro fichier partiel, retry | J00.8-B 4/4 PASS, JSON et captures | PASS MIXTE |
| J08-4 | Même stack | Messages FR exacts, palette rouge et alert | #273 Chrome + 4 crops, #271 CLOSED | PASS UI |
| M1 | iPhone Safari physique, propriétaire | Nouveaux écrans et lecteur, clavier virtuel, menu | Dernier résultat explicite du 10/12 : PASS | PASS déclaré |
| M2 | Android Chrome physique, propriétaire | Menu, formulaire, clavier virtuel | Résultat explicite du 10/12 : PASS | PASS déclaré |
| M3 | Desktop, propriétaire | Zoom réel 200 % nouveaux écrans | Résultat explicite du 10/12 : PASS | PASS déclaré |
| M4 | Desktop, propriétaire | Clavier seul et contrastes | Résultat explicite du 10/12 : PASS | PASS déclaré |

Les résultats détaillés du propriétaire du 10/12 sont M1–M4 PASS. Le dernier retour « M1 — iPhone / Safari : PASS » remplace le BLOCKED initial et la demande de report intermédiaire ; aucun report M1 maintenu. Aucun modèle d'appareil, version OS/navigateur, SHA manuel ni capture n'a été fourni. Les quatre PASS manuels sont déclaratifs, non indépendamment mesurés. La recette iPhone historique #71 du 18/11 reste une preuve distincte pour son périmètre. Le protocole est dans [docs/45](45-j008-accessibilite-robustesse-preuves.md).

## 3. Preuves pérennes

Dossiers privés [J00.8](https://chatgpt.com/library/d/6b1aa40121c08191b433bf8f8843d942) et [J00.9](https://chatgpt.com/library/d/6b1ab87ef338819199b8035d797bbeaa). Originaux ZIP téléchargés, SHA-256 recalculés identiques aux digests GitHub et CRC intégral OK pour les trois archives supplémentaires J00.9.

| Archive | Artifact ID | SHA-256 | Entrées / examen |
| --- | --- | --- | --- |
| j008-ux-correction-pr273.zip | 16411714364 | ba13a4fe1d308687bd5d3340b2ad6b9e8caed9b560f0bf3cceb11bc289e97c43 | 173, rapports et quatre crops contrôlés précédemment |
| j009-jury-e6cbc07.zip | 16411673328 | 106ba8c0b9b6051994d835540b65214c80a1791ead6f406ea266cacca33f77c5 | 30, jury-final-report.json lu : 4 annonces, 20/20 médias byte-identical, DON REJECTED/COMPLETED, TROC COMPLETED, RBAC et notification unique PASS ; captures non inspectées individuellement |
| j009-dast-e6cbc07.zip | 16411214313 | 528c78d9b887300915cc572f2b49ee9b32f2c2547784651553a4f5db9fd22bcb | 5, trois JSON lus : passed=true, alertes CSP moyennes 10055-5/6 anonymes connues ; USER 0 alerte |
| j009-security-main-fc31d4f.zip | 16415203423 | 3aaa7dfe5c142a25c67362ec1ce006afd278bccf2d279f92ab8225670f5f3e6c | 89, résultats TSV des 20 scans et published.tsv lus ; logs main 10 manifestes vérifiés |

Conserver les archives privées, sans copier leurs captures ou rapports bruts dans le repo. Les preuves historiques #270 et les 26 captures ciblées sont dans docs/45 et J00.8. Les références de logs historiques restent utiles mais expirables ; les ZIP conservés ne représentent pas toutes les exécutions historiques.

## 4. Anomalies, limites et décisions

| Référence | État au 10/12 | Disposition |
| --- | --- | --- |
| #271 | CLOSED, correction #273 certifiée | Erreurs FR et palette vérifiées, reprise intacte |
| M1 iPhone | PASS déclaré | Dernière confirmation propriétaire du 10/12 ; report levé, détails techniques non fournis |
| #242 | OPEN | Reproduire expiration et refus refresh après J00, avant J01 ; aucun risque accepté |
| #163 | OPEN | Stripe test différé par propriétaire ; aucune preuve PAID réelle |
| #252 | PR draft OPEN | UI Keycloak petite hauteur, différée ; ne pas assimiler recette M3 à validation de ce correctif |
| #181 / #182 | OPEN | Risques résiduels images tierces/infrastructure, hors affirmation 20 scans actifs ; suivi maintenu |
| #196 | OPEN | Couverture globale Web/Gateway/Commerce non exhaustive ; 80 % du nouveau code #273 ne représente pas couverture globale |
| #197 / #198 | OPEN | Dette outbox et alertes outils jury à suivre, ne pas déduire leur clôture des tests ciblés |
| #199 / #216 | OPEN | Optimisation CI et audit ancienne copie utilisateur incomplets administrativement/techniquement ; pas de décision implicite |
| #112 | OPEN | Technique RGPD exercée, obligations légales et politique de conservation non homologuées |

Limites métier : concurrence non exhaustive, notifications/exports limités aux fenêtres implémentées (50 récents / 50 messages par conversation), pas de preuve de suppression d'identité Keycloak lors de l'anonymisation, pas de preuve de réponse perdue après commit Contact, ni d'attestation de reprise distribuée de toutes les opérations. DAST passif avec alertes connues, pas de pentest exhaustif. Tests synthétiques uniquement, pas de copie des données réelles ni paiement réel.

## 5. Verdict et passage

J00.0–J00.8 : PASS ciblé selon #211, dont J00.8 technique PASS et M1–M4 PASS déclarés par le propriétaire ; 9/10 lots cochés. J00.9 : dossier de preuves préparé, validation documentaire (CI/Codex sur SHA exact), fusion explicite et approbation finale du propriétaire du bilan attendues. Le connecteur ne permet pas de lancer workflow_dispatch ; si une release est demandée ultérieurement, exécuter E2E/DAST sur le SHA main effectivement livré selon le gate existant, sans réutiliser artificiellement le SHA candidat. #242 doit ensuite être traité avant J01 conformément à la décision antérieure. Aucun passage J01, aucune release et aucune clôture du parent #211 sur ce seul rapport.
