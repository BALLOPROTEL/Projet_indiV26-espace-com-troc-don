# Environnement local — démarrage actuel et référence WSL2

Le poste hôte est Windows, mais **l'environnement de développement principal du projet est Linux sous WSL2**. Les commandes Node.js, pnpm, Git, kubectl, Minikube et JMeter doivent donc être vérifiées et utilisées depuis la distribution Linux WSL.

Docker peut être fourni par **Docker Desktop avec intégration WSL2**. Le daemon peut rester côté Docker Desktop tandis que le client `docker` est utilisé depuis WSL.

## Démarrage actuel (7 décembre 2026)

Node 24 et pnpm 10.24.0 sont les versions de référence CI. Sur un checkout neuf, utiliser les commandes du runtime actif. Avant toute intervention sur une ancienne installation, sauvegarder et vérifier une copie jetable des données ; ne pas rejouer les migrations archivées ni supprimer de volume/PVC.

### Local Linux / WSL2

```bash
pnpm install --frozen-lockfile
pnpm compose:up
pnpm compose:check
pnpm compose:logs
```

Web : http://localhost:3001 ; Gateway : http://localhost:3000 ; identité locale : http://localhost:8081. `Ctrl+C` arrête l'affichage des logs. Arrêt sans suppression de volumes : `pnpm compose:down`.

### GitHub Codespaces

```bash
pnpm install --frozen-lockfile
pnpm codespaces:up
pnpm codespaces:check
```

Ouvrir le port Web 3001 via PORTS ; utiliser le guide [Codespaces](18-codespaces.md), pas la configuration générique localhost. Arrêt sans suppression de volumes : `pnpm codespaces:down`.

### Diagnostic et preuves

```bash
git status --short
pnpm services:lint
pnpm services:prisma:generate
pnpm services:typecheck
pnpm storage:validate:manifests
pnpm k8s:validate:manifests
```

Les commandes manifest-only ne déploient pas de cluster. `pnpm storage:validate` utilise une fixture PostgreSQL/MinIO isolée avec ports dédiés et nettoyage limité à son projet temporaire ; elle ne doit pas viser une base existante. Les smokes M6/M7 CI restent des recettes jetables, pas des procédures à lancer sur une stack utilisateur. Ne jamais utiliser un nettoyage destructif de volumes. Pour les preuves de livraison, consulter [Quality Gates](02-quality-gates.md).

## Cible

Depuis WSL (Ubuntu ou distribution équivalente), les outils nécessaires sont :

- Git
- Node.js Active LTS
- Corepack / pnpm
- Docker CLI avec accès au daemon Docker
- kubectl
- Minikube
- Java 17+ pour JMeter
- Apache JMeter

## Diagnostic automatique

Depuis le terminal WSL, à la racine du dépôt :

```bash
chmod +x scripts/check-env.sh
./scripts/check-env.sh
```

Le script est en lecture seule : il ne modifie pas la machine.

## Vérifications attendues

### WSL

```bash
uname -a
cat /etc/os-release
```

Le résultat doit confirmer une distribution Linux exécutée sous WSL/WSL2.

### Git

```bash
git --version
```

### Node.js / pnpm

```bash
node --version
corepack --version
pnpm --version
```

Si Corepack existe mais pnpm n'est pas activé :

```bash
corepack enable
corepack prepare pnpm@10.24.0 --activate
```

La version exacte de pnpm est figée dans `package.json` : 10.24.0.

### Docker depuis WSL

```bash
docker version
docker info
```

Si Docker Desktop est utilisé, vérifier dans Windows :

**Docker Desktop → Settings → Resources → WSL Integration**

et activer l'intégration pour la distribution WSL utilisée.

### Kubernetes local

```bash
minikube start --driver=docker
kubectl get nodes
minikube status
```

Le nœud doit apparaître `Ready`.

### Java / JMeter

```bash
java -version
jmeter -v
```

## Recommandation de stockage du dépôt

Pour de meilleures performances avec WSL, cloner le dépôt dans le système de fichiers Linux, par exemple :

```bash
~/projects/Projet_indiV26-espace-com-troc-don
```

Éviter de travailler principalement depuis `/mnt/c/...` si ce n'est pas nécessaire, notamment pour `node_modules`, Docker et les builds.

## Critères de sortie LOT 0

L'environnement local est prêt lorsque :

- WSL2/Linux est confirmé ;
- Git répond ;
- Node et pnpm répondent ;
- Docker daemon est accessible depuis WSL ;
- Minikube démarre avec le driver Docker ;
- `kubectl get nodes` affiche un nœud `Ready` ;
- Java répond ;
- JMeter répond.

## Sécurité

Ne jamais stocker de token GitHub, mot de passe, certificat privé, clé privée ou fichier `.env` réel dans le dépôt.
