import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export type SelectOption = { value: string; label: string };

// Custom dropdown so every browser/OS shows the same clean, themed list
// (the native <select> popup ignores most CSS and caused the blue/black glitch).
export default function Select({ label, value, options, onChange, placeholder = 'Select…', disabled = false }: {
  label: string; value: string; options: SelectOption[]; onChange: (value: string) => void;
  placeholder?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="field" ref={ref}>
      <span className="field-label">{label}</span>
      <button type="button" className={`sel-btn${open ? ' open' : ''}${selected ? '' : ' placeholder'}`} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span>{selected ? selected.label : placeholder}</span>
        <ChevronDown size={16} className="sel-chev"/>
      </button>
      {open && (
        <ul className="sel-list" role="listbox">
          {options.length === 0 && <li className="sel-empty">No options yet</li>}
          {options.map(o => (
            <li key={o.value} role="option" aria-selected={o.value === value}
              className={o.value === value ? 'sel-opt active' : 'sel-opt'}
              onClick={() => { onChange(o.value); setOpen(false); }}>
              <span>{o.label}</span>{o.value === value && <Check size={14}/>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
