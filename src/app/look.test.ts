import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLook, currentShade, LOOKS, readLook, saveLook } from './look'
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
    for (const { key } of LOOKS.slice(1)) {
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
