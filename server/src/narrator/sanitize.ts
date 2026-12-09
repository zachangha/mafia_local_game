/** Clean model output so it reads well aloud: no markdown, emoji, quotes-wrapping, or excess length. */
export function sanitizeForSpeech(raw: string): string {
  let text = raw
    .replace(/\p{Extended_Pictographic}/gu, '') // emoji
    .replace(/[*_#`>~|\[\]]/g, '') // markdown syntax
    .replace(/^\s*[-•]\s+/gm, '') // bullet points
    .replace(/\s+/g, ' ')
    .trim();
  // Strip wrapping quotes the model sometimes adds.
  text = text.replace(/^["“](.*)["”]$/s, '$1').trim();
  // Hard cap at ~6 sentences / 700 chars so a runaway reply can't stall the game.
  const sentences = text.match(/[^.!?]+[.!?]+["”']?/g) ?? [text];
  text = sentences.slice(0, 6).join(' ').trim();
  if (text.length > 700) text = text.slice(0, 700).replace(/\s+\S*$/, '') + '.';
  return text;
}
