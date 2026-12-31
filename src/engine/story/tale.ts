import type { Dress, Person, Quest, StoneKind, Talk } from './types';

/**
 * The main tale. Every universe is a lamp on one great machine, the Orrery. Its keeper, the Pale
 * Regent, has begun to put lamps out. Six tools were left over when it was built, and a glove to use
 * them with. Who should have them is up to the player.
 */

export const PEOPLE: Readonly<Record<string, Person>> = {
  ishenne: { name: 'Ishenne', role: 'Archivist, from elsewhere', figure: 'threll', seed: 9 },
  regent: { name: 'The Pale Regent', role: 'Keeper of the Orrery', figure: 'regent' },
  regentVoice: { name: 'A voice behind you', role: 'Unhurried', figure: 'voice' },
  pell: { name: 'Pell Nine-Pockets', role: 'Tinker, stowaway', figure: 'ombari', seed: 4 },
  everyone: { name: 'Everyone', role: 'All of them', figure: 'voice' },
  warden: { name: 'Marshal Oru', role: 'Last officer of a long war', figure: 'korrim', seed: 3 },
  echo: { name: 'You', role: 'From a minute ago', figure: 'voice' },
  ferry: { name: 'The Ferrykeeper', role: 'Counts the crossings', figure: 'vesh', seed: 6 },
};

export const WORLDS: Readonly<Record<string, Dress>> = {
  ember: { name: 'Ember Earth', preset: 'golden-hour', weather: 'sandstorm', haze: 0.75, look: 'cinematic', gravity: 1, people: 0.12, traffic: 0.05 },
  chorus: { name: 'Chorus Earth', preset: 'crisp-noon', weather: 'clear', haze: 0.12, look: 'vivid', gravity: 1, people: 1, traffic: 0 },
  patchwork: { name: 'Patchwork Earth', preset: 'twilight', weather: 'fog', haze: 0.5, look: 'vivid', gravity: 0.3, people: 0.35, traffic: 0.2 },
  minute: { name: 'The Last Minute', preset: 'night', weather: 'storm', haze: 0.35, look: 'cinematic', gravity: 1, people: 0.7, traffic: 0.9 },
  hollow: { name: 'Hollow Earth', preset: 'twilight', weather: 'snow', haze: 0.6, look: 'natural', gravity: 0.8, people: 0, traffic: 0 },
  dark: { name: 'The Unlit Hall', preset: 'night', weather: 'clear', haze: 0.7, look: 'cinematic', gravity: 0.55, people: 0, traffic: 0, hall: true },
};

export const RELIC_LORE: Readonly<Record<StoneKind, string>> = {
  star: 'The Waystar. It holds one opinion: that nothing is far away.',
  glass: 'The Slow Glass. Shake it and the world forgets the last thing that happened.',
  seam: 'The Seam. What is sewn can be unpicked.',
  coal: 'The First Coal. It lit the first lamp and has not calmed down since.',
  knot: 'The Knot. Everyone it touches remembers that they like you.',
  breath: 'The Last Breath. It was not taken. It was given.',
};

const meeting: Talk = {
  start: {
    say: 'Item: one human, unharmed. Item: one sky, still lit. Good. I am Ishenne. I keep a list of universes, and it is getting shorter.',
    picks: [['Shorter how?', 'how'], ['You are an alien.', 'alien'], ['Not today, thank you.', null]],
  },
  alien: { say: 'And you are an ape in trousers. Neither of us chose it. May I go on?', picks: [['Go on.', 'how'], ['Another time.', null]] },
  how: { say: 'Every universe is a lamp on one machine. The keeper is called the Pale Regent. He has started putting them out.', picks: [['Why would he?', 'why'], ['Whose lamp is next?', 'next']] },
  why: { say: 'His own lamp went out, and he will not have it. He pours the oil of the others into it, one by one, to see if it will catch. It never does.', picks: [['Whose lamp is next?', 'next'], ['Perhaps he is right.', 'right']] },
  right: { say: 'Perhaps. Write that down and look at it again after you have met him. I shall not tell you what to think. I only file it.', picks: [['Whose lamp is next?', 'next']] },
  next: { say: 'Yours is on page one. I am not here to order you about. Six tools were left over from building the Orrery. With all six, a person could argue with him.', picks: [['Where are they?', 'where'], ['And then?', 'then']] },
  then: { say: 'Then you will be the second most dangerous thing in creation, and I shall have to start a new list.', picks: [['Where are the tools?', 'where']] },
  where: { say: 'One in a black hole. Five on other Earths, where history took a different bus. I can open the doors. You need only walk, whenever you like, or never.', picks: [['I will look for them.', null, 'next'], ['I will think about it.', null]] },
};

