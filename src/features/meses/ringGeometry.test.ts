import { describe, expect, it } from 'vitest'
import { ringArcs, slicePath } from './ringGeometry'

const TURN = 2 * Math.PI

describe('anel de "Pra onde foi"', () => {
  it('as fatias dão a volta inteira, na ordem, com um espaço entre elas', () => {
    const arcs = ringArcs([0.5, 0.3, 0.2])
    expect(arcs).toHaveLength(3)
    expect(arcs[0]![0]).toBeCloseTo(0.017)
    expect(arcs[2]![1]).toBeCloseTo(TURN - 0.017)
    arcs.slice(1).forEach(([from], index) => {
      expect(from - arcs[index]![1]).toBeCloseTo(0.034)
    })
    expect(arcs[0]![1] - arcs[0]![0]).toBeGreaterThan(arcs[1]![1] - arcs[1]![0])
  })

  it('uma fatia minúscula ainda aparece', () => {
    const [, tiny] = ringArcs([0.9999, 0.0001])
    expect(tiny![1] - tiny![0]).toBeGreaterThan(0.05)
    expect(slicePath(100, 90, 60, tiny!)).toMatch(/^M.*Z$/)
  })

  it('uma categoria só é o anel fechado, sem espaço', () => {
    const [whole] = ringArcs([1])
    expect(whole).toEqual([0, TURN])
    expect(slicePath(100, 90, 60, whole!).match(/Z/g)).toHaveLength(2)
  })

  it('o desenho nunca sai com número quebrado', () => {
    for (const share of [0.02, 0.1, 0.49, 0.51, 0.98]) {
      const path = slicePath(100, 90, 60, ringArcs([share, 1 - share])[0]!)
      expect(path).not.toMatch(/NaN|Infinity/)
    }
    expect(slicePath(100, 90, 60, [1, 1])).toBe('')
  })
})
