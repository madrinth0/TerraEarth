import type { NpcPersona } from './npcDialogue';

/**
 * What people in the street carry about with them: a story of their own that can be pulled at, what their
 * trade has taught them, and what each sort of person likes to hear. No line is longer than the headset's panel.
 */

/** Doings: `up n` and `down n` move what they think of you, `tip n` hands you money, `walk` has them come along, `show` points out their favourite place. */
export type Answer = readonly [label: string, to: string | null, ...doings: string[]];
export interface Thread { id: string; hook: string; talk: Readonly<Record<string, { say: string; picks: readonly Answer[] }>> }

export const THREADS: readonly Thread[] = [
  { id: 'dog', hook: 'You keep looking down that street.', talk: {
    start: { say: 'My dog went round that corner eleven minutes ago with somebody’s sandwich. I am giving him time to think about what he has done.', picks: [['What does he look like?', 'look'], ['He is not coming back.', 'gone', 'down 1'], ['Whose sandwich was it?', 'whose', 'up 1']] },
    look: { say: 'Brown. Low. An expression like a retired judge. His name is Kevin. We did not name him, he came with it.', picks: [['Kevin! KEVIN!', 'call', 'up 2'], ['I will keep an eye out.', null, 'up 1']] },
    whose: { say: 'Mine. That is what hurts. He could have asked. He has a way of asking.', picks: [['Kevin sounds like a legend.', 'call', 'up 2'], ['You named your dog Kevin?', 'look']] },
    gone: { say: 'He always comes back. You are thinking of my ex-husband.', picks: [['Sorry. I deserved that.', 'look', 'up 1'], ['And the sandwich?', 'whose']] },
    call: { say: 'Ha! Did you hear that? One bark. That is his "I am busy" bark. He is fine. Here, take this, it was going to be lunch money.', picks: [['Buy Kevin a sandwich.', null, 'up 1', 'tip 12']] },
  } },
  { id: 'ring', hook: 'You look like you are about to be sick.', talk: {
    start: { say: 'There is a ring in my pocket. There has been a ring in my pocket for five weeks. I have proposed to a lamp post twice, for practice.', picks: [['What did the lamp post say?', 'lamp', 'up 1'], ['What are you waiting for?', 'wait']] },
    lamp: { say: 'It went out. The first time, I mean. The second time it was just very bright, which I felt was pressure.', picks: [['Practise on me.', 'me', 'up 2'], ['Maybe you are not ready.', 'wait']] },
    wait: { say: 'For the right moment. We had one on Sunday. There was a heron. I said "look, a heron".', picks: [['Practise on me.', 'me', 'up 2'], ['Do it tonight. No heron.', 'tonight', 'up 1']] },
    me: { say: 'Right. Right. "You make the ordinary days the good ones, and I would like to have all of them." ...Was that all right? You have gone quiet.', picks: [['Say exactly that.', 'tonight', 'up 2'], ['Needs more heron.', 'heron', 'up 2']] },
    heron: { say: 'You are the worst person I have ever told this to, and I feel so much better. I am going. I am actually going.', picks: [['Go!', null, 'up 1']] },
    tonight: { say: 'Tonight. Yes. If you see somebody crying in this street later it will be me, and it will be one of the two kinds.', picks: [['The good kind.', null, 'up 1']] },
  } },
  { id: 'first', hook: 'First day?', talk: {
    start: { say: 'Is it that obvious? I have been walking round the building for twenty minutes, because I am twenty minutes early, and I am now late.', picks: [['Walk in like you own it.', 'own', 'up 1'], ['What is the job?', 'job'], ['You could just run.', 'run']] },
    job: { say: 'I am not completely sure. I said yes to everything in the interview. I may have said that I speak Dutch.', picks: [['Do you speak Dutch?', 'dutch', 'up 1'], ['Walk in like you own it.', 'own', 'up 1']] },
    dutch: { say: 'I know the word for cheese, and it is "kaas", and I know it because I looked it up four minutes ago.', picks: [['That is most of Dutch.', 'own', 'up 2'], ['Tell them the truth.', 'truth', 'up 1']] },
    own: { say: 'Shoulders back. Chin up. Do I look like somebody who knows where the toilets are?', picks: [['You look like you designed them.', null, 'up 2'], ['Almost.', null, 'up 1']] },
    truth: { say: 'On day one? Bold. Honest. Terrible. All right. If it goes well, I owe you a coffee, and if not, I owe you nothing at all.', picks: [['Deal.', null, 'up 1']] },
    run: { say: 'I thought about it. There is a train at quarter past. But then I would always be the person who took the quarter past.', picks: [['So walk in like you own it.', 'own', 'up 2'], ['Trains are lovely.', null, 'down 1']] },
  } },
  { id: 'sky', hook: 'What are you looking at up there?', talk: {
    start: { say: 'You will think I am odd. Last week the sky had a seam in it. Just for a moment. Like the back of a jumper.', picks: [['I have seen it too.', 'too', 'up 2'], ['Were you tired?', 'tired', 'down 1'], ['What was behind it?', 'behind', 'up 1']] },
    tired: { say: 'I was very awake. I drew it. My sister says that it looks like a zip. It does look like a zip. That does not make it a zip.', picks: [['What was behind it?', 'behind', 'up 1'], ['Get some rest.', null]] },
    behind: { say: 'Another street. This one, nearly. Somebody was standing where I was standing, and they had better shoes.', picks: [['Did they see you?', 'saw', 'up 1'], ['I have been there.', 'too', 'up 2']] },
    saw: { say: 'They pointed at my shoes. Then it closed. I have been very aware of my shoes.', picks: [['They are good shoes.', 'end', 'up 2'], ['There is a list of those places.', 'too', 'up 1']] },
    too: { say: 'You have? Oh, thank goodness. There is a person who stands about in a coat made of shells. Ask them about a list. They would not tell me what was on it. They only looked sorry.', picks: [['I will find them.', null, 'up 1', 'show']] },
    end: { say: 'Thank you. I will tell the other one, if it opens again. They can stop pointing.', picks: [['Wave from me.', null, 'up 1']] },
  } },
  { id: 'chess', hook: 'Lost something?', talk: {
    start: { say: 'A bishop. I play an old friend by post, one move a month. We are in our nineteenth year, and I have dropped a bishop down a drain.', picks: [['Who is winning?', 'win', 'up 1'], ['Use a bottle cap.', 'cap', 'up 2'], ['Nineteen years? Phone them.', 'phone']] },
    win: { say: 'Nobody knows. Neither of us is any good. I think we both saw checkmate in 2016 and were too polite to mention it.', picks: [['Keep it going.', 'cap', 'up 2'], ['Tell them.', 'phone', 'up 1']] },
    phone: { say: 'We tried it once. We both said "hello", and then there was all this silence with no stamp on it.', picks: [['Then use a bottle cap.', 'cap', 'up 2'], ['Go and visit.', 'visit', 'up 2']] },
    cap: { say: 'A bottle cap for a bishop. That is exactly the sort of thing that I could write two pages about. Knight takes, by the way. Do not tell anybody.', picks: [['My lips are sealed.', null, 'up 1']] },
    visit: { say: 'He is on the other side of the world. ...There are aeroplanes, are there not? I have just remembered aeroplanes.', picks: [['Take the board with you.', null, 'up 2']] },
  } },
  { id: 'song', hook: 'What are you humming?', talk: {
    start: { say: 'That is the trouble. I do not know. It has been in there since Tuesday, it has no words, and it ends in the wrong place.', picks: [['Hum it to me.', 'hum', 'up 1'], ['I hate that.', 'hate', 'up 1']] },
    hum: { say: 'Hm hm hmm, hm hmm. And then nothing. Like a stair that is not there. You felt that! Your face did the thing.', picks: [['Hm. (finish it)', 'done', 'up 3'], ['It hums back, you know. Down there.', 'down', 'up 1']] },
    hate: { say: 'My flatmate has it now as well. We caught each other doing it in the kitchen. We were in harmony. It was horrible.', picks: [['Hum it to me.', 'hum', 'up 1'], ['Try thinking of another song.', null]] },
    done: { say: 'THAT IS IT. That is the end of it. It is gone! Oh, it is so quiet in here. Take this. I would have paid a doctor.', picks: [['Happy to help.', null, 'tip 20', 'up 1']] },
    down: { say: 'Please do not say things like that and then look at the ground.', picks: [['Sorry. Hm. (finish the tune)', 'done', 'up 2'], ['Listen at a drain some time.', null, 'down 1']] },
  } },
  { id: 'bench', hook: 'Is this your usual spot?', talk: {
    start: { say: 'Every day at this time. My wife and I used to argue about which side of the street is better. She said this one. I am checking her work.', picks: [['Who was right?', 'right', 'up 1'], ['Used to?', 'used', 'up 1']] },
    used: { say: 'Three years in March. Do not make the face. We had forty-one years, and a good half of them were about streets.', picks: [['Who was right?', 'right', 'up 2'], ['Tell me about her.', 'her', 'up 2']] },
    her: { say: 'She could park anything anywhere. She once put a van in a space, and people came out of the shops to look. They clapped. She bowed.', picks: [['I would have clapped.', 'right', 'up 2']] },
    right: { say: 'She was. The light is better. I noticed it in the first week. I have been coming back to let her have it.', picks: [['She knows.', null, 'up 2'], ['Show me her favourite place.', null, 'up 1', 'show']] },
  } },
  { id: 'rich', hook: 'Good news?', talk: {
    start: { say: 'My uncle has left me a boat. I live on the fourth floor. I do not have a boat sort of life.', picks: [['Sell it.', 'sell'], ['Learn to sail.', 'sail', 'up 1'], ['Put it on the roof.', 'roof', 'up 2']] },
    sell: { say: 'That is what the lawyer said, in the same voice. It is called "The Second Helping". You cannot sell a thing with a name like that.', picks: [['Then learn to sail.', 'sail', 'up 1'], ['Put it on the roof.', 'roof', 'up 2']] },
    sail: { say: 'I get seasick in the bath. But I have bought the hat. Would you come out in it? Not in the hat. In the boat.', picks: [['In both.', 'crew', 'up 2'], ['I only fly.', null]] },
    roof: { say: 'With plants in it. And chairs. We would be the only people in the building with a view and an anchor. You are a very bad influence.', picks: [['Send me a photograph.', null, 'up 1'], ['I will help to carry it.', 'crew', 'up 2']] },
    crew: { say: 'Then you are crew. It is official. Crew get paid badly and in advance. Here.', picks: [['Aye aye.', null, 'tip 25', 'up 1']] },
  } },
  { id: 'spy', hook: 'Are you following somebody?', talk: {
    start: { say: 'Shh. Do not look. The one behind you with the bag has walked past here four times. Either a spy, or lost.', picks: [['Which one?', 'which', 'up 1'], ['Maybe it is you who is lost.', 'me', 'up 1'], ['I am the spy.', 'spy', 'up 2']] },
    which: { say: 'You LOOKED. Everybody looks. This is why nobody lets me do this for a living.', picks: [['What do you do for a living?', 'me'], ['We need a code word.', 'code', 'up 2']] },
    me: { say: 'I have lived here for nine years. I am not lost. I am between corners.', picks: [['We need a code word.', 'code', 'up 2'], ['Good luck.', null]] },
    spy: { say: 'Of course you are. You have the shoes. Then you will know the answer to this: "The geese are early this year."', picks: [['"But the pond is late."', 'yes', 'up 3'], ['What geese?', 'no', 'up 1']] },
    code: { say: 'Marmalade. If either of us says "marmalade", we both leave by different doors and never speak again.', picks: [['Marmalade.', null, 'up 3'], ['Understood.', null, 'up 1']] },
    yes: { say: 'Oh no. Oh no. There really is one. I made that up in the shower. Take this and leave by the other corner.', picks: [['We never met.', null, 'tip 30', 'up 1']] },
    no: { say: 'Exactly what a spy would say. Or somebody who has not met the geese.', picks: [['Watch the pond.', null, 'up 1']] },
  } },
  { id: 'letter', hook: 'Is that a letter?', talk: {
    start: { say: 'It came today. It is dated twenty-six years ago, and it is from me. I know my own handwriting. I have never written it.', picks: [['What does it say?', 'say', 'up 1'], ['Burn it.', 'burn', 'down 1']] },
    say: { say: '"Dear me, I took the train after all. It is lovely here. I hope that you kept the cat." I DID keep the cat. Twenty-six years ago I nearly took a train.', picks: [['Write back.', 'back', 'up 2'], ['Did you want to go?', 'want', 'up 1']] },
    want: { say: 'I stood on the platform until it was only a red light. Then I went home and there was a cat on my step. I have not thought about it since. I have thought about it every day since.', picks: [['Write back and say so.', 'back', 'up 2'], ['It was a good cat.', null, 'up 2']] },
    burn: { say: 'I had the match out. Then I thought: somebody carried this. Somebody walked a very long way with it.', picks: [['Then read it to me.', 'say', 'up 1']] },
    back: { say: 'To where, though? ...There was somebody in the street last night with a bag and a lamp, saying everything twice. If you see them, you tell them that I have an answer.', picks: [['I will tell them.', null, 'up 1']] },
  } },
  { id: 'bet', hook: 'You look pleased with yourself.', talk: {
    start: { say: 'I have bet my brother that I can make a stranger laugh before five o’clock. You are the ninth. You seem nice, so I am going to use the good one.', picks: [['Go on then.', 'joke', 'up 1'], ['I never laugh.', 'never']] },
    never: { say: 'A professional. All right. What do you call a pigeon with a map?', picks: [['What?', 'coo', 'up 1'], ['A tourist.', 'mine', 'up 3']] },
    joke: { say: 'A man walks into a library and asks for a book about paranoia. The librarian whispers: "It is right behind you."', picks: [['(laugh)', 'won', 'up 3'], ['...Hm.', 'coo']] },
    coo: { say: 'Lost. It is still a pigeon. Pigeons cannot read. That is the joke. My brother is going to be unbearable.', picks: [['(laugh anyway)', 'won', 'up 3'], ['Tell him I laughed.', 'won', 'up 2']] },
    mine: { say: 'That is BETTER than mine. That is so much better. I am the one laughing. Does that count? It has to count for something.', picks: [['Split the winnings?', 'won', 'up 1']] },
    won: { say: 'YES. Four forty-eight! Twenty dollars, and he has to wear the jumper. Here is your half. You have earned it.', picks: [['Send him my regards.', null, 'tip 10', 'up 1']] },
  } },
  { id: 'plant', hook: 'That is a very small plant.', talk: {
    start: { say: 'It is a cutting of a cutting of my grandmother’s fig. She smuggled it over a border in a boot. It has moved house more often than I have.', picks: [['Where is it going now?', 'where', 'up 1'], ['It looks half dead.', 'dead']] },
    dead: { say: 'It always looks like that. My grandmother always looked like that. She was ninety-eight.', picks: [['Where is it going?', 'where', 'up 1']] },
    where: { say: 'To my daughter. First flat of her own. She said not to bring anything. This is not anything. This is a fig.', picks: [['In a boot, I hope.', 'boot', 'up 3'], ['She will kill it.', 'kill', 'down 1']] },
    kill: { say: 'She may. Then I shall bring another. That is what the big one is for. That is what I am for.', picks: [['Bring it in a boot.', 'boot', 'up 2']] },
    boot: { say: '...I am going home to get a boot. You are quite right. It has to be a boot. Thank you.', picks: [['Left or right?', null, 'up 2'], ['Give it my best.', null, 'up 1']] },
  } },
];

