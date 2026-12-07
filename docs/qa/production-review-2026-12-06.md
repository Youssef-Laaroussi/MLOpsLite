# Validation locale du 6 décembre 2026

Complément du 7 décembre : la revue navigateur et les derniers résultats
(109 tests frontend et 126 contrôles réels) sont décrits dans
[production-review-2026-12-07.md](production-review-2026-12-07.md).

État : parcours fonctionnels locaux validés sur le périmètre ci-dessous. Cette
campagne ne certifie pas chaque contrôle visuel ni la préparation complète à une
exploitation en production. Les vérifications administrateur positives attendent
encore une connexion valide. Aucune modification de design ou de couleurs n’a
été faite pendant cette campagne.

## Résultats observés

| Vérification | Résultat final |
| --- | --- |
| Backend : tests unitaires, SQL isolé et scénario pytest simulé | 449 réussis |
| Frontend : 34 fichiers de tests de composants et clients | 105 réussis |
| Acceptation sur la vraie API et les services locaux | 125 réussis, 0 échec actif, 1 contrôle bloqué |
| Copilot DeepSeek : 3 cas au niveau service, avec données QA uniquement | 3 réussis après reprises opérateur |
| Build frontend TypeScript + Vite | Réussi |
| Cohérence des dépendances dans le conteneur API : `pip check` | Réussie |

Les premières tentatives en échec ne sont pas effacées du récit : import MLflow
concurrent en erreur 500, lecture immédiatement après rollback incohérente,
chargement infini des schémas à une version, dépendance Git absente du runtime,
et tests devenus obsolètes. Une première tentative IA multitâche a également
renvoyé une erreur 502, dont la cause initiale n’a pas été confirmée. Les reprises
ont été déclenchées par l’opérateur, sans ajouter de retry automatique au produit.

Les tests de `tests/e2e/test_full_lifecycle.py` utilisent des simulations. Ils ne
constituent pas la preuve des parcours réels ; celle-ci provient des scripts
d’acceptation exécutés contre PostgreSQL, MLflow, MinIO et Docker.

## Deux cas ML réellement exécutés

### Classification Iris

- 150 observations ; séparation stratifiée entraînement/test ; deux régressions
  logistiques entraînées dans le conteneur MLflow 2.15.
- Accuracy sur le holdout : 0,966667 ; F1 pondéré : 0,966583.
- Artefacts, historique de métriques, lineage et quatre validations du registre.
- Le premier refus de promotion était justifié par une model card manquante.
  Une documentation réelle a été ajoutée aux artefacts QA, puis la promotion
  normale a réussi, sans forçage ni désactivation des contrôles.
- Vrais conteneurs, trois formats d’entrée, prédictions vérifiées, feedbacks liés
  aux identifiants effectivement retournés par le serveur.
- Référence inchangée : drift 0 %. Données volontairement décalées : drift 50 %,
  avec rapports HTML distincts et alerte acquittée/résolue.
- Fenêtre automatique de 60 secondes : 150 observations capturées et 150 labels,
  drift 0 %, accuracy mesurée 0,966667.
- Rollback v2 vers v1 suivi immédiatement d’une lecture et d’une prédiction.
- Canary v2 à 100 %, vérification de l’identifiant du déploiement cible dans les
  en-têtes, arrêt du Canary QA, retour réel vers Stable, puis restauration du mode
  Stable et arrêt du candidat QA.

### Régression Ridge

- Benchmark public Diabetes : 442 observations, dont 89 en holdout.
- RMSE holdout : 53,446112 ; MAE : 42,996932 ; R² : 0,460852.
- Modèle enregistré et réellement servi dans un conteneur.
- Résultats comparés aux sorties du modèle entraîné ; réordonnancement des
  colonnes vérifié ; RMSE recalculé indépendamment sur 20 labels réels.
- RMSE sur ces 20 prédictions : 57,3946. Ce nombre décrit ce sous-ensemble, pas le
  holdout complet. Un label non numérique a été rejeté, puis le même identifiant
  a accepté son label valide sans empoisonner les métriques suivantes.
- Conteneur QA de régression arrêté après vérification.

Ces datasets publics servent uniquement à la validation d’ingénierie, sans
prétention de pertinence clinique ou de généralisation en production.

## Couverture par section

