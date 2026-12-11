# J01.4 — Audit des exigences fonctionnelles, du backlog et de l'architecture

Parent [#279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279). Date : 11 décembre 2026. Baseline main certifiée #283 : `0ac681f4bb9ba09cae4ba6cac75dac809b9a4c1c` (5/5 push PASS, SAST tentative 2 après HTTP 503). Référentiel [J01.0](48-j010-referentiel-cesi.md), R07/R09/R10, C09. Source primaire : « Consignes eval bloc Superviser et Assurer Développment.pdf », p. 3 §1, p. 4 §1.2.1, p. 5 §1.2.3 ; contexte « contexte_PetiteMaisonEpouvante.pdf », V1 06/03/2025, p. 2–3. La consigne individuelle impose une verticale métier au minimum, un backlog avec critères d'acceptation et un schéma technique intégrant la sécurité. Elle n'impose pas de réaliser toutes les fonctions du cas entreprise. L'annexe de critères demeure manquante.

## 1. Exigences reformulées et périmètre

La Petite Maison de l'Épouvante souhaite enrichir son site par une plateforme marchande et communautaire destinée aux passionnés. La verticale de démonstration choisie dans [docs/00](00-cadrage-technique.md) est la publication d'objets à donner/échanger, l'approbation par modération et la consultation publique. La V2 du dépôt enrichit cette verticale par les propositions, les transactions, le panier et d'autres domaines. La numérotation des versions du cas d'entreprise ne correspond pas à celle du dépôt.

| Besoin local (source contexte) | Reformulation | État du périmètre et action |
| --- | --- | --- |
| B01 — p.2, espace communautaire | Un membre publie un objet à donner ou troquer ; les visiteurs consultent les annonces autorisées | Verticale retenue, preuves US02–04 |
| B02 — p.2, échanges et modération | Les membres échangent des propositions et réalisent une remise ; les modérateurs traitent les contenus et signalements | US03/05 prouvées sur scénarios ciblés |
| B03 — p.2, espace membre | Compte, souhaits, favoris et communication entre participants | US01/02/06 ciblées ; souhaits liés à une annonce, pas une liste globale indépendante attestée ; pas de chat libre temps réel |
| B04 — p.2, notifications et recommandations | Notifications d'intérêt liées aux souhaits, paramètres et recommandations selon recherches/achats | US07 notifications transactionnelles prouvées ; besoin personnalisé à qualifier, non équivalent |
| B05 — p.2, vente en ligne | Catalogue, disponibilité, panier, commande, achat, suivi et historique | US08/09 ciblées ; paiement test #163 différé, pas de vente réelle ni suivi transporteur certifié |
| B06 — p.2, fanzines | Achat de numéros, abonnement/renouvellement papier et numérique, lecteur authentifié | US10 publication/lecteur publics prouvés ; achat, droits lecteur et abonnement non démontrés |
| B07 — p.3, actualités et articles | Informer les internautes, publier des contenus et événements | US10 festival/fanzines ciblés, US11 contact ; fil news/articles autonome à qualifier |
| B08 — p.3, contraintes | Interface ergonomique et RGAA, sécurité commerciale, préférence d'hébergement en Europe | US12 ciblée ; R09/R11 et #112 à consolider ; ni RGAA exhaustive ni localisation de production prouvée |
| B09 — p.3, perspectives | Enchères, diffusion Evil Ed puis streaming festival à capacité/horaire limités | Hors périmètre du prototype justifié ; ne pas assimiler à des fonctionnalités livrées |

La synchronisation du stock des magasins et leur logistique décrites p.1 sont des besoins d'intégration futurs à qualifier, pas des preuves du stock applicatif. Les fonctions Contact, RGPD, signalements, règles de 5–8 images et 5–10 souhaits distincts sont des enrichissements cohérents du projet ; ces nombres ne sont pas des prescriptions CESI. Aucune nouvelle fonction ni extension de périmètre n'est décidée par cet audit.

## 2. Backlog de traçabilité proposé

US01–04 reprennent les quatre US historiques de docs/00 (orthographe des IDs harmonisée sans renommer les tickets). US05–12 sont des identifiants locaux d'audit, non des numéros d'issues. P0 = verticale CESI et prérequis, P1 = extension V2 exercée, P2 = besoin ultérieur à arbitrer. Les critères sont des conditions observables ; le verdict s'applique aux cas effectivement exercés, pas à l'ensemble des interleavings. La consolidation des tickets/critères et des priorités est du ressort J02. Aucun Kanban n'est modifié.

Sources de recette : [docs/46](46-j009-bilan-recette-v2.md) et [#211](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/211) clos ; run [48560423753](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48560423753), merge-test `e6cbc07cf05704d510fd1c357bb9ada7aa1dfe19`, jobs 149200958513 (Browser Acceptance Tests) et 149200959183 (Microservice Integration & Resilience), SUCCESS. Les marqueurs J00.3–7 ont été relus dans les logs du deuxième job, et le bilan jury documente 4 annonces/20 médias byte-identical. [docs/47](47-j242-bilan-keycloak.md) et [#242](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/242) clos actualisent l'ancien BLOCKED session de docs/46 ; run [48640362178](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48640362178) sur merge-test `ba28269931ce80ea20258946b14f19b8b8618309`, deux jobs SUCCESS. Ces preuves sont historiques, non des E2E rejoués sur la baseline documentaire.

| ID / priorité | User Story (acteur, objectif, bénéfice) | Critères d'acceptation vérifiables | Preuve / état |
| --- | --- | --- | --- |
| US01 / P0 / B03 | En tant que membre, je veux me connecter et conserver une session valide pour accéder à mon espace | Anonyme sur route protégée 401 ; USER autorisé 200 ; USER sur route ADMIN 403 ; expiration et refresh nominal ; panne temporaire récupérée ; refus définitif entraîne retour anonyme et reconnexion | J00.2, #242 A/B/C, docs/47. PROUVÉ ciblé ; pas révocation immédiate de tout JWT |
| US02 / P0 / B01 | En tant que membre, je veux publier une annonce DON/TROC et ses médias pour proposer un objet | Champs requis ; propriétaire associé ; PENDING ; lot de 5–8 images ; TROC 5–10 souhaits distincts ; après refus correction et retour PENDING ; tiers ne modifie pas ; annonce approuvée non éditable | Catalog code + J00.3 Chrome/API, 5 images et correction ; bornes et variantes exhaustives à tracer J02. PROUVÉ verticale, détail limites PARTIEL |
| US03 / P0 / B02 | En tant que MODERATOR/ADMIN, je veux approuver/refuser et traiter les signalements pour protéger la communauté | Rôle autorisé ; USER non autorisé 403 ; approbation APPROVED ou refus motivé REJECTED ; auto-signalement 403, doublon 409 ; décision persistée ; retrait RESERVED/COMPLETED interdit | J00.3 logs 403/409, REVIEWED/DISMISSED/ACTIONED ; vérification d'une piste d'audit exhaustive distincte. PROUVÉ ciblé |
| US04 / P0 / B01 | En tant que visiteur, je veux consulter et filtrer les annonces autorisées pour trouver un objet | Liste/détail/médias uniquement APPROVED ; annonce refusée ou en attente non publique ; filtres et reset ; réponse bornée/paginée à tracer contre US-04 historique | Code Catalog filtre APPROVED ; J00.1/J00.3 PASS. PROUVÉ visibilité/filtres ; bornes/pagination à préciser J02 |
| US05 / P0 / B02 | En tant que participant, je veux demander ou proposer un échange et confirmer la remise pour clôturer une transaction | Proposition créée puis acceptée/refusée par propriétaire ; une acceptation concurrente au plus ; annonce(s) réservée(s) ; deux confirmations avant COMPLETED ; tiers isolé ; rejeu rejeté ; rechargement persistant | J00.4/M8-C 201/409, deux confirmations, rejeu 409, Chrome DON/TROC ; PROUVÉ ciblé, pas toutes pannes/concurrences |
| US06 / P1 / B03 | En tant que membre, je veux retrouver mes favoris et échanger avec le participant autorisé | Ajouter/retirer et retrouver après reload ; messages et lecture persistés ; compte tiers isolé, tiers conversation 404 | J00.5 Chrome/API PASS ; PROUVÉ ciblé, pas chat communautaire libre |
| US07 / P1 / B04 | En tant que participant, je veux être notifié des transitions de mes échanges pour suivre leur évolution | Created/accepted/rejected/completed, destinataire exact, relecture persistée, absence de fuite vers un tiers ; fiabilité après panne à qualifier par type d'événement | J00.5 PASS ciblé ; #197 outbox partielle, PARTIEL pour livraison durable ; alertes d'intérêt hors preuve |
| US08 / P1 / B05 | En tant qu'ADMIN et client, je veux gérer et consulter des produits/variantes pour constituer un panier | Non-ADMIN refusé ; brouillon privé, publication avec image, stock affiché, archive 404 ; panier isolé, quantité/modification/suppression, stock inchangé avant réservation | J00.6 Chrome/API PASS ; PROUVÉ ciblé, pas stock magasins |
| US09 / P1 / B05 | En tant que client, je veux conserver une commande et réserver le stock pour préparer mon achat | DRAFT et snapshot figé, historique, tiers 404 ; réservation atomique, concurrence 201/409 ; annulation/expiration restitue exactement le stock, rejeu idempotent | J00.6 Chrome/API PASS ; PROUVÉ brouillon/réservation ; #163 paiement et suivi logistique NON VALIDÉS |
| US10 / P1 / B06–07 | En tant qu'ADMIN/visiteur, je veux publier puis lire les fanzines et événements accessibles | ADMIN seul ; brouillon, édition, publication, lecture et archive 404 ; doublon 409 et dates inversées 400 | J00.7 MIXTE (édition API), PASS ; PARTIEL besoin éditorial commercial, aucune preuve d'abonnement ou droits acheteur |
| US11 / P1 / B07–08 | En tant que visiteur/membre/ADMIN, je veux transmettre une demande et exercer les droits de données disponibles | Référence contact persistée, statut ADMIN ; export JSON isolé ; refus préalables sans mutation, anonymisation 4 domaines/MinIO et rejeu stable | J00.7 PASS ciblé ; #112 ouvert, suppression identité Keycloak non attestée ; PARTIEL conformité juridique |
| US12 / P1 / B08 | En tant qu'utilisateur, je veux utiliser le site sur plusieurs écrans et modes de navigation | 320/390/640 CSS, clavier/focus, contrastes ciblés, zoom 200 %, mobile, erreurs FR et reprise réseau | J00.8/45–46, Chrome 18/18 ciblés et 4 PASS manuels déclarés ; PARTIEL RGAA exhaustive |

### Backlog des écarts proposé (P2)

| ID local | Critère avant déclaration de réalisation | Traitement |
| --- | --- | --- |
| FUT01 | Checkout test réel et webhook signé, PAID serveur, replay idempotent, stock cohérent | #163 reste différé selon décision propriétaire ; paiement live hors prototype |
| FUT02 | Abonnement papier/numérique, renouvellement, achat de numéro et autorisation lecteur par droit acquis | J02 arbitrage, non démontré |
| FUT03 | Recommandation par recherches/achats, préférences et désactivation, règles de données | J02 arbitrage, non démontré |
| FUT04 | Liste globale de souhaits et notification d'intérêt, préférences, contrôle destinataire | J02 arbitrage, ne pas confondre avec ListingTradeWish et événements de transaction |
| FUT05 | Conversation communautaire libre, historique et modération adaptés | J02 arbitrage, chat privé de transaction déjà exercé |
| FUT06 | Suivi d'achat/logistique, stock multi-magasin et intégration SI, news/articles autonomes | J02 arbitrage, preuve dédiée avant déclaration |
| FUT07 | Enchères et diffusion de productions/festival restreint | Hors périmètre prototype ; cas entreprise V2/V3, aucune implémentation obligatoire |

Ces IDs ne créent pas de nouvelles issues ni d'engagements de développement. Les écarts #197, #112, #196, #199, #181/#182 demeurent ouverts ; l'existence de code ou d'une route ne suffit pas à valider un scénario. #252 et les autres limites de docs/46 ne sont pas déclarées corrigées.

## 3. Architecture technique réellement constatée

Source versionnée : [arbre du SHA](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/tree/0ac681f4bb9ba09cae4ba6cac75dac809b9a4c1c), [architecture actuelle](01-architecture.md), compose.yaml, infra/k8s/minikube, six répertoires apps. Arbre récursif non tronqué ; aucun apps/api actif. #238 a retiré le monolithe, migrations historiques archivées, pas suppression de données. Le diagramme ci-dessous est une vue logique de laboratoire, avec chemins d'accès et relations principales, non un plan réseau de production.

```mermaid
flowchart TD
  U["Navigateur : VISITOR / USER / MODERATOR / ADMIN"]
  subgraph LAB["Laboratoire Kubernetes / Minikube : configuration"]
    I["Ingress NGINX : TLS .test / platform-tls"]
    W["Web Next.js / 3001"]
    K["Keycloak / OIDC"]
    G["Gateway NestJS / 3000"]
    C["Catalog / 3101"]
    M["Marketplace / 3102"]
    E["Commerce / 3104"]
    N["Notification / 3103"]
    P[("PostgreSQL partagé : 4 schémas métier")]
    S[("MinIO : objets privés")]
    R["RabbitMQ"]
    PR["Prometheus"]
    GF["Grafana"]
    I -->|"/"| W
    I -->|"/api et hôte API"| G
    I -->|"hôte auth"| K
    G -->|"HTTP / listings, products, editorial, contact"| C
    G -->|"HTTP / proposals, transactions, conversations"| M
    G -->|"HTTP / cart, orders, webhook"| E
    G -->|"HTTP / notifications/me"| N
    M -->|"HTTP interne authentifié"| C
    E -->|"HTTP interne stock/prix"| C
    M -->|"événements AMQP"| R
    R -->|"consommation"| N
    C -->|"S3"| S
    C -->|"Prisma catalog"| P
    M -->|"Prisma marketplace"| P
    E -->|"Prisma commerce"| P
    N -->|"Prisma notification"| P
    PR -->|"HTTP /api/metrics + bearer"| G
    GF --> PR
  end
  U -->|"HTTPS configuré en labo"| I
  U <-->|"OIDC Authorization Code / PKCE S256 via hôte auth"| K
  E -.->|"Checkout test / API : recette #163 différée"| ST["Stripe test"]
  ST -.->|"webhook signé via Gateway (code)"| I
```

Compose local utilise les ports et chemins de [docs/04](04-local-environment.md), sans prétendre au TLS public de production. L'Ingress est une configuration Minikube ; le smoke Kind ne certifie pas à lui seul un certificat public ni chaque parcours TLS. Les hôtes .test ne sont pas des noms publics. Lien navigateur/Keycloak représente le flux logique via Ingress, pas une exposition réseau supplémentaire. Les routes internes ne sont pas une garantie de cloisonnement réseau. Le webhook Stripe est implémenté mais non qualifié de bout en bout.

| Composant / source active | Responsabilité | Justification et limite |
| --- | --- | --- |
| apps/web | Next.js/TS, interface publique et membre/admin, appels API, client Keycloak | Séparer présentation et métier, réutiliser types/composants ; sécurité backend obligatoire |
| apps/gateway/src/routes.ts | Routage explicite Catalog/Marketplace/Commerce/Notification ; health et métriques | Point d'entrée stable, pas de fallback Legacy ni /api/admin/* générique ; pas unique contrôle RBAC |
| apps/catalog-service | Annonces, médias, favoris, signalements, produits/variantes/stock, éditorial, contact/privacy | Domaine catalogue et contenu ; plusieurs sous-domaines regroupés pragmatiquement ; MinIO privé |
| apps/marketplace-service | Propositions, transactions, conversations et MarketplaceOutboxEvent | Frontière transactionnelle et événements ; outbox partielle #197, compensation distribuée non exhaustive |
| apps/commerce-service | Panier, Order/OrderItem, PaymentWebhookEvent, Stripe test | Snapshot et cycle commande distincts du stock ; appel HTTP interne à Catalog ; paiement non certifié #163 |
| apps/notification-service | NotificationEvent, consommation RabbitMQ et inbox | Découplage asynchrone, déduplication ciblée ; seul /api/notifications/me exposé via Gateway, /recent non routé |
| PostgreSQL / Prisma | 4 schémas métier, 4 fichiers schema.prisma, URLs distinctes | Intégrité relationnelle et migrations versionnées ; séparation logique, pas preuve de rôles SQL physiques distincts |
| MinIO / RabbitMQ | Objets binaires privés / messages asynchrones | Évite stockage des images dans les tables, découple notification ; disponibilité et reprise à qualifier J08 |
| Keycloak / jose | OIDC, JWT RS256, vérification issuer/audience/JWKS/sub dans Catalog | Délégation identité, RBAC et ownership côté services ; #242 qualifie les cas de renouvellement |
| Docker / Kubernetes / GHCR | Images, 4 migrations métier, six applications, probes, Ingress, HPA Gateway | Reproductibilité et orchestration ; CI Compose/Kind, publication laboratoire ; pas HA ni hébergement Europe certifiés |
| Prometheus / Grafana | Métriques Gateway et tableaux de bord en laboratoire | Configuration scrape gateway-pods HTTP avec bearer, pas collecte de tous les services ; J08 nouvelle campagne |

Les choix sont justifiés pour le prototype et ses contraintes ; ils ne constituent pas une comparaison quantitative nouvelle. Les anciennes archives M10 docs/24–25 et le storyboard docs/34 contiennent des vues Legacy : ne pas les présenter comme actuelles. J04 actualisera les diagrammes/ADR de référence et J10 le support oral. Aucun fichier historique n'est réécrit ici.

## 4. Sécurité intégrée et contrôles vérifiés

| Frontière / contrôle | Source constatée au SHA | Qualification |
| --- | --- | --- |
| Navigation/identité | apps/web/lib/keycloak.ts, PKCE S256, check-sso ; #242 | Configuration et recette ciblée ; aucun JWT ou secret réel dans le document |
| Entrée HTTPS | infra/k8s/minikube/platform-ingress.yaml, nginx ssl-redirect, secret platform-tls, 3 hôtes app/api/auth | TLS configuré en laboratoire ; preuve runtime actuelle, chaîne certificat, HTTPS public et exposition à qualifier J07 |
| API publique/protégée | apps/gateway/src/routes.ts, allowlist ; Catalog jwt-auth.guard.ts et token-verifier.service.ts | JWT issuer/audience/RS256/sub ; routes explicites ; ne pas déduire une revue exhaustive de tous les services |
| Autorisation et données | RolesGuard sur moderation/admin, services ownership, conversations requireParticipant, orders requireOwned, listing images private | Tests 401/403/404/409 ciblés ; vérification exhaustive IDOR et modèle menace J07 |
| Interservices | Catalog internal-listings/internal-products/product-stock-reservations : InternalServiceGuard ; Gateway ne route pas ces endpoints | J00.6-F token interne et isolation Gateway PASS ; pas preuve mTLS ni NetworkPolicy |
| Événements et persistance | Marketplace proposals.service.ts / transactions.service.ts, outbox sur refus et publication directe sur autres transitions ; quatre schemas Prisma | #197 ouvert ; droits SQL minimaux, reprise et sauvegarde à qualifier |
| Supply chain | docs/49–50, 5/5 push #283, Trivy strict sur images actives | Périmètre borné ; #181/#182 images tierces, SCA/SAST/DAST ne prouvent pas absence globale de vulnérabilité |
| Exploitation et juridique | HPA, metrics, probes, #112 | Disponibilité, charge et conformité production non prouvées ; J07/J08/J10 |

## 5. Verdict et actions propriétaires

| Exigence | Verdict d'audit | Reste à traiter |
| --- | --- | --- |
| R07 — exigences/backlog | PROUVÉ pour la verticale minimale et la proposition de traçabilité ci-dessus ; PARTIEL pour l'ensemble du backlog V2 et la réconciliation des critères détaillés | J02 : rapprocher US/critères/issues/recettes, arbitrer besoins futurs, synchronisation Kanban séparée |
| R09 — architecture sécurisée | PARTIEL : schéma et composants actifs vérifiés, contrôles ciblés prouvés ; qualification de sécurité et d'exploitation incomplète | J04 : ADR/diagrammes ; J07 : HTTPS, isolation, menace ; J08 : disponibilité, charge, reprise |
| R10 — au moins une fonctionnalité métier réalisée | PROUVÉ : verticale DON/TROC publication/modération/consultation et échange, preuves réelles ciblées historiques | J02/J10 : matrice et démo ; J01.5 : protocoles POC ; ne pas présenter toutes les fonctions du cas comme livrées |

Le document répond au travail d'audit, sans attester une note CESI ou une homologation production. Les références de source et les preuves historiques sont conservées ; aucune nouvelle campagne runtime n'est exécutée, aucune configuration ni issue métier changée. Grille annexe toujours manquante. Clôture de J01.4 après CI, Codex, GO explicite et 5/5 push ; puis J01.5.