/** What each trade knows: something for anybody, and something that is only told to a friend. */
export const TRADES: Readonly<Record<string, readonly [plain: string, close: string]>> = {
  Architect: ['See that building? Eleven of us argued about the colour for two years. It is beige. We all lost.', 'I put one door in every plan that leads nowhere. Builders phone me about it. I say "leave it". Somebody may need it one day.'],
  'Urban Planner': ['Every path through a park that people made by walking is us being told we were wrong. I love those.', 'There is a street in this city that is on no map. I left it off. It was too nice.'],
  'Financial Analyst': ['I look at a line all day. When it goes up people clap. When it goes down it is my fault. I did not draw it.', 'I once told a room of forty people a number I had made up. It came true. I have never slept properly since.'],
  'Gallery Curator': ['Last week somebody left their glasses on the floor, and by lunch there was a queue to look at them.', 'One painting upstairs is a copy. I know which. The real one is in my kitchen, because it was sad in there.'],
  'Software Engineer': ['I fixed a bug today by adding a comment that says "do not touch". I do not know why that worked.', 'Do you ever look at the edge of a building and think: that was cheaper to draw from here? No? Just me, then.'],
  'Real Estate Broker': ['"Full of character" means that there is a smell. "Vibrant" means you will hear the smell coming.', 'If you want a place, buy the ugly door. Nobody ever looks behind the ugly door.'],
  Journalist: ['I have a headline about a second Earth in the sky. My editor wants to know the second Earth’s side of it.', 'We printed that the landmark fell by itself. Buildings do not fall by themselves. Somebody waved a hand. I have a photograph.'],
  'Film Producer': ['We are looking for a street that looks like this one but cheaper. We have built it in a car park.', 'The best explosion I ever saw was not ours. Everybody clapped, and then we noticed that nobody had said action.'],
  'Structural Engineer': ['Everything is falling down. My job is only to make it do so extremely slowly.', 'Hit a tower in the middle and it leans. Hit it at the corners of the ground floor and it kneels. I did not tell you that.'],
  'Hotel Concierge': ['A guest asked for a room with no Tuesdays in it. I gave them the suite. They were very happy with it.', 'There is a guest on nine who has not aged since I started. Tips well. Wears a coat made of shells.'],
  'Sound Designer': ['That traffic? It is in B flat. The buses ruin it. The buses are always a bit sharp.', 'At four in the morning, when everything stops, there is one note left. It is under the city. I have a recording. I do not play it.'],
  'City Transit Coordinator': ['The bus is not late. The bus is exactly where it is. It is the timetable that is early.', 'Line six has one more stop than we built. People get off there. They seem to know where they are going.'],
  'Street Photographer': ['Nobody looks like themselves if they know. Stand there. No, do not stand. Just go on being somewhere.', 'I have the same stranger in nineteen photographs. Different years, different cities. Never quite in focus. Always looking at the lens.'],
  'Café Barista': ['People tell you who they are by how they say "oat". I have heard proposals with less feeling in them.', 'If you say please, you get the good beans. There are good beans. There have always been good beans.'],
  'Jazz Musician': ['You play the wrong note twice, and it is a style. Three times, and it is a scholarship.', 'I only know nine songs. I play them in a different hat.'],
  'Tour Guide': ['On your left, something very old. On your right, somebody asking whether it is still open.', 'I make up one fact in every tour. Two of them are on plaques now.'],
  'Bakery Owner': ['Up at three. The bread does not care how you feel. It is the only honest relationship in my life.', 'The sourdough is older than my marriage, and got more in the settlement.'],
  'Bike Courier': ['Every car door in this city has tried to kill me. I know some of them by name.', 'I once took a parcel to an address that was not there. I waited a minute, and then it was. They signed for it and everything.'],
  Botanist: ['That tree is older than the road, and the road went round it. Whoever drew that line was a good person.', 'The trees here grow a little towards the north on Thursdays. I have told nobody. They would take away my badge.'],
  'University Student': ['My essay is on free will. It is due tomorrow. I have not started, which I think is an argument in itself.', 'Somebody has written "the lamps are real" in every library book on the third floor. In the same hand. Since 1911.'],
  'Bookshop Clerk': ['Somebody asked for "the blue one". I found it. It took me nine days, and I would do it again.', 'There is a book in the back with no ending. People bring it back crying and buy it again.'],
  'Pastry Chef': ['A croissant is eighty-one layers of somebody not giving up.', 'I put one perfect one in the window, and I eat it at closing. Nobody has ever asked for it. They think that it is plastic.'],
  'Local Painter': ['I have painted this corner four hundred times. It has not once sat still.', 'I painted the sky as I saw it, with a second moon. Everybody said "how imaginative". I was not imagining.'],
  'Dog Walker': ['Six dogs, one lead each, one opinion between them, and it is about that bin.', 'Dogs can tell. They will not walk past you, had you noticed? They sit down. They think that you are somebody important.'],
};

