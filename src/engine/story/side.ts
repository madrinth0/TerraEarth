import type { Person, Quest, Talk } from './types';

/** Tales beside the main one. Each stands by itself, and none has to be told. */

export const SIDE_PEOPLE: Readonly<Record<string, Person>> = {
  ring: { name: 'Dame Orrun', role: 'Speaker for the Ringworld', figure: 'voice' },
  shade: { name: 'The First Shade', role: 'Speaks for the Mirror Swarm', figure: 'voice' },
  forge: { name: 'Zib Quarter-Past', role: 'Foreman of the Forge World', figure: 'voice' },
  gun: { name: 'Gun-Warden Sethe', role: 'Alone on the Battle Station', figure: 'voice' },
  round: { name: 'Dusk Round', role: 'The Night Post', figure: 'vesh', seed: 31 },
  letter: { name: 'A letter', role: 'In your own handwriting', figure: 'voice' },
  clerk: { name: 'Quorl-in-the-Margin', role: 'Under-archivist', figure: 'threll', seed: 22 },
  member: { name: 'The Member for Moss', role: 'Of the Slow Parliament', figure: 'sporrel', seed: 25 },
  mab: { name: 'Mab Eleven-Pockets', role: 'Import, export, exit', figure: 'ombari', seed: 33 },
  bell: { name: 'Third Bell of Evening', role: 'Singer of depths', figure: 'vesh', seed: 23 },
  below: { name: 'Something Below', role: 'Very far down', figure: 'voice' },
  hand: { name: 'The Lamplighter', role: 'From before the first page', figure: 'voice' },
};

// --- The four great works of Hoag's Object -----------------------------------------------------

const ringTalk: Talk = {
  start: { say: 'Hail, small craft. You have come a long way to look at a wall. It is a good wall. It goes round a star.', picks: [['Who built it?', 'who'], ['Why a ring?', 'why']] },
  who: { say: 'We did, the korrim. Four peoples share this galaxy, and each built one work for the other three. That is the Concord. It has held since your kind had tails.', picks: [['Why a ring?', 'why'], ['What do you want from me?', 'ask']] },
  why: { say: 'For whoever lost their ground. There is always somebody. You cannot tell people to be patient for a planet.', picks: [['What do you want from me?', 'ask']] },
  ask: { say: 'The Concord wants a witness. Someone from outside, with no side. Look at the other three works, talk to their keepers, then tell me whether it is a thing worth signing again.', picks: [['I will look.', null, 'like korrim 1', 'next'], ['Not now.', null]] },
};
const shadeTalk: Talk = {
  start: { say: 'You are inside our afternoon. Every mirror here is a day that one of us gave up. We were a forest. We stood in the light. Then we were asked to hold it for others.', picks: [['Did you want to?', 'want'], ['It is beautiful.', 'fine']] },
  want: { say: 'The vote was close. It is still being counted. Meanwhile there is supper in four hundred cities. We find that we lean towards it.', picks: [['What shall I tell the Speaker?', 'tell']] },
  fine: { say: 'It is a great many mirrors, and not one of us has a face. We have enjoyed that joke for six thousand years.', picks: [['Did you want to do it?', 'want'], ['What shall I tell the Speaker?', 'tell']] },
  tell: { say: 'Tell her that the shade is thin but it holds. And ask the threll what is in the gun. We have been too polite.', picks: [['What is in the gun?', null, 'like sporrel 1', 'next']] },
};
const forgeTalk: Talk = {
  start: { say: 'Mind your hull, that river is iron! Welcome to the biggest workshop there is. We were asked for whatever anybody needs. So far it is mostly hinges.', picks: [['Hinges?', 'hinge'], ['Do you make weapons?', 'gun']] },
  hinge: { say: 'You would not believe how many doors there are once people stop hitting each other. That is history, that is. Hinges per head.', picks: [['Do you make weapons?', 'gun']] },
  gun: { say: 'One. The big one, for the threll. We cut the barrel. Then the order for the shell never came. I sent a reminder. Eleven hundred years of reminders.', picks: [['So it has never been loaded?', 'load']] },
  load: { say: 'I am a tradesman, I did not say that. I said that there is an invoice. Go and see for yourself, and if she offers you tea, take the tea.', picks: [['I will ask her.', null, 'like ombari 1', 'next']] },
};
const gunTalk: Talk = {
  start: { say: 'Halt or be. Oh, bother. Nobody has ever not halted. I am the warden. Would you like tea?', picks: [['Yes, please.', 'tea'], ['What is in the gun?', 'gun']] },
  tea: { say: 'I talk to the kettle. It was a present from the forge. This station has frightened four peoples into good manners for a thousand years, and I have never once been thanked. Biscuit?', picks: [['What is in the gun?', 'gun']] },
  gun: { say: 'Paper. The first Concord, and every letter they have sent each other since. We were told to build a threat, and we are librarians. If they knew that it was empty, would they still be kind?', picks: [['I will keep your secret.', null, 'set gunKept', 'like threll 2', 'step sign'], ['They have a right to know.', null, 'set gunTold', 'like threll -1', 'step sign'], ['Peace built on fear is no peace. I will bring it down.', null, 'set gunBroken', 'step break'], ['Let me think.', null]] },
};
const signTalk: Talk = {
  start: { say: 'You have seen all four. Well, witness? Is it worth another thousand years?', picks: [['Sign it. The gun is what it says it is.', 'kept', 'if gunKept'], ['Sign it. And the gun is full of letters.', 'told', 'if gunTold'], ['I need to think.', null]] },
  kept: { say: 'You looked away when you said that. I cut stone, I know where a thing is hollow. We have all known for centuries, small craft. We thought it would embarrass her. It is signed.', picks: [['You all knew?', null, 'like korrim 1', 'set concord', 'next']] },
  told: { say: 'Letters. All of mine? Even the one about the drains? Then she has read every word that we ever sent, and still she made tea. Bring me the pen. Bring me a better pen.', picks: [['It is signed, then.', null, 'like korrim 1', 'like threll 2', 'set concord', 'next']] },
};
const brokeTalk: Talk = {
  start: { say: 'The warden is with us. She got out with a kettle and one box. There are letters falling on six worlds. People are standing in the streets and reading them.', picks: [['And the Concord?', 'next'], ['I am sorry.', 'sorry']] },
  sorry: { say: 'Be quiet a moment. My mother wrote to the vesh about the weather. For thirty years. I never knew that she had a friend.', picks: [['And the Concord?', 'next']] },
  next: { say: 'No gun, no paper. We shall have to do it from memory, and by choice. Some will not. I shall not thank you. I may name a crooked stone after you.', picks: [['That is fair.', null, 'like korrim -1', 'like threll -2', 'like ombari -1', 'set concordBroken', 'next']] },
};

