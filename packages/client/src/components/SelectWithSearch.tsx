import { useState, useRef, useEffect, useCallback } from 'react'

interface SelectWithSearchProps {
  value: string
  onChange: (value: string) => void
  options: string[]
  placeholder?: string
}

export default function SelectWithSearch({ value, onChange, options, placeholder = 'текст' }: SelectWithSearchProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const filtered = options.filter((o) => o.toLowerCase().includes(query.toLowerCase()))

  const handleInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value
      setQuery(v)
      onChange(v)
      setOpen(true)
    },
    [onChange]
  )

  const handleSelect = useCallback(
    (opt: string) => {
      setQuery(opt)
      onChange(opt)
      setOpen(false)
    },
    [onChange]
  )

  useEffect(() => {
    const onDocumentMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (inputRef.current && !inputRef.current.contains(target)) {
        if (!listRef.current || !listRef.current.contains(target)) {
          setOpen(false)
        }
      }
    }
    document.addEventListener('mousedown', onDocumentMouseDown)
    return () => document.removeEventListener('mousedown', onDocumentMouseDown)
  }, [])

  return (
    <div className="relative inline-block" style={{ minWidth: 140 }}>
      <input
        ref={inputRef}
        value={value}
        onChange={handleInput}
        onFocus={() => setOpen(true)}
        className="w-32 bg-[#0b0f14] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-acid-500"
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
      />
      {open && (
        <div
          ref={listRef}
          className="absolute z-20 mt-1 w-32 rounded border border-slate-700 bg-[#0b0f14] text-slate-200 text-xs max-h-48 overflow-y-auto shadow-lg"
        >
          {filtered.length > 0 ? (
            filtered.map((opt) => (
              <div
                key={opt}
                className="px-2 py-1.5 cursor-pointer hover:bg-slate-800/50"
                onMouseDown={(e) => {
                  e.preventDefault()
                  handleSelect(opt)
                }}
              >
                {opt}
              </div>
            ))
          ) : (
            <div className="px-2 py-1 text-slate-500">Нет совпадений</div>
          )}
        </div>
      )}
    </div>
  )
}
