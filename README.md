# Mafia: an AI-narrated party game

One shared **host screen** (laptop or TV) runs the game, and everyone joins on their **phones** by scanning a QR code. An AI narrator writes each night's story, and the host screen **reads it aloud**, so nobody has to sit out as narrator.

The game runs entirely on your laptop. Phones connect over your home Wi-Fi. There's no hosting, no accounts and no deployment.

## Quick start

Requires Node.js 20 or newer.

```bash
npm install
cp .env.example .env     # then edit .env (optional, see below)
npm start                # builds the app and starts the server on port 3000
```

The terminal prints something like:

```
Host (this laptop):  http://localhost:3000/host
Join (phones):       http://192.168.1.23:3000/join
```

1. Open the **Host** link on the laptop. Put it on the TV if you like, and turn the volume up.
2. Everyone scans the QR code, or types the Join link and the 4-letter room code.
3. Pick a setting and tone, then press **Start game**. That click also turns on the narrator's voice.

## Configuration (`.env`)

| Variable | What it does |
|---|---|
| `PORT` | Server port (default `3000`). |
| `PUBLIC_HOST` | Forces the IP used in the join link and QR code. Leave it blank to auto-detect. |
| `OPENAI_API_KEY` | Enables the AI narrator. Without it, the game uses built-in canned lines. |
| `NARRATOR_MODEL` | OpenAI model used for narration (default `gpt-5.4-mini`). |
| `NARRATOR_REASONING_EFFORT` | Optional `reasoning.effort` for reasoning models (e.g. `low`, for speed). Blank means it isn't sent. |
| `OPENAI_BASE_URL` | Optional OpenAI-compatible endpoint, e.g. a local Ollama at `http://localhost:11434/v1`. |
| `TTS_PROVIDER` | `openai` for a natural narrator voice (OpenAI Realtime), or `browser` for the browser's built-in voice. |
| `TTS_MODEL` | OpenAI voice model (default `gpt-realtime-2.1-mini`). |
| `TTS_VOICE` | Default voice for new rooms: `cedar`, `marin`, `ash`, `ballad`, `coral`, `echo`, `sage`, `shimmer`, `verse` or `alloy`. You can change it in the lobby. |
| `DEV_BOTS` | `true` adds an **Add bots** button to the lobby so you can test alone. |

Run `npm run check:narrator` to make one real narration call and confirm your key and model work. It also warns you if the call is slower than the game's 8-second budget. If the AI is slow or fails during a game, the narrator falls back to a canned line, so the game never stalls.

Your API key stays on the server. It is never sent to the browser or phones.

### Narrator voice

With `TTS_PROVIDER=openai`, the server voices each line using OpenAI's **Realtime API**, with a delivery style that follows the tone you pick: a playful host, a radio-drama narrator, or a noir voice. The audio streams to the host screen. OpenAI's older Speech API (`gpt-4o-mini-tts`) shuts down on 2027-01-06, which is why this uses Realtime.

- The fixed cues ("Night falls…") are voiced once when the game starts, so they play instantly. Story lines start playing about half a second after their text is written.
- The audio is cached, so **Repeat last line** costs nothing.
- If OpenAI fails or is slow, that line uses the browser voice instead, and you can choose this backup voice under **Narrator voice**.
- Run `npm run check:tts -w server [voice] [funny|dramatic|dark]` to voice a sample line. It saves a WAV file and reports the latency and whether the model read the script word for word. During a game, the server log warns you if the model ever drifts from the script.
- Each voiced line is billed by OpenAI as Realtime audio output. Check OpenAI's pricing page for current rates. Set `TTS_PROVIDER=browser` for free, offline narration.

## If phones can't connect

1. **Allow Node through the firewall.** The first time you run the server, Windows shows a *"Windows Defender Firewall has blocked some features"* prompt. Tick **Private networks** and click **Allow**.
   If you dismissed it, open *Windows Security → Firewall & network protection → Allow an app through firewall*, find **Node.js**, and tick **Private**. Also make sure your Wi-Fi network is set to *Private*, not *Public*, under *Settings → Network & internet → Wi-Fi → (your network)*.
   On macOS, click **Allow** when asked whether node may accept incoming connections.
