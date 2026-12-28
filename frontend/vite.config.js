import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { inlineStorefrontCriticalCss } from './scripts/critical-css.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), inlineStorefrontCriticalCss()],
  build: { sourcemap: true },
})
