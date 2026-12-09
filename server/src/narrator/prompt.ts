/** Prompt construction for the AI narrator. */
import type { NarrationContext, NarrationFacts } from './types';

const TONE_GUIDE: Record<NarrationContext['tone'], string> = {
  funny: 'light, witty and playful, like a comedic radio host. Gentle jokes, never mean.',
  dramatic: 'suspenseful and theatrical, like a radio drama.',
  dark: 'grim, moody and noir, with dark humor.',
};

export function systemPrompt(ctx: NarrationContext): string {
  return [
    'You are the narrator of a live, in-person game of Mafia. Your lines are read aloud by text-to-speech to a group of friends.',
    `Setting: ${ctx.theme}. Tone: ${TONE_GUIDE[ctx.tone]}`,
    '',
    'Hard rules:',
    '- Narrate ONLY the event you are given. Never invent deaths, survivals, accusations, clues, or any other game events.',
    '- Never state, guess, or hint at anyone\'s secret role or team (Mafia, Doctor, Detective, Town), unless the event is the epilogue, which lists the roles.',
    '- Never hint at who the killer is or who protected anyone. Do not name a protector.',
    '- Only mention players by the names you are given. Do not mention dead players as if they were alive.',
    '- Write 2 to 4 short sentences, for speaking aloud. Plain text only: no markdown, no lists, no emoji, no stage directions, no quotation marks around the whole reply.',
    '- Use each player name in a natural spoken way so text-to-speech pronounces it clearly.',
    '- Keep continuity with the earlier events of the story where it helps, but keep it brief.',
  ].join('\n');
}

function describeEvent(facts: NarrationFacts): string {
  switch (facts.event) {
    case 'intro':
      return `Open the game: describe the setting and say that the Mafia hides among these people: ${facts.players.join(', ')}. Do not describe any deaths.`;
    case 'night_kill':
      return `Morning announcement: ${facts.victim} was killed during the night (say this once, clearly).`;
    case 'attack_survived':
      return `Morning announcement: ${facts.target} was attacked during the night but survived, because someone protected them. Do not say who protected them. Nobody died.`;
    case 'quiet_night':
      return 'Morning announcement: nothing happened last night. Nobody was attacked and nobody died.';
    case 'day_elimination':
      return `The town voted, and ${facts.eliminated} is eliminated (out of the game). Do not reveal or hint at their role or whether the town was right.`;
    case 'no_elimination': {
      const why =
        facts.reason === 'tie' ? 'the vote was a tie' : facts.reason === 'skip' ? 'most people voted to skip' : 'nobody voted';
      return `The town vote ended with no elimination because ${why}. Nobody dies.`;
    }
    case 'epilogue': {
      const roles = facts.roles
        .map((r) => `${r.name}: ${r.role === 'town' ? 'townsperson' : r.role}${r.alive ? '' : ' (dead)'}`)
        .join('; ');
      return `The game is over. The ${facts.winner === 'town' ? 'Town' : 'Mafia'} won. Secret roles were: ${roles}. Write a short epilogue (3 to 4 sentences) wrapping up the story and naming the Mafia members. Do not list everyone's role: the screen already shows them.`;
    }
  }
}

export function userPrompt(facts: NarrationFacts, ctx: NarrationContext): string {
  const parts = [];
  if (ctx.priorEvents.length) parts.push(`Story so far:\n- ${ctx.priorEvents.slice(-8).join('\n- ')}`);
  if (facts.event !== 'epilogue' && facts.event !== 'intro') {
    parts.push(`Players still alive: ${ctx.alivePlayers.join(', ')}.`);
  }
  parts.push(`Round ${ctx.round}. Event to narrate: ${describeEvent(facts)}`);
  return parts.join('\n\n');
}