const holeTalk: Talk = {
  start: { say: 'So you came in by the front. Most people send a probe.', picks: [['Who is there?', 'who'], ['I came for the Waystar.', 'want']] },
  who: { say: 'I sweep up between the lamps. I am told that I do it well. You may call me Regent. We shall meet properly when you are ready.', picks: [['Give me the Waystar.', 'want'], ['Are you going to stop me?', 'stop']] },
  stop: { say: 'No. You walked into a hole that light cannot leave, to fetch a thing you had only heard of. I should like to see what you do next.', picks: [['Then I will take it.', null, 'next']] },
  want: { say: 'It is just ahead of you. It has been just ahead of everybody. Reach out as if it were near, and it will be.', picks: [['Like this?', null, 'next']] },
};

const coalStart: Talk = {
  start: { say: 'Halt. Name, number, side. No side? Ha! Then you are the first sensible person I have met in ninety years of war.', picks: [['What are you fighting over?', 'over'], ['I am looking for the First Coal.', 'coal']] },
  over: { say: 'A coal that never goes out. First we fought to own it. Then we fought because it was warm. Now only the dolls fight. We forgot to tell them it was over.', picks: [['I can stop them.', 'coal'], ['Dolls?', 'dolls']] },
  dolls: { say: 'Copper and bone, a coal for a heart. He makes them, the pale one. He sent them to end the war. They are very thorough.', picks: [['I will deal with them.', 'coal']] },
  coal: { say: 'It lies behind them. First they shell our lamp: shoot the coals out of the sky. Then three lots, each one bigger. Strike when they lift their arms. Never stand where you stood a moment ago.', picks: [['Understood.', null, 'next'], ['Give me a moment.', null]] },
};
const coalEnd: Talk = {
  start: { say: 'Listen. Hear that? No, nor do I. Ninety years, and that is the first quiet. Take the coal. Take it far from here.', picks: [['What will you do now?', 'now'], ['Thank you, Marshal.', null, 'relic coal', 'next']] },
  now: { say: 'Plant something. Badly, I expect. If the pale one asks, say that Oru held the line until somebody better came.', picks: [['I will tell him.', null, 'set oru', 'relic coal', 'next']] },
};

const chorusTalk: Talk = {
  start: { say: 'Good day, we say. Good day. Good day. We have never had a new one. What are you, that we are not?', picks: [['I am just one person.', 'one'], ['Is there nobody else here?', 'else'], ['Give me the Knot.', 'cold']] },
  cold: { say: 'No, we say, all together, and it does not hurt us at all. Ask better. We have for ever.', picks: [['Start again, then.', 'start']] },
  else: { say: 'There was a street of people once. They quarrelled. The Knot was found and the quarrel stopped. So did the birthdays.', picks: [['Do you miss birthdays?', 'miss'], ['Quarrels end by themselves.', 'end']] },
  one: { say: 'One. How do you agree on anything? Who tells you that you are right?', picks: [['Nobody. I find out.', 'find'], ['I am always right.', 'cold']] },
  find: { say: 'You find out. We knew that word. There was a girl among us who liked being wrong. She laughed when it happened.', picks: [['What was her name?', 'name'], ['She is better off now.', 'cold']] },
  miss: { say: 'We cannot tell. To miss a thing there must be somebody it is missing from. We think that we would, if we were allowed to.', picks: [['Let one of you answer.', 'name'], ['Then you are happy as you are.', 'cold']] },
  end: { say: 'They do not. We have measured. They end in doors closing.', picks: [['And doors open again.', 'name'], ['Then stay as you are.', 'cold']] },
  name: { say: 'Her name was. Her name. It is Tamsin. I am Tamsin. Oh! It is so quiet in here. Is this what it was like?', picks: [['This is what it is like, Tamsin.', 'free'], ['Now make them give me the Knot.', 'grab']] },
  grab: { say: 'You sound like the Knot does. I shall give it to you. Please be careful who you turn into.', picks: [['I will be careful.', null, 'set tamsinHurt', 'relic knot', 'next']] },
  free: { say: 'They are all waking up. Two of them are arguing about a hat. It is wonderful. Take the Knot, quickly, before anybody agrees with anybody.', picks: [['Happy birthday, Tamsin.', null, 'set tamsin', 'relic knot', 'next']] },
};

