/** How the narrator voice should sound, per tone. Passed to the voice model as delivery notes. */
import type { Tone } from '@mafia/shared';

const TONE_STYLE: Record<Tone, string> = {
  funny:
    'A playful, witty radio host with great comic timing. Warm and upbeat, a little mischievous, with small pauses before punchlines.',
  dramatic:
    'A classic radio-drama narrator. Rich and measured, building suspense, with dramatic pauses before names and big reveals.',
  dark:
    'A weary film-noir narrator. Low, slow and ominous, with heavy pauses and a hint of grim humor.',
};

export function voiceStyle(tone: Tone, theme: string, kind: 'cue' | 'story'): string {
  const base = `${TONE_STYLE[tone]} The game is set in: ${theme}.`;
  return kind === 'cue'
    ? `${base} This line is an instruction to the players: say it clearly and calmly, at a steady pace.`
    : `${base} Perform it with feeling, but keep a natural storytelling pace.`;
}
