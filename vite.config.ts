import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: true, // opens the app in your browser on start
    // Fallback route to the chess.com public API in case the browser blocks a direct request.
    proxy: {
      '/chesscom': {
        target: 'https://api.chess.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/chesscom/, ''),
        headers: { 'User-Agent': 'chess-review-local-app' },
      },
    },
  },
  preview: {
    proxy: {
      '/chesscom': {
        target: 'https://api.chess.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/chesscom/, ''),
        headers: { 'User-Agent': 'chess-review-local-app' },
      },
    },
  },
});
