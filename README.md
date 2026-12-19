# Projet Risu — Assistant IA avec Avatar 3D (MVP)

Assistant vocal temps réel (full-duplex avec interruption / barge-in) animant un avatar 3D `.vrm` côté client, avec recherche web intégrée et bascule automatique vers un pipeline fallback gratuit.

## Caractéristiques

- **100% client-side (0 € / vie privée)** : aucun VPS requis ; tes clés API restent dans le `localStorage` du navigateur.
- **Avatar 3D VRM (`three` + `@pixiv/three-vrm`)** :
  - Charge automatiquement `public/avatar.vrm` s'il existe.
  - Drag-and-drop ou import d'un fichier `.vrm` sauvegardé localement dans `IndexedDB`.
  - Avatar géométrique minimal animé en secours si aucun `.vrm` n'est présent.
  - Animations procédurales (respiration, clignement auto, posture selon `idle | listening | thinking | speaking`) + lip-sync (`aa` / `oh`).
- **Gemini Live API (principal)** : WebSocket bidirectionnel (`gemini-4-live`, PCM 16 kHz in / 24 kHz out), annulation d'écho navigateur, barge-in natif, transcriptions temps réel et **Google Search Grounding**.
- **Fallback multi-fournisseurs (bascule auto 429 ou manuelle)** : Web Speech API (STT/TTS) + **Groq** ou **Mistral** + outil recherche web **Tavily**.
- **Prêt pour tablette Android (4 Go RAM)** : responsive portrait/paysage, manifeste PWA, DPR plafonné, pause du rendu lorsque l'onglet est caché et mode éco-performance.

## Démarrage rapide

```bash
npm install
npm run dev
```

Ouvre ensuite `http://localhost:5173`.

## Configuration des clés API

Tu peux définir tes clés directement dans le fichier **`.env`** à la racine du projet (un modèle [`.env.example`](.env.example) est fourni) :

```env
VITE_GEMINI_API_KEY=ta_cle_gemini
VITE_FALLBACK_VENDOR=groq
VITE_FALLBACK_API_KEY=ta_cle_groq_ou_mistral
VITE_NVIDIA_API_KEY=ta_cle_nvidia
VITE_NVIDIA_MODEL=meta/llama-3.3-70b-instruct
VITE_TAVILY_API_KEY=ta_cle_tavily
```

Redémarre `npm run dev` après modification du `.env`. Le fichier `.env` est ignoré par Git (`.gitignore`).

Tu peux aussi les saisir ou les surcharger depuis l'icône **Paramètres** en bas à droite :

1. **Gemini Live** : crée une clé gratuite sur [Google AI Studio](https://aistudio.google.com/).
2. **Fallback & Outils** (optionnel mais recommandé) :
   - Clé gratuite **Groq** ou **Mistral**.
   - Clé gratuite **Tavily** pour la recherche web en mode fallback.

## Utiliser ton propre modèle `.vrm`

- Place ton fichier dans `public/avatar.vrm`, **ou**
- Glisse-dépose directement un `.vrm` sur la fenêtre (ou passe par *Paramètres → Avatar & Perf*).

## Ajouter des fonds personnalisés

Deux méthodes au choix :

1. **Dossier statique** : place tes images (`.jpg`, `.png`, `.webp`, `.gif`, `.avif`, `.svg`) dans `public/backgrounds/` — elles apparaissent automatiquement dans le sélecteur **Fond d’écran** (*Paramètres → Avatar & Perf*).
2. **Import dans le navigateur** : glisse-dépose une image directement sur la fenêtre ou clique sur **Importer une image** dans *Paramètres → Avatar & Perf* (sauvegardé localement dans `IndexedDB`).

## Tester sur tablette Android

Les navigateurs mobiles exigent **HTTPS** (ou `localhost`) pour accéder au microphone (`getUserMedia`). Sur ton réseau local, utilise un tunnel HTTPS local ou un certificat local approuvé (ex. `mkcert`).

## Prochaine étape : domotique & MCP (Google Home / Calendar / Home Assistant)

Le registre d'outils dans `src/tools/toolRegistry.ts` applique déjà une **allowlist stricte** et expose le contrat `LocalRelayToolConfig` pour brancher plus tard un petit relais local Node qui exécutera uniquement les actions autorisées.
