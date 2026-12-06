<p align="center">
  <img src="docs/images/banner.svg" alt="ABYSSE — jeu de calcul mental Arcade Pop" width="100%">
</p>

<p align="center">
  <strong>Un jeu de calcul mental Arcade Pop, à jouer en solo ou en Duel en ligne (2 à 6 joueurs), en français ou en anglais.</strong><br>
  Développé par Samy avec l’aide de l’IA. Vos parties, records et préférences restent dans votre navigateur.
</p>

<p align="center">
  <a href="https://abysse-one.vercel.app"><strong>▶ Jouer en ligne</strong></a> ·
  <a href="docs/media/demo.mp4">Vidéo de démo (FR)</a> ·
  <a href="docs/media/demo-en.mp4">Demo video (EN)</a> ·
  <a href="#english">English</a>
</p>

## Sommaire

- [Aperçu](#aperçu)
- [Modes de jeu](#modes-de-jeu)
- [Fonctionnalités](#fonctionnalités)
- [Technologies](#technologies)
- [Installer et lancer](#installer-et-lancer)
- [Structure du projet](#structure-du-projet)
- [Duel en ligne : configuration et fonctionnement](#duel-en-ligne--configuration-et-fonctionnement)
- [État du projet et limites](#état-du-projet-et-limites)
- [English](#english)

## Aperçu

<p align="center">
  <img src="docs/media/abysse.gif" alt="Démo ABYSSE : Duel à deux joueurs, code et compte à rebours, calculs différents avec scores en direct, victoire de Samy et historique des réponses" width="420">
</p>

| Accueil « sonar » | Réglages du Chrono libre |
| :---: | :---: |
| <img src="docs/images/accueil.webp" alt="Accueil : logo ABYSSE, poulpe Octo au centre et cinq bulles de modes" width="420"> | <img src="docs/images/chrono-reglages.webp" alt="Choix des opérations et de la durée du Chrono libre" width="420"> |
| **Une partie en cours** | **Résultats et détail de la partie** |
| <img src="docs/images/chrono-partie.webp" alt="Partie Chrono libre : question, réponse en cours de saisie, combo et chrono" width="420"> | <img src="docs/images/resultats.webp" alt="Écran de fin : score, précision, meilleure série et historique des réponses" width="420"> |

<p align="center"><strong>Sur mobile (390 px)</strong></p>

| Accueil | Créer un Duel | Salle de Duel |
| :---: | :---: | :---: |
| <img src="docs/images/mobile-accueil.webp" alt="Accueil sur mobile" width="240"> | <img src="docs/images/mobile-duel-reglages.webp" alt="Réglages du Duel : opérations, durée, mêmes calculs ou calculs différents" width="240"> | <img src="docs/images/mobile-duel-salle.webp" alt="Salle de Duel avec code à 4 lettres et deux joueurs, Samy et Léa" width="240"> |

<sub>Captures réelles de la version locale (`npm run dev`), avec des données de démonstration. La salle de Duel a été capturée avec le transport mémoire de développement (`?duelTransport=memory`), pas avec Supabase.</sub>

<details>
<summary>Plus d’animations (Niveaux, Chrono libre, Défi du jour, thèmes, anglais)</summary>

<p align="center">
  <strong>Une partie en mode Niveaux</strong><br>
  <img src="docs/media/levels.webp" alt="Partie complète en mode Niveaux" width="720">
</p>

<p align="center">
  <strong>Chrono libre (60 s, multiplication activée)</strong><br>
  <img src="docs/media/time-attack.webp" alt="Réglage et partie en mode Chrono libre" width="720">
</p>

<table>
  <tr>
    <td align="center"><strong>Accueil et thèmes</strong><br><img src="docs/media/home.webp" alt="Accueil sonar et changement de thème" width="420"></td>
    <td align="center"><strong>Défi du jour</strong><br><img src="docs/media/daily.webp" alt="Partie mobile du défi du jour et historique" width="420"></td>
  </tr>
</table>

<p align="center">
  <strong>Sur mobile — interface en anglais</strong><br>
  <img src="docs/media/mobile-en.webp" alt="ABYSSE en anglais avec le détail d’une partie" width="300">
</p>

<p align="center">
  <strong>Duel en ligne</strong><br>
  <img src="docs/duel.gif" alt="Duel en ligne : deux joueurs, calculs lisibles, classement en direct et podium" width="720">
</p>

</details>

## Modes de jeu

```mermaid
flowchart LR
    A((Accueil sonar)) --> N[Niveaux<br/>6 niveaux · 3 vies]
    A --> C[Chrono libre<br/>30 s à 3 min]
    A --> D[Défi du jour<br/>20 questions]
    A --> V[Défier un ami<br/>Duel 2 à 6 joueurs]
    A --> R[Records et Succès]
    N --> F[Résultats + historique]
    C --> F
    D --> F
    V --> P[Classement en direct + podium]
```

| Mode | En bref |
| --- | --- |
| **Niveaux** | 6 niveaux, de **Facile** (12 s par question) à **Cauchemar** (5 s). **3 vies** ; le niveau monte toutes les 10 bonnes réponses. |
| **Chrono libre** | Choix des opérations (**+ − × ÷**) et de la durée (**30 s, 60 s, 2 min, 3 min**). **Passer** coûte **3 s**. |
| **Défi du jour** | **20 questions identiques pour tout le monde le même jour**, 3 vies. Seule une partie terminée compte. |
| **Duel en ligne** | 2 à 6 joueurs, code de salle à 4 lettres, **Mêmes calculs** ou **Calculs différents**, classement en direct. |

### Niveaux

- Vous avez **3 vies** ; une erreur ou un délai dépassé en coûte une. Le niveau augmente toutes les 10 bonnes réponses, jusqu’au niveau 6.
- Une bonne réponse rapporte **150 points** en moins de 3 secondes, **100** en moins de 6 secondes, sinon **50**. Le score final est multiplié selon le niveau de départ.

### Chrono libre

- Le chrono et le score restent toujours visibles. Une réponse juste passe immédiatement à la question suivante.
- **Passer** — ou la barre d’espace — coûte **3 secondes** ; la question reviendra après quelques questions, sans réduire le score.
- Les records sont conservés par durée et combinaison d’opérations ; les résultats indiquent aussi la précision, les questions passées et la meilleure série.

### Défi du jour

- La série progresse par quatre questions aux niveaux 2, 3, 4, 5 puis 6. Les points dépendent de la vitesse, comme en mode Niveaux.
- Une erreur ou un délai dépassé fait avancer la série et coûte une vie.
- Quitter en cours de route permet de réessayer. Le résultat peut être partagé.

### Duel en ligne (2 à 6 joueurs)

1. Depuis l’accueil, touchez la bulle **Défier un ami**, choisissez les opérations, la durée et le mode de calculs, puis appuyez sur **Créer la salle**.
2. Partagez le code de salle ou le lien avec 1 à 5 amis : ils ouvrent le lien ou saisissent le code puis appuient sur **Rejoindre**. Chacun choisit son pseudo et appuie sur **Je suis prêt**.
3. Le créateur lance la manche. Après le compte à rebours **3–2–1**, chacun répond à son rythme.
4. Le classement se met à jour en direct ; à la fin, le podium compare les scores. Le créateur peut lancer **Rejouer**.

Règles à retenir :

- **Passer** coûte **3 secondes**. À égalité de score, le Duel départage d’abord par le nombre d’erreurs, puis par le nombre de questions passées.
- Un joueur absent plus de **10 secondes** et qui ne revient pas avant la fin est déclaré **Abandon** et classé après les joueurs présents.
- Une arrivée en cours de manche participe à la manche suivante ; au-delà de **6 joueurs**, la salle est pleine.
- Recharger la page reprend la manche avec le même joueur et les réponses déjà enregistrées dans cette session.
- Les résultats du Duel sont séparés des records solo : ABYSSE conserve seulement un compteur de victoires, égalités et défaites.

## Fonctionnalités

- Interface en **français et en anglais**, langue mémorisée dans le navigateur.
- Design **Arcade Pop** : couleurs franches, cartes à contours épais et mascotte poulpe **Octo** en SVG.
- **Six thèmes** — Lagon, Corail, Nuit, Algue, Bonbon et Soleil — enregistrés sur cet appareil.
- Sons synthétisés (Web Audio) activables ou non, compte à rebours avant chaque partie et badges de combo.
- **Succès**, records et historique conservés localement ; partage du résultat quotidien.
- Modes solo jouables **sans compte ni service distant** ; seul le Duel utilise Supabase Realtime.
- Interface responsive et **pavé numérique tactile** avec bouton **Valider** ; animations désactivables avec le bouton dédié.
- Points affichés à chaque bonne réponse ; la barre de temps passe au rouge quand il reste peu de temps.
- La fenêtre « Quitter ? » met la partie en pause : le chrono s’arrête et la question est masquée.
- Chaque partie garde un **historique chronologique** des bonnes réponses, erreurs et calculs sans réponse, consultable dans les résultats et les records.

## Technologies

| Rôle | Outil |
| --- | --- |
| Interface | React 19 · TypeScript |
| Outil de build et serveur de dev | Vite |
| Tests | Vitest |
| Lint | oxlint |
| Duel en ligne | Supabase Realtime (`@supabase/supabase-js`, chargé à la demande) |
| Sons | Web Audio API |
| Police | Baloo 2 (`@fontsource/baloo-2`) |
| Sauvegarde | `localStorage` (solo) et `sessionStorage` (reprise d’un Duel) |

## Installer et lancer

Prérequis : [Node.js 20 ou une version ultérieure](https://nodejs.org/). Depuis la racine du projet :

```sh
npm install        # installe les dépendances
npm run dev        # lance le jeu sur http://localhost:5173
npm test           # lance les tests (Vitest, mode surveillance)
npx vitest run     # lance les tests une seule fois
npm run lint       # vérifie le code (oxlint)
npm run build      # vérifie les types puis crée la version de production dans dist/
npm run preview    # sert la version de production en local
```

Les modes solo fonctionnent tout de suite. Pour le Duel, voir la section suivante.

## Structure du projet

```text
abysse/
├── docs/
│   ├── images/     # bannière et captures d’écran du README
│   └── media/      # GIF, animations et vidéos de démo
├── public/         # favicon
└── src/
    ├── App.tsx       # navigation, état des parties et compte à rebours
    ├── components/   # contrôles, mascotte SVG, pavé numérique, historique
    ├── game/         # règles, génération, scores, succès, Duel et stockage local
    ├── i18n/         # dictionnaires français/anglais et contexte de langue
    ├── net/          # transports et contrôleur du Duel en ligne
    ├── screens/      # accueil, réglages, parties, résultats et salle de Duel
    └── styles/       # thèmes, mise en page et animations
```

```mermaid
flowchart TB
    UI["screens/ + components/<br/>(React)"] --> APP["App.tsx<br/>navigation et état"]
    APP --> GAME["game/<br/>règles, scores, succès"]
    APP --> I18N["i18n/<br/>FR / EN"]
    GAME --> LS[("localStorage<br/>records, préférences")]
    APP --> NET["net/duelController.ts"]
    NET --> SUPA["supabaseTransport.ts<br/>(production)"]
    NET --> BC["broadcastTransport.ts<br/>(dev : ?duelTransport=memory)"]
    SUPA --> RT[("Supabase Realtime<br/>canal duel:CODE")]
```

## Duel en ligne : configuration et fonctionnement

### Configurer Supabase

Créez un fichier `.env.local` à la racine (il est ignoré par Git ; ne mettez jamais de vraie clé dans le README ni dans Git) :

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

Dans le tableau de bord Supabase, activez Realtime et **Allow public access** pour les canaux utilisés par le Duel, puis relancez `npm run dev`. Pour le déploiement Vercel, renseignez les mêmes variables dans les paramètres d’environnement du projet puis redéployez.

**Sans Supabase**, en développement uniquement : ouvrez `http://localhost:5173/?duelTransport=memory` dans deux onglets. Ce mode utilise `BroadcastChannel` et n’existe pas en production. Sans ces variables et hors de ce mode, la bulle **Défier un ami** affiche « Duel indisponible ».

<details>
<summary>Comment fonctionne le Duel (détails techniques)</summary>

- Chaque salle utilise le canal Supabase Realtime `duel:CODE`. **Presence** indique les joueurs présents et leur état ; **Broadcast** transporte les messages de configuration, de synchronisation et de partie. Chaque joueur conserve dans `sessionStorage` un UUID stable par salle, associé à son pseudo.
- En mode **Mêmes calculs** (par défaut), le créateur partage les opérations, la durée et une graine (*seed*) commune ; `createDuelQuestions` utilise **mulberry32** pour générer les mêmes questions dans le même ordre. En mode **Calculs différents**, la graine de chaque joueur est dérivée de la graine de salle et de son identifiant par un hachage FNV-1a 32 bits ; chacun peut ainsi vérifier les réponses par rejeu avec `replayDuel`.
- L’équité reste comparable : opérations et distribution de difficulté identiques pour tous, mais pas les mêmes calculs en mode **Calculs différents**.
- Chaque invité mesure son décalage d’horloge avec cinq échanges ping/pong et prend la médiane des estimations. Les clients utilisent le même `startAt` ; les pings sont réessayés tant que la synchronisation n’est pas terminée.
- Chaque joueur diffuse ses propres événements (bonne réponse, erreur comptée ou passage). `replayDuel` reconstruit son score et son historique à partir de ces événements, au lieu de faire confiance au score annoncé. Les événements incohérents sont rejetés, un message ne peut mettre à jour que l’historique de son expéditeur, et les messages réservés à l’hôte sont filtrés.
- Les réponses locales sont conservées dans `sessionStorage` pour la reprise après rechargement, puis synchronisées avec les autres joueurs.
- `supabase-js` est chargé à la demande quand un Duel démarre : les parties solo n’ouvrent pas de canal Supabase et restent jouables hors ligne.

```mermaid
sequenceDiagram
    participant H as Hôte
    participant S as Supabase Realtime
    participant J as Invité
    H->>S: crée duel:CODE et publie sa présence
    J->>S: rejoint, publie sa présence et demande la configuration
    S-->>H: présence mise à jour
    H->>S: opérations, durée et seed
    J->>S: indique « Prêt » (Presence)
    S-->>H: tous les joueurs présents sont prêts
    H->>S: startAt commun
    J->>S: pings de synchronisation
    H-->>J: pongs et confirmation de démarrage
    H->>S: événements de réponse
    J->>S: événements de réponse
    S-->>H: événements de la manche
    S-->>J: événements de la manche
    H->>S: finish
    J->>S: finish
    S-->>H: scores rejoués et podium
    S-->>J: scores rejoués et podium
```

Fichiers principaux :

- `src/game/duel.ts` : génération déterministe, validation des événements et rejeu des scores.
- `src/net/duelTransport.ts` : contrats Presence/Broadcast et validation des messages.
- `src/net/supabaseTransport.ts` : adaptateur Supabase Realtime.
- `src/net/broadcastTransport.ts` et `src/net/memoryBus.ts` : transport local de développement et transport mémoire des tests.
- `src/net/duelController.ts` : salle, synchronisation, reprise, événements et résultats.
- `src/screens/DuelRoom.tsx` : lobby, classement, manche et podium.

</details>

## État du projet et limites

- **Projet personnel en développement** (version `0.0.0` dans `package.json`).
- **Pas de compte ni de serveur de scores** : records, succès et préférences sont stockés dans le navigateur ; ils disparaissent si vous videz les données du site et ne passent pas d’un appareil à l’autre.
- **Duel entre amis, pas de classement compétitif** : la validation se fait dans les navigateurs des joueurs, sans arbitre serveur.
- Le Duel demande un projet Supabase configuré (voir plus haut) ; le transport mémoire ne sert qu’en développement.
- Aucun fichier de licence n’est présent dans le dépôt pour l’instant.

## English

**ABYSSE — Arcade Pop** is a mental-math game developed by Samy with help from AI. Its solo modes run locally in the browser; optional online Duels (2–6 players) use Supabase Realtime. [**Play online**](https://abysse-one.vercel.app) · [Demo video](docs/media/demo-en.mp4)

- **Levels:** six levels, three lives, and speed-based scoring.
- **Time Attack:** choose operations and a 30–180 second timer; skipping costs 3 seconds and the question returns a few questions later.
- **Daily Challenge:** the same 20-question sequence for everyone each day; one completed run counts.
- **Online Duel:** create a room, share the 4-letter code or link, choose **Same questions** or **Different questions**, and follow the live ranking up to the podium. Ties are broken by fewer wrong answers, then fewer skipped questions; Duel results never change solo records.
- Six saved color themes (Lagoon, Coral, Night, Seaweed, Candy, Sunset), French/English interface, optional sounds and animations, and a chronological history of every game.

```sh
npm install
npm run dev        # http://localhost:5173
npx vitest run     # tests
npm run build      # production build
```

For Duels, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to `.env.local` (never commit real values) and enable Realtime **Allow public access**. In development only, `http://localhost:5173/?duelTransport=memory` (two tabs) runs a Duel without Supabase. There is no server-side arbiter: Duel is a friends mode, not a cheat-proof ranking.
