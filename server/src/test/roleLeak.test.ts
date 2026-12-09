/**
 * Role-leak test: plays a full game over real Socket.IO connections, records EVERY payload
 * each socket receives, and proves that before game over:
 *   - the host never receives any role information,
 *   - each player receives only their own role,
 *   - only Mafia receive the teammate list (and it is correct), and the teammates' votes,
 *   - only the Detective receives detective results,
 *   - every socket only ever receives its own view.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { C2S, S2C, type HostView, type PlayerView, type Role } from '@mafia/shared';
import { startMafiaServer, type MafiaServer } from '../app';

interface Recorded {
  event: string;
  payload: any;
}

const SECRET_KEYS = ['role', 'roles', 'mafiaTeammates', 'detectiveResults', 'teamVotes', 'isMafia'];

/** All key paths in an object tree whose key name is in `keys`. */
function findKeys(value: unknown, keys: string[], path = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findKeys(v, keys, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(keys.includes(k) && v !== null && v !== undefined ? [`${path}.${k}`] : []),
      ...findKeys(v, keys, `${path}.${k}`),
    ]);
  }
  return [];
}

function emitAck<T = any>(socket: Socket, event: string, payload: unknown = {}): Promise<T> {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function client(port: number) {
  const socket = connect(`http://127.0.0.1:${port}`, { transports: ['websocket'], forceNew: true });
  const log: Recorded[] = [];
  socket.onAny((event, payload) => log.push({ event, payload }));
  return { socket, log };
}

describe('secrecy: no role data leaks to the wrong socket', () => {
  let server: MafiaServer;
  let code = '';
  const host = { socket: null as unknown as Socket, log: [] as Recorded[] };
  const players: { name: string; id: string; token: string; socket: Socket; log: Recorded[] }[] = [];
  let truth = new Map<string, Role>();

  beforeAll(async () => {
    server = await startMafiaServer({
      port: 0,
      host: '127.0.0.1',
      narrator: async (facts) => `Story for ${facts.event}.`,
      publicBaseUrl: (p) => `http://127.0.0.1:${p}`,
      devBots: false,
    });

    // Host: create a room, "speak" every line instantly, and skip discussions.
    Object.assign(host, client(server.port));
    let lastLine = 0;
    host.socket.on(S2C.STATE_HOST, (v: HostView) => {
      if (v.narrating && v.narration && v.narration.id !== lastLine) {
        lastLine = v.narration.id;
        host.socket.emit(C2S.HOST_NARRATION_DONE, { lineId: v.narration.id });
      }
      if (v.phase === 'day_discuss' && !v.narrating && v.timer) {
        host.socket.emit(C2S.HOST_SKIP, { what: 'discussion' }, () => {});
      }
    });
    const created = await emitAck(host.socket, C2S.HOST_CREATE_ROOM);
    code = created.code;

    // Eight players join.
    for (let i = 0; i < 8; i++) {
      const c = client(server.port);
      const res = await emitAck(c.socket, C2S.PLAYER_JOIN, { code, name: `Player ${i}` });
      expect(res.ok).toBe(true);
      players.push({ name: `Player ${i}`, id: res.playerId, token: res.sessionToken, ...c });
    }
  });

  afterAll(async () => {
    host.socket?.close();
    players.forEach((p) => p.socket.close());
    await server?.close();
  });

  /** Deterministic "strategy" so the game ends: everyone piles onto the first living candidate. */
  function autoplay(p: (typeof players)[number]) {
    p.socket.on(S2C.STATE_PLAYER, (v: PlayerView) => {
      if (v.nightAction && v.nightAction.selectedId === null && v.nightAction.options.length) {
        const opts = v.nightAction.options;
        const target = v.nightAction.kind === 'protect' ? opts[opts.length - 1] : opts[0];
        p.socket.emit(C2S.PLAYER_NIGHT_ACTION, { targetId: target.id }, () => {});
      }
      if (v.vote && v.vote.selected === null) {
        const candidates = v.players.filter((x) => x.alive).map((x) => x.id).sort();
        const choice = candidates.find((id) => id !== v.me.id)!;
        p.socket.emit(C2S.PLAYER_VOTE, { choice }, () => {});
      }
    });
  }

  it('plays a full game, including a mid-game reconnect', async () => {
    players.forEach(autoplay);
    const started = await emitAck(host.socket, C2S.HOST_START);
    expect(started.ok).toBe(true);
    truth = new Map(server.rooms.get(code)!.engine.players.map((p) => [p.id, p.role!]));

    // Player 0 "locks their phone": disconnect, then rejoin with the session token.
    await new Promise((r) => setTimeout(r, 50));
    const p0 = players[0];
    p0.socket.close();
    const fresh = client(server.port);
    const res = await emitAck(fresh.socket, C2S.PLAYER_JOIN, { code, sessionToken: p0.token });
    expect(res.ok).toBe(true);
    expect(res.playerId).toBe(p0.id); // same seat
    fresh.log.push(...p0.log.splice(0)); // keep one combined log for this player
    Object.assign(p0, { socket: fresh.socket, log: fresh.log });
    autoplay(p0);

    // Wait for game over.
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('game did not finish')), 20_000);
      const check = () => {
        const last = host.log.filter((r) => r.event === S2C.STATE_HOST).at(-1)?.payload as HostView | undefined;
        if (last?.phase === 'game_over') {
          clearTimeout(timeout);
          resolve();
        } else setTimeout(check, 25);
      };
      check();
    });
  }, 30_000);

  it('host never receives roles before game over, and gets all of them after', () => {
    const states = host.log.filter((r) => r.event === S2C.STATE_HOST).map((r) => r.payload as HostView);
    expect(host.log.every((r) => r.event === S2C.STATE_HOST)).toBe(true);
    const before = states.filter((s) => s.phase !== 'game_over');
    expect(before.length).toBeGreaterThan(10);
    for (const s of before) {
      expect(findKeys(s, SECRET_KEYS)).toEqual([]);
      expect(s.gameOver).toBeNull();
    }
    const end = states.at(-1)!;
    expect(new Map(end.gameOver!.roles.map((r) => [r.id, r.role]))).toEqual(truth);
  });

  it('each player only ever receives their own view and role', () => {
    const mafiaIds = [...truth].filter(([, r]) => r === 'mafia').map(([id]) => id).sort();
    for (const p of players) {
      const myRole = truth.get(p.id)!;
      const states = p.log.filter((r) => r.event === S2C.STATE_PLAYER).map((r) => r.payload as PlayerView);
      expect(p.log.every((r) => r.event === S2C.STATE_PLAYER)).toBe(true);
      expect(states.length).toBeGreaterThan(5);

      for (const s of states.filter((x) => x.phase !== 'game_over')) {
        expect(s.me.id).toBe(p.id);
        expect(s.gameOver).toBeNull();
        if (s.phase !== 'lobby') expect(s.role).toBe(myRole);

        // The only secret keys allowed for this player:
        const allowed = [/^\$\.role$/];
        if (myRole === 'mafia') allowed.push(/^\$\.mafiaTeammates$/, /^\$\.nightAction\.teamVotes$/);
        if (myRole === 'detective') allowed.push(/^\$\.detectiveResults$/, /^\$\.detectiveResults\[\d+\]\.isMafia$/);
        for (const key of findKeys(s, SECRET_KEYS)) {
          expect(allowed.some((re) => re.test(key)), `${p.name} (${myRole}) received ${key}`).toBe(true);
        }

        if (myRole === 'mafia' && s.mafiaTeammates) {
          expect(s.mafiaTeammates.map((t) => t.id).sort()).toEqual(mafiaIds.filter((id) => id !== p.id));
        }
        if (s.detectiveResults) {
          for (const r of s.detectiveResults) expect(r.isMafia).toBe(truth.get(r.target.id) === 'mafia');
        }
      }
    }
  });

  it('the game actually exercised the secret paths', () => {
    const all = players.flatMap((p) => p.log.map((r) => r.payload as PlayerView));
    expect(all.some((s) => s.mafiaTeammates !== undefined)).toBe(true);
    expect(all.some((s) => (s.detectiveResults?.length ?? 0) > 0)).toBe(true);
    expect(all.some((s) => s.nightAction?.teamVotes)).toBe(true);
  });
});
