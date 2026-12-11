# La Petite Maison de l’Épouvante

Plateforme 2-en-1 : boutique et communauté DON/TROC. Projet individuel CESI, prototype de laboratoire. Frontend Next.js, backend NestJS en microservices, Keycloak OIDC, PostgreSQL, MinIO et RabbitMQ.

## Démarrer

Prérequis : Git, Node.js 24, pnpm 10.24.0, Docker avec Compose. Sous Windows, utiliser Linux/WSL2 et activer l'intégration Docker Desktop pour la distribution WSL. Ne pas supprimer les volumes d'une installation existante.

### Linux / WSL2

```bash
pnpm install --frozen-lockfile
pnpm compose:up
pnpm compose:check
```

Ouvrir http://localhost:3001 (Web), http://localhost:3000 (Gateway) ou http://localhost:8081 (Keycloak).

```bash
pnpm compose:logs
pnpm compose:down
```

L'arrêt conserve les volumes. Pour les prérequis, diagnostics et commandes de validation, voir [Environnement local](docs/04-local-environment.md).

### GitHub Codespaces

```bash
pnpm install --frozen-lockfile
pnpm codespaces:up
pnpm codespaces:check
```

Ouvrir le port Web **3001** depuis PORTS. Le script adapte les URLs et le realm Keycloak au Codespace. Ne pas lancer le Compose générique directement dans Codespaces. Arrêt non destructif : `pnpm codespaces:down`. Voir [Codespaces](docs/18-codespaces.md).

### Kubernetes (laboratoire)

```bash
pnpm k8s:validate:manifests
pnpm m7:k8s:up
pnpm m7:k8s:validate
```

Ces commandes ciblent un Minikube de démonstration. Ne pas les lancer sur un cluster ou une installation persistante non vérifiée. Voir [Kubernetes et accès WSL](docs/20-m7-kubernetes-microservices.md). Le smoke Kind est une recette CI isolée, pas un déploiement de production.

## Fonctionnement

- DON/TROC : publication d'annonces avec médias privés, modération, propositions, réservation, double confirmation, favoris, conversations privées et notifications.
- Boutique : produits/variantes, panier, commandes avec snapshot, réservation et restitution du stock ; Stripe Checkout et webhook en mode test, recette réelle différée (#163).
- Contenu : fanzines, festival, contact et traitements de confidentialité ciblés.
- Identité : Keycloak OIDC/PKCE, JWT, rôles USER/MODERATOR/ADMIN et ownership côté services.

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

| Répertoire | Port local | Rôle |
| --- | ---: | --- |
| apps/web | 3001 | Interface Next.js |
| apps/gateway | 3000 | Routage, santé et métriques |
| apps/catalog-service | 3101 | Annonces, médias, produits, stock, éditorial et contact |
| apps/marketplace-service | 3102 | Propositions, transactions et conversations |
| apps/notification-service | 3103 | Inbox et consommation RabbitMQ |
| apps/commerce-service | 3104 | Panier, commandes, paiement test |

PostgreSQL héberge quatre schémas métier Prisma ; les services ne partagent pas leurs clients Prisma métier. Keycloak, RabbitMQ et MinIO sont configurés dans Compose et les manifestes Kubernetes. Prometheus/Grafana observent principalement le Gateway. Voir [Architecture](docs/01-architecture.md).

## Développer et vérifier

```bash
pnpm services:lint
pnpm services:typecheck
pnpm web:quality
pnpm m8:contracts:validate
pnpm storage:validate:manifests
pnpm k8s:validate:manifests
pnpm load:validate
```

Les validations de stockage réelles, E2E, DAST et charge nécessitent des environnements isolés. Voir [Quality Gates](docs/02-quality-gates.md), [DAST](docs/43-devsecops-dast.md) et [Charge et HPA](docs/13-lot8-performance.md). Ne jamais exécuter des tests de panne/charge contre une cible utilisateur ou production.

## CI, sécurité et livraison

Cinq workflows principaux sur PR/main : Build/Tests/Runtime, SAST/qualité, secrets, dépendances/SBOM, IaC. Les workflows E2E et DAST sont déclenchés selon les chemins ou manuellement. Livraison contrôlée par workflow manuel et preuves exactes ; publication GHCR de laboratoire, pas de déploiement production.

Les secrets réels ne doivent jamais être versionnés. Stripe reste en mode test : `STRIPE_SECRET_KEY` et `STRIPE_WEBHOOK_SECRET` sont des variables serveur ; le navigateur ne détermine pas l'état PAID. Voir [SECURITY.md](SECURITY.md) et [CONTRIBUTING.md](CONTRIBUTING.md).

## Limites du prototype

Pas d'homologation production, pas de HA/sauvegarde industrielle attestée, PostgreSQL partagé et isolation SQL à renforcer, outbox partielle (#197), couverture globale à consolider (#196), risques d'images tierces (#181/#182), conformité juridique (#112), paiement test différé (#163). Le Legacy n'est plus un composant actif ; les migrations historiques archivées sous `docs/archive/legacy-prisma/` sont des fichiers techniques, à ne pas rejouer sur une installation existante.

## Documentation et pilotage

Les rapports CESI, audits, preuves, études, expérimentations, maquettes et supports de soutenance sont conservés dans le dossier Google Drive privé **PROJET_INDIV_M2**. L'index documentaire s'y trouve à la racine. Le dépôt ne contient que les guides nécessaires au développement, à l'exécution et aux contrôles techniques. Les anciennes versions restent consultables dans l'historique Git, sans réécriture.

Suivi : [LOT-J01 #279](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/279), [optimisation #199](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/199), [releases](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/releases). Toute fusion exige la CI et l'accord explicite du propriétaire.
