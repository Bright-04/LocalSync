import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  server: {
    // Run `npm run dev:worker` next to this for rooms and signaling.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
});
