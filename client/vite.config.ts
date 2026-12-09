import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// In `npm run dev`, Vite serves the app on the LAN (port 5173) and proxies Socket.IO
// to the game server on port 3000. In `npm start`, the game server serves the built app.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@mafia/shared': path.resolve(__dirname, '../shared/src/index.ts') },
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
