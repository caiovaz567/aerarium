import type { GlassLook, Shade } from '../app/look'

// Real refraction, also on iPhone. The scene behind the app is our own
// picture, so a small WebGL program redraws it inside each piece of glass:
// clear and bent at the rim, soft in the middle. Each piece owns its canvas, so
// the edge never slips while the page scrolls. Without WebGL, or if anything
// fails, the CSS blur in glass.css stays.

type Rgba = readonly [number, number, number, number]
export type Scene = `${GlassLook}-${Shade}`

const SCENES = import.meta.glob<string>('./scenes/**/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
})
/** A screen that asks for the picture lying down. */
export const LYING = '(min-width: 900px) and (orientation: landscape)'
/**
 * The picture for this screen: `scenes/wide` on a computer when the scene has
 * one there, else the upright one of phones.
 */
export const sceneUrl = (scene: Scene) =>
  (window.matchMedia(LYING).matches && SCENES[`./scenes/wide/${scene}.jpg`]) ||
  SCENES[`./scenes/${scene}.jpg`]!

/** The same picture in small, to choose from. */
export const thumbUrl = (scene: Scene) => SCENES[`./scenes/thumb/${scene}.jpg`]!

/**
 * By day the sky is much darker on top than the land below. These sit there and
 * take the color the blocks have down there, so all the glass looks the same.
 */
const ON_SKY = '.month-steps, .wallet-ball, .wallet-new, .desk-top .glass'
const SKY_TINT: Partial<Record<Scene, Rgba>> = {
  'paisagem-light': [0.25, 0.35, 0.42, 0.55],
  'cidade-light': [0.19, 0.24, 0.31, 0.62],
}
/** Color the glass gives to what is behind it, and how much: only a touch. */
const TINT: Record<Scene, Rgba> = {
  'paisagem-light': [0.01, 0.07, 0.11, 0.47],
  // The same place at night: glass a little lighter than so dark a sky.
  'paisagem-dark': [0.1, 0.17, 0.3, 0.32],
  'cristal-light': [1, 1, 1, 0.2],
  'cristal-dark': [0.01, 0.025, 0.07, 0.28],
  'grafite-light': [1, 1, 1, 0.38],
  'grafite-dark': [0.03, 0.035, 0.05, 0.3],
  'ambar-light': [1, 0.985, 0.95, 0.2],
  'ambar-dark': [0.03, 0.025, 0.02, 0.32],
  'cidade-light': [0.01, 0.06, 0.13, 0.5],
  // A night this dark: the glass is a little lighter than what is behind it.
  'cidade-dark': [0.13, 0.18, 0.31, 0.36],
}
/**
 * Pictures already light: the glass lights them up a little more (a gamma
 * below 1) instead of laying white over them, and dark letters read on it.
 */
