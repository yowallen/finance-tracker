import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

const base = process.env.NODE_ENV === 'production' ? '/finance-tracker/' : '/'

// Dynamic imports (LedgerApp, Firestore, sheets) stay out of the entry.
// A hand-written manualChunks map previously pulled those chunks back in,
// because the Firebase SDK lives under @firebase/* rather than firebase/*.
export default defineConfig({
  base,
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  build: {
    chunkSizeWarningLimit: 800,
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter((dep) => !dep.includes('firebase-firestore') && !dep.includes('LedgerApp'))
      },
    },
  },
})
