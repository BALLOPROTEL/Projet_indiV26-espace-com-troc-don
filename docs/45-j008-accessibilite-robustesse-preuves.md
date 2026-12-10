# J00.8-C — Consolidation des preuves d'accessibilité et de robustesse

Date de consolidation : 10 décembre 2026. Parent [#211](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/211). Périmètre : V2, fixtures synthétiques, aucune donnée réelle. Ce document est un état de recette, pas une certification WCAG/RGPD exhaustive.

## 1. Références et traçabilité

| Lot | Candidat exact / merge-test | Main squash | Preuves |
| --- | --- | --- | --- |
| A / #269 | `71581f440b0e792a36eec8fc6b366ae91f5154b3` / `0545e635cb8831904a19d1576b430926200feb35` | `c60dfc0b9cbaafa8bda62b9b7455762d504ac485` | [E2E 48542713781](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48542713781), 7/7 CI, Codex sans finding, 4 threads résolus, Sonar 93,1 %, zéro nouvelle anomalie, 5/5 push PASS |
| B / #270 | `f79a7e1522c0b9d3b0cb7edfeda9bf09a965a541` / `584bd9d96d2a4422237ba44a7d1a478e8f98b57d` | `40a547644c38b7bb8427c5801a55cd879a028727` | [E2E 48547014156](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/48547014156), 6/6 CI, Codex sans finding, Sonar 92 %, zéro nouvelle anomalie ; push 4/5 PASS, Build 48552170081 en cours à la rédaction |

Le SHA dans les rapports Chrome est celui du merge-test #270, et non le SHA du squash sur main. Ne pas confondre preuve pré-fusion, certification push et recette physique. Le ticket #211 est le journal de certification post-fusion.

## 2. Archives pérennes contrôlées

Téléchargement des deux ZIP GitHub Actions le 10/12/2026, SHA-256 recalculés identiques aux digests GitHub, contrôle CRC de tous les membres sans erreur. Aucune entrée nommée `petite-maison-mes-donnees-*.json` dans les archives. Archives originales conservées dans la Bibliothèque privée [J00.8_2026-12-10](https://chatgpt.com/library/d/6b1aa40121c08191b433bf8f8843d942), sous `/Projet_individuel26/Preuves/`. Les références GitHub expirent le 09/01/2027 ; la copie Library ne dépend pas de ces liens.

| Archive | Artifact ID | Octets | Entrées | SHA-256 |
| --- | --- | ---: | ---: | --- |
| j008-browser-evidence-pr270.zip | 16407906928 | 51871266 | 173 | `87fd8b49a61537c974dc06f86b771525bcbb775b3456658c7982985ac4feed5b` |
| j008-jury-evidence-pr270.zip | 16407075496 | 9578184 | 30 | `036930a3bbca1a9d9c5ae8df40643cea28abf7a1e2fbf5c4fe1d21278a148f9c` |

Les rapports `j008-editorial-a11y-report.json`, `j008-network-recovery-report.json` et `a11y-final-report.json` ont été ouverts et analysés ; SHA identique au merge-test. Les 18 captures J00.8-A et 8 captures J00.8-B ont été examinées sur planches réduites, avec agrandissement du message d'erreur Contact. Ce contrôle visuel est représentatif : il ne remplace ni l'inspection pixel par pixel des autres captures ni une manipulation réelle sur appareil. Jury : logs job 149153736650 PASS, ZIP intégrité vérifiée ; ses captures n'ont pas été examinées individuellement.

## 3. Matrice automatique actuelle

Préconditions communes : stack Compose isolée `projet-indiv26-m6-ci`, Chrome CDP, publications synthétiques J008 chargées par API, session ADMIN pour les contrôles authentifiés. Source : rapport accessibilité #270, job 149153735881.

| Écran / acteur | Étapes et attendu | Observé 320 / 390 / 640 | Contraste minimal des échantillons | Verdict |
| --- | --- | --- | ---: | --- |
| Fanzines / ADMIN sur page publique | Charger titre et publication exacte, mesurer géométrie et contraste | largeur client = scroll : 305 / 375 / 625 px | 12,44:1 | PASS |
| Festival / ADMIN sur page publique | Charger titre et publication exacte, mesurer géométrie et contraste | 305 / 375 / 625 px | 12,44:1 | PASS |
| Contact / ADMIN | Champs 44 px / 16 px minimum, Tab/Shift+Tab ciblés, focus contrasté, aucun overflow | 305 / 375 / 625 px, assertions PASS | 9,89:1 | PASS |
| Demande RGPD / ADMIN | Sélecteur et message, clavier ciblé, focus, aucun overflow | 305 / 375 / 625 px, assertions PASS | 9,89:1 | PASS |
| Paramètres / ADMIN | Actions RGPD accessibles, clavier ciblé, contraste, aucun overflow | 305 / 375 / 625 px, assertions PASS | 7,29:1 | PASS |
| Contenus ADMIN / ADMIN | Champs éditoriaux et inbox, clavier ciblé, focus, aucun overflow | 305 / 375 / 625 px, assertions PASS | 10,46:1 | PASS |

18/18 configurations ; seuil texte représentatif 4,5:1 et contour de focus 3:1. Les ratios ci-dessus concernent uniquement les échantillons texte du rapport, pas tous les textes, placeholders, fonds dégradés, contrôles ou états. Les valeurs 320/390/640 sont les viewports CSS demandés ; les 15 px restants correspondent à la barre de défilement. Les captures pleine page incluent le menu mobile fixé à l'écran : il apparaît au milieu du montage. Vérifier en manipulation réelle qu'il ne masque pas durablement les actions et que le clavier virtuel permet de les atteindre. Le proxy 640 px n'est pas le zoom navigateur réel.

### Pannes et récupération

Préconditions : deux publications synthétiques, cache Chrome désactivé, URL API ciblée bloquée côté navigateur, lecture indépendante backend hors blocage. Source : rapport réseau #270 et job 149153735881 à 12:47:09 UTC.

| Scénario / acteur | Étapes et attendu | Observé | Verdict fonctionnel |
| --- | --- | --- | --- |
| Fanzines / ADMIN sur page publique | Bloquer API, constater erreur sans carte, restaurer, recharger | 1 publication exacte récupérée, snapshots inchangés | PASS |
| Festival / ADMIN sur page publique | Même séquence | 1 publication exacte récupérée, snapshots inchangés | PASS |
| Contact / USER | Bloquer POST avant serveur, conserver nom/e-mail/sujet/message, restaurer, réessayer | Inbox inchangée pendant panne ; 1 demande NEW et référence concordante | PASS |
| Export / USER | Bloquer Orders, attendre erreur, aucun fichier partiel, restaurer et réessayer | 0 fichier partiel, 1 JSON complet comparé aux API, données inchangées | PASS |

Les huit captures avant/après sont présentes et visualisées. Les assertions restaurent le réseau et la session ADMIN ; les publications synthétiques sont archivées. Ce test ne couvre pas une réponse perdue après commit serveur, ni l'arrêt réel d'un microservice, ni les reprises distribuées/concurrentes.

### Régression F7

Rapport `a11y-final-report.json` : proxy zoom Home/ADMIN 625 px client = scroll, 4 métriques ADMIN ; reduced-motion actif, scroll auto, transition et animation 0,00001 s ; Slow 3G : 3 cartes, 5/5 photos MinIO, espace personnel stabilisé, panne Catalog 0 carte, récupération via Réessayer 3 cartes. PASS. J00.7 A–F, jury DON/TROC et RBAC également PASS dans les logs. DAST #269 : trois périmètres passifs PASS ; aucun nouveau run DAST sur #270 (test-only).

## 4. Écart UX issu de la revue visuelle

[#271](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/271) : les quatre états d'erreur réseau affichent « Failed to fetch » en anglais. Le détail Contact montre une bordure verte et un fond d'erreur rosé. Le comportement de reprise est correct mais le message n'explique pas suffisamment l'action à l'utilisateur. Verdict UX : FAIL ciblé, priorité mineure proposée, correction ou décision explicite du propriétaire nécessaire avant clôture. Aucune acceptation implicite. Ne pas rouvrir le ticket historique #71 pour cet écart des écrans récents.

## 5. Recette manuelle complémentaire — version actuelle

La recette physique du 18/11 confirmée par le propriétaire et clôturée le 19/11 est documentée dans [le journal #71](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/issues/71) et [docs/32](32-recette-physique-accessibilite-2026-11-18.md). Elle reste PASS pour son périmètre historique. Les contrôles ci-dessous concernent les nouveaux écrans ; aucun PASS n'est attribué avant confirmation réelle.

Préconditions : version actuelle de main sur environnement de recette isolé (relever SHA via `git rev-parse HEAD` ou métadonnées du déploiement), comptes de test USER/ADMIN, au moins une publication Fanzines et une Festival de test. Ne pas exécuter de suppression/anonymisation réelle ni paiement ; ne pas utiliser de données personnelles. Pour la demande RGPD, vérifier la saisie et la navigation sans soumettre de demande destructive.

| ID | Appareil / acteur | Manipulation | Attendu | Observé / verdict |
| --- | --- | --- | --- | --- |
| M1 | iPhone Safari / visiteur puis USER | Fanzines, lecteur, Festival, Contact, demande RGPD, Paramètres ; clavier virtuel sur les formulaires, retour arrière | Lecture et actions accessibles, pas de zoom intempestif, ni chevauchement ni scroll horizontal permanent | Non exécuté / BLOCKED — appareil physique et propriétaire |
| M2 | Android Chrome / visiteur puis USER | Refaire M1, vérifier le menu fixe et la saisie jusqu'au bouton d'envoi | Clavier ne masque pas définitivement les actions, cibles tactiles accessibles | Non exécuté / BLOCKED |
| M3 | Desktop / USER puis ADMIN | Mettre le zoom réel du navigateur à 200 %, parcourir les six écrans et lecteur | Texte lisible et actions accessibles, menu adapté, pas de scroll horizontal permanent | Non exécuté / BLOCKED |
| M4 | Desktop / USER puis ADMIN | Parcourir sans souris depuis le haut : Tab, Shift+Tab, Enter/Espace, sélectionner, quitter menu/dialogue ; contrôler contrastes représentatifs réels | Focus visible et non masqué, aucun piège clavier, ordre logique et actions essentielles accessibles | Non exécuté / BLOCKED |

Pour chaque M1–M4 noter appareil/modèle, OS, navigateur/version, SHA, date, parcours, résultat PASS/FAIL/BLOCKED, anomalie éventuelle et capture sans données sensibles. Le propriétaire peut consigner ses résultats dans #211 (ne pas confondre confirmation de réception avec confirmation d'exécution). Aucun résultat écran lecteur / lecteur d'écran exhaustif n'est déduit des 18 configurations automatiques. Si appareil indisponible, garder BLOCKED et demander décision explicite sur le périmètre plutôt que déclarer PASS.

## 6. Verdict J00.8-C

Consolidation des preuves et vérification de leur intégrité : PASS. Revue visuelle ciblée : réalisée, écart #271 ouvert. Contrôles physiques et zoom réel de la version actuelle : BLOCKED, non exécutés ici. Certification push #270 à finaliser ; #211 J00.8 reste ouvert. Après correction/disposition explicite de #271, preuves manuelles et certification post-fusion, mettre à jour le journal puis statuer sur J00.8. J00.9 consolidera les verdicts de tous les lots ; #242 reste différé après J00 et avant J01, #163 Stripe hors recette. Aucun seuil abaissé, aucune donnée réelle, aucun changement de workflow.
