/**
 * DEV_BOTS=true: fake players for testing alone. Bots go through the same engine
 * validation as real players (they call the same submit methods), taking random
 * actions after a short "thinking" delay.
 */
import type { Room } from '../rooms/Room';

const BOT_NAMES = [
  'Bot Alice', 'Bot Benny', 'Bot Carla', 'Bot Dmitri', 'Bot Esme', 'Bot Felix', 'Bot Greta',
  'Bot Hugo', 'Bot Ines', 'Bot Jonah', 'Bot Kira', 'Bot Luca', 'Bot Mina', 'Bot Nico', 'Bot Olga', 'Bot Pablo',
];

const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

export class DevBots {
  /** "<phase step key>:<botId>" entries already scheduled, so each bot acts once per phase. */
  private scheduled = new Set<string>();
  private timers = new Set<NodeJS.Timeout>();

  constructor(private readonly room: Room) {}

  add(count: number): number {
    let added = 0;
    for (const name of BOT_NAMES) {
      if (added >= count) break;
      if (this.room.players.some((p) => p.name === name)) continue;
      const res = this.room.join(name, undefined, null, true);
      if (!res.ok) break;
      added++;
    }
    return added;
  }

  /** Called after every broadcast: schedule actions for bots that have something to do. */
  onStateChange() {
    const { engine } = this.room;
    if (engine.phase === 'lobby') {
      // A new game (after "Play again" or "End game") reuses round numbers: forget the old one.
      this.scheduled.clear();
      this.dispose();
      return;
    }
    const key = `${engine.phase}:${engine.round}`;
    for (const bot of this.room.players.filter((p) => p.isBot)) {
      const id = `${key}:${bot.id}`;
      if (this.scheduled.has(id)) continue;

      if (engine.phase === 'night' && engine.nightActionKind(bot.id) && engine.nightSelection(bot.id) === null) {
        this.scheduled.add(id);
        this.later(() => {
          const options = engine.nightOptions(bot.id);
          if (options.length) engine.submitNightAction(bot.id, pick(options).id);
        });
      } else if (engine.phase === 'day_vote' && engine.player(bot.id)?.alive && !engine.dayVotes.has(bot.id)) {
        this.scheduled.add(id);
        this.later(() => {
          const options = engine.voteOptions(bot.id);
          const choice = Math.random() < 0.2 || !options.length ? 'skip' : pick(options).id;
          engine.submitVote(bot.id, choice);
        });
      }
    }
  }

  private later(fn: () => void) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, 1500 + Math.random() * 3500);
    this.timers.add(t);
  }

  dispose() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
