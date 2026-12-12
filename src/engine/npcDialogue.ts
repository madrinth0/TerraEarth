import { getDestinationById } from '../data/destinations';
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
  dailyNote: string;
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
}

export interface NpcDialogueRuntimeState {
  context: NpcDialogueContext;
  persona: NpcPersona;
  mood: NpcMood;
  calmedDown: boolean;
  askedTopics: Set<string>;
  history: NpcDialogueMessage[];
  turnCount: number;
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

const DAILY_NOTES = [
  'Just taking a quick breather between errands and enjoying the view.',
  'Trying to beat the afternoon rush before the traffic stacks up on the bridge.',
  'Out stretching my legs — I work indoors most of the week so fresh air feels great.',
  'Meeting an old friend near the plaza in ten minutes.',
  'Scouted a few new shops along the avenue earlier; the neighborhood feels lively today.',
  'Just wrapped up a busy shift and heading toward the park to unwind.',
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
    dailyNote: DAILY_NOTES[hashInt(base + 307) % DAILY_NOTES.length],
  };
}

function describeWeatherReaction(weatherLabel: string): string {
  const w = weatherLabel.toLowerCase();
  if (w.includes('thunder') || w.includes('storm')) {
    return 'Wild storm rolling overhead — the wet asphalt looks like glass right now.';
  }
  if (w.includes('rain')) {
    return 'Bit of rain coming down, though it makes the city reflections look incredible.';
  }
  if (w.includes('snow')) {
    return 'Crisp snowfall today! Definitely glad I wore a warm layer out here.';
  }
  if (w.includes('sand')) {
    return 'Desert wind is kicking up dust across the avenues today.';
  }
  if (w.includes('fog') || w.includes('mist')) {
    return 'That thick mist wrapping the upper towers gives the whole street a moody glow.';
  }
  return 'Couldn’t ask for better skies to wander around the neighborhood.';
}

function describeTimeReaction(timeOfDay: TimeOfDayPreset): string {
  if (timeOfDay === 'night') return 'The city really comes alive once all the windows and streetlamps light up.';
  if (timeOfDay === 'twilight') return 'Blue hour is honestly my favorite time to walk these blocks.';
  if (timeOfDay === 'golden-hour') return 'That low golden sunlight across the buildings makes everything look cinematic.';
  return 'Bright midday sun — everything from the skyline to the park looks super sharp.';
}

function buildOpeningLine(state: NpcDialogueRuntimeState): string {
  const { context, persona } = state;
  const pack = resolveCityCulturePack(context.destinationId);
  const flavor = pack.streetFlavor[hashInt(context.npcId + 503) % pack.streetFlavor.length];

  if (context.wasBumped || state.mood === 'angry') {
    const angryOpeners = [
      `Hey, watch where you’re going! You nearly knocked my coffee right out of my hand.`,
      `Whoa — easy there! Plenty of sidewalk around us, no need to barrel right into me.`,
      `Seriously?! Almost tripped over my own feet there. Are you in that big of a hurry?`,
    ];
    return angryOpeners[hashInt(context.npcId + 19) % angryOpeners.length];
  }

  if (state.mood === 'nervous') {
    return `Oh—hi! Sorry, I was lost in thought trying not to be late. ${persona.dailyNote} What’s up?`;
  }

  if (persona.temperament === 'busy') {
    return `Hey there! I’m ${persona.name.split(' ')[0]}, working as a ${persona.occupation.toLowerCase()} around ${context.cityLabel}. Got a quick minute — what brings you down this street?`;
  }
  if (persona.temperament === 'witty') {
    return `Well hello, traveler! ${describeWeatherReaction(context.weatherLabel)} I’m ${persona.name.split(' ')[0]} — visiting ${context.cityLabel} or just soaking in the street view?`;
  }
  return `Hey, welcome to ${context.cityLabel}! I’m ${persona.name.split(' ')[0]}. ${flavor} Need any local tips while you’re around?`;
}

