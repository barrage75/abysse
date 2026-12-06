# ABYSSE — Arcade Pop

<p align="center">
  <img src="docs/media/abysse.gif" alt="Démo ABYSSE : Duel à deux joueurs, code et compte à rebours, calculs différents avec scores en direct, victoire de Samy et historique des réponses" width="420">
</p>

Un jeu de calcul mental Arcade Pop développé par Samy avec l’aide de l’IA, à jouer en solo ou en Duel en ligne, en français ou en anglais. Choisissez parmi six thèmes de couleur ; vos parties, records et préférences restent dans votre navigateur.

Jouer en ligne : <https://abysse-one.vercel.app>

## Aperçu

<p align="center">
  <strong>Une partie en mode Niveaux</strong> — calculs, points et historique détaillé des réponses<br>
  <img src="docs/media/levels.webp" alt="Partie complète en mode Niveaux" width="720">
</p>

<p align="center">
  <strong>Chrono libre (60 s, multiplication activée)</strong><br>
  <img src="docs/media/time-attack.webp" alt="Réglage et partie en mode Chrono libre" width="720">
</p>

<p align="center"><a href="docs/media/demo.mp4">▶ Voir la vidéo de démo complète (40 s)</a></p>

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

## Modes de jeu

### Duel en ligne (2 à 6 joueurs)

<p align="center">
  <img src="docs/duel.gif" alt="Duel en ligne : deux joueurs, calculs lisibles, classement en direct et podium" width="720">
</p>

