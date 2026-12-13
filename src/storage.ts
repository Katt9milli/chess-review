// Small localStorage helpers. Everything is optional: the app works without storage.
import { ANALYSIS_VERSION, type GameAnalysis } from './analysis';

const PREFIX = 'chess-review:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Cached analyses keyed by game id; the oldest are evicted when storage is full. */
export function loadAnalysis(id: string, minDepth: number): GameAnalysis | null {
  const a = load<GameAnalysis | null>(`analysis:${id}`, null);
  return a && a.version === ANALYSIS_VERSION && a.depth >= minDepth ? a : null;
}

export function saveAnalysis(id: string, a: GameAnalysis) {
  const index = load<string[]>('analysis-index', []).filter((x) => x !== id);
  index.push(id);
  while (!save(`analysis:${id}`, a) && index.length > 1) {
    const oldest = index.shift()!;
    try {
      localStorage.removeItem(PREFIX + `analysis:${oldest}`);
    } catch {
      break;
    }
  }
  save('analysis-index', index);
  const summaries = load<Record<string, [number, number]>>('accuracy', {});
  summaries[id] = [Math.round(a.white.accuracy * 10) / 10, Math.round(a.black.accuracy * 10) / 10];
  save('accuracy', summaries);
}

export function accuracySummaries() {
  return load<Record<string, [number, number]>>('accuracy', {});
}