| Section | Contrôles réellement exécutés | Limite |
| --- | --- | --- |
| Overview | API de statistiques, compteurs isolés, tests des composants et métriques, inspection navigateur | Pas de contrôle manuel exhaustif de chaque filtre graphique |
| Projects | Création, lecture, mise à jour, cycle du projet QA jetable, refus d’accès intercomptes | Accès administrateur positif non vérifié |
| Datasets | CSV/JSON/Parquet, versions, qualité, vrais objets MinIO, DVC push/pull et SHA-256, schéma à une/deux versions | Tous les contrôles d’upload navigateur n’ont pas été rejoués manuellement |
| Experiments | Deux entraînements réels, historique de loss, artefacts et autorisation des runs | Import concurrent couvert aussi par tests de collision |
| Model Registry | Enregistrement, lineage, signature/artefact/model card, promotions normales et refus invalides | Pas de campagne sur tous les frameworks ML possibles |
| Deployments | Conteneurs réels, formats de prédiction, feedback, mémoire/latence mesurées, stop, rollback, Canary | Pas de charge soutenue ni de haute disponibilité |
| Monitoring | Référence stable/décalée, rapports Evidently, qualité, fenêtre automatique et vrais labels | Une fenêtre réelle ne remplace pas un test de longue durée |
| Alerts | Création et évaluation de règle QA, déclenchement, acquittement, résolution ; tests du formulaire | Aucun nouvel envoi Slack/email externe |
| Services | Santé, disponibilité, conteneurs et ressources réels ; tests de composants | Pas de panne provoquée des services de l’utilisateur |
| MLOps Copilot | 16 outils de lecture, pagination/recherche/validation, isolation SQL et API entre comptes ; trois cas DeepSeek | Appels IA au niveau service, pas validation complète de la session navigateur configurée |
| Settings | Lectures, profil sauvegardé/relu/restauré, validation des champs, clés API créées/utilisées/révoquées, mot de passe du seul compte QA changé puis restauré, refresh, refus anonymes et d’élévation | Administration/stockage globaux et intégrations externes non rejoués sur le compte personnel |

Un second vrai compte USER a tenté d’accéder aux identifiants du premier compte
QA : projets, datasets, modèle, déploiement, observations, runs MLflow, alerte et
contexte Copilot. Tous les accès ont été refusés ; ses compteurs restent à zéro.

## Corrections fonctionnelles

1. Import d’expérience MLflow : savepoint autour de l’insertion concurrente,
   relecture du gagnant et vérification de son propriétaire. Une collision ne
   transforme plus la requête en erreur 500 et ne transfère pas la propriété.
2. Rollback : commit de la transaction et de l’audit avant d’annoncer le résultat
   aux deux routes API. Les tests vérifient aussi qu’un commit défaillant ne
   retourne pas un faux succès. Le scénario réel repasse.
3. Datasets : une requête React Query désactivée restait `isPending` pour les
   datasets à une seule version. Affichage de leur baseline connue ; comparaison
   réelle chargée uniquement lorsqu’une version antérieure existe.
4. Copilot : consignes explicites de comparabilité des métriques et journalisation
   du type d’erreur sans payload ni secret. Le résultat final distingue les
   familles de tâches et signale les données d’évaluation manquantes.
5. Runtime : Git installé dans le conteneur API existant, car absent malgré sa
   déclaration dans le Dockerfile. Le vrai cycle DVC réussit ensuite. Cela ne
   constitue pas un test d’une image reconstruite à neuf.
6. Tests/scénarios : mocks et navigation par onglets remis au contrat courant,
   scopes de clé API explicites, feedbacks fondés sur les vrais `prediction_ids`,
   model cards QA, test TOTP rejouant exactement le code consommé plutôt qu’un
   nouveau code à la frontière des 30 secondes, empreinte SHA-256 attendue et test
   de migration mis à jour. Retrait d’une option TypeScript déclarée en double.

## Limites avant une annonce de disponibilité en production

- Les identifiants du fichier administrateur local sont refusés. Le contrôle est
  déclaré **bloqué**, et non réussi. Aucun mot de passe personnel n’a été changé.
- L’inspection visuelle directe a confirmé Overview, Datasets et Settings sur le
  compte QA. La revue manuelle de chaque contrôle, à chaque largeur, reste à
  terminer après la connexion demandée dans le navigateur intégré.
- Pas de test de charge/soak, de restauration complète de sauvegarde, de panne
  globale, de livraison externe SMTP/Slack ou de nouvelle image API reconstruite.
- Le filesystem hôte a été observé à **97 % d’occupation**, avec 8,6 Gio disponibles.
  Aucun nettoyage global des données ou images de l’utilisateur n’a été effectué.
- La suite backend émet 25 avertissements, notamment sur des mocks asynchrones
  non attendus dans des tests existants ; ils ne sont pas présentés comme des
  échecs des parcours réels, et restent à nettoyer.
- Les trois cas IA ne prouvent pas l’absence d’hallucination pour toute question.
  Les sources, les limites de lecture et le refus des références inconnues restent
  nécessaires. L’échec initial 502 reste un incident observé de la campagne.

## Reproduction et traces

Voir `scripts/qa/README.md`. Répertoire privé de cette campagne :
`secrets/qa/production-review-20261206`, ignoré par Git. Les identifiants et les
tokens ne doivent pas être copiés dans un rapport public.

Les phases partageant le manifeste doivent être exécutées **séquentiellement**.
Les scripts ajoutés couvrent `dashboard`, `dvc`, `online`, `isolation`, `rollout`
et les tests IA explicitement autorisés. Les ressources QA sont identifiables par
leur préfixe ; un déploiement Iris v1 est conservé pour démonstration, les candidats
de régression/Canary sont arrêtés et le monitoring QA automatique est désactivé.

Le récapitulatif machine voisin contient les statuts détaillés sans credentials :
[production-review-2026-12-06.json](production-review-2026-12-06.json).
