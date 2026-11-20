export const MatchPhase = { Deployment: 'Deployment', Play: 'Play' } as const;
export type MatchPhase = (typeof MatchPhase)[keyof typeof MatchPhase];
