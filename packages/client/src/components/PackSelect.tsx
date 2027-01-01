import { useState, useRef, useEffect, useCallback } from 'react'
import type { PackManifest } from '@bunker/shared/pure'

interface PackSelectProps {
  packs: PackManifest[]
  value: string
  onChange: (id: string) => void
  disabled?: boolean
}

const TAG_STYLES: Record<string, string> = {
  demo: 'bg-amber-400 text-black',
  new: 'bg-acid-500 text-black',
  hot: 'bg-alarm-500 text-white',
  beta: 'bg-teal-400 text-black'
}

function tagClass(tag: string): string {
  const base = 'rounded-full px-2 py-0.5 text-[10px] font-semibold'
  const specific = TAG_STYLES[tag] ?? 'bg-slate-600 text-slate-100'
  return `${base} ${specific}`
}

export default function PackSelect({ packs, value, onChange, disabled }: PackSelectProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const selected = packs.find((p) => p.id === value)

  const handleSelect = useCallback(
    (id: string) => {
      onChange(id)
      setOpen(false)
    },
    [onChange]
  )

  useEffect(() => {
    const onDocumentMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (triggerRef.current && !triggerRef.current.contains(target)) {
        if (!listRef.current || !listRef.current.contains(target)) {
          setOpen(false)
        }
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDocumentMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocumentMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const demoHint = selected?.tags?.includes('demo')

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        data-testid="pack-select"
        onClick={() => (disabled ? false : setOpen(!open))}
        className="flex items-center gap-2 bg-[#0b0f14] border border-slate-700 rounded text-xs text-slate-200 focus:outline-none focus:border-acid-500"
        disabled={disabled}
      >
        <span data-testid="pack-selected-name" className="truncate max-w-[140px]">
          {selected?.name ?? value}
        </span>
        {(selected?.tags ?? []).map((tag) => (
          <span key={tag} data-testid={`pack-tag-${tag}`} className={tagClass(tag)}>
            {tag}
          </span>
        ))}
        <span className="text-slate-500">▾</span>
      </button>
      {open && !disabled && (
        <div
          ref={listRef}
          className="absolute z-20 mt-1 w-full rounded border border-slate-700 bg-[#0b0f14] text-slate-200 text-xs max-h-48 overflow-y-auto shadow-lg"
        >
          {packs.map((p) => {
            const isSelected = p.id === value
            return (
              <div
                key={p.id}
                data-testid={`pack-option-${p.id}`}
                className={`flex items-center justify-between px-2 py-1.5 cursor-pointer ${isSelected ? 'bg-acid-500/10' : 'hover:bg-slate-800/50'}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                }}
                onClick={() => handleSelect(p.id)}
              >
                <span data-testid={`pack-name-${p.id}`}>{p.name}</span>
                {(p.tags ?? []).map((tag) => (
                  <span key={tag} data-testid={`pack-tag-${tag}`} className={tagClass(tag)}>
                    {tag}
                  </span>
                ))}
              </div>
            )
          })}
        </div>
      )}
      {demoHint && (
        <p data-testid="pack-demo-hint" className="mt-1 text-xs text-slate-500">
          Демо-пак: маленькие пулы — случайные значения могут закончиться
        </p>
      )}
    </div>
  )
}
