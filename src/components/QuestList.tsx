import { useEffect, useState } from 'react';
import type { QuestView } from '../engine/story/types';

export type QuestAct = (act: 'start' | 'drop' | 'choose', id: string) => void;

/** The story, read from the engine once a second while the tab is open. */
export function QuestList({ read, onAct }: { read: () => QuestView[]; onAct: QuestAct }) {
  const [quests, setQuests] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setQuests(read()), 1000);
    return () => clearInterval(timer);
  }, [read]);
  const act: QuestAct = (what, id) => { onAct(what, id); setQuests(read()); };
  const button = 'shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap';
  return (
    <ul className="grid max-h-[46vh] gap-2 overflow-y-auto pr-1 md:grid-cols-2">
      {quests.map((q) => (
        <li key={q.id} className={`flex items-start justify-between gap-3 rounded-lg border p-3 ${q.state === 'active' ? 'border-amber-400/60 bg-amber-500/10 md:col-span-2' : 'border-white/10 bg-white/5'} ${q.state === 'locked' ? 'opacity-55' : ''}`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {q.title}
              {q.progress && <span className="ml-2 text-xs font-normal text-amber-200">{q.progress[0]} of {q.progress[1]}</span>}
              {q.state === 'done' && <span className="ml-2 text-xs font-normal text-emerald-300">{q.verb ?? 'Done'}</span>}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{q.summary}</p>
            {q.objective && <p className="mt-1.5 text-xs font-medium text-amber-200">{q.objective}</p>}
            {q.choices?.map((c) => (
              <button key={c.id} type="button" onClick={() => act('choose', c.id)} className={`${button} mr-1.5 mt-2 border-amber-400/60 text-amber-100 hover:bg-amber-500/20`}>{c.label}</button>
            ))}
          </div>
          {q.state === 'open' && <button type="button" onClick={() => act('start', q.id)} className={`${button} border-amber-400 bg-amber-500 text-slate-950`}>{q.verb ?? 'Start'}</button>}
          {q.state === 'active' && <button type="button" onClick={() => act('drop', q.id)} className={`${button} border-white/20 text-slate-200 hover:bg-white/10`}>Set aside</button>}
        </li>
      ))}
    </ul>
  );
}
