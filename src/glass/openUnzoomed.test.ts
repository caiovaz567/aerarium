import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openUnzoomed } from './openUnzoomed'

const USUAL = 'width=device-width, initial-scale=1'
const meta = () =>
  document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!

describe('abrir sem zoom preso', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.head.innerHTML = `<meta name="viewport" content="${USUAL}">`
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.head.innerHTML = ''
  })

  it('no tamanho normal, não mexe em nada', () => {
    vi.stubGlobal('visualViewport', { scale: 1 })
    openUnzoomed()
    expect(meta().content).toBe(USUAL)
  })

  it('ampliado, solta o zoom e depois deixa ampliar de novo', () => {
    vi.stubGlobal('visualViewport', { scale: 4 })
    openUnzoomed()
    expect(meta().content).toContain('maximum-scale=1')
    vi.runAllTimers()
    expect(meta().content).toBe(USUAL)
  })
})
