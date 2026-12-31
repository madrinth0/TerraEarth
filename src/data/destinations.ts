import type { DestinationConfig } from '../types';
import { WORLD_CITIES_ATLAS } from './worldCitiesAtlas';

/**
 * 124 Iconic Global Cities, Countries & Natural Wonders existing simultaneously on ONE
 * continuous, infinite procedural Earth! Fly far in any direction (without teleporting!)
 * across oceans, rainforests, savannas, deserts, arctic tundras, mountains & canyons
 * to arrive naturally at any region in the world.
 */
export const DESTINATIONS: DestinationConfig[] = [
  {
    id: 'new-york',
    name: 'New York',
    country: 'United States',
    region: 'Manhattan, Central Park & Harbor',
    lat: 40.7484,
    lng: -73.9857,
    groundElevation: 12,
    worldOrigin: [0, 0],
    spawnPos: [310, 220, 390],
    spawnLookAt: [0, 135, 0],
    waterLevel: -2.0,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: [
      'Empire State Building',
      'One World Trade Center',
      'Chrysler Building',
      'Statue of Liberty',
      'Brooklyn Bridge',
      'Central Park',
    ],
    rings: [
      { x: 180, y: 185, z: 245, radius: 24, label: 'Midtown Approach' },
      { x: 65, y: 265, z: 105, radius: 22, label: 'Empire Spire Pass' },
      { x: -160, y: 170, z: 165, radius: 24, label: 'One WTC Canyon' },
      { x: -340, y: 135, z: 380, radius: 26, label: 'Statue of Liberty Arc' },
      { x: 145, y: 270, z: -155, radius: 22, label: 'Chrysler Crown' },
      { x: 80, y: 135, z: -430, radius: 26, label: 'Central Park Meadow' },
      { x: 350, y: 125, z: 70, radius: 24, label: 'Brooklyn Bridge Span' },
      { x: 220, y: 195, z: 190, radius: 24, label: 'Manhattan Finale' },
    ],
  },
  {
    id: 'san-francisco',
    name: 'San Francisco',
    country: 'United States',
    region: 'Golden Gate, Alcatraz & Bay',
    lat: 37.8199,
    lng: -122.4783,
    groundElevation: 8,
    worldOrigin: [-4600, -1400],
    spawnPos: [315, 195, 360],
    spawnLookAt: [20, 110, -20],
    waterLevel: -1.5,
    hasWater: true,
    defaultTimeOfDay: 'crisp-noon',
    heroLandmarks: ['Golden Gate Bridge', 'Transamerica Pyramid', 'Alcatraz Island'],
    rings: [
      { x: 195, y: 135, z: 205, radius: 24, label: 'Bay Entry' },
      { x: 0, y: 115, z: 45, radius: 24, label: 'South Tower Span' },
      { x: -55, y: 195, z: -115, radius: 24, label: 'Suspension Cable' },
      { x: -255, y: 145, z: -265, radius: 26, label: 'Marin Ridge' },
      { x: 175, y: 215, z: -265, radius: 24, label: 'Transamerica Spire' },
      { x: 295, y: 135, z: -45, radius: 24, label: 'Alcatraz Flyby' },
    ],
  },
  {
    id: 'disneyland',
    name: 'Disneyland Resort',
    country: 'United States',
    region: 'Sleeping Beauty Castle, Space Mountain & Theme Park',
    lat: 33.8121,
    lng: -117.919,
    groundElevation: 42,
    worldOrigin: [-4200, 1200],
    spawnPos: [0, 72, 185],
    spawnLookAt: [0, 34, -24],
    waterLevel: -6.0,
    hasWater: false,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: [
      'Sleeping Beauty Fairy-Tale Castle',
      'Space Mountain Geodesic Dome',
      'Giant Animated Ferris Wheel',
      'Hyper Steel Roller Coaster',
      'Main Street U.S.A. & Spinning Carousel',
    ],
    rings: [
      { x: 0, y: 55, z: 120, radius: 24, label: 'Main Street Welcome Arch' },
      { x: 0, y: 78, z: -24, radius: 22, label: 'Castle Spires Pass' },
      { x: -76, y: 52, z: -32, radius: 22, label: 'Giant Ferris Wheel' },
      { x: 76, y: 58, z: -48, radius: 24, label: 'Space Mountain Dome' },
      { x: 72, y: 42, z: 34, radius: 22, label: 'Hyper Coaster Crest' },
      { x: -56, y: 36, z: 44, radius: 24, label: 'Carousel Finale' },
    ],
  },
  {
    id: 'grand-canyon',
    name: 'Grand Canyon',
    country: 'United States',
    region: 'Endless Red-Rock Gorge & Skywalk',
    lat: 36.1069,
    lng: -112.1129,
    groundElevation: 1200,
    worldOrigin: [-9600, 640],
    spawnPos: [330, 262, 330],
    spawnLookAt: [-40, 90, -160],
    waterLevel: 12,
    hasWater: true,
    isCanyon: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Glass Skywalk Bridge', 'Stratified Redwall Buttes', 'Colorado River Gorge'],
    rings: [
      { x: 236, y: 190, z: 215, radius: 26, label: 'Rim Drop-In' },
      { x: 119, y: 120, z: 45, radius: 24, label: 'Skywalk Overhang' },
      { x: -81, y: 82, z: -115, radius: 24, label: 'Colorado Bend' },
      { x: -342, y: 110, z: -295, radius: 26, label: 'Butte Slalom' },
      { x: -300, y: 215, z: -470, radius: 24, label: 'Thermal Climb' },
      { x: 120, y: 235, z: -240, radius: 26, label: 'North Vista' },
    ],
  },
  {
    id: 'rio',
    name: 'Rio de Janeiro',
    country: 'Brazil',
    region: 'Corcovado, Sugarloaf & Rainforest Bay',
    lat: -22.9519,
    lng: -43.2105,
    groundElevation: 24,
    worldOrigin: [-600, 5600],
    spawnPos: [320, 210, 340],
    spawnLookAt: [-40, 125, -40],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Christ the Redeemer', 'Sugarloaf Mountain', 'Copacabana Bay', 'Tijuca Rainforest'],
    rings: [
      { x: 190, y: 155, z: 200, radius: 26, label: 'Guanabara Bay' },
      { x: -90, y: 245, z: -85, radius: 24, label: 'Corcovado Peak' },
      { x: 220, y: 175, z: -120, radius: 24, label: 'Sugarloaf Sweep' },
      { x: 60, y: 110, z: 220, radius: 26, label: 'Copacabana Curve' },
    ],
  },
  {
    id: 'reykjavik',
    name: 'Reykjavik & Fjords',
    country: 'Iceland',
    region: 'Basalt Glaciers, Tundra & Arctic Coast',
    lat: 64.1466,
    lng: -21.9426,
    groundElevation: 16,
    worldOrigin: [2000, -4800],
    spawnPos: [290, 185, 330],
    spawnLookAt: [0, 75, -40],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'twilight',
    heroLandmarks: ['Hallgrimskirkja Spire', 'Basalt Glacial Cliffs', 'Blue Geothermal Lagoon', 'Arctic Icebergs'],
    rings: [
      { x: 160, y: 130, z: 180, radius: 26, label: 'Fjord Entry' },
      { x: 0, y: 125, z: -30, radius: 24, label: 'Basalt Spire' },
      { x: -240, y: 165, z: -210, radius: 26, label: 'Glacier Ridge' },
      { x: 210, y: 95, z: -180, radius: 26, label: 'Geothermal Steam' },
    ],
  },
  {
    id: 'london',
    name: 'London',
    country: 'United Kingdom',
    region: 'Thames, Westminster & City',
    lat: 51.5055,
    lng: -0.0754,
    groundElevation: 10,
    worldOrigin: [4200, -1400],
    spawnPos: [-300, 190, 340],
    spawnLookAt: [20, 105, -20],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['The Shard', 'Tower Bridge', 'Big Ben & Westminster', 'Gherkin', 'London Eye'],
    rings: [
      { x: -165, y: 135, z: 185, radius: 24, label: 'Thames Approach' },
      { x: -10, y: 90, z: 45, radius: 24, label: 'Tower Bridge Span' },
      { x: 145, y: 210, z: -55, radius: 22, label: 'The Shard Spire' },
      { x: 260, y: 165, z: -225, radius: 24, label: 'Bishopsgate Turn' },
      { x: 30, y: 175, z: -240, radius: 22, label: 'Gherkin Orbit' },
      { x: -255, y: 130, z: -120, radius: 24, label: 'Big Ben Spire' },
      { x: -240, y: 125, z: 95, radius: 24, label: 'London Eye Arc' },
    ],
  },
  {
    id: 'paris',
    name: 'Paris',
    country: 'France',
    region: 'Eiffel Tower, Seine & Arc de Triomphe',
    lat: 48.8584,
    lng: 2.2945,
    groundElevation: 32,
    worldOrigin: [4600, 2200],
    spawnPos: [-280, 185, 320],
    spawnLookAt: [0, 130, 0],
    waterLevel: -1.6,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Eiffel Tower', 'Arc de Triomphe', 'Louvre Glass Pyramid', 'Seine'],
    rings: [
      { x: -155, y: 135, z: 190, radius: 24, label: 'Seine Approach' },
      { x: 0, y: 155, z: 25, radius: 22, label: 'Eiffel Arch Pass' },
      { x: 115, y: 265, z: -85, radius: 22, label: 'Summit Beacon' },
      { x: 245, y: 115, z: -215, radius: 24, label: 'Louvre Pyramid' },
      { x: -195, y: 115, z: -255, radius: 24, label: 'Arc de Triomphe' },
      { x: -230, y: 135, z: -40, radius: 24, label: 'Trocadero Glide' },
    ],
  },
  {
    id: 'swiss-alps',
    name: 'Swiss Alps',
    country: 'Switzerland',
    region: 'Matterhorn Peak, Zermatt & Glacier Lake',
    lat: 45.9763,
    lng: 7.6586,
    groundElevation: 1620,
    worldOrigin: [7600, -1800],
    spawnPos: [310, 265, 380],
    spawnLookAt: [-40, 165, -140],
    waterLevel: 4.0,
    hasWater: true,
    defaultTimeOfDay: 'crisp-noon',
    heroLandmarks: ['Jagged Matterhorn Peak', 'Alpine Timber Chalets', 'Glacial Emerald Lake', 'Mountain Gondola'],
    rings: [
      { x: 160, y: 190, z: 190, radius: 26, label: 'Zermatt Valley' },
      { x: -40, y: 310, z: -140, radius: 24, label: 'Matterhorn Summit' },
      { x: -250, y: 195, z: 80, radius: 26, label: 'Alpine Ridge' },
      { x: 140, y: 120, z: -180, radius: 26, label: 'Glacier Lake Pass' },
    ],
  },
  {
    id: 'rome',
    name: 'Rome',
    country: 'Italy',
    region: 'Colosseum Ruins, Pantheon & Tiber',
    lat: 41.8902,
    lng: 12.4922,
    groundElevation: 21,
    worldOrigin: [8200, 2000],
    spawnPos: [280, 175, 310],
    spawnLookAt: [0, 58, 0],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Weathered Colosseum Amphitheatre', 'Pantheon Ocular Dome', 'Roman Forum Ruins', 'Tiber Bridges'],
    rings: [
      { x: 145, y: 120, z: 165, radius: 24, label: 'Via dei Fori' },
      { x: 0, y: 92, z: 0, radius: 24, label: 'Colosseum Arena' },
      { x: -210, y: 105, z: -145, radius: 24, label: 'Pantheon Dome' },
      { x: 180, y: 95, z: -195, radius: 24, label: 'Roman Aqueduct' },
    ],
  },
  {
    id: 'athens',
    name: 'Athens',
    country: 'Greece',
    region: 'Acropolis Hill, Parthenon & Aegean',
    lat: 37.9715,
    lng: 23.7257,
    groundElevation: 150,
    worldOrigin: [9800, 5200],
    spawnPos: [295, 205, 320],
    spawnLookAt: [0, 105, -20],
    waterLevel: -2.0,
    hasWater: true,
    defaultTimeOfDay: 'crisp-noon',
    heroLandmarks: ['Parthenon Ruined Columns', 'Acropolis Limestone Citadel', 'Hillside Terracotta Town'],
    rings: [
      { x: 165, y: 165, z: 175, radius: 26, label: 'Acropolis Rise' },
      { x: 0, y: 145, z: -15, radius: 24, label: 'Parthenon Pediment' },
      { x: -190, y: 125, z: -140, radius: 26, label: 'Plaka Terraces' },
      { x: 210, y: 110, z: -160, radius: 26, label: 'Aegean Breeze' },
    ],
  },
  {
    id: 'giza',
    name: 'Pyramids of Giza',
    country: 'Egypt',
    region: 'Stepped Limestone Pyramids, Sphinx & Oasis',
    lat: 29.9792,
    lng: 31.1342,
    groundElevation: 62,
    worldOrigin: [4200, 6200],
    spawnPos: [310, 185, 390],
    spawnLookAt: [-20, 75, -40],
    waterLevel: -14.0,
    hasWater: false,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: [
      'Great Pyramid of Khufu (Stepped Masonry)',
      'Pyramid of Khafre (Casing Cap)',
      'Pyramid of Menkaure',
      'Weathered Great Sphinx',
      'Nile Palm Oasis',
    ],
    rings: [
      { x: 185, y: 120, z: 240, radius: 26, label: 'Plateau Entry' },
      { x: 135, y: 65, z: 115, radius: 24, label: 'Sphinx Causeway' },
      { x: 0, y: 165, z: 0, radius: 24, label: 'Khufu Stepped Summit' },
      { x: -215, y: 160, z: -185, radius: 24, label: 'Khafre Limestone Cap' },
      { x: -395, y: 110, z: -345, radius: 24, label: 'Menkaure Pass' },
      { x: 270, y: 95, z: -195, radius: 26, label: 'Nile Palm Oasis' },
    ],
  },
  {
    id: 'dubai',
    name: 'Dubai',
    country: 'United Arab Emirates',
    region: 'Burj Khalifa, Sail Hotel & Gulf Coast',
    lat: 25.1972,
    lng: 55.2744,
    groundElevation: 5,
    worldOrigin: [13200, 6200],
    spawnPos: [360, 290, 410],
    spawnLookAt: [0, 185, 0],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Burj Khalifa Megatall Spire', 'Burj Al Arab Sail', 'Palm Waterfront', 'Desert Marina'],
    rings: [
      { x: 205, y: 215, z: 230, radius: 26, label: 'Downtown Approach' },
      { x: 0, y: 395, z: 0, radius: 24, label: 'Burj Spire Crown' },
      { x: 320, y: 140, z: 210, radius: 24, label: 'Burj Al Arab Sail' },
      { x: -195, y: 185, z: -190, radius: 26, label: 'Desert Skyline' },
    ],
  },
  {
    id: 'taj-mahal',
    name: 'Agra & Taj Mahal',
    country: 'India',
    region: 'Marble Mausoleum, Minarets & Yamuna River',
    lat: 27.1751,
    lng: 78.0421,
    groundElevation: 170,
    worldOrigin: [16800, 5200],
    spawnPos: [250, 145, 310],
    spawnLookAt: [0, 56, -20],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Taj Mahal Onion Dome', 'Four Fluted Minarets', 'Charbagh Reflecting Pool', 'Red Sandstone Gate'],
    rings: [
      { x: 0, y: 85, z: 180, radius: 24, label: 'Charbagh Pool' },
      { x: 0, y: 112, z: -15, radius: 22, label: 'Marble Crown' },
      { x: -165, y: 95, z: -145, radius: 24, label: 'Yamuna Bend' },
      { x: 180, y: 95, z: -80, radius: 24, label: 'Agra Gardens' },
    ],
  },
  {
    id: 'great-wall',
    name: 'Great Wall',
    country: 'China',
    region: 'Mutianyu Mountain Ridges & Watchtowers',
    lat: 40.4319,
    lng: 116.5704,
    groundElevation: 540,
    worldOrigin: [16400, 600],
    spawnPos: [290, 225, 320],
    spawnLookAt: [0, 115, -60],
    waterLevel: -14.0,
    hasWater: false,
    defaultTimeOfDay: 'golden-hour',
    heroLandmarks: ['Winding Weathered Stone Great Wall', 'Beacon Watchtowers', 'Pagoda Gatehouse', 'Misty Peaks'],
    rings: [
      { x: 220, y: 155, z: 120, radius: 26, label: 'East Watchtower' },
      { x: 15, y: 175, z: -30, radius: 24, label: 'Dragon Ridge' },
      { x: -240, y: 195, z: -140, radius: 26, label: 'Summit Beacon' },
      { x: -420, y: 155, z: 110, radius: 26, label: 'Pagoda Pass' },
    ],
  },
  {
    id: 'tokyo',
    name: 'Tokyo',
    country: 'Japan',
    region: 'Minato, Shibuya & Mt. Fuji Vista',
    lat: 35.6586,
    lng: 139.7454,
    groundElevation: 18,
    worldOrigin: [20400, 1400],
    spawnPos: [290, 210, 320],
    spawnLookAt: [0, 140, -30],
    waterLevel: -2.5,
    hasWater: true,
    defaultTimeOfDay: 'twilight',
    heroLandmarks: ['Tokyo Tower', 'Tokyo Skytree', 'Shibuya Scramble Crossing', 'Mount Fuji Horizon'],
    rings: [
      { x: 165, y: 165, z: 195, radius: 24, label: 'Minato Entry' },
      { x: 25, y: 235, z: 40, radius: 22, label: 'Tokyo Tower Spire' },
      { x: -215, y: 145, z: -65, radius: 24, label: 'Shibuya Scramble' },
      { x: -250, y: 290, z: -310, radius: 24, label: 'Skytree Ascent' },
      { x: 85, y: 215, z: -265, radius: 24, label: 'Ginza Corridor' },
      { x: 265, y: 145, z: -65, radius: 24, label: 'Tokyo Bay Sweep' },
    ],
  },
  {
    id: 'sydney',
    name: 'Sydney',
    country: 'Australia',
    region: 'Opera House Sails, Harbour Bridge & Cove',
    lat: -33.8568,
    lng: 151.2153,
    groundElevation: 6,
    worldOrigin: [20200, 6800],
    spawnPos: [310, 175, 340],
    spawnLookAt: [10, 75, -20],
    waterLevel: -1.8,
    hasWater: true,
    defaultTimeOfDay: 'crisp-noon',
    heroLandmarks: ['Sydney Opera House Sails', 'Sydney Harbour Arch Bridge', 'Circular Quay Skyline'],
    rings: [
      { x: 170, y: 120, z: 190, radius: 26, label: 'Bennelong Point' },
      { x: 110, y: 72, z: 45, radius: 24, label: 'Opera House Sails' },
      { x: -75, y: 135, z: -25, radius: 24, label: 'Harbour Bridge Arch' },
      { x: -210, y: 115, z: -180, radius: 26, label: 'North Shore Glide' },
    ],
  },
  ...WORLD_CITIES_ATLAS,
];

