# Complément de validation — 7 décembre 2026

Cette revue poursuit la [campagne du 6 décembre](production-review-2026-12-06.md).
Elle ne transforme pas les résultats locaux en certification exhaustive de
production. Aucun changement de design ou de couleur n’a été effectué.

## État final des vérifications

| Périmètre | Résultat |
| --- | --- |
| Dernière suite backend complète | 449 tests réussis |
| Rejeu ciblé de l’API/isolation après le correctif Projects | 7 tests réussis |
| Dernière suite frontend complète | 109 tests réussis, 35 fichiers |
| Contrôles API sur les services réels | 126 réussis, 0 échec actif, 1 blocage administrateur |
| Trois cas DeepSeek sur les seules données QA autorisées | Réussis après reprises opérateur ; incident initial conservé au rapport |
| Dernier build TypeScript/Vite après le correctif | Réussi |

La suite backend complète n’a pas été relancée après l’ajout du champ optionnel
`project_id` dans la réponse Experiments ; les tests ciblés d’API et d’isolation
ont été rejoués avec succès. Les nombres de tests ciblés ne sont pas additionnés
au total de la suite complète comme s’il s’agissait de cas distincts.

## Compte personnel et droits

L’utilisateur a terminé la connexion dans le navigateur intégré. Le compte
connecté possède le rôle **USER**, pas ADMIN. Les dix panneaux de Settings
accessibles à ce compte ont été ouverts : General, Profile, Security,
Integrations, MLOps Copilot, Activity & Logs, Notifications, API Keys,
Preferences et About. Aucun réglage personnel n’a été sauvegardé et aucun
credential personnel n’a été changé.

Les commandes administrateur absentes de ce compte ne sont donc pas un défaut
d’affichage. Les vérifications administrateur positives restent non exécutées ;
les refus d’accès d’un USER sont, eux, vérifiés.

## Revue navigateur effectuée

- **Overview** : compteurs et métriques affichés sur le compte personnel, avec les
  valeurs mesurées et les données absentes identifiées.
- **Projects** : recherche « Diabetes », ouverture du projet de régression,
  onglets Datasets, Runs, Models et Deployments alimentés par leurs données.
- **Datasets** : recherche, ouverture du dataset de régression, chargement de
  442 lignes et passage aux lignes **51–100 sur 442**. La baseline d’une version
  unique s’affiche et ne reste plus bloquée sur « Loading… ».
- **Experiments** : le premier élément sans run est correctement présenté vide.
  Sélection de l’expérience Diabetes avec deux runs ; les valeurs MAE 42,9969,
  RMSE 53,4461 et R² 0,460852 apparaissent dans le panneau Metrics.
- **Model Registry** : ouverture du modèle de régression, de sa version, de ses
  métriques et de ses résultats de validation persistés.
- **Deployments** : ouverture d’un endpoint et du formulaire de prédiction.
  Le formulaire s’ouvre vide, sans déclencher d’inférence automatiquement.
  Les vraies prédictions, arrêts, rollbacks et Canary ont été exécutés sur les
  ressources QA décrites dans la campagne précédente, pas sur les services
  personnels.
- **Monitoring** : changement du sélecteur de Request Volume à p95 Latency,
  ouverture de Window History puis d’un rapport de drift enregistré. Le rapport
  montre ses observations, tests statistiques et seuils, sans inventer de données
  sur les jours manquants.
- **Alerts** : ouverture puis annulation du formulaire d’alerte ; défaut In-app
  only, prévisualisation déclarée sans envoi et création désactivée lorsque le nom
  manque. Ouverture d’un incident existant sans l’acquitter ni le résoudre.
- **Services** : détails d’un service avec version, uptime et ressources, puis
  navigation vers la deuxième page. Aucun service personnel redémarré ou arrêté.
- **Copilot** : ouverture/fermeture de l’historique, clic d’une suggestion
  remplissant le champ sans envoi, activation/désactivation cohérente du bouton,
  ouverture/fermeture du panneau de conversations sur petite fenêtre. La saisie
  reste dans le viewport et le document n’a pas de débordement horizontal lors de
  la mesure finale. L’override de taille a été réinitialisé.
- **Settings** : lecture des dix panneaux du rôle USER, sans exposer la clé API
  sauvegardée ni changer les valeurs personnelles.

Ces manipulations sont une revue fonctionnelle des parcours principaux, pas une
preuve que chaque contrôle de chaque écran a été exercé sur tous les appareils.