// --- The Night Post ----------------------------------------------------------------------------

const postStart: Talk = {
  start: { say: 'Evening round, evening round. You are awake, so you will do. I carry letters between the Earths, to people whose address has stopped existing.', picks: [['Who writes to them?', 'who'], ['What has happened?', 'what']] },
  who: { say: 'Whoever took the other road. A woman who stayed, to the woman who left. A boy with a dog, to the boy without. It is mostly: how did it go? How did it go?', picks: [['What has happened?', 'what']] },
  what: { say: 'I met a gust, and I am mostly gust myself. Seven letters are lying about in your street. No one can see them who is not looking. Are you looking?', picks: [['I am looking.', null, 'next'], ['Not tonight.', null]] },
};
const postMiddle: Talk = {
  start: { say: 'All seven. This one has come open. We are not supposed to. It says: Dear me, I did not get on the train. Is it raining where I went?', picks: [['Shall we answer it?', 'answer'], ['Close it. It is private.', 'close']] },
  answer: { say: 'What shall I put?', picks: [['It rained. You were happy anyway.', 'done', 'set postKind'], ['Stop wondering. You chose.', 'done', 'set postPlain']] },
  close: { say: 'Yes. Yes. You have the hands for this work. I had to be told, my first year.', picks: [['Where do they go?', 'done']] },
  done: { say: 'Patchwork Earth. The addresses keep moving, so run. A letter that arrives after its minute is only paper, only paper.', picks: [['Open the door.', null, 'next']] },
};
const postEnd: Talk = {
  start: { say: 'Every one of them. I heard a door open, and somebody laughed, and somebody sat down on the stairs. That is wages. Wait. There is an eighth. It is for you.', picks: [['Who is it from?', 'from']] },
  from: { say: 'It is in your hand. It is always in your own hand. I shall look at that wall for a while.', picks: [['Read it.', null, 'next']] },
};
const postLetter: Talk = {
  start: { say: 'Dear me. I am the one who said not today to the stranger with the coat. It was a nice day. I had soup. I have wondered ever since what you did with it.', picks: [['Write back: come and see.', 'see'], ['Write back: tell me about the soup.', 'soup'], ['Keep it, and write nothing.', null, 'set post', 'next']] },
  see: { say: 'The ink is dry before you finish the word. Somewhere, somebody puts down a spoon and goes to find their shoes.', picks: [['Fold it.', null, 'set post', 'next']] },
  soup: { say: 'A second page is there, where there was only one. It is the recipe. Leek, it says, and time.', picks: [['Fold it.', null, 'set post', 'next']] },
};