function buildChoices(state: NpcDialogueRuntimeState): NpcDialogueChoice[] {
  const choices: NpcDialogueChoice[] = [];

  if (state.mood === 'angry' && !state.calmedDown) {
    choices.push(
      { id: 'apologize', label: 'Sorry about that! Totally my fault.', tone: 'apologize' },
      { id: 'defuse-joke', label: 'My bad — the views here had me distracted!', tone: 'friendly' },
      { id: 'goodbye', label: 'Fair enough, I’ll give you some space.', tone: 'goodbye' }
    );
    return choices;
  }

  if (!state.askedTopics.has('landmarks')) {
    choices.push({ id: 'landmarks', label: 'What landmarks should I check out nearby?', tone: 'curious' });
  }
  if (!state.askedTopics.has('food')) {
    choices.push({ id: 'food', label: 'Any good coffee, food, or shops around here?', tone: 'curious' });
  }
  if (!state.askedTopics.has('work')) {
    choices.push({
      id: 'work',
      label: `How’s work going as a ${state.persona.occupation.toLowerCase()}?`,
      tone: 'friendly',
    });
  }
  if (!state.askedTopics.has('directions')) {
    choices.push({ id: 'directions', label: 'Could you point me toward somewhere interesting?', tone: 'curious' });
  }
  if (!state.askedTopics.has('photo')) {
    choices.push({ id: 'photo', label: 'Would you mind helping me frame a photo?', tone: 'friendly' });
  }
  if (!state.askedTopics.has('weather')) {
    choices.push({ id: 'weather', label: 'What’s the weather usually like around here?', tone: 'curious' });
  }
  if (!state.askedTopics.has('vibe')) {
    choices.push({ id: 'vibe', label: 'This neighborhood feels awesome today.', tone: 'friendly' });
  }
  if (!state.askedTopics.has('hobby')) {
    choices.push({ id: 'hobby', label: 'What do you like doing when you’re off work?', tone: 'curious' });
  }
  if (!state.askedTopics.has('transport')) {
    choices.push({ id: 'transport', label: 'What’s the easiest way to get around here?', tone: 'curious' });
  }
  if (!state.askedTopics.has('weekend')) {
    choices.push({ id: 'weekend', label: 'Anything interesting happening around here?', tone: 'curious' });
  }

  choices.push({
    id: 'goodbye',
    label: state.turnCount > 0 ? 'Thanks for the chat! Catch you later.' : 'Just saying hi — see you around!',
    tone: 'goodbye',
  });

  return choices.slice(0, 4);
}

function toSessionSnapshot(state: NpcDialogueRuntimeState): NpcDialogueSession {
  const lastNpcMsg = [...state.history].reverse().find((m) => m.speaker === 'npc');
  return {
    npcId: state.persona.npcId,
    name: state.persona.name,
    occupation: state.persona.occupation,
    mood: state.mood,
    cityLabel: state.context.cityLabel,
    line: lastNpcMsg?.text ?? '',
    history: state.history.slice(-6),
    choices: buildChoices(state),
    canEnd: true,
  };
}

export function createNpcDialogueRuntime(context: NpcDialogueContext): {
  runtime: NpcDialogueRuntimeState;
  session: NpcDialogueSession;
} {
  const persona = getNpcPersona(context.destinationId, context.npcId, context.archetype);
  const initialMood: NpcMood = context.wasBumped ? 'angry' : context.mood;
  const runtime: NpcDialogueRuntimeState = {
    context,
    persona,
    mood: initialMood,
    calmedDown: false,
    askedTopics: new Set<string>(),
    history: [],
    turnCount: 0,
  };
  const opener = buildOpeningLine(runtime);
  runtime.history.push({ speaker: 'npc', text: opener });
  return {
    runtime,
    session: toSessionSnapshot(runtime),
  };
}

