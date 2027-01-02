import { useState, useRef, useLayoutEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type TooltipProps = {
  content: string
  children: ReactNode
  className?: string
}

export default function Tooltip({ content, children, className = '' }: TooltipProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const popRef = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 })

  const compute = () => {
    const t = triggerRef.current
    const p = popRef.current
    if (!t || !p) return
    const rect = t.getBoundingClientRect()
    const pw = p.offsetWidth
    const ph = p.offsetHeight
    let left = rect.left
    let top = rect.bottom + 6
    left = Math.min(Math.max(left, 8), window.innerWidth - pw - 8)
    if (top + ph > window.innerHeight - 8) {
      top = rect.top - ph - 6
    }
    top = Math.min(Math.max(top, 8), window.innerHeight - ph - 8)
    setPos({ left, top })
  }

  useLayoutEffect(() => {
    if (!open) return
    compute()
    const handler = () => compute()
    window.addEventListener('scroll', handler, true)
    window.addEventListener('resize', handler)
    return () => {
      window.removeEventListener('scroll', handler, true)
      window.removeEventListener('resize', handler)
    }
  }, [open])

  if (!content.trim()) return <>{children}</>
  return (
    <span
      ref={triggerRef}
      data-testid="tooltip-trigger"
      className={`relative inline ${className}`}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') setOpen((prev) => !prev)
      }}
    >
      {children}
      {open &&
        createPortal(
          <span
            ref={popRef}
            data-testid="tooltip"
            role="tooltip"
            style={{ position: 'fixed', left: pos.left, top: pos.top, width: '22rem', maxWidth: 'calc(100vw - 16px)' }}
            className="whitespace-pre-line break-words rounded border border-slate-700 bg-[#0b0f14] p-2 text-xs text-slate-300 shadow-lg z-[60]"
          >
            {content}
          </span>,
          document.body
        )}
    </span>
  )
}