// --- The Tally ---------------------------------------------------------------------------------

const tallyStart: Talk = {
  start: { say: 'You are the one she talks to. Good, good, do not turn round. I am Quorl. I copy the Tally. I was carrying it, there was a pigeon, I do not wish to discuss the pigeon.', picks: [['You have lost the list of universes?', 'lost'], ['What did the pigeon do?', 'bird']] },
  bird: { say: 'It looked at me. Then it looked at page nine. I shall say no more.', picks: [['So the list is lost?', 'lost']] },
  lost: { say: 'Eight pages. Mislaid! Not lost. If Ishenne hears, she will be kind about it. I could not bear it. Would you?', picks: [['I will find them.', null, 'next'], ['Tell her yourself.', null]] },
};
const tallyEnd: Talk = {
  start: { say: 'Six, seven, eight. Oh. You have brought page one. It is the folded one. We never. You have not unfolded it?', picks: [['It came unfolded.', 'read'], ['No. What is on it?', 'what']] },
  what: { say: 'I copy round it. I leave a white square. Forty years of white squares. Read it, will you? Then at least one of us will have.', picks: [['Read page one.', 'read'], ['No. Give it back to her folded.', 'fold']] },
  read: { say: 'It says: Lamp one, a town with a crooked bell. Put out by mistake while cleaning. My hand. Not reported. Signed, Ishenne, apprentice.', picks: [['That was the Regent\'s own lamp.', 'his']] },
  his: { say: 'He thinks it was an accident of nature. She has climbed those stairs with ink every winter since, to tell him, and come down again. What will you do?', picks: [['Tell him, when I see him.', null, 'set ledger', 'like threll 1', 'next'], ['It is hers to tell. I will only remember it.', null, 'set ledger', 'like threll 2', 'next']] },
  fold: { say: 'Yes. Quite right. Although, if you ever stand in his hall and wish that you knew what to say, I am usually behind a shelf.', picks: [['On second thoughts, read it to me.', 'read'], ['Goodbye, Quorl.', null, 'like threll 1', 'next']] },
};

// --- A Vote for the Afternoon ------------------------------------------------------------------

const voteStart: Talk = {
  start: { say: 'We have walked here to ask a question. It took us since your last ice. Are the fast ones alive? The ones on wheels, with the lit eyes.', picks: [['No. They are machines.', 'no'], ['In a way.', 'way']] },
  no: { say: 'They gather at red lights and tremble. They are fed. They are washed on Sundays, and spoken to. We are not convinced.', picks: [['What happens if they are?', 'then']] },
  way: { say: 'In a way. That is the best speech we have heard this century. It will be read out.', picks: [['What happens if they are?', 'then']] },
  then: { say: 'Then they have a seat. First we need seeds of thought from your street. Six. They shine a little. Things that somebody nearly said, mostly.', picks: [['I will fetch them.', null, 'next'], ['Later.', null]] },
};
const voteEnd: Talk = {
  start: { say: 'We have it. One said: I should ring her. One said: is this all there is. One said: is that dog wearing boots. You are a loud, sad, funny wood. Now vote. Are they alive?', picks: [['Yes. Give the cars a seat.', 'yes'], ['No. But give the drivers one.', 'us'], ['I abstain.', 'none']] },
  yes: { say: 'Carried. The Member for Red Lights may speak when it wishes. We shall wait. It seems to be good at that.', picks: [['An honour.', null, 'set carsVote', 'like sporrel 2', 'next']] },
  us: { say: 'The drivers. We had taken them for a kind of fruit. This changes a great deal. We must sit down. We are always sitting down. We must sit down more.', picks: [['Take your time.', null, 'set driversVote', 'like sporrel 2', 'next']] },
  none: { say: 'To abstain is to stand still while others move. You are very nearly one of us. We shall save you a patch with morning sun.', picks: [['Thank you.', null, 'like sporrel 3', 'next']] },
};