const seamTalk: Talk = {
  start: { say: 'Mind the step, it belongs to a different staircase. Pell Nine-Pockets, stowaway, at your service. I was in your bag. You have not got a bag? Then I had better not say.', picks: [['What is this place?', 'place'], ['Are you following me?', 'follow']] },
  follow: { say: 'I would call it leading from behind. You find doors, I need doors. I pay in jokes, repairs and one honest warning a week.', picks: [['What is the warning?', 'warn'], ['What is this place?', 'place']] },
  warn: { say: 'The pale fellow is polite because he has already won, mostly. Never play a game with him that he offers you. That is this week done.', picks: [['And this place?', 'place']] },
  place: { say: 'Somebody tore this Earth and somebody sewed it up again. Half the pieces are from other places. The Seam holds it together. Pull it out in the right order, and it will hold without.', picks: [['What is the right order?', 'order']] },
  order: { say: 'The stitches light up. You touch them the same way round. Get it wrong and Tuesday lands on the bakery. Again.', picks: [['Show me.', null, 'next']] },
};
const seamEnd: Talk = {
  start: { say: 'Beautiful. Not a crumb out of place. Here is your Seam. Now, a business matter: may I come along? I eat very little and I mend things.', picks: [['Come along, Pell.', null, 'set pell', 'relic seam', 'next'], ['I work alone.', 'alone']] },
  alone: { say: 'Everybody does, until the roof comes in. I shall be near if you change your mind. I am excellent at being near.', picks: [['Goodbye, Pell.', null, 'relic seam', 'next'], ['Oh, come on, then.', null, 'set pell', 'relic seam', 'next']] },
};

const glassTalk: Talk = {
  start: { say: 'You are late. I should know, I am you. This Earth has one minute left, and it keeps having it. The Slow Glass is at the end of the lights.', picks: [['What happens after a minute?', 'after'], ['What did you do wrong?', 'wrong']] },
  after: { say: 'Thunder, then this conversation. I have had it four hundred times. You always wear that face.', picks: [['What did you do wrong?', 'wrong']] },
  wrong: { say: 'I stopped to look at it all. It is very beautiful, the last minute. Do not stop. Fly, if they let you fly here.', picks: [['I am going.', null, 'next']] },
};
const glassEnd: Talk = {
  start: { say: 'You did it. I can feel myself not having happened. Quick, take the Glass and turn it over, and this street gets its next minute.', picks: [['What about you?', 'you'], ['Turn it over.', null, 'relic glass', 'next']] },
  you: { say: 'I get to be you. I looked at us from outside for four hundred minutes. We are all right, you know.', picks: [['Turn it over.', null, 'set kind', 'relic glass', 'next']] },
};