/** How each sort of person takes a joke, a kind word and a straight question: points, and what they say to it. */
export const TASTES: Readonly<Record<NpcPersona['temperament'], { hint: string; joke: readonly [number, string]; kind: readonly [number, string]; blunt: readonly [number, string] }>> = {
  warm: { hint: 'open and easy', joke: [1, 'Oh, that is terrible. I am telling everyone at home.'], kind: [2, 'What a lovely thing to say to somebody in the street. That is my whole week, that.'], blunt: [-1, 'Oh. Well. Straight to it, then. I thought we were having a nice time.'] },
  witty: { hint: 'one eyebrow up', joke: [2, 'Ha! No. No, I refuse to laugh at that. I am coughing. This is a cough.'], kind: [-1, 'Careful. I have a mirror at home, and it told me something quite different.'], blunt: [1, 'Finally, somebody who skips the weather. Ask me another.'] },
  busy: { hint: 'one eye on the time', joke: [-1, 'I am sure that is very funny. I will laugh on the train.'], kind: [1, 'That is kind. That is, hm. Nobody has said anything nice since the nine o’clock.'], blunt: [2, 'Yes. Good. A question with an end to it. I like you.'] },
  observant: { hint: 'watching you closely', joke: [1, 'You make a joke when you are nervous. You do it well. You must be nervous a lot.'], kind: [-1, 'You say that to everybody. You said it with your eyes on the door.'], blunt: [2, 'There you are. That was the first thing you have said as yourself.'] },
};
export const JOKES = ['I would tell you a construction joke, but I am still working on it.', 'Do you come here often, or does here come to you?', 'I have been to Saturn. Great rings, no atmosphere. Well, the wrong one.', 'My other body is a helicopter.'];
export const KINDNESS = ['You have a very good face, you know.', 'You make this corner look better.', 'I like how you walk. As if it were your idea.', 'You seem like somebody who waters other people’s plants.'];
export const BLUNT = ['Are you happy?', 'What are you afraid of?', 'What would you change about today?', 'Who are you when nobody is looking?'];

