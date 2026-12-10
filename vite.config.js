import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: true, // lets a phone on the same Wi-Fi open the app
    port: 5180,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:4180',
      '/socket.io': { target: 'http://localhost:4180', ws: true },
    },
  },
});
