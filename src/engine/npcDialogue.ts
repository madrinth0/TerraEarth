import { getDestinationById } from '../data/destinations';
import { BLUNT, JOKES, KINDNESS, SECRETS, SIGHTS, TASTES, THREADS, TRADES, type Thread } from './smallTalk';
import type {
  DestinationId,
  HeroDestinationId,
  NpcDialogueChoice,
  NpcDialogueMessage,
  NpcDialogueSession,
  NpcMood,
  TimeOfDayPreset,
} from '../types';

export interface NpcPersona {
  npcId: number;
  name: string;
  occupation: string;
  archetype: 'business' | 'leisure';
  temperament: 'warm' | 'witty' | 'busy' | 'observant';
  favoriteSpot: string;
  localFoodTip: string;
}

export interface NpcDialogueContext {
  destinationId: DestinationId;
  cityLabel: string;
  npcId: number;
  archetype: 'business' | 'leisure';
  mood: NpcMood;
  wasBumped: boolean;
  weatherLabel: string;
  timeOfDay: TimeOfDayPreset;
  /** What everybody is talking about: what they say first, and what they say when asked. */
  news?: readonly [string, string] | null;
  /** Whether they may have a small job to give away. */
  errand?: boolean;
  /** What is odd about the player just now; one of the keys of SIGHTS. */
  sight?: string | null;
  /** They are walking with the player already. */
  along?: boolean;
}

export interface NpcDialogueRuntimeState {
  context: NpcDialogueContext;
  persona: NpcPersona;
  friend: Acquaintance;
  mood: NpcMood;
  calmedDown: boolean;
  asked: Set<string>;
  history: NpcDialogueMessage[];
  turnCount: number;
  /** Where in their own story the talk now is. */
  beat: string | null;
  picks: NpcDialogueChoice[];
}

interface CityCulturePack {
  firstNames: string[];
  lastNames: string[];
  landmarks: string[];
  foodSpots: string[];
  streetFlavor: string[];
}