const LIGHT: Partial<Record<Scene, number>> = {
  'cristal-light': 0.8,
  'grafite-light': 0.7,
  'ambar-light': 0.8,
}
/** The shade glass.css lays over a picture, so text on the scene reads well. */
const VEIL: Partial<Record<Scene, readonly (readonly [number, string])[]>> = {
  'paisagem-light': [
    [0, 'rgba(3,26,56,.2)'],
    [0.6, 'rgba(3,26,56,.08)'],
    [1, 'rgba(3,26,56,.08)'],
  ],
  'cristal-dark': [
    [0, 'rgba(3,9,22,.42)'],
    [1, 'rgba(3,9,22,.42)'],
  ],
  'ambar-dark': [
    [0, 'rgba(6,5,4,.42)'],
    [1, 'rgba(6,5,4,.42)'],
  ],
  'cidade-light': [
    [0, 'rgba(3,26,56,.2)'],
    [0.6, 'rgba(3,26,56,.08)'],
    [1, 'rgba(3,26,56,.08)'],
  ],
}

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'
// S scene size, P where the piece is on it, E its size, R corner radius,
// D pixel ratio, K width of the bent rim, W how far in the whole piece bends,
// G gamma, T tint, O where the piece is on the sheet that all are drawn on,
// M 1 for the whole lens, 0 for its rim only, see-through in the middle.
const FRAGMENT = `precision highp float;
uniform sampler2D A,B;uniform vec2 S,P,E,O;uniform float R,D,K,W,G,M;uniform vec4 T;
float box(vec2 p){vec2 q=abs(p)-E*.5+R;return length(max(q,0.))+min(max(q.x,q.y),0.)-R;}
void main(){
  vec2 f=vec2(gl_FragCoord.x-O.x,E.y*D+O.y-gl_FragCoord.y)/D,c=f-E*.5;float d=box(c);
  vec2 n=normalize(vec2(box(c+vec2(.6,0.))-box(c-vec2(.6,0.)),box(c+vec2(0.,.6))-box(c-vec2(0.,.6)))+1e-5);
  float m=min(E.x,E.y),w=min(K,m*.46),t=clamp(1.+d/w,0.,1.),h=1.-sqrt(max(0.,1.-t*t));
  // The body of the drop: each side bends on its own, so corners have no crease.
  float r=min(W,m*.5);vec2 b=clamp(1.-(E*.5-abs(c))/r,0.,1.);b*=b*(1.4-.4*b);
  vec2 u=P+f-n*h*w*1.5-sign(c)*b*r*.42-c*.035*M;
  u/=S;u=1.-abs(1.-abs(u));u.y=1.-u.y;
  vec3 o=mix(texture2D(B,u).rgb,texture2D(A,u).rgb,smoothstep(.1,.8,t)*.9);
  o=pow(o,vec3(G));
  // Colored glass (T.a past 1) keeps its own color, whatever is behind: the
  // scene only makes it lighter and darker, with a breath of its own hue.
  float v=dot(o,vec3(.3,.59,.11));
  if(T.a>1.)o=mix(o,T.rgb*(.7+.42*v)+.02*v,T.a-1.-.14*smoothstep(.6,1.,t));
  else o=mix(o,T.rgb,T.a*(1.-.1*smoothstep(.6,1.,t)));
  vec3 j=o;
  // Light on it: a wide sheen from the top left, and the thin bright edge.
  float g=dot(c/E,vec2(-.62,-.78));o+=(T.a>1.?.35:1.)*(.07*smoothstep(.05,.62,g)+.03*smoothstep(.3,.68,-g));
  float l=dot(n,normalize(vec2(-.55,-.83))),edge=smoothstep(-2.,-.7,d);
  o+=edge*(.62*pow(max(l,0.),2.)+.34*pow(max(-l,0.),3.)+.07);
  o+=smoothstep(.55,1.,t)*(.10*max(l,0.)+.05*max(-l,0.));
  o=clamp(o,0.,1.);float a=smoothstep(.5,-.5,d);vec3 y=clamp(o-j,0.,1.);
  // Where the bending ends there is nothing left for the lens to change.
  float k=max(M,1.-smoothstep(.6*r,r,-d));
  gl_FragColor=vec4(mix(y,o,k),mix(max(y.r,max(y.g,y.b)),1.,k))*a;
}`
// The soft scene: a real blur, one direction at a time, so it has no steps.
// Z size of what is drawn, V one pixel along the direction, Q how wide.
const BLUR = `precision highp float;
uniform sampler2D A;uniform vec2 Z,V;uniform float Q;
void main(){
  vec2 u=gl_FragCoord.xy/Z;vec3 c=vec3(0.);float s=0.;
  for(int i=-16;i<=16;i++){float x=float(i),w=exp(-.5*x*x/(Q*Q));c+=texture2D(A,u+V*x).rgb*w;s+=w;}
  gl_FragColor=vec4(c/s,1.);
}`
/** How far the blur reaches, in points of the screen. */
const SOFTNESS = 2.6

const UNIFORMS = [
  'A',
  'B',
  'S',
  'P',
  'E',
  'O',
  'R',
  'D',
  'K',
  'W',
  'G',
  'M',
  'T',
] as const
type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>

const pieces = new Set<HTMLCanvasElement>()
let screen: HTMLCanvasElement | null = null
/** The finished sheet, for the pieces to be cut from. */
let copy: HTMLCanvasElement | null = null
let gl: WebGLRenderingContext | null = null
let uniforms: Uniforms | null = null
let lens: WebGLProgram | null = null
let blur: WebGLProgram | null = null
let ready: Scene | null = null
/** What each piece shows: the same again is not drawn again. */
let drawn = new WeakMap<HTMLCanvasElement, string>()
/**
 * On a touch screen the phone moves the page by itself, and the page only knows
 * a moment later: a picture drawn then is always late, and shakes. So there the
 * lens is only the bent, bright rim of a piece; its middle is see-through, over
 * the phone's own glass (backdrop-filter, in glass.css), which moves along. The
 * same at rest and scrolling: glass that changes when it stops looks broken.
 */
