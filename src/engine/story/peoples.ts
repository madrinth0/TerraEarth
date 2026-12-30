import type { People, Person, Quest, Step, Talk } from './types';

/**
 * The five peoples as they are met in their own streets: what they are proud of, what they want, and
 * what they say to somebody who has helped them, crossed them or taken their town. What each thinks of
 * the player is kept from -5 to 5 and decides which of these is heard.
 */
export interface Folk {
  role: string; names: readonly string[];
  cold: readonly string[]; plain: readonly string[]; warm: readonly string[]; ruled: readonly string[];
  want: string; old: readonly string[];
  /** The errand they have for a helper, who asks for it, and how they thank. */
  aid: { title: string; ask: string; step: Step; thanks: string };
}

export const ELDERS: Readonly<Record<People, Person>> = {
  korrim: { name: 'Dame Orrun', role: 'Setter of first stones', figure: 'korrim', seed: 21 },
  threll: { name: 'Quorl-in-the-Margin', role: 'Under-archivist', figure: 'threll', seed: 22 },
  vesh: { name: 'Third Bell of Evening', role: 'Singer of depths', figure: 'vesh', seed: 23 },
  ombari: { name: 'Zib Quarter-Past', role: 'Foreman, mostly', figure: 'ombari', seed: 24 },
  sporrel: { name: 'The Member for Moss', role: 'Of the Slow Parliament', figure: 'sporrel', seed: 25 },
};