const CITY_CULTURES: Record<HeroDestinationId, CityCulturePack> = {
  'new-york': {
    firstNames: ['Maya', 'Devon', 'Elena', 'Marcus', 'Priya', 'Liam', 'Sofia', 'Dante', 'Hannah', 'Andre', 'Chloe', 'Tariq'],
    lastNames: ['Alvarez', 'Brooks', 'Chen', 'Kowalski', 'Patel', 'Russo', 'Washington', 'Morales', 'Kim', 'O’Connor'],
    landmarks: [
      'Central Park Pond just up the avenue — ducks love the stone rim around golden hour',
      'the Empire State spire when the observation deck lights catch the evening haze',
      'the Brooklyn Bridge cable deck across the water — unbeatable skyline view from the promenade',
      'One World Trade gleaming over the harbor when the ferries cut across the bay',
    ],
    foodSpots: [
      'a fresh sesame bagel and dark roast from the corner café two blocks down',
      'dollar-slice pepperoni pizza right off the avenue — fold it in half like a local',
      'an iced oat cortado at Starbucks near the plaza before the lunch rush hits',
      'hot pretzels and roasted nuts from the street cart by the park entrance',
    ],
    streetFlavor: [
      'Yellow cabs never really slow down around Midtown, even when the lights turn.',
      'Half the folks in this block are rushing to a meeting and the other half are filming the skyline.',
      'You can smell espresso, rain on asphalt, and roasted chestnuts all on the same corner.',
    ],
  },
  disneyland: {
    firstNames: ['Emma', 'Lucas', 'Mia', 'Noah', 'Zoe', 'Ethan', 'Lily', 'Caleb', 'Aria', 'Owen', 'Chloe', 'Mateo'],
    lastNames: ['Parker', 'Rivera', 'Nguyen', 'Carter', 'Mitchell', 'Torres', 'Foster', 'Kim', 'Bennett', 'Hayes'],
    landmarks: [
      'Sleeping Beauty Castle right down Main Street — the blue spires look magical at sunset',
      'Space Mountain’s white dome over in Tomorrowland — fastest dark coaster in the park',
      'the Giant Ferris Wheel spinning over the plaza — you can see the whole resort from the top gondola',
      'the Hyper Steel Roller Coaster whipping around the banked turns with riders screaming',
    ],
    foodSpots: [
      'warm cinnamon-sugar churros from the kiosk right by the castle drawbridge',
      'pineapple Dole Whip and cold lemonade on Main Street U.S.A.',
      'a fresh wood-fired slice from Tony’s Pizzeria just outside the resort entrance',
      'croissants and iced lattes at the Main Street Bakery before the parade starts',
    ],
    streetFlavor: [
      'Families are taking photos in front of the castle while the carousel music drifts across the plaza.',
      'Half the kids here just got off the roller coaster and want to ride it again immediately.',
      'Stick around until twilight — the Ferris wheel lights and fireworks over the spires are unforgettable.',
    ],
  },
  london: {
    firstNames: ['Oliver', 'Amelia', 'Aisha', 'Callum', 'Freya', 'Nikhil', 'Charlotte', 'Theo', 'Zara', 'Benji', 'Imogen', 'Tariq'],
    lastNames: ['Bennett', 'Clarke', 'Patel', 'Hughes', 'Okafor', 'Davies', 'Singh', 'Wright', 'Campbell', 'Khan'],
    landmarks: [
      'Tower Bridge lifting over the Thames while the red buses rumble across',
      'Big Ben and Westminster catching that soft golden light off the river',
      'the London Eye turning slowly across from the embankment gardens',
      'the Gherkin’s diamond glass reflecting the clouds over the financial district',
    ],
    foodSpots: [
      'a quick meal deal from Tesco Express down the high street when work gets hectic',
      'a proper flat white and warm almond croissant from the little café near the square',
      'crispy fish and chips with malt vinegar down by the riverside promenade',
      'a hot cup of Earl Grey and scones before the drizzle picks up again',
    ],
    streetFlavor: [
      'Always keep an umbrella handy here — clear blue sky can turn into a shower in five minutes.',
      'Nothing beats watching the double-deckers navigate the roundabouts in rush hour.',
      'Every second lane has a pub older than half the bridges on the river.',
    ],
  },
  tokyo: {
    firstNames: ['Haruto', 'Yui', 'Ren', 'Hina', 'Sota', 'Aoi', 'Kaito', 'Mei', 'Riku', 'Sakura', 'Daiki', 'Nana'],
    lastNames: ['Sato', 'Takahashi', 'Tanaka', 'Watanabe', 'Ito', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Kato', 'Yoshida'],
    landmarks: [
      'Tokyo Tower glowing vermilion against the dusk skyline — still my favorite sight in the ward',
      'Shibuya Crossing at peak evening when thousands of umbrellas move in perfect rhythm',
      'the cedar torii gates of the shrine park — it gets remarkably quiet just steps off the main road',
      'the neon canyons of Shinjuku once the twilight settles in',
    ],
    foodSpots: [
      'steaming tonkotsu ramen from the twelve-seat counter tucked behind the station',
      'fresh matcha soft-serve and melonpan from the bakery near the arcade',
      'hand-pressed salmon onigiri and hot canned coffee from the corner konbini',
      'crispy tempura bowls right off the shopping promenade',
    ],
    streetFlavor: [
      'Even in the busiest crossing, everybody somehow finds their lane without colliding.',
      'At night the wet pavement turns into a mirror for every neon sign above us.',
      'You can walk from an ultra-modern glass tower into a quiet lantern alley in two minutes.',
    ],
  },
  paris: {
    firstNames: ['Camille', 'Lucas', 'Chloé', 'Théo', 'Inès', 'Hugo', 'Léa', 'Gabriel', 'Manon', 'Arthur', 'Soren', 'Amélie'],
    lastNames: ['Martin', 'Bernard', 'Dubois', 'Moreau', 'Laurent', 'Lefèvre', 'Roux', 'Fontaine', 'Chevalier', 'Mercier'],
    landmarks: [
      'the Eiffel Tower ironwork shimmering across the Champ de Mars lawn',
      'the Arc de Triomphe at the center of the grand boulevards — traffic circles it like a carousel',
      'the limestone bridges arching over the Seine while riverboats glide past',
      'the Haussmann balconies with their wrought-iron railings catching the afternoon sun',
    ],
    foodSpots: [
      'a warm butter croissant and espresso at the sidewalk terrace facing the boulevard',
      'a crisp baguette tradition from the boulangerie — you can smell it half a block away',
      'pistachio macarons and a noisette coffee near the gallery arcade',
      'fresh crêpes au sucre from the stand near the riverfront',
    ],
    streetFlavor: [
      'People here treat a twenty-minute coffee on the sidewalk like an art form.',
      'Look up at the zinc rooftops — every chimney line tells a century of stories.',
      'Evening light turns the cream limestone almost honey-gold.',
    ],
  },
  'san-francisco': {
    firstNames: ['Mateo', 'Claire', 'Kieran', 'Sienna', 'Jordan', 'Tessa', 'Nolan', 'Ananya', 'Diego', 'Ruby', 'Elliot', 'Grace'],
    lastNames: ['Rivera', 'Park', 'Sullivan', 'Ng', 'Ramirez', 'Foster', 'Cho', 'Bell', 'Castillo', 'Lin'],
    landmarks: [
      'the Golden Gate’s International Orange towers poking right through the marine fog',
      'the Transamerica Pyramid cutting a crisp triangle into the downtown skyline',
      'the steep hills down toward the bay where the streetcars climb like mountain goats',
      'the waterfront piers when the pelicans skim right over the waves',
    ],
    foodSpots: [
      'clam chowder in a warm sourdough bread bowl down near the piers',
      'single-origin pour-over coffee from the roastery tucked beside the tech offices',
      'mission-style burritos wrapped in foil — easily enough fuel for climbing three hills',
      'fresh dim sum dumplings just up the slope from the financial district',
    ],
    streetFlavor: [
      'Bring a jacket even in July — the bay breeze sneaks up on you the moment the sun dips.',
      'Walking these hills is better cardio than any gym membership.',
      'Watching the fog roll over the bridge towers never gets old.',
    ],
  },
  rome: {
    firstNames: ['Lorenzo', 'Giulia', 'Matteo', 'Chiara', 'Marco', 'Alessia', 'Federico', 'Elena', 'Davide', 'Sofia', 'Luca', 'Beatrice'],
    lastNames: ['Rossi', 'Bianchi', 'Conti', 'Romano', 'Esposito', 'Greco', 'Marino', 'Gallo', 'Ferrari', 'Moretti'],
    landmarks: [
      'the Colosseum’s travertine arches glowing warm terracotta late in the afternoon',
      'the Pantheon dome and the cobblestones outside the piazza',
      'the marble colonnades and fountains where everyone pauses to cool off',
      'the umbrella pines lining the ancient avenues above the forum',
    ],
    foodSpots: [
      'a quick standing espresso at the bar — never sit down unless you want to linger an hour',
      'cacio e pepe with fresh cracked pepper at the trattoria off the square',
      'pistachio and stracciatella gelato before it melts in the Roman sun',
      'crispy Roman pizza al taglio cut with scissors by weight',
    ],
    streetFlavor: [
      'You literally turn a corner past a modern coffee shop and run straight into two-thousand-year-old marble.',
      'Scooters weave through traffic with an unspoken choreography only Romans understand.',
      'Listen to the fountains — every piazza has its own soundtrack.',
    ],
  },
  rio: {
    firstNames: ['Gabriel', 'Beatriz', 'Rafael', 'Camila', 'Thiago', 'Larissa', 'Matheus', 'Juliana', 'Bruno', 'Isabela', 'Pedro', 'Leticia'],
    lastNames: ['Silva', 'Santos', 'Oliveira', 'Souza', 'Pereira', 'Costa', 'Almeida', 'Ribeiro', 'Ferreira', 'Gomes'],
    landmarks: [
      'Christ the Redeemer standing high on Corcovado above the emerald rainforest',
      'Sugarloaf Mountain rising straight out of Guanabara Bay',
      'the black-and-white wave mosaic promenade along Copacabana beach',
      'the steep green peaks framing the bright coastal towers',
    ],
    foodSpots: [
      'ice-cold açaí topped with granola and banana straight after the beach',
      'fresh coconut water cracked open right along the boardwalk',
      'warm pão de queijo and strong cafezinho from the corner bakery',
      'grilled skewers and cold limeade as the ocean breeze picks up',
    ],
    streetFlavor: [
      'The ocean, the jungle, and the city all collide in the same breath here.',
      'Everyone comes out to the boardwalk before sunset for volleyball and music.',
      'Even a quick errand turns into a twenty-minute chat when you bump into neighbors.',
    ],
  },
  giza: {
    firstNames: ['Omar', 'Nour', 'Youssef', 'Salma', 'Karim', 'Mariam', 'Tarek', 'Layla', 'Hassan', 'Amina', 'Ziad', 'Farah'],
    lastNames: ['Hassan', 'Mansour', 'El-Sayed', 'Ibrahim', 'Farouk', 'Nasser', 'Salem', 'Kamel', 'Sadek', 'Gamal'],
    landmarks: [
      'the Great Pyramid catching the sharp desert sun — four and a half thousand years and still razor-sharp',
      'the Great Sphinx watching eastward across the golden plateau',
      'the ridge overlook where all three pyramids line up against the horizon',
      'the sandstone temple causeways winding between the limestone blocks',
    ],
    foodSpots: [
      'sweet mint tea served in small glasses out of the midday sun',
      'warm falafel wraps and koshari down in the bustling avenue below the plateau',
      'spiced cardamom coffee with fresh flatbread straight from the clay oven',
      'chilled hibiscus karkadeh — nothing cools you down faster in the desert heat',
    ],
    streetFlavor: [
      'The wind off the Sahara carries fine gold dust that makes every sunset glow.',
      'Standing beside stones that big puts a busy schedule into perspective real quick.',
      'Morning light on the limestone is cooler and quieter than afternoon.',
    ],
  },
  dubai: {
    firstNames: ['Rashid', 'Alia', 'Zayd', 'Lina', 'Faisal', 'Nadia', 'Saeed', 'Hana', 'Rami', 'Yasmin', 'Kareem', 'Mira'],
    lastNames: ['Al-Mansoor', 'Haddad', 'Al-Farsi', 'Darwish', 'Nassar', 'Al-Harbi', 'Qureshi', 'Jaber', 'Khoury', 'Bakr'],
    landmarks: [
      'the Burj Khalifa needle punching straight into the high clouds',
      'the sail silhouette of Burj Al Arab shining along the turquoise coastline',
      'the Marina promenade when all the glass towers light up at night',
      'the sleek highway interchanges sweeping between the desert dunes and the sea',
    ],
    foodSpots: [
      'spiced karak chai from the late-night café along the boulevard',
      'fresh shawarma and saffron rice near the grand shopping mall',
      'warm kunafa drizzled with orange-blossom syrup after dusk',
      'iced Spanish latte from the atrium lounge overlooking the fountains',
    ],
    streetFlavor: [
      'Everything here feels like it was built for the next century.',
      'You go from air-conditioned glass shopping halls straight out into warm coastal desert air.',
      'At night the whole skyline sparkles like a circuit board.',
    ],
  },
  sydney: {
    firstNames: ['Jack', 'Chloe', 'Lachlan', 'Mia', 'Cooper', 'Zoe', 'Ethan', 'Ruby', 'Will', 'Sophie', 'Noah', 'Harper'],
    lastNames: ['Taylor', 'Wilson', 'Brown', 'Kelly', 'Reid', 'Mitchell', 'Walker', 'Campbell', 'Murray', 'Scott'],
    landmarks: [
      'the Sydney Opera House sails glowing crisp ivory against the harbor water',
      'the Harbour Bridge steel arch spanning the ferry lanes',
      'the sunlit boardwalks curving around Circular Quay',
      'the golden beach coves just past the sandstone headlands',
    ],
    foodSpots: [
      'a silky flat white and smashed avocado toast from the harbor café',
      'fresh prawns and calamari down by the wharf promenade',
      'a flaky meat pie from the bakery before catching the ferry',
      'cold gelato while watching the sailboats tack across the bay',
    ],
    streetFlavor: [
      'Salt air and espresso is basically the official scent of Sydney mornings.',
      'Half the city commutes by ferry just to watch the water wake.',
      'The harbor light is so bright you always need sunglasses.',
    ],
  },
  athens: {
    firstNames: ['Nikos', 'Elena', 'Dimitris', 'Sofia', 'Kostas', 'Maria', 'Yannis', 'Katerina', 'Alexandros', 'Eleni'],
    lastNames: ['Papadopoulos', 'Nikolaou', 'Georgiou', 'Vasilakis', 'Karamanlis', 'Petrou', 'Stamatis', 'Ioannou'],
    landmarks: [
      'the Parthenon marble columns crowned atop the Acropolis rock',
      'the hillside stone steps winding through whitewashed courtyards',
      'the olive groves and cypress trees framing the ancient theater',
      'the sunlit plazas looking straight up toward the citadel',
    ],
    foodSpots: [
      'a cold freddo espresso — Athens practically runs on it from dawn till midnight',
      'warm souvlaki pita with tzatziki and oregano from the grill off the square',
      'flaky spinach spanakopita fresh from the corner bakery tray',
      'honey-drenched loukoumades with cinnamon as evening cools down',
    ],
    streetFlavor: [
      'No matter which street you wander down, look up and the Parthenon is keeping watch.',
      'Life speeds up after sunset when the heat breaks and every café table fills.',
      'Cats nap on warm marble steps like they own the whole city.',
    ],
  },
  'swiss-alps': {
    firstNames: ['Lukas', 'Lina', 'Jonas', 'Emma', 'Noah', 'Mia', 'Matteo', 'Lea', 'Felix', 'Nora'],
    lastNames: ['Müller', 'Meier', 'Schmid', 'Keller', 'Weber', 'Huber', 'Schneider', 'Brunner'],
    landmarks: [
      'the jagged Matterhorn pyramid catching the first pink alpenglow',
      'the glacial valley floor lined with timber chalets and pine woods',
      'the crisp alpine ridge trails overlooking the snowfields',
      'the mountain railway bridges arching over the meltwater stream',
    ],
    foodSpots: [
      'bubbling Gruyère fondue with crusty alpine bread inside a warm timber chalet',
      'rich Swiss hot chocolate after coming off the chilly ridge trail',
      'golden rösti potatoes sizzling straight from the skillet',
      'freshly baked apple strudel at the village bakery',
    ],
    streetFlavor: [
      'The mountain air up here is so clear you can count pine needles a kilometer away.',
      'Even in summer, the peaks keep their crisp white snowcaps.',
      'You can hear distant cowbells echoing across the valley when the wind drops.',
    ],
  },
  'taj-mahal': {
    firstNames: ['Aarav', 'Ananya', 'Rohan', 'Diya', 'Kabir', 'Meera', 'Vikram', 'Kavya', 'Arjun', 'Priya'],
    lastNames: ['Sharma', 'Verma', 'Gupta', 'Patel', 'Mehta', 'Kapoor', 'Singh', 'Iyer'],
    landmarks: [
      'the ivory marble dome of the Taj Mahal mirrored perfectly in the long reflecting pool',
      'the four slender minarets framing the symmetrical Persian gardens',
      'the red sandstone gateways opening onto the cypress avenues',
      'the riverbank terrace where the marble shifts from rose-pink to silver as the sun moves',
    ],
    foodSpots: [
      'steaming masala chai poured into clay kulhad cups near the market gate',
      'warm cardamom-scented petha sweets from the heritage shop down the lane',
      'crispy samosas with mint chutney right off the bustling bazaar street',
      'chilled mango lassi to beat the afternoon warmth',
    ],
    streetFlavor: [
      'No photograph ever prepares you for how luminous the inlaid marble looks in person.',
      'At sunrise the whole garden smells like damp earth, jasmine, and fresh chai.',
      'Tourists and locals alike stop talking for a second the moment they pass through the arch.',
    ],
  },
  'great-wall': {
    firstNames: ['Wei', 'Mei', 'Jun', 'Lin', 'Chen', 'Fang', 'Hao', 'Ying', 'Bo', 'Xiao'],
    lastNames: ['Wang', 'Li', 'Zhang', 'Liu', 'Chen', 'Yang', 'Huang', 'Zhao'],
    landmarks: [
      'the stone battlements snaking across every mountain ridge as far as the eye can see',
      'the granite watchtowers perched on the steepest crests',
      'the pine-covered slopes tumbling down into the misty valley below',
      'the ancient beacon platforms where riders once sent smoke signals across the frontier',
    ],
    foodSpots: [
      'hot steamed pork dumplings and jasmine tea at the trailhead pavilion',
      'savory scallion pancakes crisped on an iron griddle near the village gate',
      'roasted chestnuts wrapped in paper cones for the cool ridge breeze',
      'hand-pulled beef noodle soup after climbing the watchtower stairs',
    ],
    streetFlavor: [
      'The steps are steeper than they look from the air — pace yourself between towers!',
      'When mountain mist threads through the battlements it feels like walking in a scroll painting.',
      'Every watchtower has a completely different panorama of the peaks.',
    ],
  },
  reykjavik: {
    firstNames: ['Jón', 'Katrín', 'Sigurður', 'Anna', 'Gunnar', 'Sigríður', 'Einar', 'Helga', 'Björn', 'Freyja'],
    lastNames: ['Jónsson', 'Sigurðardóttir', 'Guðmundsson', 'Einarsson', 'Björnsdóttir', 'Ólafsson'],
    landmarks: [
      'Hallgrímskirkja’s basalt-column steeple rising above the colorful tin roofs',
      'the dark volcanic coast meeting the brisk North Atlantic surf',
      'the geothermal steam plumes drifting across the mossy lava fields',
      'the shimmering harbor glass overlooking Mount Esja',
    ],
    foodSpots: [
      'steaming Icelandic lamb soup in a crusty bread bowl to warm your hands',
      'a famous Reykjavik hot dog with crispy onions and sweet mustard from the harbor stand',
      'fresh cinnamon rolls and dark filter coffee at the cozy downtown bakery',
      'creamy skyr topped with wild crowberries',
    ],
    streetFlavor: [
      'Wait ten minutes if you don’t like the weather — it’ll switch from sun to snow flurry and back.',
      'Everything here runs on geothermal warmth, even some of the sidewalks.',
      'The low Arctic sun turns the ocean silver-blue almost all day.',
    ],
  },
  'grand-canyon': {
    firstNames: ['Caleb', 'Sierra', 'Wyatt', 'Maya', 'Logan', 'Elena', 'Cole', 'Savannah', 'Miles', 'Hannah'],
    lastNames: ['miller', 'Hayes', 'Rivera', 'Brooks', 'Cunningham', 'Morgan', 'Reed', 'Navarro'].map(
      (s) => s[0].toUpperCase() + s.slice(1)
    ),
    landmarks: [
      'the mile-deep crimson sandstone walls stepping down toward the turquoise Colorado River',
      'the rim overlook where condors ride the warm canyon thermals',
      'the layered ochre buttes catching violet shadows before sundown',
      'the winding desert trail carving along the upper limestone shelf',
    ],
    foodSpots: [
      'iced prickly-pear lemonade and a bison burger at the rim lodge',
      'strong trail coffee and warm blueberry muffins before sunrise',
      'green-chile stew at the timber visitor café overlooking the gorge',
      'cold spring water — seriously, stay hydrated in this dry canyon air!',
    ],
    streetFlavor: [
      'The rim looks close from across the gorge, yet it’s miles away in real life.',
      'Every hour changes the color of the rock walls from pale apricot to deep rust.',
      'Listen closely — when the wind stops, the canyon silence is almost total.',
    ],
  },
  custom: {
    firstNames: ['Alex', 'Sam', 'Jordan', 'Taylor', 'Morgan', 'Casey', 'Riley', 'Avery'],
    lastNames: ['Parker', 'Reed', 'Carter', 'Quinn', 'Hayes', 'Foster', 'Blake', 'Ellis'],
    landmarks: [
      'the main skyline boulevard where the glass towers catch the horizon',
      'the waterfront promenade and central park plaza',
      'the elevated highway bridges sweeping across the district',
    ],
    foodSpots: [
      'fresh espresso and pastries from the corner café down the block',
      'hot street food right outside the shopping plaza',
      'a quick snack from the supermarket across the intersection',
    ],
    streetFlavor: [
      'Busy day out here — traffic is flowing smoothly across every avenue.',
      'Love taking a walk around the plaza when the light hits the buildings like this.',
    ],
  },
};

const BUSINESS_OCCUPATIONS = [
  'Architect',
  'Urban Planner',
  'Financial Analyst',
  'Gallery Curator',
  'Software Engineer',
  'Real Estate Broker',
  'Journalist',
  'Film Producer',
  'Structural Engineer',
  'Hotel Concierge',
  'Sound Designer',
  'City Transit Coordinator',
];

const LEISURE_OCCUPATIONS = [
  'Street Photographer',
  'Café Barista',
  'Jazz Musician',
  'Tour Guide',
  'Bakery Owner',
  'Bike Courier',
  'Botanist',
  'University Student',
  'Bookshop Clerk',
  'Pastry Chef',
  'Local Painter',
  'Dog Walker',
];


function hashInt(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function destSeedOffset(destId: DestinationId): number {
  let acc = 17;
  for (let i = 0; i < destId.length; i++) {
    acc = (acc * 31 + destId.charCodeAt(i)) >>> 0;
  }
  return acc;
}

function resolveCityCulturePack(destId: DestinationId): CityCulturePack {
  const direct = (CITY_CULTURES as Record<string, CityCulturePack | undefined>)[destId];
  if (direct) return direct;

  const dest = getDestinationById(destId);
  const basePack =
    dest.continent === 'Asia'
      ? CITY_CULTURES.tokyo
      : dest.continent === 'Middle East & Africa'
        ? CITY_CULTURES.dubai
        : dest.continent === 'South America'
          ? CITY_CULTURES.rio
          : dest.continent === 'Europe'
            ? CITY_CULTURES.paris
            : CITY_CULTURES['new-york'];

  const cityShort = dest.name.split('&')[0].trim();
  return {
    firstNames: basePack.firstNames,
    lastNames: basePack.lastNames,
    landmarks: dest.heroLandmarks.map(
      (lm) => `${lm} right here in ${cityShort} — one of the best sights in ${dest.country}`
    ),
    foodSpots: [
      `an espresso and fresh pastry at the local Starbucks or artisan café along ${cityShort} Boulevard`,
      `the outdoor street food truck plaza and farmers market two blocks from ${dest.heroLandmarks[0] ?? 'downtown'}`,
      `a classic regional specialty lunch in the ${cityShort} historic market district`,
      ...basePack.foodSpots.slice(0, 2),
    ],
    streetFlavor: [
      `${cityShort} has such an unmistakable energy today — people out shopping, meeting at cafés, and cruising the avenues.`,
      `You can see ${dest.heroLandmarks[0] ?? 'the main skyline'} rising right over the rooftops from this corner in ${dest.country}.`,
      ...basePack.streetFlavor,
    ],
  };
}

export function getNpcPersona(
  destinationId: DestinationId,
  npcId: number,
  archetype: 'business' | 'leisure'
): NpcPersona {
  const pack = resolveCityCulturePack(destinationId);
  const base = destSeedOffset(destinationId) + npcId * 7919;
  const h1 = hashInt(base + 11);
  const h2 = hashInt(base + 37);
  const h3 = hashInt(base + 73);
  const h4 = hashInt(base + 131);
  const h5 = hashInt(base + 211);

  const first = pack.firstNames[h1 % pack.firstNames.length];
  const last = pack.lastNames[h2 % pack.lastNames.length];
  const occPool = archetype === 'business' ? BUSINESS_OCCUPATIONS : LEISURE_OCCUPATIONS;
  const occupation = occPool[h3 % occPool.length];
  const temperaments: NpcPersona['temperament'][] = ['warm', 'witty', 'busy', 'observant'];
  const temperament = temperaments[h4 % temperaments.length];

  return {
    npcId,
    name: `${first} ${last}`,
    occupation,
    archetype,
    temperament,
    favoriteSpot: pack.landmarks[h4 % pack.landmarks.length],
    localFoodTip: pack.foodSpots[h5 % pack.foodSpots.length],
  };
}

const WEATHERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/thunder|storm/i, 'Count the seconds after the flash. I got to two. Then I stopped counting.'],
  [/rain/i, 'It is not raining, it is only the sky being thorough. The street looks twice as good, though. There are two of it.'],
  [/snow/i, 'Snow. For an hour everybody is seven years old, and then they remember their shoes.'],
  [/sand/i, 'I had a sandwich. It lived up to the name.'],
  [/fog|mist/i, 'They have only loaded the first four floors today. I like it. It is less to dust.'],
];
const HOURS: Record<string, string> = {
  night: 'This is when the city lets go of its stomach.', twilight: 'Ten more minutes of this light, and then it is just dark. Do not waste it on me.',
  'golden-hour': 'Everybody is good-looking for the next half hour. Even the bins.',
};

