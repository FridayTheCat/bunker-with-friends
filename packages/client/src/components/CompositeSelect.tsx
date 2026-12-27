import { useEffect } from 'react'
import SelectWithSearch from './SelectWithSearch'

export interface CompositePart {
  label: string
  options: string[]
  value: string
  onChange: (value: string) => void
}

interface CompositeSelectProps {
  parts: CompositePart[]
  onChange: (combined: string) => void
  placeholder?: string
}

export default function CompositeSelect({ parts, onChange, placeholder = 'текст' }: CompositeSelectProps) {
  const activeIndex = parts.findIndex((p) => !p.value)
  const showCount = activeIndex === -1 ? parts.length : activeIndex + 1

  useEffect(() => {
    const filled = parts.filter((p) => p.value.trim())
    const combined = filled.length
      ? filled[0].value +
        filled
          .slice(1)
          .map((p) => ` (${p.value})`)
          .join('')
      : ''
    onChange(combined)
  }, [parts, onChange])

  return (
    <div className="flex flex-col gap-1.5" style={{ minWidth: 140 }}>
      {parts.slice(0, showCount).map((part, i) => {
        const done = i < activeIndex
        return (
          <div key={i} className="flex items-center gap-2">
            <span className="w-20 shrink-0 text-[10px] text-slate-500">{part.label}:</span>
            {done ? (
              <span className="flex-1 bg-slate-800/40 rounded border border-slate-700/50 px-2 py-1 text-xs text-slate-400">
                {part.value}
              </span>
            ) : (
              <SelectWithSearch
                value={part.value}
                onChange={part.onChange}
                options={part.options}
                placeholder={placeholder}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
