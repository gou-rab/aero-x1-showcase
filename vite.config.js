import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
    // three.js + drei form one large vendor chunk; that is expected for a WebGL showcase.
    chunkSizeWarningLimit: 2600,
  },
})