const first = (persona: NpcPersona): string => persona.name.split(' ')[0];
const oneOf = <T,>(list: readonly T[], seed: number): T => list[hashInt(seed) % list.length];
const threadOf = (npcId: number): Thread => oneOf(THREADS, npcId * 13 + 5);

/** What somebody remembers of the player. Kept from -4 to 5. */
export interface Acquaintance { like: number; met: number; told: string[] }
const KEY = 'terraearth:people', MOST = 80;
type Store = { get(key: string): string | null; set(key: string, text: string): void };

/** Everybody who has been spoken to, so that they know the player again. */
export class Acquaintances {
  private readonly known = new Map<string, Acquaintance>();
  constructor(private readonly store: Store) {
    try {
      const raw: unknown = JSON.parse(store.get(KEY) ?? '[]');
      if (Array.isArray(raw)) for (const [k, v] of raw as Array<[unknown, Partial<Acquaintance>]>) if (typeof k === 'string' && v && Number.isFinite(v.like) && Number.isFinite(v.met) && Array.isArray(v.told)) this.known.set(k, { like: clampLike(v.like!), met: v.met!, told: v.told.filter((t) => typeof t === 'string') });
    } catch { /* Whatever was kept there, nobody remembers it. */ }
  }
  of(key: string): Acquaintance {
    const known = this.known.get(key) ?? { like: 0, met: 0, told: [] };
    // The one spoken to last is the last to be forgotten.
    this.known.delete(key); this.known.set(key, known);
    if (this.known.size > MOST) this.known.delete(this.known.keys().next().value!);
    return known;
  }
  keep(): void { this.store.set(KEY, JSON.stringify([...this.known])); }
}
const clampLike = (n: number): number => Math.max(-4, Math.min(5, n));
/** How they feel about the player, in a word. */
export const standingOf = (like: number): string => (like <= -2 ? 'Has had enough of you' : like < 0 ? 'Wary' : like < 2 ? 'Stranger' : like < 4 ? 'Warming to you' : 'A friend');

