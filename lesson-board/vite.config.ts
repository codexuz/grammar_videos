import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Tauri expects a fixed port and wants to keep its own logs visible
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  optimizeDeps: {
    exclude: ['pdfjs-dist'],
  },
  build: {
    // WebView2 on Windows is evergreen Chromium
    target: 'esnext',
  },
});
