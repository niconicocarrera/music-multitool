import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Two pages: today's app, and the window shell that will replace it.
  build: { rollupOptions: { input: ['index.html', 'desk.html'] } },
  server: {
    port: 5173,
    // Dev proxy: only active during local development
    proxy: mode === 'development' ? {
      '/api': {
        target: 'http://localhost:8000',
        rewrite: (path) => path.replace(/^\/api/, ''),
        timeout: 300000,
        proxyTimeout: 300000,
      },
    } : undefined,
  },
}))
