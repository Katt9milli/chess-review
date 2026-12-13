import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { terminalPosition, toPositionInfo, type PositionInfo } from './analysis';
import type { Engine } from './engine';

/**
 * Live engine analysis for positions the user explores. `wanted` lists the positions to analyse,
 * most important first (the one on the board). Only one search runs at a time; when the board
 * moves on, a search for a position that is no longer wanted is stopped. Results are cached by FEN,
 * and `seed` (the game's own analysis) is used as-is.
 */
export function useLiveAnalysis(engine: Engine, wanted: string[], depth: number, seed: PositionInfo[]) {
  const cache = useRef<Map<string, PositionInfo> | null>(null);
  if (!cache.current) cache.current = new Map(seed.map((p) => [p.fen, { ...p, depth: Math.max(p.depth, depth) }]));
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const [partial, setPartial] = useState<PositionInfo | null>(null);
  const running = useRef<string | null>(null);
  const stopped = useRef<string | null>(null);
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;

  const pump = useCallback(() => {
    if (running.current) return;
    const map = cache.current!;
    const fen = wantedRef.current.find((f) => (map.get(f)?.depth ?? -1) < depth);
    if (!fen) return;
    const terminal = terminalPosition(fen);
    if (terminal) {
      map.set(fen, terminal);
      bump();
      pump();
      return;
    }
    running.current = fen;
    engine
      .analyze(fen, depth, 2, (r) => {
        // stream the evaluation of the position on the board as the search deepens
        if (fen === wantedRef.current[0] && r.lines.length) setPartial(toPositionInfo(fen, r, r.lines[0].depth));
      })
      .then((res) => {
        // A search that ended on its own is complete even if it reports a lower depth.
        const reached = stopped.current === fen ? (res.lines[0]?.depth ?? 0) : depth;
        const prev = map.get(fen);
        if (res.lines.length && (!prev || prev.depth <= reached)) map.set(fen, toPositionInfo(fen, res, reached));
        else if (!res.lines.length && !prev) map.set(fen, { fen, eval: { cp: 0 }, lines: [], depth: reached });
      })
      .catch(() => undefined)
      .finally(() => {
        running.current = null;
        stopped.current = null;
        bump();
        pump();
      });
  }, [engine, depth]);

  const key = wanted.join('|');
  useEffect(() => {
    if (running.current && !wantedRef.current.includes(running.current)) {
      stopped.current = running.current;
      engine.stop();
    }
    pump();
  }, [key, engine, pump]);

  useEffect(
    () => () => {
      if (running.current) stopped.current = running.current;
      engine.stop();
    },
    [engine],
  );

  /** Best analysis available for a position: finished, or the live partial one. */
  const get = useCallback(
    (fen: string): PositionInfo | undefined => {
      const done = cache.current!.get(fen);
      if (partial?.fen === fen && (!done || partial.depth > done.depth)) return partial;
      return done;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partial, version],
  );
  const isDone = useCallback((fen: string) => (cache.current!.get(fen)?.depth ?? -1) >= depth, [depth, version]);

  return { get, isDone, version, searching: running.current };
}