const TOUCH = '(hover: none) and (pointer: coarse)'
/**
 * These do not scroll with the page: their lens is never late. What floats over
 * the cards (Lançar, a toast) has no lens at all: this one only knows the
 * picture, and glass has to show what goes by under it (.wallet-launch-pill).
 */
const STILL = '.modal'
/** How far in a piece bends, in points: all of it, or only the rim. */
const BEND = { whole: 150, rim: 56, least: 30 }
/** From a drawing here to it showing, the phone has scrolled on this long. */
const LATE = 22
/** Where the page was in the last drawing, and how fast (points per ms). */
let page = { y: 0, speed: 0, at: -Infinity }

/**
 * How far the page will have moved when what is drawn now is seen. It never
 * goes past its two ends: there the phone bounces the page and the picture
 * together, so for the glass nothing moves.
 */
function ahead(now: number) {
  const y = window.scrollY
  const time = now - page.at
  const last = time < 100 ? (y - page.y) / Math.max(1, time) : 0
  const smooth = (page.speed + last) / 2
  // Slowing down is believed at once: a guess that goes on after the page has
  // stopped is seen as a shake.
  const speed = Math.abs(last) < Math.abs(smooth) ? last : smooth
  page = { y, speed, at: now }
  const end = document.documentElement.scrollHeight - window.innerHeight
  return Math.max(0, Math.min(end, y + speed * LATE))
}

/**
 * Where each piece is on the page itself. Read at rest and kept while the page
 * only scrolls: in the bounce at its end, what the phone answers wavers.
 */
let onPage = new WeakMap<HTMLCanvasElement, number>()
/** Something besides the scroll is moving things until then. */
let loose = 0

const corners = new WeakMap<HTMLElement, { size: string; radius: number }>()
let wanted: Scene | null = null
let size = ''
let until = 0
let frame = 0

const sheet = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** Back to the CSS glass, until a scene is ready again. */
function plain() {
  ready = null
  drawn = new WeakMap()
  for (const piece of pieces) piece.parentElement?.removeAttribute('data-lens')
}

