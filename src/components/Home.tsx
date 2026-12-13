import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import {
  describeTimeControl,
  gameId,
  getArchiveGames,
  getArchives,
  getProfile,
  resultFor,
  type ChessComGame,
  type ChessComProfile,
} from '../chesscom';
import { accuracySummaries, load, save } from '../storage';
import type { ReviewGame } from './Review';
import { useWidth } from './EvalGraph';

const TIME_CLASSES = ['all', 'bullet', 'blitz', 'rapid', 'daily'] as const;
type TimeClass = (typeof TIME_CLASSES)[number];

export function Home({
  onReview,
  depth,
  setDepth,
}: {
  onReview: (g: ReviewGame) => void;
  depth: number;
  setDepth: (d: number) => void;
}) {
  const [username, setUsername] = useState<string>(() => load('username', ''));
  const [input, setInput] = useState(username);
  const [profile, setProfile] = useState<ChessComProfile | null>(null);
  const [archives, setArchives] = useState<string[]>([]);
  const [loadedMonths, setLoadedMonths] = useState(0);
  const [games, setGames] = useState<ChessComGame[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TimeClass>(() => load('filter', 'all'));
  const [pgn, setPgn] = useState('');
  const [pgnError, setPgnError] = useState<string | null>(null);
  const accuracies = useMemo(() => accuracySummaries(), []);

  const loadMonths = useCallback(async (list: string[], from: number, minGames: number) => {
    let i = from;
    const found: ChessComGame[] = [];
    // archives are oldest-first; walk backwards from the most recent month
    while (i < list.length && (found.length < minGames || i === from)) {
      found.push(...(await getArchiveGames(list[list.length - 1 - i])));
      i++;
    }
    return { found, next: i };
  }, []);

  const connect = useCallback(
    async (name: string) => {
      const u = name.trim();
      if (!u) return;
      setBusy(true);
      setError(null);
      try {
        const [p, list] = await Promise.all([getProfile(u), getArchives(u)]);
        setProfile(p);
        setArchives(list);
        setUsername(p.username ?? u);
        save('username', p.username ?? u);
        const { found, next } = await loadMonths(list, 0, 25);
        setGames(found);
        setLoadedMonths(next);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not reach chess.com');
        setGames([]);
        setProfile(null);
      } finally {
        setBusy(false);
      }
    },
    [loadMonths],
  );

  // Fetch the latest games automatically for a remembered account.
  useEffect(() => {
    if (username) connect(username);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadOlder = async () => {
    setBusy(true);
    try {
      const { found, next } = await loadMonths(archives, loadedMonths, 10);
      setGames((g) => [...g, ...found]);
      setLoadedMonths(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load older games');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () => {
    save('username', '');
    setUsername('');
    setProfile(null);
    setGames([]);
    setArchives([]);
    setInput('');
  };

  const shown = games.filter((g) => filter === 'all' || g.time_class === filter);

  const reviewPgn = () => {
    try {
      const c = new Chess();
      c.loadPgn(pgn.trim());
      if (!c.history().length) throw new Error('No moves found in this PGN.');
      const h = c.getHeaders();
      let hash = 0;
      for (const ch of pgn) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
      setPgnError(null);
      onReview({ id: `pgn:${hash}`, pgn: pgn.trim(), url: h.Link || undefined });
    } catch (e) {
      setPgnError(e instanceof Error ? e.message : 'That PGN could not be read.');
    }
  };

  return (
    <div className="page">
      <header className="hero">
        <div>
          <h1>Game Review</h1>
          <p className="muted">
            Every move of your chess.com games classified and explained, with an evaluation bar, evaluation graph and accuracy.
          </p>
        </div>
        <label className="depth">
          <span className="muted small">Engine depth</span>
          <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
            <option value={12}>Fast (12)</option>
            <option value={16}>Standard (16)</option>
            <option value={20}>Deep (20)</option>
          </select>
        </label>
      </header>

      <section className="panel connect">
        {profile ? (
          <div className="profile">
            {profile.avatar ? <img src={profile.avatar} alt="" width={44} height={44} /> : <div className="avatar-ph">{username[0]?.toUpperCase()}</div>}
            <div>
              <strong>{profile.username ?? username}</strong>
              {profile.name && <div className="muted small">{profile.name}</div>}
            </div>
            <span className="grow" />
            <button className="btn ghost" onClick={() => connect(username)} disabled={busy}>
              Refresh
            </button>
            <button className="btn ghost" onClick={disconnect}>
              Disconnect
            </button>
          </div>
        ) : (
          <form
            className="connect-form"
            onSubmit={(e) => {
              e.preventDefault();
              connect(input);
            }}
          >
            <label htmlFor="username">
              <strong>Connect your chess.com account</strong>
              <span className="muted small"> Your username is enough: games come from chess.com's public API, no password needed.</span>
            </label>
            <div className="row">
              <input id="username" value={input} onChange={(e) => setInput(e.target.value)} placeholder="chess.com username" autoComplete="off" />
              <button className="btn primary" disabled={busy || !input.trim()}>
                {busy ? 'Connecting…' : 'Connect'}
              </button>
            </div>
          </form>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      {profile && (
        <>
          <div className="filters" role="tablist">
            {TIME_CLASSES.map((t) => (
              <button
                key={t}
                className={`chip ${filter === t ? 'on' : ''}`}
                onClick={() => {
                  setFilter(t);
                  save('filter', t);
                }}
              >
                {t[0].toUpperCase() + t.slice(1)}
                <span className="muted"> {t === 'all' ? games.length : games.filter((g) => g.time_class === t).length}</span>
              </button>
            ))}
          </div>

          <RatingChart games={shown} username={username} />

          <section className="panel games">
            {busy && !games.length && <p className="muted">Loading your games…</p>}
            {!busy && !shown.length && <p className="muted">No games in the months loaded so far.</p>}
            {shown.map((g) => (
              <GameRow key={gameId(g)} g={g} username={username} accuracy={accuracies[gameId(g)]} onReview={onReview} />
            ))}
            {loadedMonths < archives.length && (
              <button className="btn ghost wide" onClick={loadOlder} disabled={busy}>
                {busy ? 'Loading…' : 'Load older games'}
              </button>
            )}
          </section>
        </>
      )}

      <section className="panel">
        <details>
          <summary>
            <strong>Review any game from a PGN</strong>
          </summary>
          <textarea value={pgn} onChange={(e) => setPgn(e.target.value)} placeholder={'[Event "..."]\n\n1. e4 e5 2. Nf3 ...'} rows={7} />
          {pgnError && <p className="error">{pgnError}</p>}
          <button className="btn primary" onClick={reviewPgn} disabled={!pgn.trim()}>
            Review PGN
          </button>
        </details>
      </section>
    </div>
  );
}

function GameRow({
  g,
  username,
  accuracy,
  onReview,
}: {
  g: ChessComGame;
  username: string;
  accuracy?: [number, number];
  onReview: (g: ReviewGame) => void;
}) {
  const meWhite = g.white.username.toLowerCase() === username.toLowerCase();
  const me = meWhite ? g.white : g.black;
  const opp = meWhite ? g.black : g.white;
  const res = resultFor(g, username);
  const date = new Date(g.end_time * 1000);
  const myAcc = accuracy ? accuracy[meWhite ? 0 : 1] : g.accuracies ? g.accuracies[meWhite ? 'white' : 'black'] : undefined;
  return (
    <div className="game-row">
      <span className={`result ${res}`}>{res === 'win' ? 'W' : res === 'loss' ? 'L' : 'D'}</span>
      <div className="game-players">
        <div>
          <span className={`dot ${meWhite ? 'w' : 'b'}`} /> {me.username} <span className="muted">({me.rating})</span>
        </div>
        <div>
          <span className={`dot ${meWhite ? 'b' : 'w'}`} /> {opp.username} <span className="muted">({opp.rating})</span>
        </div>
      </div>
      <div className="game-meta muted small">
        <div>
          {g.time_class} · {describeTimeControl(g.time_control, g.time_class)}
        </div>
        <div>{date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
      </div>
      <div className="game-acc small">{myAcc !== undefined ? <span title="Your accuracy">{myAcc.toFixed(1)}</span> : null}</div>
      <button className="btn primary" onClick={() => onReview({ id: gameId(g), pgn: g.pgn, url: g.url, orientation: meWhite ? 'white' : 'black' })}>
        Review
      </button>
    </div>
  );
}

/** The player's rating over the loaded games (oldest to newest). */
function RatingChart({ games, username }: { games: ChessComGame[]; username: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = 140;
  const pts = games
    .filter((g) => g.rated)
    .map((g) => ({ t: g.end_time, r: (g.white.username.toLowerCase() === username.toLowerCase() ? g.white : g.black).rating }))
    .sort((a, b) => a.t - b.t);
  if (pts.length < 2) return null;
  const min = Math.min(...pts.map((p) => p.r));
  const max = Math.max(...pts.map((p) => p.r));
  const pad = Math.max(10, (max - min) * 0.15);
  const lo = min - pad;
  const hi = max + pad;
  const x = (i: number) => 8 + (i / (pts.length - 1)) * (width - 16);
  const y = (r: number) => 10 + (1 - (r - lo) / (hi - lo)) * (height - 30);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.r).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1].r;
  const change = last - pts[0].r;
  return (
    <section className="panel rating">
      <div className="rating-head">
        <strong>Rating</strong>
        <span className="rating-now">{last}</span>
        <span className={change >= 0 ? 'up' : 'down'}>
          {change >= 0 ? '▲' : '▼'} {Math.abs(change)}
        </span>
        <span className="muted small">over the last {pts.length} rated games shown · range {min}–{max}</span>
      </div>
      <div ref={ref} style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height}>
            {[min, max].map((r) => (
              <g key={r}>
                <line x1={0} x2={width} y1={y(r)} y2={y(r)} stroke="var(--line)" strokeDasharray="3 4" />
                <text x={width - 4} y={y(r) - 4} textAnchor="end" fontSize="11" fill="var(--muted)">
                  {r}
                </text>
              </g>
            ))}
            <path d={`${d} L${x(pts.length - 1)},${height - 20} L${x(0)},${height - 20} Z`} fill="var(--accent)" opacity={0.12} />
            <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2.2} strokeLinejoin="round" />
            <circle cx={x(pts.length - 1)} cy={y(last)} r={4} fill="var(--accent)" />
          </svg>
        )}
      </div>
    </section>
  );
}