const breathTalk: Talk = {
  start: { say: 'One crosses, one is counted. One crosses, one is counted. All of them have crossed now. I hold the last breath that anyone here drew.', picks: [['May I have it?', 'ask'], ['Where did they cross to?', 'to']] },
  to: { say: 'Out. When a lamp is put out the light does not stop, it leaves. You have seen it leave. You call it starlight.', picks: [['May I have the breath?', 'ask']] },
  ask: { say: 'It was given to me, so it can only be given. Not sold, not taken. Put something in its place that you will truly be without.', picks: [['Pell would go with you.', 'pell', 'if pell'], ['Take a third of my light.', 'light'], ['Take a tool from me instead.', 'tool'], ['I need to think.', null]] },
  pell: { say: 'Me? Well. It is a boat, and I have never had a boat. Somebody ought to talk to her, she has only got the counting. Keep my spanner. Do not make it sad.', by: 'pell', picks: [['Thank you, Pell.', null, 'clear pell', 'set pellGone', 'relic breath', 'next'], ['No. Stay with me.', 'ask']] },
  light: { say: 'You would be easier to put out, in every fight, for ever. I shall count it as a crossing. Are you sure?', picks: [['I am sure.', null, 'lamp 2', 'relic breath', 'next'], ['No, wait.', 'ask']] },
  tool: { say: 'You offer what you only mean to fetch back. The water knows the difference. Ask again.', picks: [['Let me ask again.', 'ask']] },
};

const summons: Talk = {
  start: { say: 'Six tools, and the glove closes round them as if it had missed the company. Welcome to the hall. Forgive the dark. I have been economising.', picks: [['Stop putting out lamps.', 'stop'], ['Why do it at all?', 'why'], ['I know about page one.', 'page', 'if ledger']] },
  why: { say: 'This small one by the door is mine. It is out. I have given it the oil of eleven others, and twice I am sure that it smoked. One does not stop at twice.', picks: [['Whose lamp was it?', 'whom'], ['Then why take ours?', 'which'], ['I know about page one.', 'page', 'if ledger']] },
  whom: { say: 'Everyone I ever knew. A town with a crooked bell. An accident, I was told, and here was the key to the hall, and would I mind looking after the rest.', picks: [['I am sorry.', 'offer'], ['That does not give you ours.', 'stop']] },
  which: { say: 'Yours burns so untidily. It spits. I thought: if anything can light a dead wick, it will be that one. I meant it as praise.', picks: [['What are you offering?', 'offer'], ['I would choose all of them.', 'stop']] },
  stop: { say: 'You may try. You have the tools for it, and I have never cared for easy work. But hear the other offer first.', picks: [['What offer?', 'offer'], ['No offers. Fight me.', null, 'set against', 'step fight']] },
  offer: { say: 'Hold the glove for me while I pour. I leave your lamp until last, and if mine should catch before then, you will have saved it. You would be the first person I ever thanked.', picks: [['I stand against you.', null, 'set against', 'step fight'], ['I will stand with you.', null, 'set with', 'step serve'], ['I need time.', null]] },
  page: { say: 'What about page one?', picks: [['Your lamp was no accident. It was a mistake, and it was filed.', 'truth'], ['Nothing. Never mind.', 'start']] },
  truth: { say: 'Ishenne. She has brought me ink every winter since, and never once looked at me. So that is what it was.', picks: [['She was young. She has kept the list ever since.', 'peace'], ['Take it out on her, not on us.', 'cruel']] },
  cruel: { say: 'No. She carried ink up all those stairs. Raise your hand. If I am to be stopped, let it be by somebody who gets angry properly.', picks: [['As you like.', null, 'set against', 'step fight']] },
  peace: { say: 'A mistake. All this time I took it for a riddle, and tried to solve it. Would you ask her to come in? There are eleven lamps to relight, and I only ever learnt the other thing.', picks: [['I will fetch her.', null, 'set peace', 'step peace']] },
};