/** What they cannot help noticing about whoever is speaking to them. */
export const SIGHTS: Readonly<Record<string, readonly string[]>> = {
  flying: ['You are not standing on anything. I am going to be very calm about that. Hello.', 'Is that comfortable? Up there? No, do not come down, I like it. I do not like it. Hello.'],
  giant: ['HELLO UP THERE! Mind the, no, that was parked, never mind! HELLO!', 'I have decided that you are a very detailed building. Good afternoon, building.'],
  tiny: ['Oh! You are the size of a cup. Do not move. I am going to crouch. There. Hello, cup.', 'I nearly stepped on you. You should wear a flag, or a bell.'],
  god: ['You are the one with the hands. I have seen what the hands do. We are all friends here. Lovely hands.', 'Whatever it was, I did not see it. I was looking at my shoes. They are over there. The street has moved.'],
  ruin: ['That was a building this morning. I had a dentist in there. I am trying not to be pleased.', 'It is all right, it is all right, everybody is all right. That is somebody’s bath on the bus, though.'],
  wanted: ['There are people in uniform asking about you. I said that you were taller. You are welcome.', 'I am not going to say that you match the description. I am going to say it very quietly while I walk backwards.'],
  storm: ['We are both standing in this, then. One of us has a reason. Mine is that I have lost my umbrella.', 'If you get hit by lightning, can I have your shoes? Sorry. I talk when it thunders.'],
  night: ['It is late. Only bakers and trouble are out at this hour. You do not smell of bread.', 'You walk as if you owned the dark. It is a nice change. Most people hurry.'],
};