[**Jouer en ligne**](https://abysse-one.vercel.app)

Le Duel transforme **Chrono libre** en partie multijoueur : l’hôte choisit **Mêmes calculs** ou **Calculs différents**, et le classement évolue au fil des réponses.

#### Comment jouer

1. Depuis l’accueil, touchez la bulle **Défier un ami**, choisissez les opérations, la durée et le mode de calculs, puis appuyez sur **Créer la salle**. Vos amis ouvrent le lien partagé ou saisissent le code à 4 lettres et appuient sur **Rejoindre**.
2. Partagez le code de salle ou le lien avec 1 à 5 amis ; chacun choisit son pseudo et appuie sur **Prêt**.
3. Le créateur lance la manche. Après le compte à rebours **3–2–1**, chacun répond aux calculs du mode choisi, à son rythme.
4. Le classement se met à jour en direct ; à la fin, le podium compare les scores. Le créateur peut lancer **Rejouer**.

Règles à retenir :

- **Passer** coûte **3 secondes**. À égalité de score, le Duel départage d’abord par le nombre d’erreurs, puis par le nombre de questions passées.
- Un joueur absent plus de **10 secondes** et qui ne revient pas avant la fin est déclaré **Abandon** et classé après les joueurs présents.
- Une arrivée en cours de manche participe à la manche suivante ; au-delà de **6 joueurs**, la salle est pleine.
- Recharger la page reprend la manche avec le même joueur et les réponses déjà enregistrées dans cette session.
- Les résultats du Duel sont séparés des records solo : ABYSSE conserve seulement un compteur de victoires, égalités et défaites, sans modifier les records de Chrono libre.

#### Comment ça fonctionne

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

Cette validation améliore la cohérence des clients, mais il n’y a pas d’arbitre serveur : le Duel est un mode entre amis, pas un classement compétitif inviolable.

#### Architecture et fichiers

- `src/game/duel.ts` : génération déterministe, validation des événements et rejeu des scores.
- `src/net/duelTransport.ts` : contrats Presence/Broadcast et validation des messages.
- `src/net/supabaseTransport.ts` : adaptateur Supabase Realtime.
- `src/net/broadcastTransport.ts` et `src/net/memoryBus.ts` : transport local de développement et transport mémoire des tests.
- `src/net/duelController.ts` : salle, synchronisation, reprise, événements et résultats.
- `src/screens/DuelRoom.tsx` : lobby, classement, manche et podium.

#### Lancer en local ou déployer

Pour utiliser Supabase en local, créez un fichier `.env.local` (ne mettez jamais de vraie clé dans le README ni dans Git) :

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

Dans le tableau de bord Supabase, activez Realtime et **Allow public access** pour les canaux utilisés par le Duel. Puis lancez le projet :

```sh
npm install
npm run dev
npx vitest run
```

Pour tester sans Supabase en développement, ouvrez `http://localhost:5173/?duelTransport=memory` dans deux onglets ; ce mode utilise `BroadcastChannel` et n’existe pas en production. Pour le déploiement Vercel, renseignez les mêmes variables dans les paramètres d’environnement du projet puis redéployez.

### Niveaux

- Choisissez l’un des six niveaux : de **Facile** (12 secondes par question) à **Cauchemar** (5 secondes).
- Vous avez **3 vies** ; une erreur ou un délai dépassé en coûte une. Le niveau augmente toutes les 10 bonnes réponses, jusqu’au niveau 6.
- Une bonne réponse rapporte **150 points** en moins de 3 secondes, **100** en moins de 6 secondes, sinon **50**. Le score final est multiplié selon le niveau de départ.

### Chrono libre

- Choisissez les opérations (**+**, **−**, **×**, **÷**) et une durée de **30, 60, 120 ou 180 secondes** ; le chrono et le score restent toujours visibles.
- Une réponse juste passe immédiatement à la question suivante. **Passer** — ou la barre d’espace — coûte **3 secondes** ; la question reviendra après quelques questions, sans réduire le score.
- Les records sont conservés par durée et combinaison d’opérations ; les résultats indiquent aussi la précision, les questions passées et la meilleure série.

### Défi du jour

- Répondez à **20 questions identiques pour tout le monde le même jour**, avec 3 vies. La série progresse par quatre questions aux niveaux 2, 3, 4, 5 puis 6.
- Les points dépendent de la vitesse, comme en mode Niveaux. Une erreur ou un délai dépassé fait avancer la série et coûte une vie.
- Seule une partie **terminée** est comptée pour la journée : quitter en cours de route permet de réessayer. Le résultat peut être partagé.

## Fonctionnalités

- Interface en français et en anglais, avec langue mémorisée dans le navigateur.
- Nouveau design Arcade Pop : couleurs franches, cartes à contours épais et mascotte poulpe en SVG.
- Six thèmes — Lagon, Corail, Nuit, Algue, Bonbon et Soleil — enregistrés sur cet appareil.
- Sons synthétisés activables ou non, compte à rebours avant chaque partie et badges de combo.
- Succès, records et historique conservés localement ; partage du résultat quotidien.
- Les modes solo se jouent sans compte ni service distant ; le Duel en ligne utilise Supabase Realtime. Les records solo et préférences restent dans le navigateur.
- Interface responsive et pavé numérique tactile avec bouton **Valider** ; animations activées par défaut, désactivables avec le bouton dédié.
- Les points gagnés s’affichent à chaque bonne réponse et la barre de temps passe au rouge quand il reste peu de temps.
- La fenêtre « Quitter ? » met la partie en pause : le chrono s’arrête et la question est masquée.
- Chaque partie conserve un historique chronologique des bonnes réponses, erreurs et calculs sans réponse, consultable dans les résultats et les records.

## Lancer le jeu

Installez [Node.js 20 ou une version ultérieure](https://nodejs.org/), puis depuis la racine du projet :

```sh
npm install
npm run dev
npm run build
npm test
```

## Structure du projet

```text
src/
├── App.tsx       # navigation, état des parties et compte à rebours
├── components/   # contrôles, mascotte SVG et composants réutilisables
├── game/         # règles, génération, scores, succès et stockage local
├── i18n/         # dictionnaires français/anglais et contexte de langue
├── screens/      # accueil, réglages, parties et résultats
└── styles/       # thèmes, mise en page et animations
```

## Technologies

React · TypeScript · Vite · Vitest · Supabase Realtime · Web Audio API · Baloo 2

## English

**ABYSSE — Arcade Pop** is a mental-math game developed by Samy with help from AI. Its solo modes run locally; optional online Duels use Supabase Realtime. Customize its bold colors, thick card outlines, and SVG octopus with six saved themes.

- **Levels:** six levels, three lives, and speed-based scoring.
- **Time Attack:** choose operations and a 30–180 second timer; skipping costs 3 seconds and the question returns a few questions later.
- **Daily Challenge:** the same 20-question sequence for everyone each day; one completed run counts.
- Animations are on by default and can be turned off with the motion button.
- Choose Lagon, Corail, Nuit, Algue, Bonbon, or Soleil; the selected theme is saved on this device.
- Each game keeps a chronological history of correct, wrong, and unanswered questions, available in results and Records.
- Points pop up after each correct answer, and the quit dialog pauses the game.

Run locally with `npm install` and `npm run dev`; build with `npm run build` and test with `npm test`.

### Online Duel (2–6 players)

<p align="center">
  <img src="docs/duel.gif" alt="Online Duel: readable questions, live scores, and the final podium" width="720">
</p>

<p align="center"><a href="docs/media/demo-en.mp4">▶ Watch the full demo video (40 s)</a></p>

[**Play online**](https://abysse-one.vercel.app)

#### How to play

1. On the home screen, tap the **Challenge a friend** bubble, choose operations, duration, and a question mode, then select **Create room**. Friends can open the shared link or enter the 4-letter code and select **Join**.
2. Share the room code or link with 1–5 friends. Each player chooses a name and marks themselves ready.
3. The creator starts the round. After the **3–2–1** countdown, everyone answers questions in the selected mode at their own pace.
4. The live ranking updates as answers arrive. The results show a podium, and the creator can choose **Play again**.

Skipping costs **3 seconds**. Ties are broken by fewer wrong answers, then fewer skipped questions. A player absent for over **10 seconds** who does not return before the round ends is marked as having abandoned and ranked last. Late arrivals join the next round; the seventh player is turned away. Reloading resumes the current round and that player's saved answers. Duel results use a separate wins/ties/losses counter and never change solo Time Attack records.

#### How it works

- Each match uses the Supabase Realtime channel `duel:CODE`. **Presence** tracks who is in the room; **Broadcast** carries game messages. Each player keeps a room-specific UUID in `sessionStorage` so a reload can reconnect as the same player.
- In **Same questions** mode (the default), the creator shares operations, duration, and a common seed; `createDuelQuestions` uses **mulberry32** so every client generates the same questions in the same order. In **Different questions** mode, each player's seed is derived from the room seed and player ID with a 32-bit FNV-1a hash, so each answer can still be verified by replay with `replayDuel`.
- Fairness is preserved: everyone has the same operations and difficulty distribution, but not the same calculations in **Different questions** mode.
- Each guest estimates its clock offset from five ping/pong exchanges using the median estimate. All clients use the same `startAt`, and pings are retried until clock synchronization completes.
- Players broadcast their own answer events. `replayDuel` reconstructs scores and logs instead of trusting announced scores; inconsistent events are rejected, event history can only be updated by its sender, and host-only messages are filtered.
- Session storage preserves a player's answers for reload and reconnect. `supabase-js` is loaded only when a Duel starts, so solo play does not open a Supabase channel and remains available offline.

```mermaid
sequenceDiagram
    participant H as Host
    participant S as Supabase Realtime
    participant G as Guest
    H->>S: create duel:CODE and publish presence
    G->>S: join, publish presence, request config
    S-->>H: updated presence
    H->>S: operations, duration, and seed
    G->>S: mark ready (Presence)
    S-->>H: all present players are ready
    H->>S: shared startAt
    G->>S: clock-sync pings
    H-->>G: pongs and start confirmation
    H->>S: answer events
    G->>S: answer events
    S-->>H: round events
    S-->>G: round events
    H->>S: finish
    G->>S: finish
    S-->>H: replayed scores and podium
    S-->>G: replayed scores and podium
```

This is a friends mode, not a cheat-proof competitive ranking: there is no server-side arbiter, so validation happens in clients.

Key files: `src/game/duel.ts` (deterministic questions and replay), `src/net/duelTransport.ts` (protocol validation), `src/net/supabaseTransport.ts` (Supabase), `src/net/broadcastTransport.ts` and `src/net/memoryBus.ts` (development and tests), `src/net/duelController.ts` (room lifecycle), and `src/screens/DuelRoom.tsx` (UI).

For Supabase, add these placeholders to `.env.local` (never commit real values):

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

Enable Realtime **Allow public access** for Duel channels. Local memory testing is available only in development at `http://localhost:5173/?duelTransport=memory` (open two tabs). For Vercel, set the same two environment variables in project settings and redeploy. Run `npx vitest run` for the tests.
