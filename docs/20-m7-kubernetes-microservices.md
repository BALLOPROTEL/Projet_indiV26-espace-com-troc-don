# Kubernetes multi-services — démarrage et diagnostic

Le laboratoire Minikube utilise les manifests `infra/k8s/minikube`. Les six applications actives sont Web, Gateway, Catalog, Marketplace, Notification et Commerce ; PostgreSQL, Keycloak, RabbitMQ, MinIO, Prometheus et Grafana complètent le runtime. Les jobs de migration et de bootstrap sont distincts. Aucune charge Legacy active.

## Déploiement Minikube local

Prérequis : Docker, Minikube, kubectl, openssl, Node.js, pnpm, ressources et espace disque suffisants. Le script cible explicitement le profil/contexte minikube. Utiliser un laboratoire dédié ; vérifier les données persistantes et sauvegarder une copie vérifiée avant tout changement d'une installation existante. Ne pas exécuter de nettoyage destructif.

```bash
pnpm m7:k8s:validate:manifests
pnpm m7:k8s:up
pnpm m7:k8s:validate
```

Le script prépare Ingress, metrics-server, images, secrets de laboratoire générés au runtime, realm Keycloak, migrations et workloads, puis vérifie les rollouts. Les secrets ne sont pas versionnés. Vérifier le contexte et les états :

```bash
kubectl config current-context
kubectl -n projet-indiv26 get pods,svc,jobs,hpa
pnpm obs:validate
```

HPA Gateway : min 1/max 4 répliques, cible CPU 60 %. Les validations statiques ne constituent pas une preuve live TLS ou de scaling.

## Ingress et navigateur

Hôtes locaux : `https://app.projet-indiv26.test`, `https://api.projet-indiv26.test`, `https://auth.projet-indiv26.test`. L'Ingress route /api directement vers Gateway, / vers Web et l'hôte auth vers Keycloak. Le certificat local de test n'est pas un certificat public. Les URLs .test d'un Codespace distant ne sont pas directement accessibles depuis le navigateur Windows.

Sur WSL2 local, l'IP Minikube n'est pas directement accessible depuis Windows. Dans un second terminal WSL, après validation du cluster, lancer :

```bash
bash scripts/m7-wsl-browser-access.sh
```

Le script vérifie le contexte puis transfère Ingress sur 127.0.0.1:443. Si les ports privilégiés sont refusés, utiliser la procédure locale documentée dans le script (`sudo env KUBECONFIG="$HOME/.kube/config" bash scripts/m7-wsl-browser-access.sh`). Conserver le port HTTPS 443 pour cohérence Keycloak/issuer/CORS. Ajouter dans le fichier hosts Windows avec droits administrateur :

```text
127.0.0.1 app.projet-indiv26.test api.projet-indiv26.test auth.projet-indiv26.test
```

Vérifier depuis Windows que les trois hôtes répondent. Le certificat autosigné est réservé au laboratoire ; ne pas désactiver la validation TLS pour une cible réelle. En cas de port occupé ou de transfert localhost WSL indisponible, résoudre la configuration réseau locale avant de poursuivre ; éviter d'exposer le port à des interfaces non nécessaires.

## CI Kind

```bash
pnpm m7:k8s:smoke
```

Réservé au runner/cluster jetable prévu par le script. Il charge les images, applique les manifests, vérifie les migrations, les services, le réseau et les JWT. Ne pas l'utiliser contre le cluster utilisateur. La CI valide la configuration Ingress/HPA ; la preuve live de montée en charge se fait dans le laboratoire dédié, voir [Charge et HPA](13-lot8-performance.md).

Voir [architecture](01-architecture.md), [environnement local](04-local-environment.md) et [Codespaces](18-codespaces.md). Les rapports historiques M7 et les preuves de soutenance sont dans Drive PROJET_INDIV_M2. Mono-nœud, pas de HA/backup industriel ni mTLS/NetworkPolicy complète attestés.