const quillBefore: Talk = {
  start: { say: 'He has withdrawn to the hall. Item: he is not angry. Item: that is worse. When you go, he will send his dolls first, and then he will come himself.', picks: [['How do I beat him?', 'how'], ['Open the door.', null, 'next']] },
  how: { say: 'The halo guards him, and the dolls feed the halo. Put them out and he can be hurt. Keep moving. And do not listen while you are doing it.', picks: [['Open the door.', null, 'next']] },
};
const winTalk: Talk = {
  start: { say: 'Down, and by somebody with mud on their shoes. I find that I do not mind. Do it quickly, please, or not at all.', picks: [['Not at all. Get up.', 'mercy'], ['Quickly, then.', 'end'], ['Oru held the line. I promised to say so.', 'oru', 'if oru']] },
  oru: { say: 'The Marshal. I sent forty dolls a day at that wall. Tell him that I always hoped he would win. No. Do not tell him. He would be furious.', picks: [['Get up, Regent.', 'mercy'], ['It is time.', 'end']] },
  mercy: { say: 'You would leave me among all these lamps with a full can of oil? Then I shall put back what I took. Eleven, to begin with. It is a dreadful sentence. Thank you.', picks: [['Start with yours.', null, 'set spared', 'next']] },
  end: { say: 'Then fill the small one by the door, when I am gone. Nobody ever tried it without wanting something.', picks: [['Put him out.', null, 'set ended', 'next']] },
};
const winAfter: Talk = {
  start: { say: 'Item: every lamp that I can see is burning. I have run out of things to be afraid of, and I do not know where to file that. The Orrery has no keeper now. It has you.', picks: [['What does a keeper do?', 'do'], ['I did not ask for this.', 'ask']] },
  ask: { say: 'No. The last one did ask. Consider that a recommendation.', picks: [['What does a keeper do?', 'do']] },
  do: { say: 'Whatever you decide. The other Earths are open to you: stand guard over them, rule them, or put them out. I shall write down whichever it is. Come and find me.', picks: [['Goodbye for now, Ishenne.', null, 'next']] },
};

const serveTalk: Talk = {
  start: { say: 'I am glad. I had prepared for both, and the other speech was dull. Two small tasks. First, Hollow Earth. Nobody lives there. Learn how it feels to close a door.', picks: [['What do I do?', 'how'], ['And the second?', 'second']] },
  second: { say: 'Chorus Earth. That one is not empty. I shall not pretend otherwise. I never lie to people who work for me.', picks: [['What do I do first?', 'how']] },
  how: { say: 'Stand in the middle, be still, and let the glove do the remembering. When it is quiet, it is done.', picks: [['I am ready.', null, 'next'], ['Give me a moment.', null]] },
};
const serveDoubt: Talk = {
  start: { say: 'How was it? Most people say that it was easy, and then do not sleep.', picks: [['It was easy.', 'easy'], ['It was horrible.', 'horrible'], ['I will not do another.', 'refuse']] },
  easy: { say: 'Then I shall watch you a little more closely than I had planned. The next one has a girl in it who laughs when she is wrong. You have met.', picks: [['Send me.', null, 'next'], ['No. Not that one.', 'refuse']] },
  horrible: { say: 'Good. If it ever stops, tell me, and I will take the glove off you myself. The next is Chorus Earth.', picks: [['Send me.', null, 'next'], ['No. Not that one.', 'refuse']] },
  refuse: { say: 'Ah. I did wonder where the floor was in you. I am sorry, and a little proud. You know what comes now.', picks: [['I do.', null, 'clear with', 'set against', 'set turned', 'step fight']] },
};
const serveIshenne: Talk = {
  start: { say: 'Item: one lamp out, by a hand I trusted. I came to stand in the doorway. I am not a fighter. I am a list with a coat on. But I am in the doorway.', picks: [['Move, Ishenne.', 'move'], ['You are right. I cannot do it.', 'stop']] },
  move: { say: 'No. If I move, I have to write that I moved.', picks: [['Then I will go round you.', 'round'], ['You are right. I cannot do it.', 'stop']] },
  round: { say: 'That is what he said, the first time. Goodbye. I shall leave the page blank, so that you can come back and fill it in.', picks: [['Goodbye.', null, 'set blank', 'next']] },
  stop: { say: 'Oh. Oh, good. I had no plan at all beyond the doorway. He will have heard that. Come on, up on your feet, he is coming.', picks: [['Let him.', null, 'clear with', 'set against', 'set turned', 'step fight']] },
};
const serveEnd: Talk = {
  start: { say: 'It is done. Look at the small one. There. Is that a glow, or have I been staring at it for too long? I find that I am tired.', picks: [['Rest. I will watch it.', 'rest'], ['What happens now?', 'now']] },
  now: { say: 'Now you are the keeper, and I am an old man in a warm room. The mantle is heavy. You stop noticing about the third century.', picks: [['Rest. I will watch it.', 'rest']] },
  rest: { say: 'There are Earths left on the shelf. Keep them, rule them or snuff them. I do not think that I shall check your sums. Leave the small lamp by the door.', picks: [['Sleep well, Regent.', null, 'next']] },
};
const peaceTalk: Talk = {
  start: { say: 'I wrote it down the night it happened. Wrong lamp, my hand, my fault. I put it on page one so that I would have to turn past it every day. I should have read it to you.', picks: [['(Let the Regent answer.)', 'answer']] },
  answer: { say: 'You brought ink. Every winter. I thought it was pity, and I drank my tea at you. Sit down, Ishenne. Show me how one lights a lamp.', by: 'regent', picks: [['Will the oil last?', 'oil']] },
  oil: { say: 'No, he says. Yes, I say. We have agreed to find out, which I am told is the correct procedure. The Earths are open to you. Come and see us. Bring biscuits.', picks: [['I will bring biscuits.', null, 'next']] },
};