interface Say { line: string; picks: NpcDialogueChoice[] }
const pick = (id: string, label: string, tone: NpcDialogueChoice['tone'] = 'curious'): NpcDialogueChoice => ({ id, label, tone });
const LEAVE = (runtime: NpcDialogueRuntimeState): NpcDialogueChoice => pick('goodbye', runtime.friend.like >= 3 ? `Look after yourself, ${first(runtime.persona)}.` : runtime.turnCount ? 'I should let you go.' : 'Only saying hello.', 'goodbye');

function opening(runtime: NpcDialogueRuntimeState): string {
  const { context, persona, friend } = runtime, seed = context.npcId, name = first(persona), taste = TASTES[persona.temperament];
  if (friend.like <= -2) return oneOf(['You again. No.', 'I have nothing for you. I had nothing for you last time.'], seed + friend.met);
  if (context.wasBumped || runtime.mood === 'angry') return oneOf(['Oi! There is a whole pavement! You picked the bit with me on it!', 'That was a full coffee. Look at it. Look at my shoe.', 'Are we fighting? Is this a fight? I have never been in one. How do they start?'], seed + 19);
  if (context.sight && SIGHTS[context.sight]) return oneOf(SIGHTS[context.sight], seed + friend.met);
  if (friend.like >= 3) return oneOf([`There you are! I was telling somebody about you. They did not believe the half of it.`, `Look who it is. Come here, stand in the good bit of the pavement.`, `Oh good, it is you. I had saved up a thing to say, and now it has gone.`], seed + friend.met);
  if (friend.met > 1) return oneOf([`We have met, have we not? I am ${name}. You were taller.`, 'You are back. People do not normally come back.', `Hello again. Still ${name}. Still here.`], seed + friend.met);
  if (context.news && seed % 3 !== 0) return context.news[0];
  if (runtime.mood === 'nervous') return `Sorry, hello, is that clock right? It cannot be right. I am ${name}. I am late. How are you?`;
  const plain = { warm: `Hello! You looked as if you were about to ask somebody something. Ask me. I am ${name}.`, witty: `If this is about the thing, I was not there. ${name}. I was somewhere else, with witnesses.`, busy: `Two minutes. I am ${name}. Go.`, observant: `You have stopped in front of me, and there are two hundred people in this street. I am ${name}. Why me?` };
  return taste && plain[persona.temperament];
}

