import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyLook,
  currentShade,
  hasLookTip,
  LOOKS,
  readLook,
  saveLook,
  settleLook,
} from './look'
import { saveTheme } from './theme'

const root = document.documentElement

beforeEach(() => {
  saveTheme('system')
  saveLook('atual')
})

describe('visual', () => {
  it('sem escolher nada, o app é o de sempre', () => {
    expect(readLook()).toBe('atual')
    applyLook()
    expect(root.dataset.look).toBeUndefined()
    expect(root.dataset.shade).toBeUndefined()
  })

  it('guarda cada visual no aparelho e volta pro atual', () => {
    for (const { key } of LOOKS.filter((item) => item.key !== 'atual')) {
      saveLook(key)
      expect(readLook()).toBe(key)
      expect(root.dataset.look).toBe(key)
      expect(root.dataset.shade).toBe('light')
    }
    saveLook('atual')
    expect(root.dataset.look).toBeUndefined()
  })

  it('claro e escuro seguem o tema escolhido; automático segue o aparelho', () => {
    saveLook('cidade')
    saveTheme('dark')
    expect(root.dataset.shade).toBe('dark')
    saveTheme('light')
    expect(root.dataset.shade).toBe('light')
    saveTheme('system')
    const device = vi
      .spyOn(window, 'matchMedia')
      .mockReturnValue({ matches: true } as MediaQueryList)
    expect(currentShade()).toBe('dark')
    device.mockRestore()
  })

  it('um valor estranho guardado não quebra', () => {
    localStorage.setItem('aerarium.visual', 'roxo')
    expect(readLook()).toBe('atual')
  })
})

describe('o visual de quem abre o app', () => {
  const start = (saved: Record<string, string>) => {
    localStorage.clear()
    for (const [key, value] of Object.entries(saved))
      localStorage.setItem(key, value)
    settleLook()
    return readLook()
  }

  it('aparelho novo começa na Paisagem', () => {
    expect(start({})).toBe('paisagem')
    expect(start({ outra: 'coisa' })).toBe('paisagem')
  })

  it('quem já usava também, com a dica de que o visual é novo', () => {
    start({})
    expect(hasLookTip()).toBe(false)
    for (const used of ['aerarium.tema', 'sb-projeto-auth-token']) {
      expect(start({ [used]: 'dark' })).toBe('paisagem')
      expect(hasLookTip()).toBe(true)
    }
    // Opening again changes nothing; picking a look ends the tip.
    settleLook()
    expect(hasLookTip()).toBe(true)
    saveLook('atual')
    expect(hasLookTip()).toBe(false)
    settleLook()
    expect(readLook()).toBe('atual')
  })

  it('o que a pessoa escolheu nunca muda sozinho', () => {
    expect(start({ 'aerarium.visual': 'cidade' })).toBe('cidade')
    expect(start({ 'aerarium.visual': 'atual' })).toBe('atual')
  })
})
