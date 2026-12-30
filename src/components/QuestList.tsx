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
  return (
    <ul className="grid gap-2.5 md:grid-cols-2">
      {quests.map((q) => (
        <li key={q.id} className={`flex items-start justify-between gap-4 rounded-2xl px-5 py-4 ${q.state === 'active' ? 'bg-[#f4f2ee] text-[#121316] md:col-span-2' : 'bg-white/8'} ${q.state === 'locked' ? 'opacity-50' : ''}`}>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-[15px] font-semibold">
              {q.title}
              {q.state === 'done' && <span className="ml-2 font-sans text-xs font-medium text-[#6fe0a5]">{q.verb ?? 'Done'}</span>}
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed opacity-70">{q.summary}</p>
            {q.objective && <p className="mt-2.5 text-sm font-semibold">{q.objective}</p>}
            {q.progress && q.progress[1] > 0 && <span className="mt-2.5 flex items-center gap-3"><span className="h-1 flex-1 overflow-hidden rounded-full bg-current/15"><i className="block h-full rounded-full bg-[#d88a34]" style={{ width: `${(q.progress[0] / q.progress[1]) * 100}%` }} /></span><span className="font-mono-tabular text-xs opacity-60">{q.progress[0]}/{q.progress[1]}</span></span>}
            {q.choices && <div className="mt-3 flex flex-wrap gap-2">{q.choices.map((c) => <button key={c.id} type="button" onClick={() => act('choose', c.id)} className="rounded-full bg-[#ffc27a] px-3.5 py-1.5 text-[13px] font-semibold text-[#1b1409] hover:bg-[#ffd4a1]">{c.label}</button>)}</div>}
          </div>
          {q.state === 'open' && <button type="button" onClick={() => act('start', q.id)} className="shrink-0 whitespace-nowrap rounded-full bg-[#ffc27a] px-4 py-1.5 text-[13px] font-semibold text-[#1b1409] hover:bg-[#ffd4a1]">{q.verb ?? 'Start'}</button>}
          {q.state === 'active' && <button type="button" onClick={() => act('drop', q.id)} className="shrink-0 whitespace-nowrap rounded-full bg-black/8 px-4 py-1.5 text-[13px] font-medium hover:bg-black/15">Set aside</button>}
        </li>
      ))}
    </ul>
  );
}
