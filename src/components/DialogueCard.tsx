import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { NpcDialogueSession } from '../types';

/** The talk in hand, low on the screen, so that whoever is speaking can still be seen. */
export function DialogueCard({ talk, onChoose, onClose }: { talk: NpcDialogueSession; onChoose: (id: string) => void; onClose: () => void }) {
  const [shown, setShown] = useState(0);
  const { line, history, like } = talk, answer = history.length > 1 ? history[history.length - 2] : null;
  useEffect(() => {
    setShown(0);
    const timer = setInterval(() => setShown((n) => { if (n >= line.length) clearInterval(timer); return n + 2; }), 32);
    return () => clearInterval(timer);
  }, [line]);
  return (
    <section aria-label={`Conversation with ${talk.name}`} className="glass pointer-events-auto mb-3 w-full max-w-[760px] overflow-hidden rounded-3xl">
      <div className="px-6 pt-5" onClick={() => setShown(line.length)}>
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-xl font-semibold tracking-tight">{talk.name}</h2>
          <p className="min-w-0 flex-1 truncate text-xs text-white/55">{talk.occupation}{talk.hint ? `, ${talk.hint}` : ''}</p>
          {like !== undefined && (
            <div className="flex items-center gap-2 text-xs text-white/70" title={talk.standing}>
              <span>{talk.standing}</span>
              <span className="flex gap-0.5" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => <i key={n} className={`h-1.5 w-3 rounded-full ${like >= n ? 'bg-[#6fe0a5]' : like <= -n ? 'bg-[#ff6a5c]' : 'bg-white/15'}`} />)}
              </span>
            </div>
          )}
          <button type="button" onClick={onClose} aria-label="End the talk" title="End (Esc)" className="icon-button -mr-2 self-center"><X className="h-4 w-4" /></button>
        </div>
        {answer?.speaker === 'player' && <p className="mt-2 text-right text-[13px] italic text-white/45">{answer.text}</p>}
        <p className="mt-2 min-h-[4.6rem] text-[17px] leading-relaxed" aria-label={line}><span aria-hidden="true">{line.slice(0, shown)}<span className="opacity-0">{line.slice(shown)}</span></span></p>
      </div>
      <div className="grid gap-px bg-white/10 pt-px sm:grid-cols-2">
        {talk.choices.map((choice, i) => (
          <button key={choice.id} type="button" onClick={() => onChoose(choice.id)}
            className={`group flex items-center gap-3 bg-[#141518] px-6 py-3 text-left text-sm transition-colors hover:bg-[#f4f2ee] hover:text-[#121316] ${choice.tone === 'goodbye' ? 'text-white/60' : ''} ${talk.choices.length % 2 && i === talk.choices.length - 1 ? 'sm:col-span-2' : ''}`}>
            <kbd className="font-mono-tabular w-3 text-[11px] text-white/40 group-hover:text-[#121316]/60">{i + 1}</kbd>
            <span>{choice.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
