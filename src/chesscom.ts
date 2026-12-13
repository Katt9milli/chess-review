// Client for the chess.com public API (https://www.chess.com/news/view/published-data-api).
// No login is needed: games are public and fetched by username.

export interface ChessComPlayer {
  username: string;
  rating: number;
  result: string; // win, checkmated, resigned, timeout, agreed, repetition, stalemate, ...
}

export interface ChessComGame {
  url: string;
  pgn: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class: 'daily' | 'rapid' | 'blitz' | 'bullet' | string;
  rules: string;
  white: ChessComPlayer;
  black: ChessComPlayer;
  accuracies?: { white: number; black: number };
  uuid?: string;
}

export interface ChessComProfile {
  username: string;
  name?: string;
  avatar?: string;
  url: string;
  country?: string;
}

const DIRECT = 'https://api.chess.com/pub';
const PROXY = '/chesscom/pub'; // Vite dev/preview proxy (see vite.config.ts)
// The proxy only exists when the app is served by Vite on your own computer, not on a static host.
const HAS_PROXY = import.meta.env.DEV || /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);

async function getJson<T>(path: string): Promise<T> {
  let lastError: unknown;
  for (const base of HAS_PROXY ? [DIRECT, PROXY] : [DIRECT]) {
    try {
      const res = await fetch(base + path, { headers: { Accept: 'application/json' } });
      if (res.status === 404) throw new NotFoundError();
      if (!res.ok) throw new Error(`chess.com answered ${res.status}`);
      return (await res.json()) as T;
    } catch (e) {
      if (e instanceof NotFoundError) throw e;
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not reach chess.com');
}

export class NotFoundError extends Error {
  constructor() {
    super('No chess.com player with that username');
  }
}

export function getProfile(username: string) {
  return getJson<ChessComProfile>(`/player/${encodeURIComponent(username.toLowerCase())}`);
}

export async function getArchives(username: string): Promise<string[]> {
  const r = await getJson<{ archives: string[] }>(`/player/${encodeURIComponent(username.toLowerCase())}/games/archives`);
  return r.archives ?? [];
}

/** Games for one monthly archive URL, newest first. Variants (Chess960, etc.) are excluded. */
export async function getArchiveGames(archiveUrl: string): Promise<ChessComGame[]> {
  const path = archiveUrl.replace(/^https:\/\/api\.chess\.com\/pub/, '');
  const r = await getJson<{ games: ChessComGame[] }>(path);
  return (r.games ?? []).filter((g) => g.rules === 'chess' && g.pgn).sort((a, b) => b.end_time - a.end_time);
}

export function gameId(g: ChessComGame) {
  return g.uuid ?? g.url;
}

export function resultFor(g: ChessComGame, username: string): 'win' | 'loss' | 'draw' {
  const me = g.white.username.toLowerCase() === username.toLowerCase() ? g.white : g.black;
  if (me.result === 'win') return 'win';
  const drawResults = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
  return drawResults.includes(me.result) ? 'draw' : 'loss';
}

export function describeTimeControl(tc: string, timeClass: string) {
  if (timeClass === 'daily') {
    const secs = Number(tc.split('/')[1] ?? 0);
    return secs ? `${Math.round(secs / 86400)} day${secs >= 172800 ? 's' : ''}` : 'Daily';
  }
  const [base, inc] = tc.split('+').map(Number);
  const mins = base >= 60 ? `${base / 60}` : `${base}s`;
  return inc ? `${mins}+${inc}` : `${mins} min`;
}
