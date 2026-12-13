import { useRef, useState } from 'react';
import { Engine, EnginePool } from './engine';
import { Home } from './components/Home';
import { Review, type ReviewGame } from './components/Review';
import { load, save } from './storage';

export default function App() {
  const engineRef = useRef<EnginePool | null>(null);
  const liveRef = useRef<Engine | null>(null);
  const [game, setGame] = useState<ReviewGame | null>(null);
  const [depth, setDepthState] = useState<number>(() => load('depth', 16));
  const setDepth = (d: number) => {
    setDepthState(d);
    save('depth', d);
  };
  const engine = () => (engineRef.current ??= new EnginePool());
  // A separate engine for exploring your own moves, so it never waits behind a full-game review.
  const liveEngine = () => (liveRef.current ??= new Engine());

  return game ? (
    <Review key={game.id} game={game} engine={engine()} liveEngine={liveEngine} depth={depth} onBack={() => setGame(null)} />
  ) : (
    <Home onReview={setGame} depth={depth} setDepth={setDepth} />
  );
}