/** What can be said at a pause in the talk. */
function pause(runtime: NpcDialogueRuntimeState, line: string): Say {
  const { friend, asked, context, persona } = runtime, picks: NpcDialogueChoice[] = [], thread = threadOf(context.npcId);
  if (runtime.mood === 'angry' && !runtime.calmedDown) {
    return { line, picks: friend.like <= -2 ? [pick('apologize', 'I came to say sorry.', 'apologize'), pick('goodbye', 'Fair enough.', 'goodbye')]
      : [pick('apologize', 'Sorry. That was all me.', 'apologize'), pick('defuse-joke', 'The pavement moved. You saw it.', 'friendly'), pick('worse', 'You were in my way.'), pick('goodbye', 'Back away slowly.', 'goodbye')] };
  }
  if (context.news && !asked.has('news')) picks.push(pick('news', 'Wait, what happened?'));
  if (!friend.told.includes(thread.id)) picks.push(pick('thread', thread.hook));
  else if (friend.like >= 3 && !asked.has('secret')) picks.push(pick('secret', 'Tell me something that nobody else knows.'));
  if (context.along) picks.push(pick('part', 'This is where I leave you.', 'friendly'));
  else if (friend.like >= 3 && !asked.has('walk') && context.errand) picks.push(pick('walk', 'Walk with me for a bit?', 'friendly'));
  else if (context.errand && !asked.has('errand')) picks.push(pick('errand', 'Need a hand with anything?', 'friendly'));
  if (asked.size < 7) picks.push(pick('tone', 'Say something to them...', 'friendly'));
  const next = (['work', 'place', 'food', 'day', 'street'] as const).find((topic) => !asked.has(topic));
  const ask = { work: `What is it like, being ${/^[aeiou]/i.test(persona.occupation) ? 'an' : 'a'} ${persona.occupation.toLowerCase()}?`, place: 'If I only see one thing here, what is it?', food: 'Where do you eat, when nobody is looking?', day: 'How is your day, honestly?', street: 'What is this street like?' };
  if (next) picks.push(pick(next, ask[next]));
  return { line, picks: [...picks.slice(0, 4), LEAVE(runtime)] };
}

