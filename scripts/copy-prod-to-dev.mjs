// npm run dev:copiar-prod
//
// Copies YOUR data from production into YOUR account in development, so the
// app can be tried locally with real numbers. Production is only read (with
// your own login, through RLS, like the app). Development: your data there is
// replaced by the copy. Login: scripts/login.mjs (asked once, then kept).
// A copy of what was read is saved in scripts/data/ (outside Git).
//
// Left out on purpose: sharing with another account (it points to production
// users; the people come with their names only) and the daily email (off in
// development).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readData, replaceData, TABLES } from './copy-data.mjs'
import { ask, env, PROD_URL, prodKey, signedIn } from './login.mjs'
const DEV_REF = JSON.parse(
  readFileSync('supabase/development.json', 'utf8'),
).projectRef

async function main() {
  const devUrl = env('VITE_SUPABASE_URL')
  const devKey = env('VITE_SUPABASE_PUBLISHABLE_KEY')
  if (!devUrl.includes(DEV_REF))
    throw new Error(`O .env.local não aponta pro desenvolvimento (${DEV_REF}).`)

  console.log('\nCopiar seus dados da PRODUÇÃO pro DESENVOLVIMENTO.')
  console.log(
    'A produção só é lida. No desenvolvimento, seus dados são trocados.\n',
  )
  const prod = await signedIn({
    url: PROD_URL,
    key: await prodKey(),
    label: 'da produção',
    name: 'prod',
  })

  const copy = await readData(prod.client)
  mkdirSync('scripts/data', { recursive: true })
  const file = `scripts/data/prod-${new Date().toISOString().slice(0, 10)}.json`
  writeFileSync(file, JSON.stringify(copy, null, 2))
  console.log(`\nLido da produção (cópia em ${file}):`)
  for (const table of TABLES) console.log(`  ${table}: ${copy[table].length}`)

  const dev = await signedIn({
    url: devUrl,
    key: devKey,
    label: 'do desenvolvimento',
    name: 'dev',
    samePassword: prod.password,
  })
  const sure = await ask(
    '\nApagar seus dados do DESENVOLVIMENTO e colocar a cópia? (s/n) ',
  )
  if (!/^s(im)?$/i.test(sure)) {
    console.log('Nada foi mudado.')
    return
  }

  await replaceData(dev.client, dev.userId, copy)
  console.log('\nPronto: o desenvolvimento tem a cópia dos seus dados.')
  console.log('No computador: npm run dev. No celular: npm run iphone -- dev.')
  console.log('Entre com o mesmo e-mail.\n')
}

main().catch((error) => {
  console.error(`\n${error.message}\n`)
  process.exit(1)
})
