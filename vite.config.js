import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { host: true, port: 5173 },
  // Core logic is pure JS, so tests run in plain node (no DOM needed).
  test: { environment: 'node', include: ['src/**/*.test.js'] },
});
