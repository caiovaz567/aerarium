import type { ReactNode } from 'react'
import { useLook } from '../app/look'
import { ChevronRightIcon } from './icons'

/**
 * The end of a row that can be tapped. In the glass looks, a button that says
 * what happens (Abrir, Editar, Baixar); in "Atual", the arrow it always had.
 */
export function RowEnd({
  word,
  icon,
  danger = false,
  arrow = true,
}: {
  readonly word: string
  readonly icon?: ReactNode
  readonly danger?: boolean
  /** False for a row that has nothing at its end in "Atual". */
  readonly arrow?: boolean
}) {
  const { glass } = useLook()
  if (glass)
    return (
      <span className={`row-button${danger ? ' danger' : ''}`}>
        {icon}
        {word}
      </span>
    )
  return arrow ? (
    <span className="settings-chevron" aria-hidden="true">
      <ChevronRightIcon />
    </span>
  ) : null
}