2. **Check the IP address.** The terminal shows the detected address and any others it found. If you're on a VPN or have several network adapters (WSL, Docker, VirtualBox), the guess can be wrong. Set `PUBLIC_HOST=192.168.x.y` in `.env` to your Wi-Fi adapter's IP (`ipconfig` on Windows, `ipconfig getifaddr en0` on macOS) and restart.
3. **Same network.** Phones must be on the same Wi-Fi as the laptop, not on mobile data.
4. **Some networks block devices from talking to each other.** Guest, school, hotel and many office Wi-Fi networks use "client isolation". If nothing else works, use a **phone hotspot**: turn on the hotspot on one phone, connect the laptop and every other phone to it, restart the server so it detects the new IP, and scan the new QR code.

Plain `http://` is fine here. The phones don't use any feature that needs HTTPS.

## Rules (v1)

- **Roles:** Mafia (1 per 4 players, minimum 1), one Doctor, one Detective, and the rest Town. 5–16 players.
- **Night:** the Mafia vote on a target (most votes wins, ties are random, and votes can be changed). The Doctor protects one person: self-protection is allowed, but not the same person two nights in a row. The Detective investigates one person and privately learns "Mafia" or "not Mafia". Night ends when everyone has acted or the timer runs out.
- **Day:** the narrator announces what happened, you discuss in person (3 minutes by default, and the host can skip to the vote), then everyone votes or skips. A strict plurality eliminates. A tie, or Skip winning, means nobody is eliminated.
- **Roles are never revealed on death.** Everyone's role is shown only on the game-over screen.
- **Win:** the Town wins when no Mafia remain. The Mafia win when they are at least as many as everyone else alive.

## How it works

```
shared/   Types and socket event names (the contract)
server/   Node + Express + Socket.IO. The single source of truth.
  game/GameEngine.ts   Phase state machine, timers, narration pacing
  game/rules.ts        Pure rule functions (roles, tallies, win check)
  game/views.ts        ★ The secrecy boundary: builds what each socket may see
  rooms/               Rooms, seats, session tokens, idle cleanup (2 h)
  narrator/            AI narrator (OpenAI) + canned fallback + spoken cues
  tts/                 OpenAI Realtime voice, audio cache, streaming WAV endpoint
  bots/devBots.ts      DEV_BOTS fake players
client/   Vite + React + Tailwind
  host/                /host: lobby, QR code, captions, vote reveal, game over
  player/              /join/:code: role card, night actions, voting
  tts/                 speak() interface: server audio player + Web Speech fallback
```

- **Secrecy.** The server never broadcasts. After every change it builds a separate view for each socket in `views.ts`. The host view contains no roles until the game is over, and each player gets only their own role, plus teammates if they're Mafia or results if they're the Detective. `server/src/test/roleLeak.test.ts` plays a full game over real sockets and checks every payload each socket received.
- **The narrator never decides anything.** It receives structured facts after the server has resolved the outcome. Only the game-over epilogue receives roles.
- **Pacing.** The host screen speaks each line and tells the server when it's finished, and only then does the next timer start. If the host tab is closed, a safety timeout keeps the game moving.
- **Reconnects.** Each phone keeps a session token in localStorage, so a locked or refreshed phone rejoins the same seat.

## Development

```bash
npm run dev         # server (port 3000, auto-restart) + Vite (port 5173, hot reload); the QR code points at 5173
npm test            # Vitest: rules, state machine, role-leak test
npm run typecheck
DEV_BOTS=true npm start   # or set DEV_BOTS=true in .env, then "Fill to 5" in the lobby
npm run smoke -w server   # plays a bot-only game against a running server (needs DEV_BOTS=true)
                          # add SMOKE_AUDIO=1 to also download each line's narrator audio
```

To test with several "phones" on one computer, use separate browser profiles or private windows. Tabs in the same browser share localStorage, so they reclaim the same seat.

## Later (designed for, not built yet)

- Other cloud voices (e.g. ElevenLabs): implement `speak()` like `server/src/tts/realtimeTts.ts` and select it in `createTtsFromEnv`.
- More roles (Jester, Bodyguard, Vigilante): add them to `Role` and `rules.ts`, a night action in `GameEngine`, and filtering in `views.ts`.
- Custom role counts: `assignRoles` in `rules.ts`.
- Offline narrator: point `OPENAI_BASE_URL` at a local Ollama server.
