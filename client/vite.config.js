import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  server: {
    proxy: {
      '/api': process.env.VITE_API_PROXY || 'http://localhost:5000',   // the browser tests point this at their own API
    },
  },
  build: {
    // Never inline fonts as data: URLs. The CSP in vercel.json only allows fonts from the site itself.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
  },
  plugins: [react()],
})
