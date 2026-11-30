# La Petite Maison de l’Épouvante — plateforme 2-en-1

Projet individuel CESI — bloc **« Superviser et assurer le développement des applications logicielles »**.

La V2 fait évoluer le POC DON/TROC initial vers une plateforme **Boutique + Communauté** en architecture microservices, avec identité Keycloak, stockage MinIO, événements RabbitMQ, commerce réel et paiement Stripe Checkout en mode test.

> **État au 30 novembre 2026 :** la V2 finale hors Stripe est intégrée à `main` (#176), avec SonarQube/CodeQL (#178) et Gitleaks (#180). Le LOT SEC-03 Trivy multi-images (#181/#182) est en validation. Les fonctionnalités métier, éditoriales et Privacy sont implémentées ; Stripe est différé (#163) et la finalisation juridique de production reste ouverte (#112). Le projet reste un laboratoire CESI, non déclaré production-ready.

## Fonctionnalités principales

### Communauté DON / TROC

- authentification Keycloak / OIDC Authorization Code + PKCE ;
- rôles `USER / MODERATOR / ADMIN` ;
- publication d’annonces DON/TROC ;
- galerie MinIO 5 à 8 images ;
- modération `PENDING / APPROVED / REJECTED` ;
- disponibilité `AVAILABLE / RESERVED / COMPLETED` ;
- propositions de don/troc ;
- acceptation / refus ;
- transactions avec double confirmation ;
- favoris persistés ;
- inbox de notifications personnelle ;
- conversations privées requester/owner avec messages persistés, lecture et anti-spam.

### Boutique / Commerce

- catalogue Produit distinct des annonces DON/TROC ;
- produits, variantes, prix, stock et images réels ;
- administration boutique ;
- panier utilisateur persistant ;
- recalcul serveur des prix depuis Catalog ;
- commandes avec snapshot prix/variante ;
- réservation atomique de stock ;
- annulation / expiration avec restitution ;
- Stripe Checkout hébergé en mode test ;
- webhook Stripe signé et idempotent ;
- statut `PAID` uniquement après confirmation serveur.

### UX / SEO

- refonte visuelle issue des 24 maquettes approuvées ;
- pages dédiées Accueil, Boutique, Échanges & dons, Fanzines et Festival ;
- Keycloak et espaces compte alignés avec le design system ;
- metadata annonce dynamique ;
- canonical / Open Graph / Twitter ;
- vraie 404 annonce ;
- sitemap incluant les annonces publiques.

## Architecture actuelle

```text
Navigateur
   │
   ▼
Next.js Web (:3001)
   │ /api
   ▼
API Gateway (:3000)
   ├────────► Catalog (:3101)
   │            ├─ annonces / favoris
   │            ├─ produits / variantes / stock
   │            └─ MinIO
   │
   ├────────► Marketplace (:3102)
   │            ├─ propositions
   │            ├─ transactions
   │            └─ conversations privées
   │                 │
   │                 └─ RabbitMQ ──► Notification (:3103)
   │
   ├────────► Commerce (:3104)
   │            ├─ panier
   │            ├─ commandes
   │            ├─ réservation stock via Catalog
   │            └─ Stripe Checkout / webhook
   │
   └────────► Legacy API (:3099), fallback Strangler résiduel

Keycloak : identité / JWT / RBAC
PostgreSQL : schémas public, catalog, marketplace, notification, commerce
Prometheus / Grafana : observabilité laboratoire
```

### Ownership métier

- **Catalog** : annonces, images, favoris, produits, variantes, stock et réservations.
- **Marketplace** : propositions, transactions, conversations privées.
- **Notification** : inbox événementielle utilisateur.
- **Commerce** : panier, commandes, cycle de paiement.
- **Keycloak** : identité, rôles, sessions et secrets d’authentification.

Aucun service métier ne doit importer le Prisma Client d’un autre domaine.

## Pages principales

| Route | État |
| --- | --- |
| `/` | réel |
| `/boutique` | catalogue réel |
| `/boutique/produit/[slug]` | produit réel |
| `/echanges` | DON/TROC réel |
| `/annonces/[id]` | annonce réelle + SEO dynamique |
| `/publier` | publication réelle |
| `/messages` | conversations privées réelles |
| `/favoris` | favoris réels |
| `/notifications` | inbox réelle |
| `/panier` | panier Commerce réel |
| `/commande` | commande réelle |
| `/commande/confirmation` | réservation / Stripe test |
| `/mes-commandes` | historique réel |
| `/parametres` | identité Keycloak réelle, préférences encore non persistées |
| `/moderation` | modération réelle |
| `/admin/boutique` | administration catalogue réelle |
| `/fanzines` / lecteur | contenu éditorial persistant et administrable |
| `/festival` | actualités persistantes et administrables |
| `/contact` | demandes persistantes |

## Démarrage GitHub Codespaces

Dans Codespaces, **ne pas utiliser `docker compose up` directement** : le Compose générique utilise des URLs localhost incompatibles avec les ports publics GitHub.

```bash
git status --short
df -h .

pnpm install
pnpm codespaces:up
pnpm codespaces:check
```

Ouvrir le port Web `3001` depuis l’onglet **PORTS**.

Keycloak utilise le port `8081` public du Codespace. Le script `codespaces:up` génère les URLs `app.github.dev` et recrée Keycloak avec le realm adapté.

Arrêt non destructif :

```bash
pnpm codespaces:down
```

## Stripe en mode test

Le Web ne contient aucune clé Stripe.

Variables serveur :

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

Ne jamais versionner ces valeurs.

Flux :

```text
DRAFT
  -> réservation Catalog
AWAITING_PAYMENT
  -> Stripe Checkout
  -> webhook signé
  -> commit de réservation
PAID
```

Le retour navigateur Stripe n’est **jamais** utilisé comme preuve de paiement ; seul le webhook signé peut passer une commande à `PAID`.

## CI / certification

Workflows principaux :

- Bootstrap CI ;
- M8 Microservices Contracts ;
- M8 Real Microservice E2E Integration ;
- M9 Web Donation Trade Quality ;
- Jury final browser recette ;
- Jury demo offline validation ;
- Jury assets acquisition ;
- DevSecOps Security (SonarQube Cloud / CodeQL) ;
- DevSecOps Secret Scanning (Gitleaks) ;
- Manual controlled release (publication explicite des versions).

Le workflow DevSecOps Container Security (Trivy sur 21 images/cibles AMD64) est proposé dans #182 et n’est pas encore validé.

Les gates couvrent notamment :

- lint / typecheck / tests unitaires ;
- Prisma migrations ;
- intégration PostgreSQL ;
- Gateway / Catalog / Marketplace / Notification / Commerce ;
- RabbitMQ ;
- Docker Compose ;
- Kubernetes kind/Minikube de laboratoire ;
- navigateur Chrome réel ;
- audit de dépendances ;
- Trivy HIGH/CRITICAL sur l’image API ;
- SonarQube Quality Gate, CodeQL et Gitleaks (fichiers versionnés et historique accessible depuis HEAD) ;
- tests DON/TROC, RBAC et conversations privées.

## État GitHub V2

La V2 consolidée (#166) puis finale hors Stripe (#176) est intégrée à `main`. Les anciennes PR d’implémentation sont historiques.

| Suivi | État au 30 novembre 2026 |
| --- | --- |
| [SEC-01 #177](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/177) / #178 | SonarQube + CodeQL intégrés et CI validée |
| [SEC-02 #179](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/179) / #180 | Gitleaks intégré et CI validée |
| [SEC-03 #181](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/181) / #182 | Trivy multi-images en validation |
| [SEC-04 #183](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/183) | SCA et SBOM — backlog |
| [SEC-05 #184](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/184) | Kubernetes et IaC — backlog |
| [SEC-06 #185](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/185) | DAST — backlog |
| [#163](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/163) | Stripe différé |
| [#112](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/112) | Finalisation juridique de production |
| [#167](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/167), [#171](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/171), [#139](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/139) | Gouvernance, protections et releases à finaliser |

Le tag historique `baseline-2026-10-19` est conservé. Les releases jury et V2 ne sont pas encore publiées ; les notes et le workflow contrôlé sont disponibles. La branche `main` est protégée ; la liste exacte des checks obligatoires reste à vérifier côté administrateur. La branche design historique contient des références uniques à conserver.

**Aucune fusion et aucun auto-merge sans accord explicite du propriétaire.**

## Limites assumées

Le projet est démontrable mais n’est pas une cible production complète.

Restent notamment :

- PostgreSQL partagé et principaux SQL insuffisamment isolés ;
- Legacy API encore présente ;
- outbox non généralisée à tous les événements ;
- absence de NetworkPolicy et mTLS ;
- rate limiting distribué incomplet ;
- HA / sauvegardes production non démontrées ;
- observabilité principalement centrée sur Gateway ;
- préférences utilisateur non persistées ;
- conformité légale / RGPD #112 à finaliser avant publication publique ;
- Stripe différé ; intégration test existante, recette réelle non validée.

## Documentation de référence

- [Architecture finale M10](docs/24-m10-architecture-finale.md)
- [Runbook et limites](docs/25-m10-operations-limits.md)
- [Codespaces](docs/18-codespaces.md)
- [Commerce panier](docs/27-l5a-commerce-cart.md)
- [Commandes](docs/28-l5b-order-drafts.md)
- [Réservation stock](docs/29-l5c1-stock-reservations.md)
- [Stripe Checkout](docs/30-l5c2-stripe-checkout.md)
- [Couverture des 24 écrans](docs/design/plateforme-2-en-1/L0-SCREEN-COVERAGE.md)
- [Dossier preuves jury](docs/33-dossier-preuves-jury-2026-11-18.md)
- [Soutenance 20 minutes](docs/34-soutenance-jury-20min.md)
- [SonarQube / CodeQL](docs/38-devsecops-sonarqube.md)
- [Notes de release V2](docs/releases/v2.0.0.md)
- [Notes de release jury](docs/releases/jury-final-2026-11-19.md)

## Règle de travail

```text
issue
  -> branche
  -> implémentation
  -> CI
  -> recette
  -> accord explicite propriétaire
  -> fusion manuelle
```

Ne jamais relancer une CI en échec sans investigation de la cause racine et ne jamais bloquer le travail indépendant en attendant une CI longue.
