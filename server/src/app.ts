/**
 * Express + Socket.IO server factory. `index.ts` runs it for real; tests run it on a
 * random port with a stub narrator.
 */
import express from 'express';
import fs from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Server, type Socket } from 'socket.io';
import { C2S, type Ack, type Settings, type VoteChoice } from '@mafia/shared';
import type { Narrator } from './narrator/types';
import type { TtsService } from './tts/ttsService';
import type { Room } from './rooms/Room';
import { RoomManager } from './rooms/RoomManager';

export interface MafiaServerOptions {
  port: number;
  host?: string;
  narrator: Narrator;
  /** Base URL phones use, e.g. "http://192.168.1.23:3000". May be a function of the bound port. */
  publicBaseUrl: string | ((port: number) => string);
  devBots: boolean;
  /** Directory of the built React app to serve (omit in tests / dev). */
  clientDist?: string;
  /** Server-side narrator voice (OpenAI), or null/omitted for the browser voice. */
  tts?: TtsService | null;
  /** Default OpenAI voice for new rooms. */
  defaultVoice?: string;
}

export interface MafiaServer {
  http: HttpServer;
  io: Server;
  rooms: RoomManager;
  port: number;
  close: () => Promise<void>;
}

type AckFn = (res: Ack<Record<string, unknown>>) => void;

/**
 * Listen on every interface. "::" is dual-stack: it accepts IPv4 LAN connections (phones)
 * AND IPv6 loopback (browsers often resolve "localhost" to ::1). Falls back to 0.0.0.0 on
 * machines without IPv6.
 */
async function listen(http: HttpServer, port: number, host?: string): Promise<void> {
  const attempt = (h: string) =>
    new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => reject(err);
      http.once('error', onError);
      http.listen(port, h, () => {
        http.off('error', onError);
        resolve();
      });
    });
  if (host) return attempt(host);
  try {
    await attempt('::');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') throw err;
    await attempt('0.0.0.0');
  }
}

/** Per-socket identity, set on create/rejoin/join. */
interface SocketData {
  roomCode?: string;
  kind?: 'host' | 'player';
  playerId?: string;
}