export function advanceNpcDialogue(
  runtime: NpcDialogueRuntimeState,
  choiceId: string
): {
  session: NpcDialogueSession | null;
  moodChange?: NpcMood;
} {
  const currentChoices = buildChoices(runtime);
  const picked = currentChoices.find((c) => c.id === choiceId);
  if (!picked || choiceId === 'goodbye') {
    return { session: null };
  }

  runtime.history.push({ speaker: 'player', text: picked.label });
  runtime.turnCount++;

  let reply = '';
  let moodChange: NpcMood | undefined;

  if (choiceId === 'apologize') {
    runtime.calmedDown = true;
    runtime.mood = 'calm';
    moodChange = 'calm';
    reply = `Appreciate that — no worries at all! Busy streets make everyone jumpy. I’m ${runtime.persona.name.split(' ')[0]}, by the way. Enjoying ${runtime.context.cityLabel}?`;
  } else if (choiceId === 'defuse-joke') {
    runtime.calmedDown = true;
    runtime.mood = 'chatting';
    moodChange = 'chatting';
    reply = `Haha, alright, I’ll let you off the hook — hard not to stare up at ${runtime.context.cityLabel}. I’m ${runtime.persona.name.split(' ')[0]}, nice to meet you!`;
  } else if (choiceId === 'landmarks') {
    runtime.askedTopics.add('landmarks');
    if (runtime.mood !== 'chatting') {
      runtime.mood = 'chatting';
      moodChange = 'chatting';
    }
    reply = `Definitely swing by ${runtime.persona.favoriteSpot}. ${describeTimeReaction(runtime.context.timeOfDay)}`;
  } else if (choiceId === 'food') {
    runtime.askedTopics.add('food');
    reply = `If you’re hungry, grab ${runtime.persona.localFoodTip}. You can also walk right into the cafés and shops along the main avenue whenever their doors light up!`;
  } else if (choiceId === 'work') {
    runtime.askedTopics.add('work');
    if (runtime.mood === 'nervous') {
      runtime.mood = 'calm';
      moodChange = 'calm';
    }
    reply = `Being a ${runtime.persona.occupation.toLowerCase()} keeps every day unpredictable. ${runtime.persona.dailyNote} ${describeWeatherReaction(runtime.context.weatherLabel)}`;
  } else if (choiceId === 'directions') {
    runtime.askedTopics.add('directions');
    runtime.mood = 'chatting';
    moodChange = 'chatting';
    reply = `Head toward ${runtime.persona.favoriteSpot}. I’d take the quieter side street if you want a better view without the crowds. You can’t really miss it from this part of ${runtime.context.cityLabel}.`;
  } else if (choiceId === 'photo') {
    runtime.askedTopics.add('photo');
    runtime.mood = 'interacting';
    moodChange = 'interacting';
    reply = `Sure! Stand a little to your left so the skyline sits behind you. The light is coming from a good angle right now. There, that should make a nice shot.`;
  } else if (choiceId === 'weather') {
    runtime.askedTopics.add('weather');
    reply = `${describeWeatherReaction(runtime.context.weatherLabel)} ${describeTimeReaction(runtime.context.timeOfDay)} The weather can change quickly, so keep an eye on the sky.`;
  } else if (choiceId === 'hobby') {
    runtime.askedTopics.add('hobby');
    runtime.mood = 'chatting';
    moodChange = 'chatting';
    const hobbies = [
      `I usually unwind by exploring the little streets around ${runtime.persona.favoriteSpot}.`,
      `I’m into photography. The light around ${runtime.context.cityLabel} can be incredible.`,
      `I like finding small cafés and trying somewhere new when I get a day off.`,
      `Mostly music, long walks, and catching up with friends. Nothing too complicated.`,
    ];
    reply = hobbies[hashInt(runtime.persona.npcId * 31 + runtime.turnCount * 17) % hobbies.length];
  } else if (choiceId === 'transport') {
    runtime.askedTopics.add('transport');
    const transportTips = [
      'The main bus routes are usually the easiest option. Just check the stop displays for the next arrival.',
      'Walking is often quicker for a few blocks, but the main roads get busy around rush hour.',
      'If you’re going farther across town, look for the nearest rail or metro stop rather than crossing the whole city on foot.',
    ];
    reply = transportTips[hashInt(runtime.persona.npcId + runtime.turnCount * 43) % transportTips.length];
  } else if (choiceId === 'weekend') {
    runtime.askedTopics.add('weekend');
    const plans = [
      `There’s usually something going on near ${runtime.persona.favoriteSpot}. It’s worth wandering over and seeing what’s happening.`,
      `I’d keep an eye out for street performers and pop-up stalls around the busier squares.`,
      `The quieter parks are lovely later in the day. People bring food, meet friends, and stay until sunset.`,
    ];
    reply = plans[hashInt(runtime.persona.npcId * 13 + runtime.turnCount * 29) % plans.length];
  } else if (choiceId === 'vibe') {
    runtime.askedTopics.add('vibe');
    runtime.mood = 'chatting';
    moodChange = 'chatting';
    const pack = resolveCityCulturePack(runtime.context.destinationId);
    const flavor = pack.streetFlavor[hashInt(runtime.persona.npcId + runtime.turnCount * 97) % pack.streetFlavor.length];
    reply = `Right? ${flavor} Stick around long enough and you’ll see people parking, heading into cafés, or watching traffic roll over the bridges.`;
  } else {
    reply = `Always good meeting a friendly face around ${runtime.context.cityLabel}. Anything else you want to know?`;
  }

  runtime.history.push({ speaker: 'npc', text: reply });
  return {
    session: toSessionSnapshot(runtime),
    moodChange,
  };
}