/** Opens a door out, holds the scene in between, and brings the player home. */
const visit = (world: string, color: string, ...inside: Quest['steps'][number][]): Quest['steps'] => [
  { kind: 'door', goal: 'Step through the door Ishenne has opened', to: world, color },
  ...inside,
  { kind: 'door', goal: 'Go home through the door', to: 'home', color },
];

export const MAIN: readonly Quest[] = [
  { id: 'lamps', title: 'A List of Universes', summary: 'A stranger with folded shells for a coat is waiting in the city. She has a list, and it is getting shorter.', steps: [
    { kind: 'talk', goal: 'Hear what Ishenne has to say', who: 'ishenne', talk: meeting },
  ] },
  { id: 'waystar', title: 'The Waystar', summary: 'A tool for making far things near lies in the heart of a black hole.', needs: ['lamps'], steps: [
    { kind: 'event', goal: 'Fall into the black hole at the centre of the galaxy', on: 'tesseract', offer: ['Take me to the black hole', 'blackhole'] },
    { kind: 'talk', goal: 'Answer the voice', who: 'regentVoice', talk: holeTalk },
    { kind: 'reach', goal: 'Reach for the Waystar', far: 26, relic: 'star' },
  ] },
  { id: 'coal', title: 'The First Coal', summary: 'On Ember Earth a war has gone on so long that only the dolls still fight it.', needs: ['lamps'], steps: visit('ember', '#ff7a35',
    { kind: 'talk', goal: 'Speak to the last officer', who: 'warden', talk: coalStart, far: 9 },
    { kind: 'rain', goal: 'Shoot the coals before they reach the lamp', waves: [4, 6] },
    { kind: 'fight', goal: 'Put out the dolls', foe: 'puppet', waves: [3, 4, 5] },
    { kind: 'talk', goal: 'Return to the Marshal', who: 'warden', talk: coalEnd, far: 10 }) },
  { id: 'knot', title: 'The Knot', summary: 'On Chorus Earth nobody has argued for a hundred years. Talk them out of it.', needs: ['lamps'], steps: visit('chorus', '#8dffc9',
    { kind: 'talk', goal: 'Persuade Everyone to let go', who: 'everyone', talk: chorusTalk }) },
  { id: 'seam', title: 'The Seam', summary: 'Patchwork Earth was torn up and sewn together again. Unpick the stitches in the right order.', needs: ['lamps'], steps: visit('patchwork', '#ff9ad8',
    { kind: 'talk', goal: 'Find out who is talking', who: 'pell', talk: seamTalk, far: 8 },
    { kind: 'order', goal: 'Touch the stitches in the order they light', marks: 5, length: 5 },
    { kind: 'talk', goal: 'Show Pell', who: 'pell', talk: seamEnd, far: 8 }) },
  { id: 'glass', title: 'The Slow Glass', summary: 'An Earth has one minute left, and keeps having it. Get to the end before it starts again.', needs: ['lamps'], steps: visit('minute', '#ffc46b',
    { kind: 'talk', goal: 'Listen to yourself', who: 'echo', talk: glassTalk },
    { kind: 'race', goal: 'Reach every light before the minute ends', marks: 7, gap: 35, seconds: 60 },
    { kind: 'talk', goal: 'Take the Slow Glass', who: 'echo', talk: glassEnd }) },
  { id: 'breath', title: 'The Last Breath', summary: 'Everyone on Hollow Earth has gone. Their last breath cannot be taken, only given in exchange.', needs: ['lamps'], steps: visit('hollow', '#c9b4ff',
    { kind: 'reach', goal: 'Walk towards the light over the snow', far: 70 },
    { kind: 'talk', goal: 'Speak to the Ferrykeeper', who: 'ferry', talk: breathTalk, far: 8 }) },
  { id: 'regent', title: 'The Pale Regent', summary: 'With all six tools in the glove, the keeper of the Orrery will see you. Oppose him, serve him, or find a better answer.', needs: ['waystar', 'coal', 'knot', 'seam', 'glass', 'breath'], steps: [
    { kind: 'door', goal: 'Enter the hall of the Orrery', to: 'dark', color: '#ffd9a0' },
    { kind: 'talk', goal: 'Speak to the Pale Regent', who: 'regent', talk: summons, far: 11 },
    // Against him.
    { kind: 'door', label: 'fight', goal: 'Fall back through the door', to: 'home', color: '#ffd9a0' },
    { kind: 'talk', goal: 'Take counsel with Ishenne', who: 'ishenne', talk: quillBefore, far: 7 },
    { kind: 'door', goal: 'Return to the hall', to: 'dark', color: '#ff7a35' },
    { kind: 'fight', goal: 'Break the halo, then the Regent', foe: 'puppet', waves: [4], boss: 'regent' },
    { kind: 'talk', goal: 'Decide what becomes of him', who: 'regent', talk: winTalk, far: 6, pose: 'down' },
    { kind: 'door', goal: 'Go home', to: 'home', color: '#ffd9a0' },
    { kind: 'talk', goal: 'Tell Ishenne', who: 'ishenne', talk: winAfter, far: 7 },
    { kind: 'event', goal: '', on: 'never', label: 'end' },
    // With him.
    { kind: 'talk', label: 'serve', goal: 'Receive your first task', who: 'regent', talk: serveTalk, far: 7 },
    { kind: 'door', goal: 'Go to Hollow Earth', to: 'hollow', color: '#c9b4ff' },
    { kind: 'still', goal: 'Stand still in the circle and close the door', seconds: 12 },
    { kind: 'door', goal: 'Report to the hall', to: 'dark', color: '#ffd9a0' },
    { kind: 'talk', goal: 'Report', who: 'regent', talk: serveDoubt, far: 7 },
    { kind: 'door', goal: 'Go to Chorus Earth', to: 'chorus', color: '#8dffc9' },
    { kind: 'talk', goal: 'Somebody is in the way', who: 'ishenne', talk: serveIshenne, far: 7 },
    { kind: 'fight', goal: 'Break the watch of the lamplighters', foe: 'korrim', waves: [3, 4] },
    { kind: 'still', goal: 'Stand still in the circle and put out the lamp', seconds: 15 },
    { kind: 'door', goal: 'Return to the hall', to: 'dark', color: '#ffd9a0' },
    { kind: 'talk', goal: 'Tell him that it is done', who: 'regent', talk: serveEnd, far: 7 },
    { kind: 'door', goal: 'Go home, keeper', to: 'home', color: '#ffd9a0' },
    { kind: 'event', goal: '', on: 'never', label: 'end' },
    // Neither.
    { kind: 'talk', label: 'peace', goal: 'Let them talk', who: 'ishenne', talk: peaceTalk, far: 6 },
    { kind: 'door', goal: 'Leave them to it', to: 'home', color: '#ffd9a0' },
  ] },
];