## Association des expériences aux projets

L’enquête sur le compte personnel montre **3 expériences possédées**, dont une
sans projet, et **2 expériences rattachées aux projets affichés**. L’écart entre
Overview et Projects n’a pas été corrigé en forçant les compteurs à être égaux.

Une fragilité distincte a été corrigée : Projects et les détails de projet
utilisaient exclusivement le tag distant `mlite.project`. Or, une expérience
importée conserve son rattachement dans la base même si ce tag change ou manque.

- L’API Experiments expose désormais son `project_id` canonique, déjà vérifié par
  la frontière d’autorisation.
- Les compteurs, l’activité, les ressources d’un projet et les filtres
  Experiments privilégient ce rattachement.
- Un tag distant ne peut pas détourner une association enregistrée vers un autre
  projet. Une réponse d’ancienne API dépourvue du champ conserve un fallback.
- Le formulaire d’enregistrement d’un modèle reçoit le slug du projet résolu,
  sans confondre son identifiant avec un slug.
- Quatre nouveaux tests frontend couvrent les tags absents/modifiés, les projets
  différents/non assignés, le fallback et la clé de filtrage. L’API et son
  isolation ont été rejouées ; un contrôle sur les expériences QA réelles vérifie
  aussi le champ renvoyé.

## Points restant avant une annonce de disponibilité en production

1. **Deux modèles historiques personnels sont à 3/4** : leur model card manque.
   Cette information réelle est affichée correctement et n’a pas été masquée.
   Les modèles QA documentés avaient bien passé les quatre validations avant
   promotion. Leurs model cards ne doivent pas être copiées comme une preuve
   fictive de validation des modèles personnels.
2. L’administration et le stockage global n’ont pas été vérifiés avec un vrai
   compte administrateur. Le compte connecté est USER et les anciens credentials
   locaux d’administration sont refusés.
3. Les limites de la première campagne restent applicables : pas de test de
   charge prolongé, de restauration complète de sauvegarde, de panne globale,
   de nouvel envoi externe Slack/SMTP ni de déploiement d’une image API
   reconstruite à neuf. L’espace disque hôte observé était très occupé.
4. Les réponses IA restent probabilistes : les trois cas réussis ne prouvent pas
   l’absence d’hallucination pour toute question. L’erreur 502 initiale reste
   documentée et la comparaison inter-tâches est explicitement interdite dans
   le prompt.

Le navigateur est laissé connecté sur Copilot, avec le champ vide. Les candidats
QA sont arrêtés ; le déploiement Iris v1 de démonstration est conservé et le
monitoring automatique QA est désactivé.

Le [récapitulatif machine](production-review-2026-12-06.json) inclut cette revue,
les statuts détaillés et les limites, sans credentials.


### Ajout ultérieur : opérations confirmées du Copilot

Le Copilot LangChain dispose maintenant de `prepare_action` pour quatre opérations :
création d’une règle d’alerte pour un modèle, déploiement d’une version enregistrée,
arrêt et rollback vers une version précédente explicite. La proposition ne produit
aucun effet ; le bouton **Confirm execution** appelle une route authentifiée.
Les propositions expirent après dix minutes et sont liées au compte et au projet.
Les droits et l’état de la cible sont revérifiés à la confirmation. Les nouvelles
règles créées par cet outil utilisent uniquement les notifications internes.

Une entrée d’audit durable précède les effets externes. Rejouer le même jeton
renvoie le résultat enregistré, ou signale un traitement en cours/interrompu sans
réessayer. Après interruption, vérifier le dashboard avant de préparer une autre
opération : ce mécanisme garantit une tentative au maximum par jeton, pas une
transaction atomique entre PostgreSQL et Docker.

Validation : **23 tests backend ciblés**, **112 tests frontend**, compilation de
production et contrôle Ruff réussis. Les tests incluent une création réelle de
règle dans une base SQL isolée, l’isolation entre comptes, l’expiration, la
modification de la cible, la révocation des droits, le rejeu et les interruptions.
Les services Docker/rollback sont simulés dans ces nouveaux tests ; aucun nouveau
déploiement personnel, appel DeepSeek payant ou message Slack n’a été exécuté.
Le branchement des outils LangChain a également été invoqué hors ligne dans le
conteneur API, avec un modèle simulé ; les salutations n’exposent aucun outil.
L’entraînement et les modifications de fichiers restent des brouillons, sans
service d’exécution ajouté dans cette modification.
