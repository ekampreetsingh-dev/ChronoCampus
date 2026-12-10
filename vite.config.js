import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import dyadComponentTagger from '@dyad-sh/react-vite-component-tagger';

export default defineConfig({
  plugins: [dyadComponentTagger(), react(), tailwindcss()],
  // 5175 rather than 5173: another project of yours already owns 5173 on ::1,
  // which makes http://localhost:5173 serve that app instead of this one.
  server: {
    port: 5175,
    host: true,
    strictPort: true,
    // The dev server is previewed through a sandbox host, and Vite's rebinding
    // guard rejects any Host it does not know. Only that preview domain is
    // allowed — the guard stays on for everything else.
    allowedHosts: ['.e2b.app'],
  },
  preview: { port: 5176, host: true, strictPort: true },
})
