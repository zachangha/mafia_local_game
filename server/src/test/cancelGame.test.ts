/** Host "End game": back to the lobby mid-game, without revealing roles. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { C2S, S2C, type HostView, type PlayerView } from '@mafia/shared';
import { startMafiaServer, type MafiaServer } from '../app';

const ask = (s: Socket, event: string, payload: unknown = {}) => new Promise<any>((r) => s.emit(event, payload, r));
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe('cancel game', () => {
  let server: MafiaServer;
  let host: Socket;
  let phone: Socket;
  const hostViews: HostView[] = [];
  const phoneViews: PlayerView[] = [];

  beforeAll(async () => {
    server = await startMafiaServer({
      port: 0,
      host: '127.0.0.1',
      narrator: async () => 'A story.',
      publicBaseUrl: (p) => `http://127.0.0.1:${p}`,
      devBots: true,
    });
    const url = `http://127.0.0.1:${server.port}`;
    host = connect(url, { transports: ['websocket'], forceNew: true });
    phone = connect(url, { transports: ['websocket'], forceNew: true });
    host.on(S2C.STATE_HOST, (v: HostView) => hostViews.push(v));
    phone.on(S2C.STATE_PLAYER, (v: PlayerView) => phoneViews.push(v));
    const { code } = await ask(host, C2S.HOST_CREATE_ROOM);
    await ask(phone, C2S.PLAYER_JOIN, { code, name: 'Zed' });
    await ask(host, C2S.HOST_ADD_BOTS, { count: 5 });
  });

  afterAll(async () => {
    host?.close();
    phone?.close();
    await server?.close();
  });

  it('refuses to cancel when no game is running', async () => {
    expect((await ask(host, C2S.HOST_CANCEL_GAME)).ok).toBe(false);
  });

  it('returns everyone to the lobby mid-game, without revealing roles', async () => {
    expect((await ask(host, C2S.HOST_START)).ok).toBe(true);
    await tick();
    expect(phoneViews.at(-1)?.role).not.toBeNull();
    // Get into night 1 so the bots schedule actions there before we cancel.
    const room = [...server.rooms.rooms.values()][0];
    for (let i = 0; i < 10 && room.engine.phase !== 'night'; i++) {
      await ask(host, C2S.HOST_SKIP, { what: 'line' });
      await tick();
    }
    expect(room.engine.phase).toBe('night');

    // Only the host can cancel.
    expect((await ask(phone, C2S.HOST_CANCEL_GAME)).ok).toBe(false);

    const hostMark = hostViews.length;
    const phoneMark = phoneViews.length;
    expect((await ask(host, C2S.HOST_CANCEL_GAME)).ok).toBe(true);
    await tick();

    const h = hostViews.at(-1)!;
    expect(h.phase).toBe('lobby');
    expect(h.gameOver).toBeNull();
    expect(h.players).toHaveLength(6); // same players stay
    expect(h.canStart).toBe(true);
    const p = phoneViews.at(-1)!;
    expect(p.phase).toBe('lobby');
    expect(p.role).toBeNull();
    // No view sent during or after the cancel contains anyone's roles.
    for (const v of [...hostViews.slice(hostMark), ...phoneViews.slice(phoneMark)]) {
      expect(JSON.stringify(v)).not.toMatch(/"roles"|"mafiaTeammates"|"detectiveResults"/);
    }
  });

  it('can start a fresh game afterwards', async () => {
    expect((await ask(host, C2S.HOST_START)).ok).toBe(true);
    await tick();
    expect(hostViews.at(-1)?.phase).toBe('intro');
    expect(hostViews.at(-1)?.round).toBe(0);
  });
});
