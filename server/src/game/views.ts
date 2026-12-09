/**
 * ★ SECRECY BOUNDARY ★
 *
 * The only code that turns server state into what a socket receives. Every rule about
 * who may see what lives here:
 *   - Host: public info only. No roles until phase === 'game_over'.
 *   - Player: their own role; Mafia also get their teammates (+ teammates' live votes);
 *     the Detective gets their own results. Dead players see only their own role.
 *   - Everyone sees all roles on the game-over screen.
 *
 * The role-leak test (test/roleLeak.test.ts) checks these rules against real sockets.
 */
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  type GameOverInfo,
  type HostView,
  type NamedRef,
  type PlayerView,
  type PublicPlayer,
} from '@mafia/shared';
import type { EnginePlayer, GameEngine } from './GameEngine';

/** What views need to know about a Room (kept minimal to avoid a circular import). */
export interface RoomLike {
  code: string;
  joinUrl: string;
  devBots: boolean;
  engine: GameEngine;
  tts: object | null;
  players: { id: string; name: string; socketId: string | null; isBot: boolean }[];
}

const ref = (p: EnginePlayer): NamedRef => ({ id: p.id, name: p.name });

function publicPlayers(room: RoomLike): PublicPlayer[] {
  const { engine } = room;
  return room.players.map((p) => ({
    id: p.id,
    name: p.name,
    alive: engine.phase === 'lobby' ? true : (engine.player(p.id)?.alive ?? false),
    connected: p.isBot || p.socketId !== null,
    isBot: p.isBot,
  }));
}

function timer(engine: GameEngine) {
  const remainingMs = engine.timerRemainingMs();
  return remainingMs === null ? null : { remainingMs, totalMs: engine.timerTotalMs };
}

/** Roles for everyone — ONLY ever called once the game is over. */
function gameOver(engine: GameEngine): GameOverInfo | null {
  if (engine.phase !== 'game_over' || !engine.winner) return null;
  return {
    winner: engine.winner,
    roles: engine.players.map((p) => ({ id: p.id, name: p.name, role: p.role!, alive: p.alive })),
  };
}

export function buildHostView(room: RoomLike): HostView {
  const { engine } = room;
  const lobbyCount = room.players.length;
  return {
    code: room.code,
    joinUrl: room.joinUrl,
    phase: engine.phase,
    round: engine.round,
    players: publicPlayers(room),
    settings: engine.settings,
    timer: timer(engine),
    narration: engine.currentLine,
    narrating: engine.narrating,
    generating: engine.generating,
    voteProgress:
      engine.phase === 'day_vote'
        ? { voted: engine.dayVotes.size, total: engine.living().length }
        : null,
    voteReveal: engine.phase === 'vote_result' ? engine.voteReveal : null,
    gameOver: gameOver(engine),
    canStart: engine.phase === 'lobby' && lobbyCount >= MIN_PLAYERS && lobbyCount <= MAX_PLAYERS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    devBots: room.devBots,
    tts: room.tts ? 'openai' : 'browser',
  };
}

export function buildPlayerView(room: RoomLike, playerId: string): PlayerView {
  const { engine } = room;
  const lobbyEntry = room.players.find((p) => p.id === playerId)!;
  const me = engine.player(playerId);
  const role = me?.role ?? null;
  const alive = engine.phase === 'lobby' ? true : (me?.alive ?? false);

  const view: PlayerView = {
    code: room.code,
    me: { id: playerId, name: lobbyEntry.name, alive },
    phase: engine.phase,
    round: engine.round,
    players: publicPlayers(room),
    timer: timer(engine),
    role,
    nightAction: null,
    vote: null,
    voteReveal: engine.phase === 'vote_result' ? engine.voteReveal : null,
    gameOver: gameOver(engine),
  };

  if (role === 'mafia') {
    view.mafiaTeammates = engine.players
      .filter((p) => p.role === 'mafia' && p.id !== playerId)
      .map(ref);
  }
  if (role === 'detective') {
    view.detectiveResults = engine.detectiveResults;
  }

  const kind = engine.nightActionKind(playerId);
  if (kind) {
    view.nightAction = {
      kind,
      options: engine.nightOptions(playerId).map(ref),
      selectedId: engine.nightSelection(playerId),
      locked: kind !== 'kill' && engine.nightSelection(playerId) !== null,
    };
    if (kind === 'kill') {
      view.nightAction.teamVotes = engine
        .living()
        .filter((p) => p.role === 'mafia')
        .map((p) => {
          const t = engine.mafiaVotes.get(p.id);
          return { voter: ref(p), target: t ? ref(engine.player(t)!) : null };
        });
    }
  }

  if (engine.phase === 'day_vote' && alive) {
    view.vote = {
      options: engine.voteOptions(playerId).map(ref),
      selected: engine.dayVotes.get(playerId) ?? null,
    };
  }

  return view;
}
