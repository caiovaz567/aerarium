import { Link } from 'react-router'
import { useWide } from '../../app/headerSlotContext'
import { useLook } from '../../app/look'
import { monthLabel, monthName, type Month } from '../../domain/months'
import { Lens } from '../../glass/Lens'
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
} from '../../ui/icons'
import { StickyBar } from '../../ui/StickyBar'

/**
 * ‹ Setembro 2026 › , or + on the last month to create the next one. In the
 * glass looks the two arrows come together, in one piece of glass.
 */
export function MonthBar({
  selected,
  months,
  pathFor,
  onOpenList,
  onCreateNext,
  canCreate = true,
  archived = false,
}: {
  readonly selected: Month
  readonly months: readonly Month[]
  readonly pathFor: (month: Month) => string
  readonly onOpenList: () => void
  readonly onCreateNext: () => void
  /** False at the end of the forecasts: the next month to create is not this one's. */
  readonly canCreate?: boolean
  /** A month that is over, opened from "Arquivados". */
  readonly archived?: boolean
}) {
  const { glass } = useLook()
  const wide = useWide()
  const index = months.indexOf(selected)
  const previous = months[index - 1]
  const next = months[index + 1]
  const back = previous ? (
    <Link
      className="icon-button"
      to={pathFor(previous)}
      aria-label="Mês anterior"
    >
      <ChevronLeftIcon />
    </Link>
  ) : (
    <button
      type="button"
      className="icon-button"
      aria-label="Mês anterior"
      disabled
    >
      <ChevronLeftIcon />
    </button>
  )
  const forward = next ? (
    <Link className="icon-button" to={pathFor(next)} aria-label="Próximo mês">
      <ChevronRightIcon />
    </Link>
  ) : canCreate ? (
    <button
      type="button"
      className="icon-button plus"
      aria-label="Criar próximo mês"
      onClick={onCreateNext}
    >
      <PlusIcon />
    </button>
  ) : (
    <button
      type="button"
      className="icon-button"
      aria-label="Próximo mês"
      disabled
    >
      <ChevronRightIcon />
    </button>
  )
  const name = (
    <>
      <button
        type="button"
        className="monthname"
        onClick={onOpenList}
        aria-label={`${monthLabel(selected)}. Escolher mês`}
      >
        {monthName(selected)}
        <small>
          {selected.slice(0, 4)}
          <ChevronDownIcon />
        </small>
      </button>
      {archived && <span className="month-tag">arquivado</span>}
    </>
  )
  if (glass) {
    const steps = (
      <span className="glass month-steps">
        <Lens />
        {back}
        {forward}
      </span>
    )
    // The arrows never move with the length of the name: before it on a
    // computer, at the far end of the bar on a phone.
    return (
      <StickyBar className="monthbar">
        {wide && steps}
        {name}
        {!wide && steps}
      </StickyBar>
    )
  }
  return (
    <StickyBar className="monthbar">
      {back}
      {name}
      {forward}
    </StickyBar>
  )
}
