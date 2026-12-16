import { defineConfig } from 'vite';

// The game is served from /<repo>/game/ on GitHub Pages; GAME_BASE is set by the deploy workflow.
export default defineConfig({
  base: process.env.GAME_BASE || './',
  test: { environment: 'node' },
} as any);
