import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@bunker\/shared\/pure$/, replacement: path.resolve(__dirname, '../shared/src/pure.ts') },
      { find: /^@bunker\/shared$/, replacement: path.resolve(__dirname, '../shared/src/index.ts') },
      { find: '@', replacement: path.resolve(__dirname, './src') }
    ],
  },
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    proxy: {
      '/socket.io': { target: 'http://localhost:4000', ws: true, changeOrigin: true },
      '/api': { target: 'http://localhost:4000', changeOrigin: true }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
})
