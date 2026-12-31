// The app of `npm run local`, opened to the home network so a phone can try it:
// same demo data, same code, changes show up by themselves. Run `npm run local`
// first (the database), then `npm run iphone` in another terminal.
// `npm run iphone -- dev` is the same with the development project in the
// cloud (.env.local), to try with one's own data and login.
import { readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { createServer, loadEnv } from 'vite'

// `npm run iphone -- pai`: the other side, a made-up person the demo account
// shares its cards with (pai.demo@example.test, in the local database only).
// `-- vini`: someone in its list who accepted.
const WHO = {
  eu: [5180, 'teste'],
  pai: [5181, 'Pai'],
  dev: [5182, 'dev'],
  vini: [5183, 'Vini'],
}
const who = Object.keys(WHO).find((name) => process.argv.includes(name)) ?? 'eu'
const [PORT, LABEL] = WHO[who]
const cloud = who === 'dev'
if (who === 'pai' || who === 'vini')
  process.env.VITE_LOCAL_EMAIL = `${who}.demo@example.test`
/** The phone reaches the local Supabase through this same address. */
const DATABASE = '/banco-local'

const MODE = cloud ? 'development' : 'offline'
const env = loadEnv(MODE, process.cwd(), 'VITE_')
const database = env.VITE_SUPABASE_URL ?? ''
// Never anything but the development project, or the Supabase of this
// computer with its made-up data.
const { projectRef } = JSON.parse(
  readFileSync('supabase/development.json', 'utf8'),
)
if (cloud && database !== `https://${projectRef}.supabase.co`) {
  console.error('O .env.local não aponta pro banco de desenvolvimento.')
  process.exit(1)
}
if (!cloud && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(database)) {
  console.error('Rode antes, em outro terminal: npm run local')
  process.exit(1)
}

// What the published app also has: without it, on the home screen, the iPhone
// takes every other address for another site and shows a browser bar. The name
// tells it from the real one.
const MANIFEST = JSON.stringify({
  name: `Aerarium ${LABEL}`,
  short_name: `Aerarium ${LABEL}`,
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#0A0A0A',
  theme_color: '#0A0A0A',
  icons: [
    { src: '/icons/icon-192.png?v=3', sizes: '192x192', type: 'image/png' },
    { src: '/icons/icon-512.png?v=3', sizes: '512x512', type: 'image/png' },
  ],
})

// The address on the home network (a VPN has one too, but not of these).
const address = Object.values(networkInterfaces())
  .flat()
  .find(
    (item) =>
      item?.family === 'IPv4' &&
      !item.internal &&
      /^192\.168\./.test(item.address),
  )?.address
if (!address) {
  console.error('Não achei o endereço desse computador na rede de casa.')
  process.exit(1)
}

if (!cloud)
  process.env.VITE_SUPABASE_URL = `http://${address}:${PORT}${DATABASE}`

const server = await createServer({
  mode: MODE,
  // Its own cache: `npm run local` is running from the same folder.
  cacheDir: `node_modules/.vite-iphone-${PORT}`,
  plugins: [
    {
      // Browsers only give randomUUID to https and to this computer itself.
      name: 'iphone-random-uuid',
      transformIndexHtml: () => [
        {
          tag: 'link',
          injectTo: 'head',
          attrs: { rel: 'manifest', href: '/teste.webmanifest' },
        },
        {
          tag: 'script',
          injectTo: 'head-prepend',
          children:
            "crypto.randomUUID ??= () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16))",
        },
        // `?antes`: as a phone that used the app before the glass looks, to see
        // what it finds on opening the new version.
        {
          tag: 'script',
          injectTo: 'head-prepend',
          children:
            "if (location.search.includes('antes')) { localStorage.removeItem('aerarium.visual'); localStorage.setItem('aerarium.tema', localStorage.getItem('aerarium.tema') ?? 'system'); history.replaceState(null, '', location.pathname) }",
        },
        // How smooth it scrolls on the phone itself: numbers only, written in
        // this terminal and nowhere else.
        {
          tag: 'script',
          injectTo: 'head-prepend',
          children: `(() => {
            const real = requestAnimationFrame.bind(window)
            let work = []
            window.requestAnimationFrame = (run) => real((at) => {
              const from = performance.now()
              run(at)
              work.push(performance.now() - from)
            })
            let on = false, last = 0, gaps = [], still = 0
            // The bounce at the end of the page, as the phone tells it.
            let bounce = []
            const tick = (at) => {
              const tile = document.querySelector('.wallet-tile')
              const over = scrollY - (document.documentElement.scrollHeight - innerHeight)
              if (tile && over > -6 && bounce.length < 60)
                bounce.push([over, tile.getBoundingClientRect().top, document.querySelector('.scene').getBoundingClientRect().top].map((n) => +n.toFixed(1)).join('/'))
              if (last) gaps.push(at - last)
              last = at
              if (performance.now() - still < 250) return real(tick)
              on = false
              if (bounce.length > 3) fetch('/medida', { method: 'POST', body: 'quique ' + [...new Set(bounce)].join(' ') }).catch(() => {})
              bounce = []
              if (gaps.length > 20) {
                const sorted = [...gaps].sort((a, b) => a - b)
                fetch('/medida', { method: 'POST', body: JSON.stringify({
                  fps: Math.round(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)),
                  piorQuadroMs: Math.round(sorted.at(-1)),
                  p95Ms: Math.round(sorted[Math.floor(sorted.length * 0.95)]),
                  desenhoMs: +(work.reduce((a, b) => a + b, 0) / Math.max(1, work.length)).toFixed(1),
                  desenhoPiorMs: Math.round(Math.max(0, ...work)),
                  quadros: gaps.length,
                  visual: document.documentElement.dataset.look + '-' + document.documentElement.dataset.shade,
                  tela: innerWidth + 'x' + innerHeight + '@' + devicePixelRatio,
                  safari: (navigator.userAgent.match(/Version.([0-9.]+)/) || [])[1],
                  app: [navigator.standalone, matchMedia('(display-mode: standalone)').matches].join(),
                }) }).catch(() => {})
              }
            }
            addEventListener('scroll', () => {
              still = performance.now()
              if (on) return
              on = true; last = 0; gaps = []; work = []
              real(tick)
            }, { passive: true, capture: true })
          })()`,
        },
      ],
      configureServer: (server) => {
        server.middlewares.use('/teste.webmanifest', (_, response) => {
          response.setHeader('Content-Type', 'application/manifest+json')
          response.end(MANIFEST)
        })
        server.middlewares.use('/medida', (request, response) => {
          let body = ''
          request.on('data', (part) => (body += part))
          request.on('end', () => {
            console.log('medida', body.slice(0, 1200))
            response.statusCode = 204
            response.end()
          })
        })
      },
    },
  ],
  server: {
    // Only the home network: not the VPN, not everywhere.
    host: address,
    port: PORT,
    strictPort: true,
    proxy: cloud
      ? {}
      : {
          [DATABASE]: {
            target: new URL(database).origin,
            changeOrigin: true,
            rewrite: (path) => path.slice(DATABASE.length),
          },
        },
  },
})
await server.listen()
console.log(`
  No iPhone, no mesmo Wi-Fi, abra no Safari:

    http://${address}:${PORT}

  ${cloud ? 'Banco de desenvolvimento: entre com seu e-mail e senha.' : 'Dados de mentira, os mesmos do computador.'} Pra parar: Ctrl+C.
`)
