// Take the connection string only from the local CLI. Never open a linked project.
import { execSync, spawnSync } from 'node:child_process'
const env = execSync('npx supabase status -o env', {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
})
const db = env.match(/^DB_URL="([^"]+)"/m)?.[1]
if (!db || new URL(db).host !== '127.0.0.1:54322')
  throw Error('Ligue o Supabase local com npm run local.')
const result = spawnSync(
  'npx --yes deno@2.9.10 test --no-lock --node-modules-dir=none --allow-env --allow-net=127.0.0.1:54322 tests/mcp/integration.ts tests/mcp/bank.ts tests/mcp/month.ts tests/mcp/plan.ts tests/mcp/subscription.ts',
  { shell: true, stdio: 'inherit', env: { ...process.env, MCP_TEST_DB: db } },
)
process.exit(result.status ?? 1)
