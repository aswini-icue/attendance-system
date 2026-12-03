import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true, // fail instead of drifting to 5174 (CLIENT_URL/CORS expects 5173)
    open: true, // launch http://localhost:5173 in the default browser on `npm run dev`
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
    },
  },
});