function build(context: WebGLRenderingContext, fragment: string) {
  const program = context.createProgram()
  for (const [kind, source] of [
    [context.VERTEX_SHADER, VERTEX],
    [context.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = context.createShader(kind)!
    context.shaderSource(shader, source)
    context.compileShader(shader)
    if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) return null
    context.attachShader(program, shader)
  }
  // Both programs draw the same triangle, from the same place.
  context.bindAttribLocation(program, 0, 'a')
  context.linkProgram(program)
  return program
}

function start(): boolean {
  if (gl) return true
  if (!('WebGLRenderingContext' in window)) return false
  screen = document.createElement('canvas')
  const context = screen.getContext('webgl', {
    premultipliedAlpha: true,
    // Without it Safari may hand over an empty sheet, and the glass blinks.
    preserveDrawingBuffer: true,
  })
  if (!context) return false
  lens = build(context, FRAGMENT)
  blur = build(context, BLUR)
  if (!lens || !blur) return false
  const program = lens
  context.useProgram(program)
  context.bindBuffer(context.ARRAY_BUFFER, context.createBuffer())
  context.bufferData(
    context.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    context.STATIC_DRAW,
  )
  context.enableVertexAttribArray(0)
  context.vertexAttribPointer(0, 2, context.FLOAT, false, 0, 0)
  uniforms = Object.fromEntries(
    UNIFORMS.map((name) => [name, context.getUniformLocation(program, name)]),
  ) as Uniforms
  context.uniform1i(uniforms.A, 0)
  context.uniform1i(uniforms.B, 1)
  // The phone can take the graphics context away; the CSS glass takes over.
  screen.addEventListener('webglcontextlost', () => {
    gl = null
    plain()
  })
  gl = context
  return true
}

/** A new texture in a unit; the one before is dropped, scenes are heavy. */
function slot(unit: number) {
  const at = gl!
  at.activeTexture(at.TEXTURE0 + unit)
  at.deleteTexture(at.getParameter(at.TEXTURE_BINDING_2D) as WebGLTexture)
  const texture = at.createTexture()
  at.bindTexture(at.TEXTURE_2D, texture)
  at.texParameteri(at.TEXTURE_2D, at.TEXTURE_MIN_FILTER, at.LINEAR)
  at.texParameteri(at.TEXTURE_2D, at.TEXTURE_MAG_FILTER, at.LINEAR)
  at.texParameteri(at.TEXTURE_2D, at.TEXTURE_WRAP_S, at.CLAMP_TO_EDGE)
  at.texParameteri(at.TEXTURE_2D, at.TEXTURE_WRAP_T, at.CLAMP_TO_EDGE)
  return texture
}

/** Puts the scene in unit 0 and its blurred self, at half size, in unit 1. */
function loadScene(sharp: HTMLCanvasElement, zoom: number) {
  const at = gl!
  slot(0)
  at.pixelStorei(at.UNPACK_FLIP_Y_WEBGL, 1)
  at.texImage2D(at.TEXTURE_2D, 0, at.RGB, at.RGB, at.UNSIGNED_BYTE, sharp)
  at.pixelStorei(at.UNPACK_FLIP_Y_WEBGL, 0)
  const width = Math.max(1, sharp.width >> 1)
  const height = Math.max(1, sharp.height >> 1)
  const target = at.createFramebuffer()
  at.useProgram(blur)
  const place = (name: string) => at.getUniformLocation(blur!, name)
  at.bindFramebuffer(at.FRAMEBUFFER, target)
  at.viewport(0, 0, width, height)
  at.uniform2f(place('Z'), width, height)
  at.uniform1f(place('Q'), (SOFTNESS * zoom) / 2)
  // Across into unit 2, then down from there into unit 1.
  for (const [from, to, x, y] of [
    [0, 2, 1 / width, 0],
    [2, 1, 0, 1 / height],
  ] as const) {
    const texture = slot(to)
    at.texImage2D(
      at.TEXTURE_2D,
      0,
      at.RGBA,
      width,
      height,
      0,
      at.RGBA,
      at.UNSIGNED_BYTE,
      null,
    )
    at.framebufferTexture2D(
      at.FRAMEBUFFER,
      at.COLOR_ATTACHMENT0,
      at.TEXTURE_2D,
      texture,
      0,
    )
    at.uniform1i(place('A'), from)
    at.uniform2f(place('V'), x, y)
    at.drawArrays(at.TRIANGLES, 0, 3)
  }
  at.bindFramebuffer(at.FRAMEBUFFER, null)
  at.deleteFramebuffer(target)
  // The halfway picture is done with.
  at.activeTexture(at.TEXTURE2)
  at.deleteTexture(at.getParameter(at.TEXTURE_BINDING_2D) as WebGLTexture)
  at.useProgram(lens)
}

/** The scene cropped like background-size: cover, under its shade. */
async function paintScene(scene: Scene, width: number, height: number) {
  const image = new Image()
  image.src = sceneUrl(scene)
  await image.decode()
  // Sharp enough for glass, within what every graphics card takes.
  const zoom = Math.min(1.5, 4096 / Math.max(width, height))
  const cover = Math.max(
    width / image.naturalWidth,
    height / image.naturalHeight,
  )
  const sharp = sheet(width * zoom, height * zoom)
  const pen = sharp.getContext('2d')!
  const w = image.naturalWidth * cover * zoom
  const h = image.naturalHeight * cover * zoom
  pen.drawImage(image, (sharp.width - w) / 2, (sharp.height - h) / 2, w, h)
  const veil = VEIL[scene]
  if (veil) {
    const shade = pen.createLinearGradient(0, 0, 0, sharp.height)
    for (const [at, color] of veil) shade.addColorStop(at, color)
    pen.fillStyle = shade
    pen.fillRect(0, 0, sharp.width, sharp.height)
  }
  return { sharp, zoom }
}

/** "#820ad1" as the shader takes it; past 1, it is colored glass. */
function cardTint(hex: string, strength: number): Rgba {
  const value = parseInt(hex.slice(1), 16)
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
    strength,
  ]
}