// --- Eleven Pockets ----------------------------------------------------------------------------

const hourStart: Talk = {
  start: { say: 'Keep walking and look dull. You know my nephew Pell. He speaks well of you, so I shall charge you less. I have an hour in my bag.', picks: [['An hour of what?', 'hour'], ['Stolen?', 'took']] },
  hour: { say: 'Afternoon. Late June, a bit of wind in it. Best quality. Somebody tore it off the back of the Slow Glass before you ever held it. It is not good for an hour to be loose.', picks: [['Whose is it?', 'took']] },
  took: { say: 'Collected, dear. There are masons after it who want it for a wall. And there are some trees who have wanted one for nine hundred years. All I need is a pair of legs.', picks: [['Whose hour is it going to be?', 'go'], ['No, thank you.', null]] },
  go: { say: 'Yours to say, once we are clear of the street. I am a carrier, not a judge. Follow my lights, and if anybody shouts, that will be about something else.', picks: [['Run.', null, 'next']] },
};
const hourEnd: Talk = {
  start: { say: 'Not a scratch on it. Look, there is a wasp in there, still going round somebody\'s lemonade. Well? Who gets it?', picks: [['The Slow Parliament. They have waited.', 'trees'], ['Keep it, Mab. Sit in it.', 'mab'], ['Let it go. It belongs to that day.', 'free'], ['Sell it, and we split the money.', 'sell']] },
  trees: { say: 'Nine hundred years of minutes, and now they will have to find something else to talk about. You may have done them harm, dear. I like it.', picks: [['Deliver it gently.', null, 'set hourTrees', 'like sporrel 3', 'like korrim -1', 'next']] },
  mab: { say: 'Me? I have not sat down since. Is it like this? You just stay where you are, and it goes on without you? Well. Look at that. Look at that wasp.', picks: [['Enjoy it.', null, 'set hourMab', 'like ombari 3', 'next']] },
  free: { say: 'There it goes. Somebody\'s dull Tuesday just got an evening on the end of it. No profit at all. Do not tell anyone that I smiled.', picks: [['I saw nothing.', null, 'set hourFree', 'like ombari 1', 'next']] },
  sell: { say: 'Ha! There is a pocket in you somewhere. The masons pay best. They will build it into a south wall, and nobody will know why they feel better leaning there.', picks: [['Good trade.', null, 'set hourSold', 'like korrim 2', 'like sporrel -2', 'next']] },
};

// --- The Choir Below ---------------------------------------------------------------------------

const choirStart: Talk = {
  start: { say: 'You fell into the dark and came out again, came out again. So you will have heard it. Under everything. One note, going round.', picks: [['I heard something.', 'yes'], ['I heard nothing.', 'no']] },
  no: { say: 'Yes. That is how it sounds from the inside.', picks: [['What is it?', 'yes']] },
  yes: { say: 'We have sung down to it for forty lives. It has begun to sing back, and we have only one voice, and it is the wrong shape. Yours is a good wrong shape. Learn the song with us?', picks: [['Teach me.', null, 'next'], ['Another evening.', null]] },
};
const choirBelow: Talk = {
  start: { say: 'who. who. it has been so long since anybody asked in the right order.', picks: [['What are you?', 'what'], ['Are you in pain?', 'pain']] },
  what: { say: 'the oil. what did you think the lamps were burning? it is all right. it does not hurt. it is what i am for. nobody ever said good evening, that is all.', picks: [['Good evening.', 'good'], ['Should we put the lamps out?', 'out']] },
  pain: { say: 'no. warm. a little lonely. eleven times lately somebody poured me into a cup with no bottom. i did not mind the cup. i minded his face.', picks: [['What are you?', 'what'], ['Good evening, then.', 'good']] },
  out: { say: 'and be dark, and whole, and have nobody inside me? no. i have had that. i lit the first one myself, to have something to look at.', picks: [['Good evening.', 'good']] },
  good: { say: 'oh. good evening. good evening. what a lovely thing to have happen.', picks: [['I will tell the choir.', null, 'set oil', 'next']] },
};
const choirEnd: Talk = {
  start: { say: 'It said good evening. To us. We have stopped the song. We have stopped it, and nothing ended. What do we do now?', picks: [['Sing it something new.', 'new'], ['Listen for a while.', 'hear']] },
  new: { say: 'New. We have not had new since the ship. Give us a note. Any note. Oh, that is terrible. That is perfect, that is perfect.', picks: [['Good night, Third Bell.', null, 'like vesh 3', 'next']] },
  hear: { say: 'Yes. Forty lives of singing, and we never left a gap for it. Sit with us. It hums, you know. It hums off the key.', picks: [['Good night, Third Bell.', null, 'like vesh 3', 'next']] },
};

