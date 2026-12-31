/**
 * Browsers bring back the pinch zoom of before when a page reloads, so the app
 * could open enlarged and cut. Opening always starts at the normal size; after
 * that, zooming with the fingers works as usual.
 */
export function openUnzoomed() {
  if ((window.visualViewport?.scale ?? 1) <= 1.01) return
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  if (!meta) return
  const usual = meta.content
  // Only a page of another width lets go of the zoom: one point wider, for a
  // moment.
  const width = document.documentElement.clientWidth + 1
  meta.content = `width=${width}, initial-scale=1, maximum-scale=1`
  window.setTimeout(() => {
    meta.content = usual
  }, 300)
}
