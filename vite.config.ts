import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import development from './supabase/development.json' with { type: 'json' }

// A branch gets its own address on Vercel to be tried before main. There every
// change is a test, so it never runs on the real data: a build for it stops
// unless it points to the development project.
const preview = process.env.VERCEL_ENV === 'preview'
if (
  preview &&
  process.env.VITE_SUPABASE_URL !==
    `https://${development.projectRef}.supabase.co`
)
  throw new Error(
    'Endereço de teste sem o banco de desenvolvimento: na Vercel, em Settings, Environment Variables, ponha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY do desenvolvimento em Preview.',
  )

export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    // The service worker only keeps the app shell; Supabase calls
    // (financial data) always go to the network and are never cached.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeManifestIcons: false,
      // The test address asks for a Vercel login, also for the manifest.
      useCredentials: preview,
      manifest: {
        name: 'Aerarium',
        short_name: 'Aerarium',
        description: 'Suas finanças, mês a mês.',
        lang: 'pt-BR',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#0A0A0A',
        background_color: '#0A0A0A',
        icons: [
          {
            src: '/icons/icon-192.png?v=3',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png?v=3',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/icon-maskable-512.png?v=3',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Only the system asks for these, when the app is installed.
        globIgnores: ['icons/*.png'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Libraries change less than the app, so they get their own files.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
            },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            {
              name: 'vendor',
              test: /node_modules[\\/](@tanstack|date-fns)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/scripts/data/**',
        '**/aerarium-backup-*.json',
      ],
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: [
      'src/**/*.test.{ts,tsx}',
      'scripts/**/*.test.{ts,mjs}',
      'supabase/functions/_shared/**/*.test.ts',
    ],
    clearMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: [
        'src/domain/**/*.test.ts',
        'src/domain/__fixtures__/**',
        'src/domain/types.ts',
      ],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: { lines: 95, statements: 95, functions: 95, branches: 90 },
    },
  },
})