function toSession(runtime: NpcDialogueRuntimeState, { line, picks }: Say): NpcDialogueSession {
  const { persona, friend, context } = runtime;
  runtime.history.push({ speaker: 'npc', text: line });
  runtime.picks = picks;
  return {
    npcId: persona.npcId, name: persona.name, occupation: persona.occupation, mood: runtime.mood, cityLabel: context.cityLabel,
    line, history: runtime.history.slice(-6), choices: picks, canEnd: true,
    like: friend.like, standing: standingOf(friend.like), hint: runtime.mood === 'angry' ? undefined : TASTES[persona.temperament].hint, voice: persona.npcId * 7 + destSeedOffset(context.destinationId),
  };
}

export function createNpcDialogueRuntime(context: NpcDialogueContext, friends: Acquaintances): { runtime: NpcDialogueRuntimeState; session: NpcDialogueSession } {
  const persona = getNpcPersona(context.destinationId, context.npcId, context.archetype), friend = friends.of(`${context.destinationId}:${context.npcId}`);
  friend.met++;
  const runtime: NpcDialogueRuntimeState = {
    context, persona, friend, mood: context.wasBumped || friend.like <= -2 ? 'angry' : context.mood, calmedDown: false, asked: new Set(), history: [], turnCount: 0, beat: null, picks: [],
  };
  const session = toSession(runtime, pause(runtime, opening(runtime)));
  friends.keep();
  return { runtime, session };
}