/** Reading a style makes the browser stop and compute: once per size is enough. */
function cornerOf(host: HTMLElement, width: number, height: number) {
  const size = `${width}x${height}`
  const known = corners.get(host)
  if (known?.size === size) return known.radius
  const radius = parseFloat(getComputedStyle(host).borderTopLeftRadius) || 0
  corners.set(host, { size, radius })
  return radius
}

interface Job {
  readonly canvas: HTMLCanvasElement
  readonly host: HTMLElement
  readonly place: readonly [x: number, y: number]
  readonly width: number
  readonly height: number
  readonly w: number
  readonly h: number
  /** The whole lens, or only its rim. */
  readonly whole: boolean
  readonly key: string
}

/** Tallest sheet: more pieces than fit go in another one. */
const SHEET = 4096

function draw() {
  if (!gl || !uniforms || !ready || !screen) return
  const scene = document.querySelector('.scene')?.getBoundingClientRect()
  if (!scene) return
  // More than this is not visible on glass, and memory is short on phones.
  const ratio = Math.min(1.5, window.devicePixelRatio || 1)
  // First everything is read, then everything is drawn: never by turns.
  const now = performance.now()
  const touch = window.matchMedia(TOUCH).matches
  const going = touch ? ahead(now) : 0
  if (now < loose) onPage = new WeakMap()
  let jobs: Job[] = []
  let tall = 0
  const sheets = [jobs]
  for (const canvas of pieces) {
    const host = canvas.parentElement
    if (!host) continue
    const box = host.getBoundingClientRect()
    const width = host.offsetWidth
    const height = host.offsetHeight
    if (!width || box.bottom < scene.top || box.top > scene.bottom) continue
    const x = box.left - scene.left
    const w = Math.round(width * ratio)
    const h = Math.round(height * ratio)
    const scrolls = touch && !host.closest(STILL)
    // A bank card is nearly all color: there is no picture in it to shake.
    const whole = !scrolls || canvas.dataset.tint !== undefined
    let y = box.top - scene.top
    if (scrolls) {
      const place = onPage.get(canvas) ?? y + window.scrollY
      onPage.set(canvas, place)
      y = place - going
    }
    const key = [
      ready,
      size,
      whole,
      x.toFixed(1),
      y.toFixed(1),
      w,
      h,
      canvas.dataset.tint,
      host.className,
    ].join()
    if (drawn.get(canvas) === key) continue
    if (tall && tall + h > SHEET) {
      sheets.push((jobs = []))
      tall = 0
    }
    tall += h
    jobs.push({ canvas, host, place: [x, y], width, height, w, h, whole, key })
  }
  for (const sheet of sheets) if (sheet.length) drawSheet(sheet, scene, ratio)
}

/**
 * All the pieces are drawn on one sheet and cut from a single copy of it: to
 * take a picture out of the graphics card is the slow part on a phone.
 */
