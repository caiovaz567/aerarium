import type { ReactNode } from 'react'
import { BlockLens } from '../glass/Lens'

export function EmptyState({
  title,
  children,
  action,
}: {
  readonly title: string
  readonly children: ReactNode
  readonly action?: ReactNode
}) {
  return (
    <section className="state">
      <BlockLens />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </section>
  )
}
