/**
 * Fixed spoken phase cues (no AI). Spoken by the host screen so the group knows when to
 * close their eyes, look at their phones, or look up.
 */
export const CUES = {
  welcome: 'Welcome. Check your phone to see your secret role. Keep it to yourself.',
  nightFalls: 'Night falls. Everyone, close your eyes.',
  nightActions:
    'Mafia, choose your target on your phones. Doctor, choose someone to protect. Detective, choose someone to investigate.',
  sunrise: 'The sun rises. Everyone, open your eyes.',
  discuss: (seconds: number) => {
    const min = Math.round(seconds / 60);
    const span = seconds < 60 ? `${seconds} seconds` : min === 1 ? 'one minute' : `${min} minutes`;
    return `You have ${span} to discuss. Who among you is lying?`;
  },
  votingOpen: 'Voting is open. Vote on your phones, or choose to skip.',
  votesIn: 'The votes are in.',
  rolesRevealed: 'Here is who everyone really was.',
};