export async function startMafiaServer(opts: MafiaServerOptions): Promise<MafiaServer> {
  const app = express();
  const http = createServer(app);
  const io = new Server(http, { cors: { origin: true } });

  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  // Narrator audio for the host screen. Only the host (token) can fetch it, and only for
  // lines the game actually published, so this can't be used as a general TTS proxy.
  app.get('/api/tts/:code/:line', (req, res) => {
    const room = rooms.get(req.params.code);
    if (!room || req.query.token !== room.hostToken) return void res.status(403).json({ error: 'forbidden' });
    if (!room.tts) return void res.status(404).json({ error: 'server voice is off' });
    const job =
      req.params.line === 'preview'
        ? room.previewAudio(String(req.query.voice ?? room.engine.settings.voice))
        : room.lineAudio(Number(req.params.line));
    if (!job) return void res.status(404).json({ error: 'unknown line' });
    room.touch();
    void room.tts.stream(job, res);
  });

  if (opts.clientDist && fs.existsSync(path.join(opts.clientDist, 'index.html'))) {
    app.use(express.static(opts.clientDist));
    // Single-page app: /host, /join, /join/ABCD all serve index.html.
    app.get('*', (_req, res) => res.sendFile(path.join(opts.clientDist!, 'index.html')));
  }

  await listen(http, opts.port, opts.host);
  const port = (http.address() as AddressInfo).port;
  const publicBaseUrl =
    typeof opts.publicBaseUrl === 'function' ? opts.publicBaseUrl(port) : opts.publicBaseUrl;

  const rooms = new RoomManager({
    narrator: opts.narrator,
    publicBaseUrl,
    devBots: opts.devBots,
    tts: opts.tts ?? null,
    defaultVoice: opts.defaultVoice ?? 'cedar',
    // Every emit targets exactly one socket id. There is deliberately no room-wide broadcast.
    emitTo: (socketId, event, payload) => io.to(socketId).emit(event, payload),
  });

  io.on('connection', (socket: Socket) => {
    const data = socket.data as SocketData;
    const safeAck = (ack: unknown): AckFn => (typeof ack === 'function' ? (ack as AckFn) : () => {});

    /** Resolve the room this socket belongs to (and mark activity). */
    const myRoom = (): Room | undefined => {
      const room = rooms.get(data.roomCode);
      room?.touch();
      return room;
    };
    const asHost = (ack: AckFn): Room | undefined => {
      const room = myRoom();
      if (!room || data.kind !== 'host' || room.hostSocketId !== socket.id) {
        ack({ ok: false, error: 'Not the host of a room.' });
        return undefined;
      }
      return room;
    };
    const reply = (ack: AckFn, res: { ok: true } | { ok: false; error: string }) => ack(res);

    // ── host ──
    socket.on(C2S.HOST_CREATE_ROOM, (_payload: unknown, rawAck: unknown) => {
      const ack = safeAck(typeof _payload === 'function' ? _payload : rawAck);
      const room = rooms.create();
      room.hostSocketId = socket.id;
      Object.assign(data, { roomCode: room.code, kind: 'host', playerId: undefined });
      ack({ ok: true, code: room.code, hostToken: room.hostToken });
      room.broadcast();
    });

    socket.on(C2S.HOST_REJOIN, (p: { code?: string; hostToken?: string }, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const room = rooms.get(p?.code);
      if (!room || room.hostToken !== p?.hostToken) return ack({ ok: false, error: 'Room not found.' });
      room.hostSocketId = socket.id;
      room.touch();
      Object.assign(data, { roomCode: room.code, kind: 'host', playerId: undefined });
      ack({ ok: true, code: room.code, hostToken: room.hostToken });
      room.broadcast();
    });

    socket.on(C2S.HOST_UPDATE_SETTINGS, (p: Partial<Settings>, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const room = asHost(ack);
      if (!room) return;
      if (typeof p?.voice === 'string') room.tts?.warm(p.voice);
      if (room.engine.phase !== 'lobby') {
        // Mid-game, only the narrator voice may change.
        if (typeof p?.voice !== 'string') return ack({ ok: false, error: 'Settings are locked during a game.' });
        return reply(ack, room.engine.updateSettings({ voice: p.voice }));
      }
      reply(ack, room.engine.updateSettings(p ?? {}));
    });

    socket.on(C2S.HOST_START, (_p: unknown, rawAck: unknown) => {
      const ack = safeAck(typeof _p === 'function' ? _p : rawAck);
      const room = asHost(ack);
      if (room) reply(ack, room.start());
    });

    socket.on(C2S.HOST_SKIP, (p: { what?: 'line' | 'discussion' }, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const room = asHost(ack);
      if (room) reply(ack, room.engine.skip(p?.what === 'discussion' ? 'discussion' : 'line'));
    });

    socket.on(C2S.HOST_KICK, (p: { playerId?: string }, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const room = asHost(ack);
      if (!room) return;
      ack(room.kick(String(p?.playerId)) ? { ok: true } : { ok: false, error: 'Cannot remove that player now.' });
    });

    socket.on(C2S.HOST_NARRATION_DONE, (p: { lineId?: number }) => {
      const room = myRoom();
      if (room && data.kind === 'host' && room.hostSocketId === socket.id && typeof p?.lineId === 'number') {
        room.engine.narrationDone(p.lineId);
      }
    });

    socket.on(C2S.HOST_PLAY_AGAIN, (_p: unknown, rawAck: unknown) => {
      const ack = safeAck(typeof _p === 'function' ? _p : rawAck);
      const room = asHost(ack);
      if (!room) return;
      room.engine.resetToLobby();
      ack({ ok: true });
    });

    socket.on(C2S.HOST_CANCEL_GAME, (_p: unknown, rawAck: unknown) => {
      const ack = safeAck(typeof _p === 'function' ? _p : rawAck);
      const room = asHost(ack);
      if (!room) return;
      if (room.engine.phase === 'lobby') return ack({ ok: false, error: 'No game is running.' });
      // Back to the lobby with the same players. Roles are NOT revealed for a cancelled game.
      room.engine.resetToLobby();
      ack({ ok: true });
    });

    socket.on(C2S.HOST_ADD_BOTS, (p: { count?: number }, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const room = asHost(ack);
      if (!room) return;
      if (!room.devBots) return ack({ ok: false, error: 'Bots are disabled (set DEV_BOTS=true).' });
      if (room.engine.phase !== 'lobby') return ack({ ok: false, error: 'Add bots in the lobby.' });
      const added = room.addBots(Math.max(1, Math.min(15, Number(p?.count) || 1)));
      ack({ ok: true, added });
    });

    // ── players ──
    socket.on(
      C2S.PLAYER_JOIN,
      (p: { code?: string; name?: string; sessionToken?: string }, rawAck: unknown) => {
        const ack = safeAck(rawAck);
        const room = rooms.get(p?.code);
        if (!room) return ack({ ok: false, error: 'No room with that code.' });
        room.touch();
        const res = room.join(p?.name, p?.sessionToken, socket.id);
        if (!res.ok) return ack(res);
        Object.assign(data, { roomCode: room.code, kind: 'player', playerId: res.player.id });
        ack({ ok: true, playerId: res.player.id, sessionToken: res.player.token, code: room.code });
      },
    );

    const asPlayer = (ack: AckFn) => {
      const room = myRoom();
      const player = room && data.kind === 'player' ? room.playerBySocket(socket.id) : undefined;
      if (!room || !player) {
        ack({ ok: false, error: 'You are not in a room.' });
        return undefined;
      }
      return { room, player };
    };

    socket.on(C2S.PLAYER_NIGHT_ACTION, (p: { targetId?: string }, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const ctx = asPlayer(ack);
      if (ctx) reply(ack, ctx.room.engine.submitNightAction(ctx.player.id, String(p?.targetId)));
    });

    socket.on(C2S.PLAYER_VOTE, (p: { choice?: VoteChoice }, rawAck: unknown) => {
      const ack = safeAck(rawAck);
      const ctx = asPlayer(ack);
      if (ctx) reply(ack, ctx.room.engine.submitVote(ctx.player.id, String(p?.choice)));
    });

    socket.on('disconnect', () => {
      rooms.get(data.roomCode)?.socketDisconnected(socket.id);
    });
  });

  return {
    http,
    io,
    rooms,
    port,
    close: async () => {
      rooms.dispose();
      opts.tts?.close();
      io.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