/** Earths a keeper may guard, rule or put out once the tale is over. */
export const KEPT = ['ember', 'chorus', 'patchwork', 'minute', 'hollow'] as const;
export type Deed = 'guard' | 'rule' | 'end';
const REPORT: Record<Deed, readonly string[]> = {
  guard: ['Held. Somebody down there has already painted you on a wall. The nose is wrong.', 'Held. They have named a bridge after you. It is a small bridge.', 'Held. They sleep tonight and will never know why. That is the job.'],
  rule: ['Yours, then. They bowed. Three of them meant it.', 'Yours. They have asked whether the bins are still on Thursdays, my liege.', 'Yours. It is quieter than you expected, being right about everything.'],
  end: ['Out. I heard it go. I have ruled a line under the name.', 'Out. The light from it will still arrive for a while. That is the part I dislike.', 'Out. There is nothing to report, which is what I am reporting.'],
};

/** One errand among the Earths. */
export function deed(world: string, what: Deed, seed: number): Quest {
  const { name } = WORLDS[world], said = REPORT[what][seed % REPORT[what].length];
  const verdict: Talk = { start: { say: said, picks: [['Good.', null, 'next']] } };
  const middle: Quest['steps'] = what === 'guard' ? [{ kind: 'fight', goal: `Drive the dolls off ${name}`, foe: 'puppet', waves: [4, 5] }]
    : what === 'rule' ? [{ kind: 'fight', goal: `Break the guard of ${name}`, foe: 'korrim', waves: [3, 4], boss: 'korrim' }]
      : [{ kind: 'event', goal: `Watch ${name} go`, on: 'incursion-over' }];
  return { id: `deed:${world}:${what}`, title: `${what === 'guard' ? 'Guard' : what === 'rule' ? 'Conquer' : 'Destroy'} ${name}`, summary: '', hidden: true, again: true, steps: [
    { kind: 'door', goal: `Go to ${name}`, to: world, color: what === 'guard' ? '#8dffc9' : what === 'rule' ? '#ffc46b' : '#ff5a4a' },
    ...middle,
    ...(what === 'end' ? [] : [{ kind: 'door', goal: 'Go home', to: 'home', color: '#ffd9a0' } as const]),
    { kind: 'talk', goal: 'Hear the report', who: 'ishenne', talk: verdict, far: 6, world: 'home' },
  ] };
}

