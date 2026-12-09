/**
 * Socket event names (the event contract). Payload types are documented inline and
 * in `types.ts`. Requests from clients use Socket.IO acknowledgements (callbacks)
 * that receive an `Ack`.
 */
export const C2S = {
  /** host → server. () => Ack<{ code, hostToken }> */
  HOST_CREATE_ROOM: 'host:createRoom',
  /** host → server. { code, hostToken } => Ack */
  HOST_REJOIN: 'host:rejoin',
  /** host → server. Partial<Settings> => Ack */
  HOST_UPDATE_SETTINGS: 'host:updateSettings',
  /** host → server. () => Ack */
  HOST_START: 'host:start',
  /** host → server. { what: 'line' | 'discussion' } => Ack */
  HOST_SKIP: 'host:skip',
  /** host → server. { playerId } => Ack (lobby only) */
  HOST_KICK: 'host:kick',
  /** host → server. { lineId } — the host finished speaking a narration line. */
  HOST_NARRATION_DONE: 'host:narrationDone',
  /** host → server. () => Ack — back to the lobby with the same players. */
  HOST_PLAY_AGAIN: 'host:playAgain',
  /** host → server. () => Ack — abandon the current game (no roles revealed) and return to the lobby. */
  HOST_CANCEL_GAME: 'host:cancelGame',
  /** host → server. { count } => Ack — only when DEV_BOTS=true. */
  HOST_ADD_BOTS: 'host:addBots',

  /** phone → server. { code, name?, sessionToken? } => Ack<{ playerId, sessionToken }> */
  PLAYER_JOIN: 'player:join',
  /** phone → server. { targetId } => Ack. The action type is derived from the player's role server-side. */
  PLAYER_NIGHT_ACTION: 'player:nightAction',
  /** phone → server. { choice: playerId | 'skip' } => Ack */
  PLAYER_VOTE: 'player:vote',
} as const;

export const S2C = {
  /** server → host socket only: HostView */
  STATE_HOST: 'state:host',
  /** server → one player's socket only: PlayerView */
  STATE_PLAYER: 'state:player',
  /** server → a socket that was removed (kicked / room closed): { reason } */
  KICKED: 'kicked',
} as const;
