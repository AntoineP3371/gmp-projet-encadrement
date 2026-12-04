# Encadrement projet

Application de bureau (Electron) pour :

1. **Lire des agendas iCal** à partir de leur URL (le téléchargement passe par le
   processus Node de l'application : pas de blocage CORS). On peut aussi coller
   directement le contenu `.ics`.
2. **Afficher les agendas dans un planning en liste**, groupé par jour, filtrable
   par agenda / type / texte, exportable en CSV.
3. **Comparer les agendas** pour trouver les **périodes communes** — créneaux où
   tout le monde est libre, ou au contraire tous occupés — dans une fenêtre de
   travail paramétrable (jours + heures).
4. **Répartir les enseignants sur les séances de projet** : au moins un
   enseignant par séance de 4 h, uniquement quand il est libre, avec équilibrage
   de la charge et prise en compte de **périodes préférées (en mois)** par
   enseignant.

## Installation

```bash
cd projet-encadrement
npm install
npm start
```

Générer un exécutable :

```bash
npm run dist:win      # NSIS + portable (Windows)
npm run dist:mac      # dmg
npm run dist:linux    # AppImage
```

Le résultat est dans `dist/`.

## Notice utilisateur

Une notice d'utilisation destinée aux utilisateurs finaux (pas aux
développeurs) : [`docs/notice.pdf`](docs/notice.pdf), générée depuis
[`docs/notice.html`](docs/notice.html) par :

```bash
npm run notice      # -> docs/notice.pdf (rendu A4 via Electron)
```

## Utilisation

### 1. Onglet *Agendas*
Ajoutez chaque flux iCal : un **nom**, un **type** (*Enseignant* ou *Projet*) et
l'**URL**. Cliquez sur *Ajouter* : l'agenda est chargé immédiatement. La
**pastille de couleur** devant le nom est un **sélecteur de couleur** — cliquez
pour la changer ; le choix est mémorisé et se répercute partout (Planning,
Répartition, Calendrier, rapport PDF, exports).
La **plage analysée** (barre du haut, « Du … au … ») borne l'expansion des
événements récurrents — réglez-la sur la durée du projet (par défaut : mois
courant → +9 mois).

**Plusieurs agendas par encadrant (ou par projet)** : un encadrant ou un
projet suit rarement un seul calendrier (agenda personnel + agenda
d'établissement, par exemple). Dans sa carte, *+ ajouter un agenda* ajoute une
nouvelle URL (ou un nouveau contenu `.ics` collé) ; *retirer* en supprime une
(dès qu'il y en a plus d'une). Tous les événements de tous les agendas d'une
même carte sont fusionnés pour ce compte — le reste de l'application (planning,
disponibilités, affectation) n'y voit que du feu.

**Import en lot (Excel)** :
- *Télécharger le modèle Excel* produit un `.xlsx` avec les colonnes **Nom**,
  **Projet ou encadrant**, **Encadrement (total / partiel)**, **Heures totales**,
  **Heures encadrées**, **% séances encadrées**, **Adresse iCal 1**,
  **Adresse iCal 2**, **Adresse iCal 3** (+ une feuille *Notice*) — jusqu'à 3
  agendas par ligne ; d'autres colonnes numérotées (*Adresse iCal 4*, ...) sont
  aussi reconnues si besoin.
- *Importer un tableau (.xlsx)* lit un fichier rempli et crée les agendas. Une
  ligne dont le **nom** correspond à un agenda existant le met à jour : les
  adresses iCal qu'elle apporte et qui ne sont pas déjà enregistrées sont
  **ajoutées** à ses agendas existants (aucun n'est jamais retiré par un
  import). Les en-têtes sont reconnus de façon tolérante (accents, casse,
  quelques synonymes) ; les lignes douteuses sont importées mais listées en
  avertissement.

Les agendas importés restent **entièrement modifiables** dans cet onglet.

Partout dans l'application, encadrants et projets sont affichés **par ordre
alphabétique** (accents et casse ignorés, tri naturel des nombres) ; l'ordre
d'ajout est conservé en interne mais n'a aucune incidence.

*Supprimer tous les encadrants* / *Supprimer tous les projets* (au-dessus de
chaque liste, avec confirmation) vident d'un coup toute une catégorie —
pratique pour repartir d'une base propre. La suppression nettoie aussi les
réglages qui pointaient sur les agendas retirés (colonne dans la matrice
équipe/poids, périodes préférées, séances verrouillées).

