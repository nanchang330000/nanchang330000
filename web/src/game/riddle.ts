export const RIDDLE_POINTS = 20;

export function riddleCorrectCount(outcomes: (boolean | null)[]): number {
  return outcomes.filter((x) => x === true).length;
}

export function riddleScore(outcomes: (boolean | null)[]): number {
  return Math.min(100, riddleCorrectCount(outcomes) * RIDDLE_POINTS);
}

export function riddleOptionKey(index: number): string {
  return String(index + 1);
}
