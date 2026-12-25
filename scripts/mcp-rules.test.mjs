// @vitest-environment node
import { expect, it } from 'vitest'
import { bundleRules, savedRules } from './mcp-rules.mjs'

// The MCP server imports from the bank with the app's rules: a change in src/
// without `npm run mcp:rules` would leave it with the old ones.
it('as regras do banco no MCP são as mesmas do app', async () => {
  expect((await bundleRules()) === savedRules(), 'Rode npm run mcp:rules').toBe(
    true,
  )
}, 30_000)