// --- Nobody is told of this one ----------------------------------------------------------------

const handTalk: Talk = {
  start: { say: 'You read the walls. Hardly anybody reads the walls. I left those for whoever comes after me, and then I waited to see if anybody would.', picks: [['You built the Orrery.', 'built'], ['Why hide them?', 'hide']] },
  built: { say: 'I built a night light. I was small, it was dark, and there was something in the dark that hummed. One lamp. Then I wondered who might live in it.', picks: [['And then ten thousand?', 'many']] },
  hide: { say: 'If a thing is signposted, people arrive. If it is not, people find it. I wanted to meet one of the second sort.', picks: [['You built the Orrery.', 'built']] },
  many: { say: 'I was not very good at going to bed. There is one that I never lit. Lamp nought. I kept it back in case somebody had a better idea than mine. What would you put in it?', picks: [['Somewhere nobody is turned away.', 'light', 'set noughtHome'], ['Something nobody can explain.', 'light', 'set noughtOdd'], ['Nothing. Leave it dark, and leave the matches.', 'dark']] },
  light: { say: 'Then it has begun. You will not find a door to it for a long time. That is how you will know that it is going well.', picks: [['Good night.', null, 'set nought', 'next']] },
  dark: { say: 'For the next one who reads walls. Yes. That is what I did. You have my handwriting, did you know that?', picks: [['Good night.', null, 'set nought', 'next']] },
};

