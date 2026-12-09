/** Canned fallback narration, used when the AI is unavailable, slow, or not configured. */
import type { NarrationContext, NarrationFacts } from './types';

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function templateNarration(facts: NarrationFacts, ctx: NarrationContext): string {
  switch (facts.event) {
    case 'intro':
      return pick([
        `Welcome to ${ctx.theme}. It looks like a quiet place. It is not. Somewhere among you, the Mafia is hiding in plain sight.`,
        `Welcome to ${ctx.theme}. Neighbors smile. Doors are locked. And tonight, someone here is planning a murder.`,
      ]);
    case 'night_kill':
      return pick([
        `The night was not kind. ${facts.victim} was found at dawn, and will not be joining us today.`,
        `A scream cut through the dark. By morning, ${facts.victim} was gone for good.`,
      ]);
    case 'attack_survived':
      return pick([
        `Someone came for ${facts.target} in the night. But a mysterious guardian was watching, and ${facts.target} lived to see the sunrise.`,
      ]);
    case 'quiet_night':
      return pick([
        'The night passed in silence. Everyone wakes up. For now.',
        'Nothing stirred last night. Somehow, that feels worse.',
      ]);
    case 'day_elimination':
      return pick([
        `The town has spoken. ${facts.eliminated} is marched out of town, and their secrets go with them.`,
        `The votes are counted. ${facts.eliminated} is banished. Whether that was justice, nobody can say.`,
      ]);
    case 'no_elimination':
      return facts.reason === 'tie'
        ? 'The vote is split down the middle. Nobody is eliminated today.'
        : 'The town hesitates. Nobody is eliminated today.';
    case 'epilogue':
      return facts.winner === 'town'
        ? `The last of the Mafia has been found. ${ctx.theme} can finally sleep soundly. The town wins.`
        : `The Mafia now outnumber the honest folk. ${ctx.theme} belongs to them. The Mafia wins.`;
  }
}
