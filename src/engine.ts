// Thin UCI wrapper around Stockfish running in a Web Worker.

const IS_MOBILE =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));

export interface EngineLine {
  /** Centipawns from the side to move's point of view (undefined when mate is set). */
  cp?: number;
  /** Mate in N from the side to move's point of view (negative: getting mated). */
  mate?: number;
  /** Principal variation in UCI notation. */
  pv: string[];
  depth: number;
}

export interface EngineResult {
  lines: EngineLine[]; // sorted by multipv index (best first)
  bestMove: string | null;
}

export class Engine {
  private worker: Worker;
  private listeners: ((line: string) => void)[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private ready: Promise<void>;
  private multiPv = 1;

  constructor(url = `${import.meta.env.BASE_URL}engine/stockfish.js`) {
    this.worker = new Worker(url);
    this.worker.onmessage = (e: MessageEvent) => {
      const line = typeof e.data === 'string' ? e.data : String(e.data);
      for (const l of [...this.listeners]) l(line);
    };
    this.ready = (async () => {
      await this.sendAndWait('uci', (l) => l === 'uciok');
      this.send(`setoption name Hash value ${IS_MOBILE ? 16 : 32}`);
      await this.isReady();
    })();
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private sendAndWait(cmd: string, done: (line: string) => boolean, onLine?: (line: string) => void): Promise<string> {
    return new Promise((resolve) => {
      const listener = (line: string) => {
        onLine?.(line);
        if (done(line)) {
          this.listeners = this.listeners.filter((l) => l !== listener);
          resolve(line);
        }
      };
      this.listeners.push(listener);
      this.send(cmd);
    });
  }

  private isReady() {
    return this.sendAndWait('isready', (l) => l === 'readyok');
  }

  newGame(): Promise<void> {
    return this.enqueue(async () => {
      await this.ready;
      this.send('ucinewgame');
      await this.isReady();
    });
  }

  /** Analyse a position to a fixed depth. Calls are queued and run one at a time. */
  analyze(fen: string, depth: number, multiPv = 1, onInfo?: (r: EngineResult) => void): Promise<EngineResult> {
    return this.enqueue(async () => {
      await this.ready;
      if (multiPv !== this.multiPv) {
        this.send(`setoption name MultiPV value ${multiPv}`);
        this.multiPv = multiPv;
        await this.isReady();
      }
      const lines: EngineLine[] = [];
      this.send(`position fen ${fen}`);
      const last = await this.sendAndWait(
        `go depth ${depth}`,
        (l) => l.startsWith('bestmove'),
        (l) => {
          const parsed = parseInfo(l);
          if (parsed) {
            lines[parsed.index] = parsed.line;
            onInfo?.({ lines: lines.filter(Boolean), bestMove: null });
          }
        },
      );
      const bm = last.split(' ')[1];
      return { lines: lines.filter(Boolean), bestMove: bm && bm !== '(none)' ? bm : null };
    });
  }

  stop() {
    this.send('stop');
  }

  terminate() {
    this.worker.terminate();
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

function parseInfo(l: string): { index: number; line: EngineLine } | null {
  if (!l.startsWith('info') || !l.includes(' pv ') || l.includes('lowerbound') || l.includes('upperbound')) return null;
  const tok = l.split(' ');
  const get = (key: string) => {
    const i = tok.indexOf(key);
    return i >= 0 ? tok[i + 1] : undefined;
  };
  const depth = Number(get('depth') ?? 0);
  const index = Number(get('multipv') ?? 1) - 1;
  const si = tok.indexOf('score');
  if (si < 0) return null;
  const kind = tok[si + 1];
  const val = Number(tok[si + 2]);
  const pv = tok.slice(tok.indexOf('pv') + 1);
  const line: EngineLine = { pv, depth };
  if (kind === 'mate') line.mate = val;
  else line.cp = val;
  return { index, line };
}

export interface AnalysisEngine {
  /** How many positions can be searched at the same time. */
  readonly size?: number;
  newGame(): Promise<void>;
  analyze(fen: string, depth: number, multiPv?: number): Promise<EngineResult>;
  stop(): void;
}

/**
 * Several single-threaded Stockfish workers searching different positions at the same time.
 * This gives multi-core speed without needing SharedArrayBuffer / cross-origin isolation.
 */
export class EnginePool implements AnalysisEngine {
  private engines: Engine[] = [];
  private idle: Engine[] = [];
  private waiting: ((e: Engine) => void)[] = [];

  constructor(size = defaultPoolSize()) {
    for (let i = 0; i < size; i++) {
      const e = new Engine();
      this.engines.push(e);
      this.idle.push(e);
    }
  }

  get size() {
    return this.engines.length;
  }

  async newGame() {
    await Promise.all(this.engines.map((e) => e.newGame()));
  }

  async analyze(fen: string, depth: number, multiPv = 1): Promise<EngineResult> {
    const engine = this.idle.pop() ?? (await new Promise<Engine>((r) => this.waiting.push(r)));
    try {
      return await engine.analyze(fen, depth, multiPv);
    } finally {
      const next = this.waiting.shift();
      if (next) next(engine);
      else this.idle.push(engine);
    }
  }

  stop() {
    this.engines.forEach((e) => e.stop());
  }
}

function defaultPoolSize() {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  // Phones have many cores but little memory per tab: keep the pool small there.
  return Math.max(1, Math.min(IS_MOBILE ? 2 : 4, cores - 1));
}