export const FOLK: Readonly<Record<People, Folk>> = {
  korrim: {
    role: 'Mason', names: ['Hadd', 'Brusk', 'Oma Lintel', 'Tarn', 'Old Keystone', 'Vorr'],
    cold: ['You break things. I put things on top of other things. We have nothing to say.', 'Walk round the wall. Do not lean on it.'],
    plain: ['Two legs. How do you stay up? No, do not show me.', 'You are standing on my grandfather\'s work. It can take it. Go on.', 'Mind the edge. It is a good edge.'],
    warm: ['There is a stone in the south wall with your mark on it. I cut it badly. It is there, though.', 'Ah. The one who carries. Sit. The step is warm.'],
    ruled: ['Yours, are they, these walls? They were here before you and they do not know your name.'],
    want: 'A wall that nobody needs. To build it, stand back, and find that it was only for looking at. We have not had such a year yet.',
    old: ['When a korrim dies we do not write the name. We leave one stone loose. If you hear a wall click at night, that is somebody\'s aunt.', 'We built the first stair of the Orrery. Nobody told us what it was for. We asked. They said: up.', 'Three legs, because the ground here lies. With three you always know which way it is lying.'],
    aid: { title: 'Loose Stones', ask: 'Six stones have walked out of the wall. It is a thing that they do. Bring them home, and do not scold them.', step: { kind: 'gather', goal: 'Collect the stones that wandered off', count: 6, spread: 34 }, thanks: 'Six. All of them warm. You carried them in your hands, then. Good. That is noticed here.' },
  },
  threll: {
    role: 'Reader', names: ['Issimer', 'Vell-with-Notes', 'Addenda', 'Old Preface', 'Sessaline', 'Errata'],
    cold: ['You are in the index under Damage. There are sub-headings.', 'I have read about you. I closed the book.'],
    plain: ['Oh! A primary source. Do hold still.', 'Note: it talks. Note: it is waiting for me to finish noting.', 'We had you down as a rumour with shoes.'],
    warm: ['There is a chapter now. You come out of it rather well. I took out the part about the hat.', 'They have given you your own shelf. It is low, so that you can reach.'],
    ruled: ['We have catalogued your reign. It is a pamphlet so far.'],
    want: 'One question that nobody has asked before. We are down to four. We are saving them.',
    old: ['Every shell on this coat is a book that I finished. The small dark ones are the books that finished me.', 'Page one of the Tally is kept folded. All of us know that it is folded. Nobody has put it in writing.', 'There was a library on the moon of a dead world. It lent out one book too many. You may still see the queue, if you have the right lamp.'],
    aid: { title: 'Out of Order', ask: 'Somebody has shelved the reading lamps by smell. They must be touched in the proper order, or no one will ever find the poetry again.', step: { kind: 'order', goal: 'Touch the reading lamps in the order they light', marks: 5, length: 4 }, thanks: 'Restored. Poetry was under Plumbing. In hindsight we should have looked at how it was selling.' },
  },
  vesh: {
    role: 'Drifter', names: ['Low Water', 'Second Echo', 'Nine Fathoms', 'Slack Tide', 'Morning Twice', 'Far Bell'],
    cold: ['We go up when you come. Up, when you come.', 'You are loud all the way down.'],
    plain: ['So heavy, so heavy, and still you jump. We watched. We told everyone.', 'You make one note at a time. How do you know when you are finished?', 'Hold out a hand. No, do nothing with it. There. That was hello, that was hello.'],
    warm: ['We put you in the evening song. You are the part where it nearly stops, and then does not.', 'Here is the one who listened. Here is the one who listened.'],
    ruled: ['You own the water now. The water has been told. The water has been told.'],
    want: 'To be answered. We sing down, and something down there is quiet in a new way each time. That is nearly an answer. Nearly.',
    old: ['The first of us was a bell on a ship. The ship forgot itself. The bell did not.', 'We do not bury. We stop holding on, and there is so much sky.', 'There is a song that must never be finished. We are forty lifetimes into it and slowing down. Slowing down.'],
    aid: { title: 'Ballast', ask: 'The wind has our children, eight of them, and they think that it is funny. You are heavy. Be heavy near them, and they will come down.', step: { kind: 'gather', goal: 'Stand near each drifting child', count: 8, spread: 40 }, thanks: 'Eight down, eight down. One of them wants to be you. We have said that we will see. We will see.' },
  },
  ombari: {
    role: 'Tinker', names: ['Tock Five-Spanners', 'Mibble', 'Rivet Sundays', 'Auntie Gasket', 'Fenn Spare-Parts', 'Dob'],
    cold: ['Shop\'s shut. Shop\'s been shut since I saw you coming.', 'That is six of my hands. All of them are in fists. I counted for you.'],
    plain: ['You want to buy a sun? One owner. All right, a lamp. All right, a warm potato.', 'Two arms! What do you do when you are holding something and also have an itch?', 'Do not touch that, it works.'],
    warm: ['For you, half price. For anyone else, half price, but I would not smile.', 'There they are! I named a leak after you. It is my favourite leak.'],
    ruled: ['Boss! Good to see you, boss. We took the wheels off your statue, boss, it was a safety matter.'],
    want: 'A machine with no use at all. I have got close. It hums and gets smaller. Then somebody\'s cousin used it to dry fruit.',
    old: ['The great forge was built to make one spoon. We got carried away. We never found the spoon.', 'You know why nine pockets? Eight for things. One for what you have not found yet.', 'My gran sold a door to a wall. Everyone was happy. That is what we mean by a good trade.'],
    aid: { title: 'Runaway Kettle', ask: 'It is only a kettle. It has legs because someone was clever, and it is quick because someone was me. Follow the sparks and get to the end before it boils!', step: { kind: 'race', goal: 'Catch the kettle before it boils', marks: 6, gap: 35, seconds: 50 }, thanks: 'Got it! Not a drop spilt. The street is still here! I had a different speech ready for if it was not.' },
  },
  sporrel: {
    role: 'Grove', names: ['Leaning Three', 'Dew-First', 'The Committee on Rain', 'Old Lichen', 'Seven Together', 'Under-Branch'],
    cold: ['The motion was that you be ignored. It has passed.', 'We remember fires. We are good at it.'],
    plain: ['You arrived this morning. We began to say good morning when we saw you land.', 'So quick. You must be very tired, or very young. The motion is that you sit.', 'We think in light. You are in our light. It is all right. It is an interesting shape.'],
    warm: ['We have grown a bench where you stood. It has your slouch.', 'All in favour of you? That was all of us. It took us most of a night.'],
    ruled: ['Your rule has been noted. The previous one was a glacier. We were sorry when it left.'],
    want: 'One more hour of afternoon. It has been tabled for nine hundred years. Nobody is against it. We only lack the hour.',
    old: ['There were two of us once, and we disagreed. That was the first parliament and the last war.', 'A star is only a very fast forest. It has the same trouble with neighbours.', 'We do not say goodbye. We say: later. We have not been wrong yet.'],
    aid: { title: 'A Quorum', ask: 'We are one short. The matter is urgent, it is only sixty years old. Would you stand in the circle and be somebody until we have finished?', step: { kind: 'still', goal: 'Stand quite still in the circle and be counted', seconds: 18 }, thanks: 'Carried. It was a motion to thank whoever completed the quorum. We find that rather neat.' },
  },
};