/** Said aloud by somebody walking beside the player. */
export const REMARKS = [
  'I have lived here for years, and I have never once looked at that roof.', 'You walk fast. Is it a fast sort of day?', 'If we get chips, I am not sharing. I am telling you now, so that it is not a scene.',
  'That car has been following us. No. No, it is just parked.', 'I told somebody that I would be home at six. It was never a very binding six.', 'Do you ever wave at the boats? They always wave back. Buses never do.',
  'This is nice. I do not do this enough. I do not know what this is, but I do not do it enough.', 'My feet have a question about where we are going.', 'Look up. No, there is nothing there. It is only good for the neck.',
];

/** Told to somebody they trust, about things that are really there to be found. */
export const SECRETS = [
  'There is a black hole you can fall into and come out of. In the middle there are rooms, and every one of them is some afternoon of yours. Do not touch the books. Touch the books.',
  'If ever you see another Earth in the sky, do not run. Get into something that flies. The people who got out have the best view of it.',
  'The spiral next door, Andromeda? It is not empty, and it is not one country. They have borders. They have a great deal of opinion about borders.',
  'Some walls have writing on them, low down, where only somebody lost would look. Read enough of it, and a door comes to find you.',
  'There is a ring built all the way round a star, in the farthest galaxy anybody has a name for. Say hello to it. It says hello back.',
  'The person with the shells on their coat keeps a list of worlds, and the list is getting shorter. That is all I know. I wish it were less.',
];
