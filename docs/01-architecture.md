# Architecture V2 — fonctionnement du dépôt

La version active comporte six applications, sans monolithe Legacy.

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
  E -.->|Mode test| T[Stripe]
```

| Composant | Port local | Responsabilité |
| --- | ---: | --- |
| Web | 3001 | Pages, navigation, interfaces membre et admin |
| Gateway | 3000 | Routage explicite, santé et observabilité |
| Catalog | 3101 | Annonces, médias, favoris, produits, variantes, réservations, éditorial, contact et traitements de confidentialité |
| Marketplace | 3102 | Propositions, transactions, conversations, outbox |
| Notification | 3103 | Consommation événementielle et inbox |
| Commerce | 3104 | Panier, commandes et Stripe test |
| Keycloak | 8081 | Identité, rôles, OIDC/JWT |
| PostgreSQL / MinIO / RabbitMQ | Voir Compose | Persistance, objets privés, événements |

Quatre schémas Prisma propriétaires : catalog, marketplace, notification, commerce. Les migrations actives appartiennent aux services ; le schéma public historique est conservé s'il existe. Pas de jointure métier directe inter-service ni import de Prisma client d'un autre domaine. Les contrôles JWT/RBAC et ownership restent côté backend. Gateway expose uniquement les routes explicites ; les routes internes ne sont pas routées publiquement. Les appels métier interservices sont authentifiés, sans garantie de mTLS ni d'isolation réseau de production.

Le laboratoire Kubernetes configure un Ingress TLS local avec trois hôtes .test ; Compose local utilise ses ports de développement. Prometheus collecte principalement les métriques Gateway ; Grafana les visualise. L'outbox RabbitMQ n'est pas généralisée (#197). Les paiements Stripe de bout en bout restent à qualifier (#163).

Voir [démarrage local](04-local-environment.md), [Kubernetes](20-m7-kubernetes-microservices.md), [Quality Gates](02-quality-gates.md) et [README](../README.md). Les décisions d'architecture historiques, rapports d'audit et schémas CESI sont conservés dans Drive PROJET_INDIV_M2. Le prototype ne garantit pas HA, sauvegarde industrielle, isolation SQL physique, réseau de production ou paiement live.
