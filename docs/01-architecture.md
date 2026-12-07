# Architecture — V2 actuelle et historique des décisions

## Architecture actuelle — 7 décembre 2026

Référence certifiée : main `0c8ab2d` (5/5 CI push). Depuis #238, aucun package ni workload Legacy. Le monorepo pnpm reste volontaire.

```mermaid
flowchart LR
    U[Utilisateur] --> W[Web Next.js]
    U <-->|OIDC PKCE| K[Keycloak]
    W -->|/api| G[Gateway]
    G --> C[Catalog]
    G --> M[Marketplace]
    G --> N[Notification]
    G --> E[Commerce]
    M -->|HTTP interne authentifié| C
    E -->|Stock et prix| C
    M --> R[RabbitMQ]
    R --> N
    C --> S[MinIO privé]
    C --> P[(PostgreSQL partagé)]
    M --> P
    N --> P
    E --> P
    E --> T[Stripe test]
```

| Composant | Port local | Responsabilité |
| --- | --- | --- |
| Web | 3001 | Pages, navigation, interface membre et admin |
| Gateway | 3000 | Routage, santé et observabilité |
| Catalog | 3101 | Annonces, médias, favoris, produits, variantes, réservations de stock |
| Marketplace | 3102 | Propositions, transactions, conversations |
| Notification | 3103 | Consommation événementielle et inbox |
| Commerce | 3104 | Panier, commandes, Stripe test |
| Keycloak | 8081 | Identité, rôles, OIDC/JWT |
| PostgreSQL / MinIO / RabbitMQ | Voir Compose | Persistance, objets privés, événements |

Quatre schémas Prisma propriétaires : catalog, marketplace, notification, commerce. Les migrations actives appartiennent aux services ; le schéma public historique est conservé s'il existe. Pas de jointure métier directe inter-service ni import de Prisma client d'un autre domaine. Les contrôles JWT/RBAC et ownership restent côté backend. Pas de garantie d'isolation SQL physique, HA, réseau production ou paiement réel. Compose et Kubernetes sont des environnements de laboratoire ; Kind certifie le démarrage sans ancien service. Voir [démarrage](04-local-environment.md), [gates et preuves](02-quality-gates.md) et [limites README](../README.md#limites-assumées).

## Archives d'architecture

Les six diagrammes [M10](24-m10-architecture-finale.md) et le [runbook M10](25-m10-operations-limits.md) décrivent l'état d'octobre 2026, non le runtime courant. Les sections historiques qui suivent conservent les décisions d'origine.

## Décision initiale (historique)

La V1 utilise un **monolithe modulaire conteneurisé**. Une architecture microservices n'est pas retenue pour le POC car elle augmenterait fortement la complexité d'exploitation sans bénéfice démontré pour le périmètre initial.

## Vue logique

```mermaid
flowchart TD
    U[Utilisateur] -->|HTTPS| I[NGINX Ingress]
    I --> W[Next.js Web]
    I --> A[NestJS API]
    W -->|HTTPS / API| A
    A --> P[(PostgreSQL)]
    A --> K[Keycloak OIDC/RBAC]
    A --> M[Metrics]
    M --> PR[Prometheus]
    PR --> G[Grafana]
```

## Modules backend prévus

- Auth / Security
- Listings
- Moderation
- Health
- Observability

## Déploiement cible POC

```mermaid
flowchart LR
    GH[GitHub] --> CI[GitHub Actions]
    CI --> T[Tests / Quality / Security]
    T --> D[Docker build]
    D --> S[Trivy scan]
    S --> R[GHCR]
    R --> K8S[Kubernetes / Minikube]
```

## API initiale

- `POST /api/listings`
- `GET /api/listings`
- `GET /api/me/listings`
- `PATCH /api/listings/:id`
- `GET /api/moderation/listings?status=PENDING`
- `POST /api/moderation/listings/:id/approve`
- `POST /api/moderation/listings/:id/reject`
- `GET /health/live`
- `GET /health/ready`

## Données minimales

`Listing` : id, ownerId, title, description, operationType, status, createdAt, updatedAt, moderationReason.

`operationType` : TRADE | DONATION.

`status` : PENDING | APPROVED | REJECTED.

## Production

Minikube est un environnement de démonstration. Une production réelle nécessiterait notamment une cible européenne managée, haute disponibilité, sauvegardes, gestion de secrets renforcée, réseau contrôlé, supervision/alerting et reprise après sinistre.


## Instantané historique livré — 12 octobre 2026

Le POC a évolué du **monolithe modulaire initial** vers une migration Strangler **M0–M9 terminée et fusionnée**. Le schéma initial ci-dessus est conservé comme contexte de décision et **ne représente pas l'architecture runtime actuelle**.

```text
Next.js Web (:3001) ── /api ──► Gateway (:3000) ──► Catalog (:3101) ──► MinIO
                                    │                     └► PostgreSQL/catalog
                                    ├────► Marketplace (:3102) ──► PostgreSQL/marketplace
                                    │                 │
                                    │                 └────► RabbitMQ ──► Notification (:3103)
                                    │                                        └► PostgreSQL/notification
                                    └────► Legacy API (:3099), fallback Strangler vers PostgreSQL/public
Keycloak (OIDC/JWT) sert de fournisseur d'identité transversal aux utilisateurs et aux APIs.
```

**Frontières vérifiées :** aucun Prisma client Catalog importé dans Marketplace ; appels internes Catalog authentifiés, propagation JWT via Gateway ; Notification consomme RabbitMQ sans jointure SQL métier inter-service. Docker Compose et Kubernetes déploient les workloads indépendamment.

Références : [migration #44](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/44), [M7 Kubernetes](20-m7-kubernetes-microservices.md), [M8 E2E](21-m8-microservices-contracts-e2e.md), [M9 DONE](22-m9-donation-trade-workflows.md).

**M10 terminé et fusionné dans `main` (issue #57 clôturée)** : les six diagrammes et les limites d'exploitation sont décrits dans [le dossier M10](24-m10-architecture-finale.md) et [le runbook](25-m10-operations-limits.md). Depuis, le frontend V2 F0–F5/F7 a également été intégré (PR #72 à #79 et #82) ; la recette sur appareils physiques [#71](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/71) et le kit de démonstration [#56](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/56) étaient alors à finaliser. Ces deux issues sont désormais clôturées : #71 documente les validations iPhone/Safari, Android/Chrome, zoom 200 %, clavier et contrastes ; #56 conserve les preuves du kit jury. Ces résultats historiques ne remplacent pas la non-régression J00 sur la V2 simplifiée.
