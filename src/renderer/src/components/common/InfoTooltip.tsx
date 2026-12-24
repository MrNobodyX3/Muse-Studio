import { useId, useRef, useState } from 'react'
import { Info } from 'lucide-react'

interface InfoTooltipProps {
  text: string
  label?: string
}

/**
 * Compact info icon with a fixed-position hover/focus tooltip so it never clips
 * inside scrollable or overflow-hidden panels.
 */
export function InfoTooltip({ text, label }: InfoTooltipProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const tooltipId = useId()
  const [coords, setCoords] = useState<{
    top: number
    left: number
    placeAbove: boolean
  } | null>(null)

  const show = () => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const tooltipWidth = 240
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - tooltipWidth / 2),
      window.innerWidth - tooltipWidth - 8
    )
    const placeAbove = rect.top > 96
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8
    setCoords({ top, left, placeAbove })
  }

  const hide = () => setCoords(null)

  return (
    <span className="inline-flex items-center shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        aria-label={label ? `${label} info` : 'Parameter info'}
        aria-describedby={coords ? tooltipId : undefined}
        className="inline-flex items-center justify-center rounded-full p-0.5 transition-colors cursor-help opacity-70 hover:opacity-100 focus:opacity-100 outline-none"
        style={{ color: 'var(--text-muted)' }}
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {coords && (
        <div
          id={tooltipId}
          role="tooltip"
          className="fixed z-[70] w-60 rounded-lg border px-2.5 py-2 text-xs leading-relaxed pointer-events-none"
          style={{
            top: coords.top,
            left: coords.left,
            transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
            boxShadow: 'var(--shadow-md)'
          }}
        >
          {text}
        </div>
      )}
    </span>
  )
}
