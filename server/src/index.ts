/**
 * Entry point: `npm start` (production build) and `npm run dev`.
 * One server, one port: serves the React app AND Socket.IO, listening on all interfaces
 * so phones on the same Wi-Fi can reach it.
 */
import path from 'node:path';
import { startMafiaServer } from './app';
import { loadEnv, REPO_ROOT } from './env';
import { createNarratorFromEnv } from './narrator/narrator';
import { detectLanHost, lanCandidates } from './net/lanAddress';
import { createTtsFromEnv } from './tts/ttsService';

loadEnv();

const port = Number(process.env.PORT) || 3000;
// In `npm run dev` (--dev), the app is served by Vite on port 5173, which proxies Socket.IO
// here, so the join link / QR code must point at Vite's port.
const isDev = process.argv.includes('--dev');
const joinPort = Number(process.env.JOIN_PORT) || (isDev ? 5173 : port);
const devBots = process.env.DEV_BOTS === 'true';
const lan = detectLanHost();
const hostHasPort = /:\d+$/.test(lan.host);
const publicBaseUrl = `http://${lan.host}${hostHasPort ? '' : `:${joinPort}`}`;
const { narrator, description } = createNarratorFromEnv();

const { tts, description: ttsDescription, defaultVoice } = createTtsFromEnv();

const server = await startMafiaServer({
  port,
  narrator,
  publicBaseUrl,
  devBots,
  tts,
  defaultVoice,
  clientDist: path.join(REPO_ROOT, 'client', 'dist'),
});

const hostPort = joinPort;
console.log(`
  ┌──────────────────────────────────────────────────┐
     MAFIA is running

     Host (this laptop):  http://localhost:${hostPort}/host
     Join (phones):       ${publicBaseUrl}/join
  └──────────────────────────────────────────────────┘
  LAN address: ${lan.host} (${lan.source === 'PUBLIC_HOST' ? 'from PUBLIC_HOST' : lan.source === 'auto' ? 'auto-detected' : 'NOT FOUND, phones cannot join; set PUBLIC_HOST'})
  Narrator:    ${description}
  Voice:       ${ttsDescription}
  Dev bots:    ${devBots ? 'on' : 'off'}
`);
if (lan.source === 'auto') {
  const others = lanCandidates().slice(1).map((c) => `${c.address} (${c.iface})`);
  if (others.length) console.log(`  Other addresses found: ${others.join(', ')}\n  If phones can't connect, try one of these as PUBLIC_HOST in .env.\n`);
}

const shutdown = () => {
  void server.close().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
