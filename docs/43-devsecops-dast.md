# DAST — exécution et périmètre de sécurité

Le workflow [Dynamic Application Security (DAST)](../.github/workflows/dynamic-security.yml) exécute `scripts/sec06-baseline.sh` dans un runner isolé. Le scanner est attaché uniquement au réseau Docker de la stack temporaire ; cible fixe http://sec06-web:3001. Aucun scan actif, aucune URL arbitraire, aucun identifiant externe ni déploiement production.

## Contrôles

- Vérification de politique des rapports : `python3 -m unittest discover -s tests/dast -p 'test_*.py' -v`.
- Baselines passives anonymes Web/API, contrôle RBAC distinct, plan passif avec trois GET synthétiques USER (panier et annonces personnelles 200, route admin 403).
- Injection d'authentification strictement limitée à la cible isolée ; aucun jeton ni rapport brut sensible dans les artefacts.
- Identité de l'image ZAP par digest ; rapports expurgés (règles, niveaux, compteurs). Rapport manquant/invalide, cible inattendue, erreur de scanner ou alerte HIGH : échec bloquant.
- MEDIUM/LOW et INFO restent visibles pour triage ; aucune dérogation implicite. Les résultats Web et API peuvent se chevaucher.

## Rejouer

Dans GitHub Actions, déclencher le workflow DAST sur la référence autorisée ou via la PR lorsque les filtres de chemins s'appliquent. Vérifier la révision exacte, les jobs, le rapport expurgé et le périmètre. Ne pas lancer de scan contre un environnement public ou utilisateur. Le contrôle passif n'est pas une couverture exhaustive des routes, rôles, HTTPS ou menaces.

Les alertes CSP résiduelles liées aux scripts/styles inline nécessitent une analyse compatible Next.js et SSO avant production ; ne pas masquer les alertes ni affaiblir la politique pour passer le gate. Le rapport d'audit et les preuves historiques sont conservés dans Drive PROJET_INDIV_M2. Suivi #185 et #199. Voir [Quality Gates](02-quality-gates.md) et [politique de sécurité](../SECURITY.md).
