// Kleiner, reproduzierbarer Zufallsgenerator (mulberry32).
// Der Server hält den Zustand; so lassen sich Partien für Tests und Replays exakt nachspielen.

export function nextRandom(state: number): [value: number, next: number] {
  let t = (state + 0x6d2b79f5) >>> 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next];
}

/** Mischt eine Kopie des Arrays (Fisher-Yates) und gibt den neuen Zufallszustand zurück. */
export function shuffle<T>(items: T[], state: number): [T[], number] {
  const result = [...items];
  let s = state;
  for (let i = result.length - 1; i > 0; i--) {
    const [r, next] = nextRandom(s);
    s = next;
    const j = Math.floor(r * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return [result, s];
}
