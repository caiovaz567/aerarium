/**
 * Everybody starts in glass; the app as it was before ("Antigo", key "atual")
 * is a choice. These tests describe that one, so by default the browser is of
 * someone who picked it. The glass looks have their own (glass.spec.ts).
 */
export const USED_BROWSER = {
  cookies: [],
  origins: [5173, 5175, 4173].map((port) => ({
    origin: `http://127.0.0.1:${port}`,
    localStorage: [{ name: 'aerarium.visual', value: 'atual' }],
  })),
}
/** Someone opening the app for the first time. */
export const NEW_BROWSER = { cookies: [], origins: [] }