/** What Ishenne says when met again, by what has happened. First match wins. */
export const GREETINGS: ReadonlyArray<readonly [when: readonly string[], ...lines: string[]]> = [
  [['set:peace'], 'He burnt his thumb relighting lamp forty. I have never seen anybody so pleased.', 'We are up to lamp sixty-one. He hums. I had not catalogued the humming.'],
  [['set:ended'], 'I filled the small lamp by the door, as he asked. It has not caught. I look in every morning, in case.', 'The hall is quiet. I go in on Tuesdays and wind things.'],
  [['set:spared'], 'He trims wicks all day and apologises to each one. It is slow. I approve of slow.', 'He asked after you. I said that you were loud. He said good.'],
  [['set:with', 'done:regent'], 'Keeper. The page is still blank, whenever you want it.', 'I stand in doorways now. It has become a habit.'],
  [['done:lamps', 'set:pellGone'], 'I had a postcard from Pell. It is mostly about the boat. The Ferrykeeper has laughed, once, he says.', 'Item: one spanner, very small. You left it on my shelf. I have not moved it.'],
  [['done:lamps', 'set:pell'], 'Your ombari has reorganised my index by smell. I have decided to allow it.', 'Item: no lamps lost today. Item: one biscuit lost. I suspect Pell.'],
  [['done:lamps'], 'Item: no lamps lost since we last spoke. I do like a dull entry.', 'I have been watching your traffic lights. A whole species that agrees to stop when a lamp turns red. You give me hope.', 'Take your time. The list will still be here. That is the point of it.', 'Somebody offered me a hot dog. It is neither. I have written to nobody about it.'],
];