/** Takes an answer. `doings` are for the world to carry out: see `Answer` in smallTalk. */
export function advanceNpcDialogue(runtime: NpcDialogueRuntimeState, choiceId: string, friends: Acquaintances): { session: NpcDialogueSession | null; moodChange?: NpcMood; doings: string[] } {
  const picked = runtime.picks.find((c) => c.id === choiceId), doings: string[] = [];
  if (!picked || choiceId === 'goodbye') return { session: null, doings };
  const { context, persona, friend, asked } = runtime, was = runtime.mood, taste = TASTES[persona.temperament], seed = context.npcId * 31 + runtime.turnCount * 17;
  runtime.history.push({ speaker: 'player', text: picked.label });
  runtime.turnCount++;
  const feel = (n: number) => { friend.like = clampLike(friend.like + n); };
  let say: Say | null = null;

  if (runtime.beat && /^b\d$/.test(choiceId)) {
    const thread = threadOf(context.npcId), [, to, ...rest] = thread.talk[runtime.beat].picks[Number(choiceId.slice(1))];
    for (const doing of rest) { const [verb, n] = doing.split(' '); if (verb === 'up') feel(Number(n)); else if (verb === 'down') feel(-Number(n)); else doings.push(doing); }
    runtime.beat = to;
    if (to) say = beat(thread, to);
    else {
      friend.told.push(thread.id);
      runtime.mood = 'chatting';
      say = pause(runtime, friend.like >= 3 ? oneOf(['I am glad it was you who stopped. Anything else?', 'You are easy to talk to. It is a bit suspicious.'], seed) : oneOf(['Well. That is me. What about you?', 'I do not usually tell people that. Was there something else?'], seed));
    }
  } else switch (choiceId) {
    case 'thread': runtime.beat = 'start'; say = beat(threadOf(context.npcId), 'start'); break;
    case 'apologize': runtime.calmedDown = true; runtime.mood = 'calm'; feel(friend.like < 0 ? 2 : 1); say = pause(runtime, oneOf([`...All right. Yes. Thank you. Most people just keep walking. ${first(persona)}.`, 'It was cold anyway. The coffee, I mean. And me, a bit. Go on.'], seed)); break;
    case 'defuse-joke': {
      const lands = persona.temperament !== 'busy';
      feel(lands ? 1 : -1); runtime.calmedDown = lands; if (lands) runtime.mood = 'chatting';
      say = pause(runtime, lands ? 'It DID move. I have been saying so for years. Nobody listens. All right, you are forgiven.' : 'I have a meeting in four minutes and a wet shoe. Try again.'); break;
    }
    case 'worse': feel(-2); say = { line: 'I was in your way. I was in YOUR way. I am going to tell this story at dinner, and you will not come out of it well.', picks: [pick('goodbye', 'Give them my regards.', 'goodbye'), pick('apologize', 'No, wait. Sorry.', 'apologize')] }; break;
    case 'news': asked.add('news'); say = pause(runtime, context.news?.[1] ?? 'It was nothing.'); break;
    case 'secret': asked.add('secret'); say = pause(runtime, friend.told.includes('trade') ? oneOf(SECRETS, context.npcId + friend.met) : TRADES[persona.occupation][1]); friend.told.push('trade'); break;
    case 'walk': asked.add('walk'); doings.push('walk'); say = { line: 'Yes. Why not? I will keep up. If you fly, wave.', picks: [pick('goodbye', 'This way.', 'goodbye')] }; break;
    case 'part': feel(1); doings.push('part'); say = { line: 'That was the best walk I have had since shoes were invented. Go on. Go, before I say something nice.', picks: [pick('goodbye', 'See you round.', 'goodbye')] }; break;
    case 'tone': say = { line: `(${first(persona)} waits, ${taste.hint}.)`, picks: [pick('joke', oneOf(JOKES, seed), 'friendly'), pick('kind', oneOf(KINDNESS, seed + 1), 'friendly'), pick('blunt', oneOf(BLUNT, seed + 2)), pick('rob', 'Empty your pockets. Now.', 'apologize'), pick('back', 'Say nothing.', 'goodbye')] }; break;
    case 'joke': case 'kind': case 'blunt': {
      const [n, line] = taste[choiceId], again = asked.has(choiceId);
      asked.add(choiceId); feel(again ? -1 : n);
      if (!again && n > 0) runtime.mood = 'chatting';
      say = pause(runtime, again ? 'You have done that one. It has not got any fresher.' : line); break;
    }
    case 'rob': feel(-4); runtime.mood = 'nervous'; doings.push(`rob ${5 + hashInt(seed) % 55}`); say = { line: oneOf(['Take it! There is a loyalty card in there with nine stamps. Please leave me the card.', 'All right! All right. It is mostly receipts. I am so sorry, it is mostly receipts.'], seed), picks: [pick('goodbye', 'Keep the card.', 'goodbye')] }; break;
    case 'back': say = pause(runtime, 'You had your mouth open and everything.'); break;
    case 'work': asked.add('work'); say = pause(runtime, TRADES[persona.occupation][0]); break;
    case 'place': asked.add('place'); doings.push('show'); say = pause(runtime, `Go and find ${persona.favoriteSpot}. I have put a light on it for you. Do not ask me how.`); break;
    case 'food': asked.add('food'); say = pause(runtime, `Promise not to tell. ${persona.localFoodTip[0].toUpperCase()}${persona.localFoodTip.slice(1)}. Say that ${first(persona)} sent you. It will make no difference.`); break;
    case 'day': asked.add('day'); say = pause(runtime, WEATHERS.find(([when]) => when.test(context.weatherLabel))?.[1] ?? HOURS[context.timeOfDay] ?? 'Honestly? I had soup, nobody shouted, and a stranger asked how my day was. It is going in the top ten.'); break;
    default: asked.add('street'); say = pause(runtime, oneOf(resolveCityCulturePack(context.destinationId).streetFlavor, seed));
  }
  if (friend.like <= -2 && runtime.mood !== 'nervous' && choiceId !== 'worse') { runtime.mood = 'angry'; runtime.calmedDown = false; say = { line: 'No. That is it. I am going to go and stand somewhere you are not.', picks: [pick('goodbye', 'Let them go.', 'goodbye')] }; }
  friends.keep();
  return { session: toSession(runtime, say), moodChange: runtime.mood === was ? undefined : runtime.mood, doings };
}
function beat(thread: Thread, at: string): Say {
  const { say, picks } = thread.talk[at];
  return { line: say, picks: picks.map(([label], i) => pick(`b${i}`, label)) };
}
