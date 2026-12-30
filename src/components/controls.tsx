import type { ReactNode } from 'react';

/** The few shapes that every page of the menu is made of. */

export function Chip({ on, onClick, title, tone, disabled, children }: { on?: boolean; onClick: () => void; title?: string; tone?: string; disabled?: boolean; children: ReactNode }) {
  return <button type="button" aria-pressed={on} title={title} disabled={disabled} onClick={onClick} className="chip" style={tone ? { ['--tone' as string]: tone } : undefined}>{children}</button>;
}

/** One of a few, side by side. */
export function Segments<T extends string>({ value, options, onPick, label }: { value: T; options: ReadonlyArray<readonly [T, ReactNode]>; onPick: (value: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full bg-white/8 p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onPick(id)}
          className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${value === id ? 'bg-[#f4f2ee] text-[#121316]' : 'text-white/70 hover:text-white'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, shown, value, min, max, step, onChange }: { label: string; shown: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="mb-2 flex items-baseline justify-between text-[13px]"><span className="text-white/70">{label}</span><span className="font-mono-tabular">{shown}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} className="flight-slider w-full" style={{ ['--at' as string]: `${((value - min) / (max - min)) * 100}%` }} />
    </label>
  );
}

export function Group({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-4"><h3 className="font-display text-[15px] font-semibold">{title}</h3>{note && <span className="text-xs text-white/50">{note}</span>}</div>
      {children}
    </section>
  );
}

export function Switch({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex items-center gap-2.5 text-[13px] text-white/80">
      <span className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-[#6fe0a5]' : 'bg-white/20'}`}><i className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} /></span>
      {children}
    </button>
  );
}