export const isPeople = (name: string): name is People => name in FOLK;

/** What somebody in the street says and can be asked. `seed` keeps each of them to their own story. */
export function street(kind: People, seed: number, like: number, ruled: boolean, busy: boolean): Talk {
  const f = FOLK[kind], amends = `start aid:${kind}`;
  if (like <= -3 && !ruled) return { start: { say: f.cold, picks: [...(busy ? [] : [['Let me make up for it.', 'amends'] as const]), ['As you wish.', null]] }, ...(busy ? {} : { amends: { say: f.aid.ask, picks: [['I will do it.', null, amends], ['Perhaps not.', null]] } }) };
  const deal = busy ? {} : {
    deal: { say: f.aid.ask, picks: [['I will help.', null, amends], ['No. This town is mine from now on.', 'seize'], ['Another time.', null]] },
    seize: { say: ruled ? 'You have said that before. It is still yours. It has still not noticed.' : 'You would have to say that to the watch, and the watch does not laugh. Are you sure?', picks: [...(ruled ? [] : [['Call them.', null, `start seize:${kind}`] as const]), ['I spoke too soon.', null]] },
  } as Talk;
  return {
    start: { say: ruled ? f.ruled : like >= 3 ? f.warm : f.plain, picks: [['What do you want most?', 'want'], ['Tell me something old.', 'old'], ...(busy ? [] : [['Can I do anything here?', 'deal'] as const]), ['Good day to you.', null]] },
    want: { say: f.want, picks: [['Tell me something old.', 'old'], ['Good day to you.', null]] },
    old: { say: f.old[seed % f.old.length], picks: [['What do you want most?', 'want'], ['Good day to you.', null]] },
    ...deal,
  };
}

/** An errand for a people, or a fight for their town. */
export function errand(kind: People, what: 'aid' | 'seize'): Quest {
  const f = FOLK[kind], who = `elder-${kind}`;
  return what === 'aid'
    ? { id: `aid:${kind}`, title: f.aid.title, summary: '', hidden: true, again: true, steps: [f.aid.step, { kind: 'talk', goal: 'Come back and say that it is done', who, talk: { start: { say: f.aid.thanks, picks: [['Glad to help.', null, `like ${kind} 2`, `clear rule-${kind}`, 'next']] } }, far: 6 }] }
    : { id: `seize:${kind}`, title: 'By Force', summary: '', hidden: true, again: true, steps: [{ kind: 'fight', goal: 'Beat the watch', foe: kind, waves: [3, 4], boss: kind }, { kind: 'talk', goal: 'Hear what they have to say', who, talk: { start: { say: 'Enough. The town is yours. Tell us what you want it for, when you know.', picks: [['It is mine now.', null, `set rule-${kind}`, `like ${kind} -3`, 'next'], ['I have changed my mind. Keep it.', null, `like ${kind} -1`, 'next']] } }, far: 6 }] };
}
