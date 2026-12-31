// The app icons: the temple in glass over the landscape, square corners (iOS
// rounds them itself). The picture was made by the owner
// (scripts/icons/templo-de-vidro.jpg, with only sky behind the columns, since
// the temple is above the hills); here it is brought closer and its edges lit, or at the size of a phone's home screen glass this clear is not seen.
// The browser tab is far too small for it and gets a flat drawing (SVG).
// Run with `npm run icons`; the files are committed.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const picture = await readFile(
  new URL('./icons/templo-de-vidro.jpg', import.meta.url),
)
/** The side of the picture, and the five pieces of glass measured on it. */
const SIDE = 1254
const GLASS =
  '<path d="M604 270Q627 258 650 270L978 470Q1004 492 994 520Q984 543 955 543H300Q270 543 259 520Q250 492 275 470Z"/><rect x="329" y="595" width="132" height="247" rx="64"/><rect x="561" y="595" width="132" height="247" rx="64"/><rect x="794" y="595" width="132" height="247" rx="64"/><rect x="251" y="889" width="751" height="113" rx="56"/>'

const icon = (size, zoom) => {
  const seen = SIDE / zoom
  const [x, y] = [(SIDE - seen) * 0.5, (SIDE - seen) * 0.52]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x} ${y} ${seen} ${seen}"><image width="${SIDE}" height="${SIDE}" href="data:image/jpeg;base64,${picture.toString('base64')}"/><g fill="#fff" fill-opacity=".1" stroke="#fff" stroke-opacity=".7" stroke-width="5">${GLASS}</g></svg>`
}

const TAB =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b78c4"/><stop offset="1" stop-color="#8fd4f7"/></linearGradient><clipPath id="c"><rect width="512" height="512" rx="114"/></clipPath></defs><g clip-path="url(#c)"><path fill="url(#g)" d="M0 0h512v512H0z"/><path d="M0 410q130-60 262-18t250-20v140H0z" fill="#4c9a2a"/><g transform="translate(46 44) scale(4.2)" fill="#fff"><path d="M50 15.5 86 36.5H14z" stroke="#fff" stroke-width="9" stroke-linejoin="round"/><rect x="18" y="47" width="14" height="26" rx="5"/><rect x="43" y="47" width="14" height="26" rx="5"/><rect x="68" y="47" width="14" height="26" rx="5"/><rect x="9.5" y="78.5" width="81" height="12" rx="6"/></g></g></svg>\n'

// Maskable icons are cropped to a circle, so there the picture is whole.
const ICONS = [
  ['icon-192.png', 192, 1.18],
  ['icon-512.png', 512, 1.18],
  ['icon-maskable-512.png', 512, 1],
  ['apple-touch-icon.png', 180, 1.18],
]

const publicFolder = new URL('../public/', import.meta.url)
const out = new URL('icons/', publicFolder)
await mkdir(out, { recursive: true })
const browser = await chromium.launch()
try {
  for (const [name, size, zoom] of ICONS) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
    })
    await page.setContent(
      `<style>html,body{margin:0}svg{display:block}</style>${icon(size, zoom)}`,
    )
    await page.waitForTimeout(300)
    await writeFile(new URL(name, out), await page.screenshot())
    await page.close()
    console.log(`public/icons/${name}`)
  }
  await writeFile(new URL('icon.svg', out), TAB)
  await writeFile(new URL('templo.svg', publicFolder), TAB)
  console.log('public/icons/icon.svg, public/templo.svg')
} finally {
  await browser.close()
}