const night = '#9fb8ff';
export const SIDE: readonly Quest[] = [
  { id: 'tally', title: 'Mislaid, Not Lost', summary: 'An under-archivist has dropped eight pages of the list of universes, and would rather that Ishenne did not hear of it.', needs: ['lamps'], steps: [
    { kind: 'talk', goal: 'Hear a nervous librarian out', who: 'clerk', talk: tallyStart, far: 7 },
    { kind: 'gather', goal: 'Find the loose pages', count: 7, spread: 45, drift: 1.5 },
    { kind: 'chase', goal: 'Page one is running away. Catch that doll', who: 'puppet', catches: 2 },
    { kind: 'talk', goal: 'Bring back the pages', who: 'clerk', talk: tallyEnd, far: 7 },
  ] },
  { id: 'post', title: 'The Night Post', summary: 'Somebody carries letters between Earths, for people who took the other road. Seven have blown away.', needs: ['lamps'], steps: [
    { kind: 'talk', goal: 'Speak to the postal round', who: 'round', talk: postStart, far: 7 },
    { kind: 'gather', goal: 'Pick up the letters', count: 7, spread: 45, drift: 4 },
    { kind: 'talk', goal: 'Hand over the letters', who: 'round', talk: postMiddle, far: 6 },
    { kind: 'door', goal: 'Take the round to Patchwork Earth', to: 'patchwork', color: night },
    { kind: 'race', goal: 'Deliver each letter within its minute', marks: 7, gap: 35, seconds: 60 },
    { kind: 'door', goal: 'Go home through the door', to: 'home', color: night },
    { kind: 'talk', goal: 'Report to Dusk Round', who: 'round', talk: postEnd, far: 6 },
    { kind: 'talk', goal: 'Read the eighth letter', who: 'letter', talk: postLetter },
  ] },
  { id: 'concord', title: 'Witness for Four Peoples', summary: "In Hoag's Object, the farthest galaxy we know, four peoples each built one great work for the others. They need an outsider's opinion.", steps: [
    { kind: 'event', goal: "Find the Ringworld in Hoag's Object", on: 'megastructure', detail: 'ringworld', offer: ['Take me to the Ringworld', 'great:ring'] },
    { kind: 'talk', goal: 'Answer the hail', who: 'ring', talk: ringTalk },
    { kind: 'event', goal: 'Visit the Mirror Swarm, close round the star', on: 'megastructure', detail: 'dyson', offer: ['Take me to the Mirror Swarm', 'great:swarm'] },
    { kind: 'talk', goal: 'Listen to the mirrors', who: 'shade', talk: shadeTalk },
    { kind: 'event', goal: 'Visit the Forge World', on: 'megastructure', detail: 'forgeworld', offer: ['Take me to the Forge World', 'great:forge'] },
    { kind: 'talk', goal: 'Speak to the foreman', who: 'forge', talk: forgeTalk },
    { kind: 'event', goal: 'Visit the Battle Station', on: 'megastructure', detail: 'battlestation', offer: ['Take me to the Battle Station', 'great:station'] },
    { kind: 'talk', goal: 'Speak to the warden', who: 'gun', talk: gunTalk },
    { kind: 'event', goal: '', on: 'never', label: 'end' },
    { kind: 'talk', label: 'sign', goal: 'Give the Speaker your answer', who: 'ring', talk: signTalk },
    { kind: 'event', goal: '', on: 'never', label: 'end' },
    { kind: 'event', label: 'break', goal: 'Destroy the Battle Station', on: 'megastructure-destroyed', detail: 'battlestation', offer: ['Take me to the Battle Station', 'great:station'] },
    { kind: 'talk', goal: 'Answer the Speaker', who: 'ring', talk: brokeTalk },
  ] },
  { id: 'vote', title: 'A Seat for the Fast Ones', summary: 'A walking wood has a question about traffic. It has come a long way to ask it.', needs: ['lamps'], steps: [
    { kind: 'talk', goal: 'Hear the question', who: 'member', talk: voteStart, far: 8 },
    { kind: 'gather', goal: 'Gather what people nearly said', count: 6, spread: 50 },
    { kind: 'still', goal: 'Stand still in the circle while they think', seconds: 10 },
    { kind: 'talk', goal: 'Cast your vote', who: 'member', talk: voteEnd, far: 7 },
  ] },
  { id: 'hour', title: 'Eleven Pockets', summary: "Pell's aunt has a loose hour in her bag, and several people want it back.", needs: ['seam'], steps: [
    { kind: 'talk', goal: 'Look dull and listen', who: 'mab', talk: hourStart, far: 6 },
    { kind: 'race', goal: "Follow Mab's lights out of the street", marks: 7, gap: 35, seconds: 60 },
    { kind: 'chase', goal: 'A mason has the bag. Get it back', who: 'korrim', catches: 2 },
    { kind: 'fight', goal: 'Hold off the masons', foe: 'korrim', waves: [2, 3] },
    { kind: 'talk', goal: 'Decide who gets the hour', who: 'mab', talk: hourEnd, far: 6 },
  ] },
  { id: 'choir', title: 'The Choir Below', summary: 'Something under everything has been humming. The vesh would like help with the answer.', needs: ['waystar'], steps: [
    { kind: 'talk', goal: 'Speak to Third Bell', who: 'bell', talk: choirStart, far: 7 },
    { kind: 'order', goal: 'Learn the song', marks: 6, length: 6 },
    { kind: 'still', goal: 'Stand still and let it answer', seconds: 12 },
    { kind: 'talk', goal: 'Answer what is below', who: 'below', talk: choirBelow },
    { kind: 'talk', goal: 'Tell Third Bell', who: 'bell', talk: choirEnd, far: 7 },
  ] },
  { id: 'nought', title: 'Lamp Nought', summary: 'You have read enough walls for somebody to notice. There is a door, and nobody else can see it.', needs: ['set:reader'], hidden: true, steps: [
    { kind: 'door', goal: 'Step through the door that nobody mentioned', to: 'dark', color: '#fff2c4' },
    { kind: 'reach', goal: 'Walk towards the smallest light', far: 45 },
    { kind: 'talk', goal: 'Speak to whoever it is', who: 'hand', talk: handTalk },
    { kind: 'door', goal: 'Go home', to: 'home', color: '#fff2c4' },
  ] },
];
