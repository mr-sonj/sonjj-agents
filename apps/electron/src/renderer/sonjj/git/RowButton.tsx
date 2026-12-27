import type { ReactNode } from 'react'

/** At the end of a row, seen with the mouse on the row or the keyboard on the button. */
export function RowButton({ icon, label, disabled, onClick }: { icon: ReactNode; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-5 shrink-0 place-items-center rounded-sm text-tertiary opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
    >
      {icon}
    </button>
  )
}