const LEFT_HAND_TRAFFIC = new Set(['United Kingdom', 'Ireland', 'Japan', 'Australia', 'New Zealand', 'India', 'Hong Kong', 'Singapore', 'Thailand', 'Malaysia', 'Indonesia', 'South Africa', 'Kenya', 'Tanzania', 'Uganda', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Jamaica', 'Malta', 'Cyprus']);

/** How far off the centre line a car keeps, along the road's cross axis, for traffic going up (1) or down (-1) the road. */
export function laneSide(country: string, axis: 'x' | 'z', dir: 1 | -1): 1 | -1 {
  // Looking along +z the right-hand side is -x; looking along +x it is +z.
  return ((axis === 'z') === LEFT_HAND_TRAFFIC.has(country) ? dir : -dir) as 1 | -1;
}

export function getDestinationById(id: string): DestinationConfig {
  return DESTINATIONS.find((d) => d.id === id) ?? DESTINATIONS[0];
}

const NEAR_CELL = 512;
/** For each square of the map asked about so far, the only places that can be nearest anywhere in it. */
const nearestCandidates = new Map<number, DestinationConfig[]>();

export function findNearestWorldDestination(
  worldX: number,
  worldZ: number
): { dest: DestinationConfig; distance: number } {
  const cellX = Math.floor(worldX / NEAR_CELL), cellZ = Math.floor(worldZ / NEAR_CELL), key = cellX * 1048576 + cellZ;
  let candidates = nearestCandidates.get(key);
  if (!candidates) {
    if (nearestCandidates.size > 20000) nearestCandidates.clear();
    const midX = (cellX + 0.5) * NEAR_CELL, midZ = (cellZ + 0.5) * NEAR_CELL;
    const away = (d: DestinationConfig) => Math.hypot(midX - d.worldOrigin[0], midZ - d.worldOrigin[1]);
    let least = Infinity;
    for (const d of DESTINATIONS) least = Math.min(least, away(d));
    // Moving to a corner brings one place nearer and another further by at most half the diagonal each.
    candidates = DESTINATIONS.filter((d) => away(d) <= least + NEAR_CELL * 1.4143);
    nearestCandidates.set(key, candidates);
  }
  let best = candidates[0];
  let bestSq = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const [x, z] = candidates[i].worldOrigin, dx = worldX - x, dz = worldZ - z, sq = dx * dx + dz * dz;
    if (sq < bestSq) {
      bestSq = sq;
      best = candidates[i];
    }
  }
  return { dest: best ?? DESTINATIONS[0], distance: Math.sqrt(bestSq) };
}

/**
 * Finds the best distant World Region ahead along the player's current flight direction
 * so the HUD compass guides seamless no-teleport flight across all 16 countries & biomes!
 */
export function findDestinationAhead(
  worldX: number,
  worldZ: number,
  dirX: number,
  dirZ: number,
  excludeId?: string
): { dest: DestinationConfig; distance: number; bearingDeg: number } | null {
  const dirLen = Math.hypot(dirX, dirZ);
  let bestScore = -Infinity;
  let best: { dest: DestinationConfig; distance: number; bearingDeg: number } | null = null;

  for (const d of DESTINATIONS) {
    if (d.id === excludeId) continue;
    const dx = d.worldOrigin[0] - worldX;
    const dz = d.worldOrigin[1] - worldZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 10) continue;

    const alignment = dirLen > 0.05 ? (dx * dirX + dz * dirZ) / (dist * dirLen) : 0;
    const score = alignment * 1.75 - dist / 18000;
    if (score > bestScore) {
      bestScore = score;
      const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
      best = { dest: d, distance: dist, bearingDeg };
    }
  }

  return best;
}