Pour un agenda de type **Enseignant**, on peut saisir directement (sans passer
par l'Excel) des **indisponibilités récurrentes en demi-journées** : une ligne
par demi-journée (elles n'ont pas besoin d'être contiguës — p. ex. *lun. matin*
et *mar. après-midi*), chacune avec son **degré**. Les demi-journées vont de
*lun. matin* à *ven. après-midi*, coupure du midi à 12 h.
- **1 — à éviter** : l'affectation automatique n'y place une séance qu'en
  dernier recours, si aucun autre encadrant n'est possible ;
- **2 — bloqué** : aucune séance n'y est jamais placée automatiquement (comme
  une indisponibilité d'agenda). Un choix manuel reste possible mais est
  signalé « indispo (récurrent) ».

Pour un agenda de type **Projet**, on choisit son mode d'**encadrement** :
- *total* — chaque séance doit avoir un encadrant (défaut) ;
- *partiel* — des séances peuvent rester en autonomie. La cible d'heures *non*
  encadrées s'exprime au choix (champ *Répartition*) :
  - **en heures** : *heures totales* − *heures encadrées* ;
  - **en % de séances encadrées** : `X %` ⇒ `volume horaire × (1 − X/100)`.

  L'affectation automatique laissera volontairement ce volume d'heures sans
  encadrant, en commençant par les séances les plus difficiles à pourvoir ; les
  gaps qu'elle ne peut pas combler ne sont pas comptés comme un problème. Un
  poids dans la colonne *En autonomie* de la matrice l'emporte sur ce réglage.

### 2. Onglet *Planning (liste)*
Vue chronologique de tous les événements des agendas actifs. Filtres par type,
par agenda, recherche plein texte. Bouton *Exporter CSV*.

Un tableau **« Totaux par agenda »** donne, pour chaque agenda affiché : le nombre
d'événements, le nombre de **séances** et le total d'**heures**. Agenda enseignant :
séances de projet affectées et heures encadrées (avec la cible). Agenda projet : séances
et durée totale, dont heures encadrées, séances en autonomie et séances « à déplacer »
(non comptées), d'après l'affectation courante.
La colonne **« Heures "projet" »** donne, pour **tous** les agendas (enseignants comme projets),
la durée totale (et le nombre) des événements dont l'intitulé contient le mot « projet »
(sans tenir compte de la casse ni des accents ; « Projet_4h » compte), sur la plage de dates
courante. Les événements « journée entière » et les blocs plus longs que la durée max d'une
séance sont ignorés.

### 3. Onglet *Périodes communes*
Cochez ≥ 2 agendas — seuls les **agendas actifs** (onglet *Agendas*) sont proposés ;
désactiver un agenda le retire de la sélection — puis choisissez :
- *Créneaux libres communs* : moments où **aucun** des agendas n'a d'événement,
  dans la fenêtre horaire de travail ;
- *Créneaux occupés communs* : intersection des périodes occupées.

Réglez la recherche, puis *Calculer* (résultat groupé par jour + export CSV) :
- **plages horaires** : une ou plusieurs plages par jour (`+ ajouter une plage`,
  jusqu'à 4) — p. ex. `8 h–11 h` **et** `14 h–16 h 30`. Pas de la demi-heure
  (`14.5` = 14 h 30). Par défaut une seule plage `8 h–20 h` ;
- **durée du créneau** : `min` / `max` en heures (`0` = pas de limite). Le *max*
  **exclut** les créneaux plus longs (il ne les tronque pas) ;
- **jours** de la semaine (par défaut lun–ven).

L'en-tête du résultat rappelle les critères utilisés (jours · plages · durée).

### 4. Onglet *Affectation*

**Séances** = tous les événements (hors journée entière) des agendas de type
*Projet*. Chaque séance affiche sa durée ; un badge signale les durées qui
s'écartent de la durée cible.

**Bilan par projet** : un tableau récapitulatif, une ligne par projet (badge
*total* / *partiel*, + ligne *Total* si plusieurs projets). Il ne compte que les séances
**« marquées projet »** (intitulé contenant le mot « projet », casse et accents ignorés) :
- *Séances* et *Heures* : nombre et durée de ces séances (y compris celles « à déplacer ») ;
- *Séances encadrées* et *Heures encadrées* : séances qui ont au moins un encadrant
  (une séance compte une fois, quel que soit le nombre d'encadrants) ;
- *Heures en autonomie* : séances laissées sans encadrant ;
- *Heures non validées* : séances dont l'encadrement n'est pas coché « validé » (autonomie non
  validée comprise).
Les séances « à déplacer » ne figurent que dans *Séances* / *Heures*. Le même tableau est repris
dans le rapport PDF.

**Équipe par projet & poids des encadrants** : un tableau projets × enseignants,
plus une colonne **En autonomie**. Chaque case a une **coche** (« concerné par
le projet ») et un **poids relatif** (1 par défaut). Coche décochée = exclu du
projet. Aucune coche sur un projet = tous les enseignants éligibles, poids 1.

Les **poids définissent le nombre de séances** de chaque encadrant. Pour un
projet, la *part* de chacun = `poids / somme des poids du projet` (la colonne
*En autonomie* entre dans cette somme), appliquée au volume horaire du projet :
- part de l'encadrant × volume × *nombre cible d'encadrants* = sa **cible d'heures** ;
- part de *En autonomie* × volume = les **heures non encadrées** visées
  (équivalent, dans la matrice, du réglage *Heures totales / encadrées* de
  l'onglet Agendas — la matrice l'emporte si elle est renseignée).

Comme un encadrant présent sur plusieurs projets **cumule** une cible de chacun,
son total de séances croît avec le nombre de projets qu'il encadre et avec ses
poids. Le même barème compare donc les encadrants d'un projet entre eux, les
projets entre eux, et « avec ou en autonomie ».

Sous chaque case : `N aff.` (séances affectées) · `cible ≈` (d'après les poids) ·
`dispo : X compl. + Y part.` (séances où l'encadrant est libre). Le bloc
*Enseignants & périodes préférées* affiche pour chaque encadrant `n séances · h ·
cible ≈ k (H h)` avec un repère de cible sur la barre de charge, et — s'il est
sur plusieurs projets — le détail `Projet A — n séances (cible ≈ …)`.

Un encadrant non coché forcé à la main est signalé « hors équipe ».

**Équilibre des encadrants par projet** : un bloc de comparaison, une ligne par
encadrant concerné, **projet par projet**, recalculé à chaque affectation. Pour
chacun : `N séances · X h` (heures **réellement encadrées**, comptées à l'heure
près — une couverture partielle compte pour sa durée réelle, pas pour la séance
entière), une **barre** proportionnelle (aux heures par défaut, bascule
*heures ⇄ séances*) avec un trait vertical = **cible** d'après les poids, et
l'**écart à la cible** (`+3 h`, `−1`, `équilibré`). La ligne *en autonomie* est
incluse dans la comparaison ; l'en-tête de chaque projet rappelle le total, le
nombre de séances *à placer* / *à déplacer* et l'**écart max** entre encadrants.
Le choix *heures / séances* est mémorisé.

**Enseignants** = agendas de type *Enseignant*. Pour chacun :
- un **plafond d'heures** optionnel ;
- des **périodes préférées** : une ou plusieurs plages `mois de début → mois de
  fin`. Une séance qui tombe dans une plage préférée est prioritairement confiée
  à cet enseignant.

**Bouton *Affecter automatiquement*** : lance l'algorithme.

Réglages (valeurs par défaut, réglables dans *Réglages*) :

| Paramètre | Défaut | Rôle |
|---|---|---|
| Nombre cible d'encadrants par séance | 1 | nombre d'encadrants visé par séance |
| Nombre minimum d'encadrants par séance | 1 | en-dessous → séance « manque » (rouge), sauf séance en autonomie ou projet en encadrement partiel |
| Durée cible (h) | 4 | badge « ≠4h » + calcul « X h sur 4 h » de disponibilité |
| Durée max d'une séance (h) | 12 | au-delà, l'événement du projet n'est pas une séance (écarte les blocs « vacances » / multi-jours de Pronote) |
| Poids préférence | 1 | force donnée à une période préférée dans le score |
| Respecter le plafond | non | si activé, ne dépasse jamais le plafond d'un enseignant |
| Journée entière = indispo | oui | un événement « journée entière » rend l'enseignant indisponible |

Un panneau dépliable *« À quoi servent ces réglages ? »* reprend ces explications
dans l'onglet.

**Algorithme** (glouton, deux tiers de disponibilité) :
1. Les affectations **verrouillées** (choisies à la main) sont posées d'abord et
   jamais déplacées.
2. **Séances en autonomie** : celles déclarées à la main, plus — pour un projet
   en encadrement *partiel* — assez de séances pour atteindre son quota d'heures
   non encadrées (les plus difficiles à pourvoir puis les plus tardives d'abord).
   Elles sont retirées de la file d'affectation.
3. Séances restantes traitées dans l'ordre chronologique. Pour chacune, on retient
   les encadrants **membres de l'équipe** ayant **au moins une partie** du
   créneau libre (agenda + séances déjà affectées), et sous leur plafond si
   l'option est active.
4. On remplit d'abord avec les encadrants **libres sur toute la séance** ; on ne
   se rabat sur un encadrant **partiellement** disponible que si aucun encadrant
   pleinement disponible ne reste.
5. Dans le tiers retenu, on prend l'encadrant au meilleur score
   `poids_préférence × (période préférée ? 1 : 0) × durée_cible + (cible d'heures
   de l'encadrant − heures déjà affectées)` : à égalité de préférence, celui qui
   est le **plus loin sous sa cible** (donc, à la longue, une répartition
   proportionnelle aux poids).
6. Passe de rééquilibrage : on transfère une séance non verrouillée de
   l'encadrant le plus **au-dessus** de sa cible vers le plus **en-dessous**,
   tant que cela rapproche les deux de leurs cibles.
7. Une séance qu'aucun encadrant ne peut prendre est comptée « manque » (rouge)
   pour un projet en encadrement *total*, et « en autonomie » (neutre) pour un
   projet en encadrement *partiel*.

**Déclarer une séance en autonomie** : dans la colonne *Encadrant(s)*, la case
*« séance en autonomie »* vide les encadrants de la séance et la sort du calcul
(fond hachuré gris, statut neutre « en autonomie », non comptée en « manque »).
Décocher la case, ou choisir un encadrant dans le menu, la réintègre. C'est une
option à part entière de l'algorithme : les projets en encadrement partiel en
produisent automatiquement pour tenir leur quota d'heures non encadrées.

**Répartition des séances** — trois vues, sélecteur *Vue :* en haut du bloc :
- **Par séance** : toutes les séances dans l'ordre chronologique (vue éditable) ;
- **Par projet** : mêmes lignes, groupées sous un en-tête par projet (éditable) ;
- **Par encadrant** : pour chaque encadrant, un récapitulatif **par projet**
  (`Projet A — n séances · X h`), sa cible d'après les poids, puis la liste de ses
  séances avec sa couverture (complète / partielle) — synthèse en lecture seule.

Chaque date est précédée du **nom du jour** et suivie du **numéro de semaine
ISO** (`ven. 18/09/2026 · S38`) — même format dans le rapport PDF et les
exports CSV / ICS. Sous le titre :
- des **boutons *Projets :*** pour n'afficher que certains projets (+ *tous* /
  *aucun*) — ce choix commande aussi l'*Export PDF (projets visibles)* ;
- une case **« seulement les séances à arbitrer (aucun encadrant pleinement disponible) »** :
  ne garde que les séances où aucun encadrant éligible n'est libre sur toute la
  durée (celles à arbitrer en priorité).

**Séance à déplacer** : le bouton *à déplacer* (colonne *Séance*) met la séance
**de côté** — l'affectation automatique l'ignore complètement (aucun encadrant
placé, pas comptée dans « manque encadrant »). Elle **reste visible dans tous
les bilans** (bilan par projet, bilan par séance, répartition par encadrant,
séances par projet — à l'écran comme dans le rapport PDF), marquée *à
déplacer*, mais **ne compte pas** : ni comme séance couverte, ni dans les
*Heures affectées*, ni dans le **total de séances / d'heures de chaque
encadrant**. Elle est incluse dans le décompte *Séances* du projet, avec un
rappel « dont N à déplacer ». Recliquer la réintègre ; les choix manuels
éventuels sont conservés.

**Commentaire par séance** : sous le nom de la séance, une zone de texte libre
enregistre une note (auto-sauvegardée, elle grandit avec le texte). Le
commentaire est repris dans le rapport PDF (`💬 …` sous la séance) et dans les
exports CSV / ICS.

**Autre encadrant (hors liste)** : le champ *autre encadrant* (colonne
*Encadrant(s)*) note quelqu'un qui n'a pas d'agenda dans l'application (vacataire,
intervenant extérieur…). Il **compte pour un encadrant** vis-à-vis du minimum et
de la cible : la séance n'est alors plus « manque » et l'affectation automatique
n'y place personne d'office. Il apparaît en gris « (hors liste) » dans la
Répartition, le rapport et les exports.

**Autonomie validée** : sur une séance en autonomie, le bouton *valider l'autonomie*
(Affectation et Calendrier) la fige comme telle (elle n'est plus modifiée par un
recalcul) et la compte comme **couverte** et **validée** dans les décomptes ; elle reste
comptée dans les heures et séances « en autonomie » du projet. Ajouter un encadrant ou
décocher l'autonomie lève la validation.

**Encadrement validé** : le bouton *encadrement validé* (colonne *Encadrant(s)*)
**fige** la séance sur ses encadrants du moment. Une séance validée :
- garde exactement ses encadrants au prochain *Affecter automatiquement* **et
  après une mise à jour des agendas** (les encadrants sont verrouillés
  individuellement, la séance est ré-ensemencée à l'identique) ;
- n'est jamais comptée « manque », même sous le minimum ;
- s'affiche sur fond vert, statut *validé*, dans la Répartition et le rapport.

**Encadrement assuré par l'agenda** : quand un encadrant affecté a la séance dans son agenda,
la colonne *Disponibilités* (Affectation, bloc du Calendrier, rapport PDF) indique
« ✓ encadrement assuré : NOM (dans son agenda) » au lieu de « aucun encadrant éligible
disponible » (cet encadrant est forcément occupé sur le créneau puisqu'il y est déjà).

**Modifier l'équipe de la séance** (ajouter, retirer ou remplacer un encadrant — dans
Affectation comme dans Calendrier —, ou saisir un « autre encadrant ») **retire la coche
« encadrement validé »** : il faut revalider.

**Sauvegarde** : le projet (agendas, réglages, toutes les affectations validées ou non) est
enregistré automatiquement dans `%APPDATA%\Encadrement projet\project.json`, y compris le
dernier changement à la fermeture de la fenêtre ; *Exporter* écrit la même chose
(`scheduling.assignments` = toutes les affectations). Le test e2e (`npx electron . --smoke`) utilise
un dossier de données temporaire et ne touche plus au vrai projet ; si un état vide venait
à remplacer un projet non vide, l'ancien est gardé dans `project.avant-effacement.json`.

Recliquer le bouton lève le blocage. À un niveau plus fin, chaque encadrant
d'une séance porte un bouton `○` / `✓` qui **verrouille ce seul encadrant** (même
effet qu'un choix manuel : conservé au prochain calcul) sans figer toute la
séance.

Fond de ligne (vues *Par séance* / *Par projet*) :
- **rouge** : séance sous le minimum, ou un encadrant affecté totalement
  indisponible sur le créneau ;
- **orange** : un encadrant affecté n'est disponible que sur une partie de la
  séance, ou est hors équipe ;
- **bleu** : au moins **deux** encadrants éligibles sont libres sur **toute** la
  séance → un choix est possible ;
- **hachuré gris** : séance en autonomie (déclarée, ou encadrement partiel).

Colonne **Disponibilités** : pour chaque encadrant éligible ayant du temps libre
sur le créneau, `nom — X h` (avec sa pastille de couleur ; ⚠ = disponibilité
partielle), du plus disponible au moins disponible. Pour un encadrant seulement
partiellement disponible **ou** totalement écarté, le **motif** est indiqué :
`occupé : <autre projet> — <séance> HH:MM–HH:MM` (conflit inter-projets),
`agenda : <intitulé de l'événement>` ou `indisponible récurrent (demi-journée)`.
Les encadrants éligibles mais bloqués sont listés en fin de cellule
(`non dispo : Nom (motif), …`).

> **Deux projets, une séance simultanée, un encadrant commun** : l'affectation
> automatique place l'encadrant sur la séance **traitée en premier** (ordre
> chronologique ; à heure égale, ordre alphabétique du projet). Il est ensuite
> traité comme occupé pour la séance concurrente de l'autre projet — il n'y
> apparaît plus, et le motif `occupé : <projet> — …` l'explique. Ce n'est pas un
> arbitrage entre les besoins des deux projets : c'est « premier arrivé ».

**Changer / ajouter un encadrant** : dans la colonne *Encadrant(s)*, chaque
encadrant proposé (précédé de sa **pastille de couleur**) est un menu déroulant —
on y choisit un autre enseignant (`★` = période préférée, `— indispo` = aucun
créneau libre, `— X h seulement` = disponibilité partielle, `— hors équipe`) ou
*« — retirer — »*. Le menu *+ ajouter un encadrant…* en ajoute un second. Toute
modification manuelle est verrouillée et survit au prochain *Affecter
automatiquement*.

**Séance déjà dans l'agenda d'un encadrant** : elle lui est **affectée
automatiquement** (et verrouillée) dès que son agenda la contient — au chargement des
agendas, à l'ouverture d'*Affectation* / *Calendrier* et à *Affecter automatiquement*.
L'agenda de l'encadrant fait foi : une séance déclarée *en autonomie* (validée ou non) qui figure
dans son agenda **redevient encadrée** (l'encadrant est sélectionné, y compris dans le menu *+ ajouter…*
où il est annoté « dans son agenda »). Sont ignorées les séances *à déplacer* et les
encadrants **retirés à la main** — ou les séances que vous **déclarez volontairement
en autonomie** (ré-ajoutez l'encadrant pour annuler ; *Tout effacer* réinitialise
ces retraits). Quand un encadrant affecté a, dans son propre agenda, un événement qui **correspond à la séance**,
son **nom est surligné en vert foncé** (`✓ dans son agenda`) et un badge
*agenda ✓* apparaît dans *Statut*. Cet événement d'agenda n'est alors **pas
compté comme un conflit** : la ligne ne passe pas en rouge et le statut n'indique
pas « indispo » pour ce seul motif. « Correspond » exige **les deux** conditions :
- **intitulés compatibles** : les deux libellés sont découpés sur les tirets
  (`-` `–` `—`…) ; les segments du **plus court** doivent **tous** se retrouver
  dans l'autre (au moins deux en commun), quel que soit leur ordre, casse et
  espaces superflus ignorés. Côté projet le libellé est souvent plus riche
  (salle, enseignants ajoutés en fin) que la version qui figure dans l'agenda de
  l'enseignant. Ex. la séance `S3:4 - P4 - SAE 2A - Projet_4h - M. X, M. Y`
  correspond à l'événement d'agenda `SAE 2A - Projet_4h - S3:4 - P4` ;
- **recouvrement horaire** : les deux créneaux se chevauchent.

**Exports** :
- *Export PDF* : un rapport **daté et horodaté** (« Édité le … »), en couleurs
  (bandeaux de section, statuts vert / orange / rouge / gris, pastille de couleur
  par agenda). Contenu : plage de dates, KPI, *Bilan par projet*, *Bilan par
  séance* (une ligne par séance, toutes dates confondues, avec les mêmes
  colonnes que la vue *Par séance* de l'application — dont les
  **disponibilités de tous les encadrants éligibles**, pas seulement de ceux
  affectés), puis *Répartition par encadrant* (séances et heures par projet,
  détail de chaque séance) et *Séances par projet*. Ces deux dernières
  sections affichent **une page par encadrant et une page par projet** (saut
  de page automatique entre chacun, pratique pour distribuer une feuille par
  personne ou par projet). Pour une séance **partiellement encadrée**, le
  rapport précise les **créneaux réellement couverts** (ex.
  `Durand (15:00–17:00)`, et `2 h · 15:00–17:00` dans le détail encadrant). La
  colonne *Disponibilités* du *Bilan par séance* reprend aussi les **motifs**
  d'indisponibilité (voir plus haut). Rendu via une fenêtre Electron hors écran
  (`printToPDF`, A4).
- *Export PDF (projets visibles)* : le même rapport, **limité aux projets cochés**
  dans *Répartition des séances* — pratique pour éditer le bilan d'un seul projet.
- *Export CSV* : le tableau des affectations, avec les colonnes *Autre
  encadrant*, *Statut* (dont `A DEPLACER` / `VALIDE`), *Commentaire* et
  *Disponibilités* ; la date porte le nom du jour et le numéro de semaine.
- *Export ICS* : un événement par séance, encadrants (dont l'« autre encadrant »)
  dans le titre, commentaire éventuel dans la description.

Dans la table des séances à l'écran, une disponibilité partielle affiche aussi
ses créneaux (`13:00–15:00`) sous le menu de l'encadrant et dans la colonne
*Disponibilités*.

### 5. Onglet *Calendrier*

Une **grille demi-journées × semaines** : une colonne par semaine ISO de la plage
analysée, **une ligne par demi-journée** (`lun. matin` → `ven. après-midi`,
coupure du midi à 12 h ; une séance à cheval sur midi est rangée dans sa
demi-journée **principale**). Chaque colonne est un petit agenda de la semaine.

- **Portée** : les projets cochés (mêmes boutons *Projets :* que la Répartition),
  **et** les encadrants cochés (boutons *Encadrants :*, + *tous* / *aucun*) — ne
  garder qu'un ou plusieurs encadrants affiche **leur calendrier personnel**
  (une séance apparaît si l'un des encadrants cochés y est affecté). Les deux
  filtres se combinent et sont mémorisés. **En autonomie (n)** se coche / décoche
  **comme un encadrant** (pastille grise), de même que **Non affecté (n)** : les séances
  **sans aucun encadrant affecté** et pas en autonomie (encadrement à faire / non validé ;
  sur un projet en encadrement *partiel*, une séance sans encadrant compte comme
  *en autonomie*). Par défaut (*tous*), **toutes les séances des projets cochés** sont
  affichées ; un ancien filtre enregistré par une version précédente est abandonné.
  Depuis *tous*, un **clic sur un encadrant l'isole** (on ne voit que ses séances, aucune
  séance en autonomie) ; ensuite chaque clic ajoute ou retire un encadrant. **Ctrl/Maj +
  clic** depuis *tous* le décoche seulement. Même principe pour *En autonomie* (seul,
  il n'affiche que ces séances) ; *tous* rétablit l'affichage complet.
- **Colonnes** : toutes les semaines de la plage. Le bouton *Semaines affichées*
  (cases à cocher) et le **×** sur chaque en-tête permettent d'en **masquer** ;
  *tout afficher* les remet. Le choix est mémorisé.
- **Couleur d'une case** : celle du ou des **encadrants affectés**. Avec plusieurs
  encadrants, la largeur de la case est **partagée en bandes** de leurs couleurs
  (liseré en haut + fond teinté) ; une séance **en autonomie** est **grise**
  (hachurée). Le **statut** se lit sur le **bord gauche** (validé vert · manque/
  indispo rouge · partiel/hors équipe orange · plusieurs encadrants dispos bleu)
  et dans l'étiquette de la case.
- Deux séances la même demi-journée → blocs **côte à côte**.

**Contenu d'un bloc** : la séance (pastille projet + intitulé), la **salle** et
l'**horaire** ; les **encadrants disponibles** (⚠ = partiel, « à éviter » signalé)
et, en fin de ligne, les **indisponibles avec la raison en survol** (`occupé : …`,
`agenda : …`, `indisponible récurrent`). En dessous, **on édite sur place**
(répercuté dans l'onglet *Affectation*) :
- **chips des encadrants affectés**, colorées avec la couleur de l'encadrant
  (fond teinté + liseré) pour les repérer d'un coup d'œil, avec un **×** pour
  retirer, et un menu *+ encadrant…* pour en ajouter ;
- bouton **valider** = *encadrement validé* (fige les encadrants) ;
- bouton **en autonomie** = séance laissée sans encadrant.

**Défilement** : l'en-tête (titre, filtres, légende) reste toujours visible ; une **barre de
défilement horizontale permanente** est placée juste au-dessus des colonnes de semaines
(Maj + molette ou molette horizontale fonctionnent aussi) ; seule la grille défile
verticalement, et l'en-tête de chaque semaine y reste collé en haut.

**Export de l'affichage en tableau** : *Exporter CSV* et *Exporter PDF* (en-tête de l'onglet)
produisent un tableau avec **une ligne par demi-journée** (lun. matin … ven. après-midi) et
**une colonne par semaine** (S36, S37…), d'après les filtres courants (projets, encadrants,
semaines affichées). Chaque case contient **la date** (`lun. 14 sept.`) puis, par séance,
**le ou les encadrants** (`Dupont + Martin`) ou **autonomie** (aussi `non affecté` / `à déplacer` ;
le nom du projet est ajouté s'il y en a plusieurs). Le PDF est en A4 paysage, 7 semaines par page,
avec la pastille de couleur de chaque encadrant et ✓ pour les séances validées.

Le Calendrier est **strictement cohérent avec l'Affectation** : un encadrant
dont l'agenda contient déjà la séance porte le même badge *agenda ✓* et la même
absence de conflit dans les deux vues ; une séance **« à déplacer »** s'y affiche
réduite (pas d'édition d'encadrant, juste le bouton pour la réintégrer), comme
dans la Répartition.

### 6. Onglet *Assistant*

Un assistant **100 % local** (aucune donnée envoyée à un service tiers, pas de
clé API). Il ne comprend pas le langage libre : il reconnaît **un ou deux noms
d'encadrant** (tels qu'écrits dans les agendas) **+ une intention** parmi :

| Question | Réponse |
|---|---|
| « séances où *Dupont* peut remplacer *Martin* » | les séances de Martin où Dupont est éligible et libre (toute la séance / partielle avec créneaux / indisponible), avec un bouton **Remplacer** par ligne |
| « rééquilibrer les heures entre *Dupont* et *Martin* » | une proposition de transferts (séances du plus chargé que l'autre peut prendre, pleinement libre), heures avant / après, bouton **Appliquer** |
| « créneaux libres communs de *Dupont* et *Martin* » | l'intersection de leurs disponibilités dans la fenêtre de travail |
| « charge de *Dupont* » / « charge » | heures affectées vs cible (poids), écart |
| « qui est libre le 12/11 après-midi ? » | disponibilités des encadrants à une date (matin / après-midi / soir / journée) |

Les échanges restent affichés (style conversation) et sont sauvegardés avec le
projet ; *Effacer* vide l'historique. Les actions *Remplacer* / *Appliquer*
modifient les affectations (verrouillées) directement.

## Persistance

Le projet (agendas, événements chargés, réglages, périodes préférées,
affectations verrouillées) est sauvegardé automatiquement dans le dossier
`userData` d'Electron. *Exporter* / *Importer* permettent d'échanger un fichier
`.json` autonome.

## Vérification

- `npm test` (`node scripts/smoke.js`) : 147 assertions sur l'arithmétique
  d'intervalles (dont plusieurs plages horaires par jour, demi-heures), le
  parsing iCal (fuseaux, RRULE, journée entière, filtrage par
  plage, style Pronote sans VTIMEZONE en UTC pur), le filtrage des séances
  (journée entière / blocs multi-jours écartés via *durée max*), l'algorithme
  d'affectation (répartition proportionnelle aux poids, poids « sans
  encadrant », cumul multi-projets, disponibilité partielle, encadrement
  partiel en heures ou en %, séances en autonomie, séances « à déplacer »
  visibles dans les bilans mais hors décompte des heures / séances par
  encadrant, « encadrement validé » figé après recalcul, « autre encadrant »
  hors liste,
  indisponibilités récurrentes en demi-journées), la reconnaissance des
  noms de l'Assistant (homonymes, limites de mot), la migration d'état et le
  modèle / l'import Excel (dont les colonnes *Adresse iCal 1/2/3* — plusieurs
  agendas par ligne).
- `npm run smoke` (`electron . --smoke`) : lance l'app sans fenêtre visible,
  charge les agendas d'exemple via l'IPC réel, exécute une affectation
  automatique, un calcul de périodes communes (plusieurs plages horaires +
  filtre durée), un export PDF, l'ajout / retrait d'un second agenda iCal sur un
  encadrant, l'onglet *Calendrier* (grille rendue, filtre *Encadrants :* qui
  réduit la grille au calendrier d'un encadrant, ajout d'un encadrant /
  validation / mise en autonomie répercutés dans l'onglet Affectation, séance
  « à déplacer » affichée réduite, agenda ✓ cohérent avec l'Affectation,
  masquage d'une semaine, couleur d'un encadrant changée dans Agendas et
  répercutée dans le Calendrier), et les 5 intentions de l'Assistant, et quitte
  avec le code 0 si aucune erreur JS n'est survenue. Le scénario vit dans
  `scripts/smoke-e2e.js`, à l'écart de `main.js`.

**Testé sur de vrais flux Pronote** (IUT) : agendas enseignants et projet réels
— parsing correct (Pronote émet des horaires UTC sans `VTIMEZONE`), affectation
19/19 séances en ~25 ms. Les flux Pronote incluent des blocs « vacances »
multi-jours (jusqu'à 29 jours) en évènements horodatés non journée-entière :
d'où le réglage *Durée max d'une séance* (12 h par défaut, onglet Affectation)
qui les écarte automatiquement des séances.

## Structure

```
main.js                 processus principal : IPC, dialogues fichiers, fenêtre (+ mode --smoke)
lib/ical.js             téléchargement + parsing iCal (ical.js) — module Node testable seul
lib/xlsx.js             modèle + import du tableau d'agendas (exceljs) — module Node testable seul
scripts/smoke-e2e.js    scénario du mode --smoke (isolé de main.js)
preload.js              pont contextIsolation -> window.api
renderer/
  index.html            coquille + ordre de chargement des scripts
  styles.css
  app.js                store, helpers, navigation, chargement des agendas
  boot.js
  lib/
    freebusy.js         arithmétique d'intervalles (union, intersection, complément, fenêtre de travail)
    scheduler.js        run() (affectation) + evaluate() (recalcul après édition manuelle)
    ics-export.js       sérialisation CSV / ICS
  views/
    sources.js          onglet Agendas (+ import Excel)
    planning.js         onglet Planning (liste)
    common.js           onglet Périodes communes
    scheduling.js       onglet Affectation (équipes/poids, répartition, exports CSV/ICS/PDF)
    calendar.js         onglet Calendrier (grille demi-journées × semaines, édition en ligne)
    assistant.js        onglet Assistant (questions d'organisation, local)
```
