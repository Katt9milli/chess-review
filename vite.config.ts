import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Route to the chess.com public API through the local server, used as a fallback when the app runs
// on your own computer (npm run dev / npm run phone / npm run preview).
const chesscomProxy = {
  '/chesscom': {
    target: 'https://api.chess.com',
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/chesscom/, ''),
    headers: { 'User-Agent': 'chess-review-local-app' },
  },
};

export default defineConfig({
  // GitHub Pages serves the site from /<repository>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  server: {
    port: 5173,
    open: !process.argv.includes('--host'), // opens the app in your browser on start
    proxy: chesscomProxy,
  },
  preview: { proxy: chesscomProxy },
});