function drawSheet(jobs: readonly Job[], scene: DOMRect, ratio: number) {
  if (!gl || !uniforms || !ready || !screen) return
  const width = Math.max(...jobs.map((job) => job.w))
  const height = jobs.reduce((sum, job) => sum + job.h, 0)
  // Room to spare grows in steps, and a sheet much too big shrinks back.
  const step = (value: number) => Math.ceil(value / 128) * 128
  if (
    screen.width < width ||
    screen.height < height ||
    screen.width * screen.height > 3 * step(width) * step(height)
  ) {
    screen.width = step(width)
    screen.height = step(height)
  }
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.uniform2f(uniforms.S, scene.width, scene.height)
  gl.uniform1f(uniforms.D, ratio)
  const pale = LIGHT[ready]
  const sky = SKY_TINT[ready]
  let top = 0
  for (const job of jobs) {
    const { host } = job
    const low = screen.height - top - job.h
    top += job.h
    gl.viewport(0, low, job.w, job.h)
    gl.uniform2f(uniforms.O, 0, low)
    gl.uniform2f(uniforms.P, ...job.place)
    gl.uniform2f(uniforms.E, job.width, job.height)
    gl.uniform1f(
      uniforms.R,
      Math.min(
        cornerOf(host, job.width, job.height),
        job.width / 2,
        job.height / 2,
      ),
    )
    gl.uniform1f(uniforms.K, job.height < 70 ? 20 : 24)
    const colored = job.canvas.dataset.tint
    // Under a card's color a pale picture goes darker: its letters are white.
    gl.uniform1f(uniforms.G, colored && pale ? 8 : (pale ?? 1))
    const [red, green, blue, alpha] = colored
      ? cardTint(colored, pale ? 1.97 : 1.88)
      : sky && host.matches(ON_SKY)
        ? sky
        : TINT[ready]
    // A dialog is read, not looked through: more color, the same glass.
    const more = sky ? 0.19 : 0.24
    const deep = host.classList.contains('modal') ? more : 0
    gl.uniform4f(uniforms.T, red, green, blue, alpha + deep)
    gl.uniform1f(uniforms.M, job.whole ? 1 : 0)
    // The smaller the piece the thinner its rim: a middle is always left.
    const rim = Math.min(job.width, job.height) * 0.3
    gl.uniform1f(
      uniforms.W,
      job.whole ? BEND.whole : Math.max(BEND.least, Math.min(BEND.rim, rim)),
    )
    // The same color for the phone's own glass, under the see-through middle.
    if (!job.whole) {
      const [r, g, b] = [red, green, blue].map((value) => value * 255)
      host.style.setProperty('--lens-tint', `rgb(${r} ${g} ${b} / ${alpha})`)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  copy ??= sheet(1, 1)
  if (copy.width !== screen.width || copy.height !== screen.height) {
    copy.width = screen.width
    copy.height = screen.height
  }
  const press = copy.getContext('2d')
  if (!press) return
  press.globalCompositeOperation = 'copy'
  press.drawImage(screen, 0, 0)
  top = 0
  for (const { canvas, host, w, h, key } of jobs) {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const pen = canvas.getContext('2d')
    if (pen) {
      pen.globalCompositeOperation = 'copy'
      pen.drawImage(copy, 0, top, w, h, 0, 0, w, h)
      drawn.set(canvas, key)
      if (!host.hasAttribute('data-lens')) host.setAttribute('data-lens', '')
    }
    top += h
  }
}

function loop() {
  // Whatever happens in one drawing, the next one still comes.
  try {
    draw()
  } catch {
    plain()
  }
  frame = performance.now() < until ? requestAnimationFrame(loop) : 0
}

function wake(ms: number) {
  if (!pieces.size) return
  until = Math.max(until, performance.now() + ms)
  if (!frame) frame = requestAnimationFrame(loop)
}

/** Redraws for a while: something moved or grew. */
export function wakeLens(ms = 150) {
  loose = Math.max(loose, performance.now() + ms)
  wake(ms)
}

/** Which scene the pieces show; loads it once per scene and screen size. */
export async function setScene(scene: Scene) {
  wanted = scene
  const area = document.querySelector('.scene')?.getBoundingClientRect()
  if (!area?.width) return
  const next = `${scene} ${Math.round(area.width)}x${Math.round(area.height)}`
  if (next === size && ready) return wakeLens(700)
  try {
    if (!start()) return
    const { sharp, zoom } = await paintScene(scene, area.width, area.height)
    if (wanted !== scene || !gl) return
    loadScene(sharp, zoom)
    size = next
    ready = scene
    drawn = new WeakMap()
    wakeLens(900)
  } catch {
    // Better the CSS glass than the glass of the scene before.
    plain()
  }
}

const onMove = () => wake(200)
const onResize = () => wanted && void setScene(wanted)

/** A piece of glass on the screen; returns the way to take it off. */
export function addPiece(canvas: HTMLCanvasElement) {
  if (!pieces.size) {
    window.addEventListener('scroll', onMove, { passive: true, capture: true })
    window.addEventListener('resize', onResize)
  }
  pieces.add(canvas)
  wakeLens(900)
  const watcher = new ResizeObserver(() => wakeLens(300))
  if (canvas.parentElement) watcher.observe(canvas.parentElement)
  return () => {
    watcher.disconnect()
    pieces.delete(canvas)
    drawn.delete(canvas)
    // Phones cap canvas memory and free it late: give it back now.
    canvas.width = 0
    canvas.height = 0
    if (!pieces.size) {
      window.removeEventListener('scroll', onMove, { capture: true })
      window.removeEventListener('resize', onResize)
    }
  }
}

// While developing: two copies of this engine would each keep half of the glass
// (one the pieces, the other the scene). A change here opens the page again.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())
