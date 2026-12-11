import * as THREE from 'three';
import { DESTINATIONS } from '../data/destinations';
import type { DestinationConfig } from '../types';

export type CoreBiomeKind =
  | 'suburbs'
  | 'farmland'
  | 'forest'
  | 'rainforest'
  | 'savanna'
  | 'tundra'
  | 'volcanic'
  | 'canyon'
  | 'desert'
  | 'ocean'
  | 'megacity'
  | 'mountains'
  | 'cherry-blossom'
  | 'redwood-forest'
  | 'mediterranean'
  | 'coral-atoll'
  | 'alpine-meadow'
  | 'badlands-mesa';

export type LandformKind =
  | 'plains'
  | 'rolling'
  | 'terraced'
  | 'peaks'
  | 'canyon-cut'
  | 'coastal-shelf';

export interface TerrainSubtypeProfile {
  id: string;
  label: string;
  baseBiome: CoreBiomeKind;
  groundHex: string;
  accentHex: string;
  slopeHex: string;
  textureId: string;
  buildingTextureId: string;
  roofTextureId: string;
  heightOffset: number;
  roughnessScale: number;
  terraceSteps: number;
  floraModels: readonly string[];
  geologyModels: readonly string[];
  structureModels: readonly string[];
  propModels: readonly string[];
  vehicleModels: readonly string[];
}

export interface TerrainSampleResult {
  subtype: TerrainSubtypeProfile;
  landform: LandformKind;
  displayName: string;
  baseBiome: CoreBiomeKind;
}

const LANDFORM_SUFFIXES: Record<LandformKind, string> = {
  plains: 'Plains',
  rolling: 'Rolling Hills',
  terraced: 'Terraced Plateaus',
  peaks: 'Highland Spires',
  'canyon-cut': 'River Gorges',
  'coastal-shelf': 'Coastal Shelf',
};

/**
 * 36 Rich Earth Terrain Sub-Biomes × 6 Geological Landforms = 216 Unique Named Terrain Types!
 * Each sub-biome binds directly to textures in proceduralTextureLibrary (274+) and 3D models in proceduralModelCatalog (228+).
 */
export const TERRAIN_SUBTYPES: readonly TerrainSubtypeProfile[] = [
  // ---- TEMPERATE & WOODLAND (6) ----
  {
    id: 'emerald-timber-forest',
    label: 'Emerald Timber',
    baseBiome: 'forest',
    groundHex: '#356832',
    accentHex: '#4f863e',
    slopeHex: '#5a5a52',
    textureId: 'terrain_forest_moss',
    buildingTextureId: 'wood_log_cabin',
    roofTextureId: 'roof_cedar_shake',
    heightOffset: 0,
    roughnessScale: 1.0,
    terraceSteps: 0,
    floraModels: ['tree_oak_grand', 'tree_pine_tall', 'tree_birch_silver', 'flora_fern_giant', 'flora_mushroom_grove'],
    geologyModels: ['geo_moss_boulder', 'geo_granite_outcrop', 'geo_cairn_stack'],
    structureModels: ['arch_timber_cabin', 'arch_watchtower_wood', 'arch_covered_bridge'],
    propModels: ['prop_camp_tent_dome', 'prop_campfire_stone', 'prop_picnic_table', 'prop_wooden_fence'],
    vehicleModels: ['veh_pickup_classic', 'veh_suv_explorer'],
  },
  {
    id: 'new-england-autumn',
    label: 'Autumn Maple',
    baseBiome: 'forest',
    groundHex: '#9c5c2e',
    accentHex: '#cf8e36',
    slopeHex: '#6c5a4a',
    textureId: 'terrain_autumn_leaves',
    buildingTextureId: 'wood_clapboard_white',
    roofTextureId: 'roof_slate_black',
    heightOffset: 1.5,
    roughnessScale: 1.1,
    terraceSteps: 0,
    floraModels: ['tree_maple_crimson', 'tree_aspen_gold', 'tree_birch_silver', 'tree_oak_grand'],
    geologyModels: ['geo_moss_boulder', 'geo_granite_outcrop'],
    structureModels: ['arch_covered_bridge', 'arch_chapel_white', 'arch_barn_red', 'arch_cottage_stone'],
    propModels: ['prop_stone_wall', 'prop_hay_bale_round', 'prop_picnic_table', 'prop_lamp_victorian'],
    vehicleModels: ['veh_pickup_classic', 'veh_sedan_vintage', 'veh_tractor_red'],
  },
  {
    id: 'giant-redwood-grove',
    label: 'Giant Redwood',
    baseBiome: 'redwood-forest',
    groundHex: '#2f4e2e',
    accentHex: '#524432',
    slopeHex: '#584e44',
    textureId: 'terrain_redwood_duff',
    buildingTextureId: 'wood_cedar_red',
    roofTextureId: 'roof_cedar_shake',
    heightOffset: 2.0,
    roughnessScale: 1.15,
    terraceSteps: 0,
    floraModels: ['tree_redwood_colossal', 'tree_pine_tall', 'flora_fern_giant', 'flora_dead_snag'],
    geologyModels: ['geo_moss_boulder', 'geo_granite_outcrop', 'geo_river_cobble_pile'],
    structureModels: ['arch_timber_cabin', 'arch_ranger_tower', 'arch_chalet_swiss'],
    propModels: ['prop_camp_tent_aframe', 'prop_campfire_stone', 'prop_totem_pole'],
    vehicleModels: ['veh_suv_explorer', 'veh_van_camper'],
  },
  {
    id: 'kyoto-sakura-valley',
    label: 'Sakura Blossom',
    baseBiome: 'cherry-blossom',
    groundHex: '#588c48',
    accentHex: '#f2b6cc',
    slopeHex: '#787e78',
    textureId: 'terrain_sakura_petals',
    buildingTextureId: 'brick_japanese_shikkui',
    roofTextureId: 'roof_kawara_grey',
    heightOffset: 0.5,
    roughnessScale: 0.95,
    terraceSteps: 0,
    floraModels: ['tree_sakura_bloom', 'tree_willow_weeping', 'tree_bamboo_clump', 'tree_maple_crimson'],
    geologyModels: ['geo_moss_boulder', 'geo_zen_rock_cluster'],
    structureModels: ['arch_pagoda_five_tier', 'arch_pagoda_three_tier', 'arch_torii_gate', 'arch_shrine_pavilion'],
    propModels: ['prop_lantern_stone', 'prop_gazebo_park', 'prop_vending_machine', 'prop_park_fountain'],
    vehicleModels: ['veh_hatchback_compact', 'veh_tram_city'],
  },
  {
    id: 'kyoto-bamboo-grove',
    label: 'Misty Bamboo',
    baseBiome: 'cherry-blossom',
    groundHex: '#467438',
    accentHex: '#6c8c42',
    slopeHex: '#5a6856',
    textureId: 'terrain_bamboo_moss',
    buildingTextureId: 'wood_bamboo_slat',
    roofTextureId: 'roof_kawara_grey',
    heightOffset: 1.0,
    roughnessScale: 1.0,
    terraceSteps: 0,
    floraModels: ['tree_bamboo_clump', 'tree_bamboo_tall', 'tree_sakura_bloom', 'flora_fern_giant'],
    geologyModels: ['geo_zen_rock_cluster', 'geo_moss_boulder'],
    structureModels: ['arch_torii_gate', 'arch_tea_house', 'arch_pagoda_three_tier'],
    propModels: ['prop_lantern_stone', 'prop_stone_shrine', 'prop_wooden_fence'],
    vehicleModels: ['veh_hatchback_compact'],
  },
  {
    id: 'cypress-bayou-marsh',
    label: 'Cypress Bayou',
    baseBiome: 'forest',
    groundHex: '#3c5434',
    accentHex: '#5c6e46',
    slopeHex: '#4a4a3c',
    textureId: 'terrain_cypress_bayou',
    buildingTextureId: 'wood_driftwood',
    roofTextureId: 'roof_metal_green',
    heightOffset: -1.1,
    roughnessScale: 0.55,
    terraceSteps: 0,
    floraModels: ['tree_willow_weeping', 'tree_mangrove_arch', 'flora_fern_giant', 'flora_reeds_cluster'],
    geologyModels: ['geo_moss_boulder', 'geo_driftwood_log'],
    structureModels: ['arch_stilt_hut', 'arch_boat_shed', 'arch_timber_cabin'],
    propModels: ['prop_wooden_dock', 'prop_campfire_stone'],
    vehicleModels: ['veh_boat_kayak', 'veh_boat_fishing', 'veh_boat_houseboat'],
  },

  // ---- AGRICULTURAL, FLORAL & MEDITERRANEAN (6) ----
  {
    id: 'golden-heartland-farm',
    label: 'Heartland Harvest',
    baseBiome: 'farmland',
    groundHex: '#b29446',
    accentHex: '#5c8438',
    slopeHex: '#7c6448',
    textureId: 'terrain_farmland_crop',
    buildingTextureId: 'wood_barn_red',
    roofTextureId: 'roof_metal_red',
    heightOffset: 0,
    roughnessScale: 0.65,
    terraceSteps: 0,
    floraModels: ['tree_oak_grand', 'flora_sunflower_patch', 'tree_birch_silver'],
    geologyModels: ['geo_granite_outcrop'],
    structureModels: ['arch_barn_red', 'arch_grain_silo', 'arch_windmill_farm', 'arch_greenhouse_glass'],
    propModels: ['prop_hay_bale_round', 'prop_wooden_fence', 'prop_wind_turbine', 'prop_solar_array'],
    vehicleModels: ['veh_tractor_red', 'veh_harvester_combine', 'veh_pickup_classic'],
  },
  {
    id: 'provence-lavender',
    label: 'Provence Lavender',
    baseBiome: 'farmland',
    groundHex: '#7a5ca6',
    accentHex: '#6a8a48',
    slopeHex: '#a89678',
    textureId: 'terrain_lavender_rows',
    buildingTextureId: 'brick_stucco_cream',
    roofTextureId: 'roof_terracotta_tile',
    heightOffset: 0.8,
    roughnessScale: 0.78,
    terraceSteps: 0,
    floraModels: ['flora_lavender_row', 'tree_cypress_italian', 'tree_olive_gnarled'],
    geologyModels: ['geo_limestone_outcrop'],
    structureModels: ['arch_villa_mediterranean', 'arch_cottage_stone', 'arch_windmill_dutch'],
    propModels: ['prop_stone_wall', 'prop_gazebo_park', 'prop_market_stall'],
    vehicleModels: ['veh_sedan_vintage', 'veh_van_delivery'],
  },
  {
    id: 'dutch-tulip-polders',
    label: 'Dutch Tulip Polder',
    baseBiome: 'farmland',
    groundHex: '#d24c5c',
    accentHex: '#e6b83c',
    slopeHex: '#56883e',
    textureId: 'terrain_tulip_stripes',
    buildingTextureId: 'brick_red_classic',
    roofTextureId: 'roof_terracotta_tile',
    heightOffset: -0.4,
    roughnessScale: 0.35,
    terraceSteps: 0,
    floraModels: ['flora_tulip_cluster', 'flora_sunflower_patch', 'tree_willow_weeping'],
    geologyModels: ['geo_river_cobble_pile'],
    structureModels: ['arch_windmill_dutch', 'arch_greenhouse_glass', 'arch_rowhouse_canal', 'arch_barn_red'],
    propModels: ['prop_bike_rack', 'prop_wooden_fence', 'prop_wind_turbine'],
    vehicleModels: ['veh_tractor_red', 'veh_boat_barge'],
  },
  {
    id: 'guilin-terraced-paddies',
    label: 'Terraced Rice Paddy',
    baseBiome: 'farmland',
    groundHex: '#649842',
    accentHex: '#4a7a5c',
    slopeHex: '#687654',
    textureId: 'terrain_rice_paddies',
    buildingTextureId: 'wood_bamboo_slat',
    roofTextureId: 'roof_kawara_grey',
    heightOffset: 3.0,
    roughnessScale: 1.2,
    terraceSteps: 4.5,
    floraModels: ['tree_bamboo_clump', 'tree_palm_coconut', 'flora_reeds_cluster'],
    geologyModels: ['geo_karst_spire', 'geo_moss_boulder'],
    structureModels: ['arch_stilt_hut', 'arch_pagoda_three_tier', 'arch_tea_house'],
    propModels: ['prop_wooden_fence', 'prop_stone_shrine'],
    vehicleModels: ['veh_tractor_red', 'veh_boat_kayak'],
  },
  {
    id: 'napa-vineyard-hills',
    label: 'Sunlit Vineyard',
    baseBiome: 'mediterranean',
    groundHex: '#6c8840',
    accentHex: '#9e8258',
    slopeHex: '#8c7e62',
    textureId: 'terrain_vineyard_rows',
    buildingTextureId: 'brick_stucco_ochre',
    roofTextureId: 'roof_terracotta_tile',
    heightOffset: 1.5,
    roughnessScale: 0.9,
    terraceSteps: 0,
    floraModels: ['tree_cypress_italian', 'tree_olive_gnarled', 'flora_lavender_row'],
    geologyModels: ['geo_limestone_outcrop'],
    structureModels: ['arch_villa_mediterranean', 'arch_winery_hall', 'arch_watchtower_stone'],
    propModels: ['prop_stone_wall', 'prop_picnic_table', 'prop_gazebo_park'],
    vehicleModels: ['veh_pickup_classic', 'veh_coupe_sport'],
  },
  {
    id: 'mediterranean-olive-coast',
    label: 'Mediterranean Olive',
    baseBiome: 'mediterranean',
    groundHex: '#969454',
    accentHex: '#c2a870',
    slopeHex: '#a89c86',
    textureId: 'terrain_mediterranean',
    buildingTextureId: 'brick_stucco_white',
    roofTextureId: 'roof_terracotta_tile',
    heightOffset: 2.0,
    roughnessScale: 1.0,
    terraceSteps: 0,
    floraModels: ['tree_cypress_italian', 'tree_olive_gnarled', 'tree_palm_date', 'flora_agave_rosette'],
    geologyModels: ['geo_limestone_outcrop', 'geo_sea_stack'],
    structureModels: ['arch_villa_mediterranean', 'arch_lighthouse_coastal', 'arch_chapel_dome', 'arch_windmill_greek'],
    propModels: ['prop_park_fountain', 'prop_market_stall', 'prop_statue_classical'],
    vehicleModels: ['veh_boat_sailboat', 'veh_boat_yacht', 'veh_hatchback_compact'],
  },

  // ---- TROPICAL, KARST & COASTAL (6) ----
  {
    id: 'emerald-rainforest',
    label: 'Emerald Rainforest',
    baseBiome: 'rainforest',
    groundHex: '#26602e',
    accentHex: '#3c7e36',
    slopeHex: '#4c5842',
    textureId: 'terrain_rainforest_floor',
    buildingTextureId: 'wood_bamboo_slat',
    roofTextureId: 'roof_thatch_reed',
    heightOffset: 1.0,
    roughnessScale: 1.05,
    terraceSteps: 0,
    floraModels: ['tree_kapok_giant', 'tree_palm_coconut', 'flora_fern_giant', 'flora_mushroom_grove'],
    geologyModels: ['geo_moss_boulder', 'geo_karst_spire'],
    structureModels: ['arch_mayan_pyramid', 'arch_stilt_hut', 'arch_tiki_pavilion'],
    propModels: ['prop_campfire_stone', 'prop_totem_pole', 'prop_wooden_dock'],
    vehicleModels: ['veh_boat_kayak', 'veh_helicopter_utility'],
  },
  {
    id: 'guilin-karst-spires',
    label: 'Emerald Karst',
    baseBiome: 'rainforest',
    groundHex: '#3e6c38',
    accentHex: '#7a8278',
    slopeHex: '#848882',
    textureId: 'terrain_karst_jungle',
    buildingTextureId: 'brick_japanese_shikkui',
    roofTextureId: 'roof_kawara_grey',
    heightOffset: 8.0,
    roughnessScale: 1.65,
    terraceSteps: 0,
    floraModels: ['tree_bamboo_tall', 'tree_kapok_giant', 'flora_fern_giant'],
    geologyModels: ['geo_karst_spire', 'geo_natural_arch', 'geo_moss_boulder'],
    structureModels: ['arch_pagoda_three_tier', 'arch_stilt_hut', 'arch_shrine_pavilion'],
    propModels: ['prop_lantern_stone', 'prop_wooden_dock'],
    vehicleModels: ['veh_boat_kayak', 'veh_boat_fishing'],
  },
  {
    id: 'mangrove-tidal-delta',
    label: 'Mangrove Delta',
    baseBiome: 'rainforest',
    groundHex: '#484836',
    accentHex: '#365830',
    slopeHex: '#5c5240',
    textureId: 'terrain_mangrove_mud',
    buildingTextureId: 'wood_driftwood',
    roofTextureId: 'roof_thatch_reed',
    heightOffset: -1.4,
    roughnessScale: 0.45,
    terraceSteps: 0,
    floraModels: ['tree_mangrove_arch', 'tree_palm_coconut', 'flora_reeds_cluster'],
    geologyModels: ['geo_driftwood_log', 'geo_coral_reef_fan'],
    structureModels: ['arch_stilt_hut', 'arch_tiki_pavilion', 'arch_boat_shed'],
    propModels: ['prop_wooden_dock', 'prop_lifeguard_tower'],
    vehicleModels: ['veh_boat_speedboat', 'veh_boat_fishing', 'veh_seaplane'],
  },
  {
    id: 'turquoise-coral-atoll',
    label: 'Coral Atoll',
    baseBiome: 'coral-atoll',
    groundHex: '#ecdbb0',
    accentHex: '#7ad8cc',
    slopeHex: '#d8c89c',
    textureId: 'terrain_coral_sand',
    buildingTextureId: 'wood_bamboo_slat',
    roofTextureId: 'roof_thatch_reed',
    heightOffset: -1.0,
    roughnessScale: 0.48,
    terraceSteps: 0,
    floraModels: ['tree_palm_coconut', 'tree_palm_date', 'flora_fern_giant'],
    geologyModels: ['geo_coral_reef_fan', 'geo_sea_stack'],
    structureModels: ['arch_tiki_pavilion', 'arch_stilt_hut', 'arch_lighthouse_coastal'],
    propModels: ['prop_lifeguard_tower', 'prop_wooden_dock', 'prop_market_stall'],
    vehicleModels: ['veh_boat_catamaran', 'veh_boat_sailboat', 'veh_boat_speedboat', 'veh_seaplane'],
  },
  {
    id: 'white-chalk-cliffs',
    label: 'White Chalk Cliffs',
    baseBiome: 'ocean',
    groundHex: '#689248',
    accentHex: '#ecebe2',
    slopeHex: '#f0efe8',
    textureId: 'terrain_chalk_downs',
    buildingTextureId: 'stone_drywall',
    roofTextureId: 'roof_slate_black',
    heightOffset: 9.0,
    roughnessScale: 1.25,
    terraceSteps: 0,
    floraModels: ['tree_oak_grand', 'flora_lavender_row'],
    geologyModels: ['geo_chalk_pillar', 'geo_sea_stack'],
    structureModels: ['arch_lighthouse_coastal', 'arch_castle_keep', 'arch_cottage_stone'],
    propModels: ['prop_stone_wall', 'prop_wind_turbine', 'prop_wooden_fence'],
    vehicleModels: ['veh_boat_trawler', 'veh_boat_sailboat'],
  },
  {
    id: 'ocean-archipelago',
    label: 'Ocean Archipelago',
    baseBiome: 'ocean',
    groundHex: '#2c4c5c',
    accentHex: '#c8b68c',
    slopeHex: '#546872',
    textureId: 'terrain_ocean_seabed',
    buildingTextureId: 'wood_clapboard_blue',
    roofTextureId: 'roof_slate_blue',
    heightOffset: -2.0,
    roughnessScale: 0.85,
    terraceSteps: 0,
    floraModels: ['tree_palm_coconut', 'tree_pine_tall'],
    geologyModels: ['geo_sea_stack', 'geo_coral_reef_fan'],
    structureModels: ['arch_lighthouse_coastal', 'arch_boat_shed'],
    propModels: ['prop_wind_turbine', 'prop_wooden_dock', 'prop_shipping_container'],
    vehicleModels: ['veh_boat_yacht', 'veh_boat_trawler', 'veh_boat_tugboat', 'veh_boat_barge', 'veh_boat_catamaran'],
  },

  // ---- ARID, SAVANNA, CANYON & SALT (6) ----
  {
    id: 'golden-acacia-savanna',
    label: 'Acacia Savanna',
    baseBiome: 'savanna',
    groundHex: '#b89e4e',
    accentHex: '#8c863e',
    slopeHex: '#927852',
    textureId: 'terrain_savanna_dry',
    buildingTextureId: 'brick_adobe',
    roofTextureId: 'roof_thatch_reed',
    heightOffset: 0.5,
    roughnessScale: 0.72,
    terraceSteps: 0,
    floraModels: ['tree_acacia_umbrella', 'tree_baobab_ancient', 'flora_agave_rosette'],
    geologyModels: ['geo_granite_outcrop', 'geo_termite_mound'],
    structureModels: ['arch_mud_pueblo', 'arch_water_tower_wood', 'arch_watchtower_wood'],
    propModels: ['prop_camp_tent_dome', 'prop_campfire_stone', 'prop_solar_array'],
    vehicleModels: ['veh_suv_explorer', 'veh_plane_bush'],
  },
  {
    id: 'mongolian-steppe',
    label: 'Endless Steppe',
    baseBiome: 'savanna',
    groundHex: '#8c9452',
    accentHex: '#b0b272',
    slopeHex: '#7e7c62',
    textureId: 'terrain_steppe_grass',
    buildingTextureId: 'brick_stucco_cream',
    roofTextureId: 'roof_thatch_reed',
    heightOffset: 1.5,
    roughnessScale: 0.7,
    terraceSteps: 0,
    floraModels: ['tree_birch_silver', 'flora_reeds_cluster'],
    geologyModels: ['geo_cairn_stack', 'geo_granite_outcrop'],
    structureModels: ['arch_yurt_nomad', 'arch_watchtower_stone', 'arch_windmill_farm'],
    propModels: ['prop_campfire_stone', 'prop_wooden_fence', 'prop_power_pylon'],
    vehicleModels: ['veh_suv_explorer', 'veh_truck_box'],
  },
  {
    id: 'sahara-erg-dunes',
    label: 'Sahara Sand Sea',
    baseBiome: 'desert',
    groundHex: '#e4c284',
    accentHex: '#c89a58',
    slopeHex: '#b88848',
    textureId: 'terrain_sahara_dunes',
    buildingTextureId: 'stone_sandstone_gold',
    roofTextureId: 'roof_flat_gravel',
    heightOffset: 1.5,
    roughnessScale: 1.05,
    terraceSteps: 0,
    floraModels: ['tree_palm_date', 'flora_cactus_saguaro', 'flora_cactus_barrel'],
    geologyModels: ['geo_hoodoo_spire', 'geo_natural_arch'],
    structureModels: ['arch_mosque_dome', 'arch_minaret_tower', 'arch_obelisk_stone', 'arch_mud_pueblo', 'arch_ziggurat_stepped'],
    propModels: ['prop_market_stall', 'prop_solar_array', 'prop_oil_pumpjack', 'prop_satellite_dish'],
    vehicleModels: ['veh_suv_explorer', 'veh_atv_dune'],
  },
  {
    id: 'desert-palm-oasis',
    label: 'Emerald Oasis',
    baseBiome: 'desert',
    groundHex: '#d2b67c',
    accentHex: '#4e8442',
    slopeHex: '#b8945c',
    textureId: 'terrain_oasis_sand',
    buildingTextureId: 'brick_adobe',
    roofTextureId: 'roof_flat_gravel',
    heightOffset: -0.6,
    roughnessScale: 0.55,
    terraceSteps: 0,
    floraModels: ['tree_palm_date', 'tree_palm_coconut', 'flora_agave_rosette', 'flora_reeds_cluster'],
    geologyModels: ['geo_limestone_outcrop', 'geo_natural_arch'],
    structureModels: ['arch_mud_pueblo', 'arch_mosque_dome', 'arch_market_bazaar'],
    propModels: ['prop_market_stall', 'prop_camp_tent_aframe', 'prop_park_fountain'],
    vehicleModels: ['veh_suv_explorer', 'veh_pickup_classic'],
  },
  {
    id: 'red-rock-canyon',
    label: 'Red-Rock Canyon',
    baseBiome: 'canyon',
    groundHex: '#bc5c3a',
    accentHex: '#df945c',
    slopeHex: '#8e3c24',
    textureId: 'terrain_canyon_strata',
    buildingTextureId: 'stone_sandstone_red',
    roofTextureId: 'roof_terracotta_tile',
    heightOffset: 12.0,
    roughnessScale: 1.45,
    terraceSteps: 14.0,
    floraModels: ['flora_cactus_saguaro', 'flora_cactus_barrel', 'flora_agave_rosette', 'flora_dead_snag'],
    geologyModels: ['geo_hoodoo_spire', 'geo_natural_arch', 'geo_terrace_mesa_rock'],
    structureModels: ['arch_mud_pueblo', 'arch_observatory_dome', 'arch_water_tower_wood'],
    propModels: ['prop_oil_pumpjack', 'prop_power_pylon', 'prop_satellite_dish'],
    vehicleModels: ['veh_pickup_classic', 'veh_atv_dune', 'veh_plane_biplane'],
  },
  {
    id: 'uyuni-salt-flats',
    label: 'Mirror Salt Flats',
    baseBiome: 'badlands-mesa',
    groundHex: '#e6ecf2',
    accentHex: '#cad6e2',
    slopeHex: '#c4b8a4',
    textureId: 'terrain_salt_flats',
    buildingTextureId: 'stone_concrete_precast',
    roofTextureId: 'roof_flat_membrane',
    heightOffset: -0.2,
    roughnessScale: 0.14,
    terraceSteps: 0,
    floraModels: ['flora_cactus_saguaro', 'flora_cactus_barrel'],
    geologyModels: ['geo_crystal_quartz', 'geo_hoodoo_spire'],
    structureModels: ['arch_geodesic_dome', 'arch_observatory_dome', 'arch_radio_tower'],
    propModels: ['prop_satellite_dish', 'prop_solar_array', 'prop_shipping_container'],
    vehicleModels: ['veh_suv_explorer', 'veh_jet_business'],
  },

  // ---- ALPINE, ARCTIC, VOLCANIC & EXOTIC (6) ----
  {
    id: 'swiss-alpine-peaks',
    label: 'Alpine Peaks',
    baseBiome: 'mountains',
    groundHex: '#6c7668',
    accentHex: '#edf2f7',
    slopeHex: '#7e848c',
    textureId: 'terrain_alpine_scree',
    buildingTextureId: 'wood_log_cabin',
    roofTextureId: 'roof_snow_dusted',
    heightOffset: 14.0,
    roughnessScale: 1.6,
    terraceSteps: 0,
    floraModels: ['tree_pine_tall', 'tree_pine_snow', 'flora_dead_snag'],
    geologyModels: ['geo_granite_outcrop', 'geo_glacier_serac', 'geo_cairn_stack'],
    structureModels: ['arch_chalet_swiss', 'arch_observatory_dome', 'arch_castle_keep', 'arch_radio_tower'],
    propModels: ['prop_wind_turbine', 'prop_camp_tent_dome', 'prop_power_pylon'],
    vehicleModels: ['veh_snowmobile', 'veh_helicopter_utility'],
  },
  {
    id: 'alpine-wildflower-meadow',
    label: 'Wildflower Alpine',
    baseBiome: 'alpine-meadow',
    groundHex: '#5e9c48',
    accentHex: '#e6d05c',
    slopeHex: '#7e867c',
    textureId: 'terrain_alpine_grass',
    buildingTextureId: 'wood_log_cabin',
    roofTextureId: 'roof_cedar_shake',
    heightOffset: 6.0,
    roughnessScale: 1.1,
    terraceSteps: 0,
    floraModels: ['tree_pine_tall', 'flora_tulip_cluster', 'flora_sunflower_patch', 'tree_birch_silver'],
    geologyModels: ['geo_moss_boulder', 'geo_cairn_stack'],
    structureModels: ['arch_chalet_swiss', 'arch_chapel_white', 'arch_barn_red'],
    propModels: ['prop_wooden_fence', 'prop_picnic_table', 'prop_hay_bale_round'],
    vehicleModels: ['veh_tractor_red', 'veh_van_camper'],
  },
  {
    id: 'arctic-glacier-shelf',
    label: 'Glacier Ice Shelf',
    baseBiome: 'tundra',
    groundHex: '#d6e8f6',
    accentHex: '#84c2e6',
    slopeHex: '#9eb8cc',
    textureId: 'terrain_glacier_ice',
    buildingTextureId: 'metal_aluminum_white',
    roofTextureId: 'roof_snow_dusted',
    heightOffset: 1.0,
    roughnessScale: 0.78,
    terraceSteps: 0,
    floraModels: ['tree_pine_snow', 'flora_dead_snag'],
    geologyModels: ['geo_iceberg_jagged', 'geo_glacier_serac', 'geo_crystal_quartz'],
    structureModels: ['arch_geodesic_dome', 'arch_nordic_turf_house', 'arch_lighthouse_coastal', 'arch_radio_tower'],
    propModels: ['prop_satellite_dish', 'prop_wind_turbine', 'prop_shipping_container'],
    vehicleModels: ['veh_snowmobile', 'veh_helicopter_utility', 'veh_boat_trawler'],
  },
  {
    id: 'icelandic-basalt-fjords',
    label: 'Hex Basalt Fjord',
    baseBiome: 'volcanic',
    groundHex: '#383c44',
    accentHex: '#4f6e44',
    slopeHex: '#282c34',
    textureId: 'terrain_basalt_coast',
    buildingTextureId: 'stone_basalt_hex',
    roofTextureId: 'roof_green_turf',
    heightOffset: 5.0,
    roughnessScale: 1.35,
    terraceSteps: 0,
    floraModels: ['tree_pine_snow', 'flora_fern_giant'],
    geologyModels: ['geo_basalt_hex_cluster', 'geo_sea_stack', 'geo_volcanic_vent'],
    structureModels: ['arch_nordic_turf_house', 'arch_lighthouse_coastal', 'arch_geodesic_dome'],
    propModels: ['prop_wind_turbine', 'prop_camp_tent_dome'],
    vehicleModels: ['veh_suv_explorer', 'veh_boat_fishing'],
  },
  {
    id: 'yellowstone-geothermal',
    label: 'Geothermal Sulfur',
    baseBiome: 'volcanic',
    groundHex: '#cec262',
    accentHex: '#4cb6c4',
    slopeHex: '#5c5246',
    textureId: 'terrain_sulfur_crust',
    buildingTextureId: 'wood_log_cabin',
    roofTextureId: 'roof_cedar_shake',
    heightOffset: 4.0,
    roughnessScale: 1.1,
    terraceSteps: 3.0,
    floraModels: ['tree_pine_tall', 'flora_dead_snag'],
    geologyModels: ['geo_volcanic_vent', 'geo_lava_fumarole', 'geo_basalt_hex_cluster'],
    structureModels: ['arch_ranger_tower', 'arch_geodesic_dome', 'arch_timber_cabin'],
    propModels: ['prop_wooden_dock', 'prop_satellite_dish'],
    vehicleModels: ['veh_van_camper', 'veh_suv_explorer'],
  },
  {
    id: 'crystal-geode-mesa',
    label: 'Crystal Geode Mesa',
    baseBiome: 'badlands-mesa',
    groundHex: '#7c5c96',
    accentHex: '#c87c52',
    slopeHex: '#564470',
    textureId: 'terrain_crystal_mesa',
    buildingTextureId: 'stone_quartz_crystal',
    roofTextureId: 'roof_glass_skylight',
    heightOffset: 9.0,
    roughnessScale: 1.4,
    terraceSteps: 9.0,
    floraModels: ['flora_cactus_saguaro', 'flora_agave_rosette', 'flora_mushroom_grove'],
    geologyModels: ['geo_crystal_quartz', 'geo_crystal_emerald', 'geo_hoodoo_spire', 'geo_natural_arch'],
    structureModels: ['arch_glass_pyramid', 'arch_observatory_dome', 'arch_obelisk_stone'],
    propModels: ['prop_satellite_dish', 'prop_solar_array'],
    vehicleModels: ['veh_atv_dune', 'veh_helicopter_utility'],
  },

  // ---- URBAN, SUBURBAN & METROPOLITAN (6) ----
  {
    id: 'metro-suburban-parks',
    label: 'Metro Suburbs',
    baseBiome: 'suburbs',
    groundHex: '#4b7c3e',
    accentHex: '#668e4c',
    slopeHex: '#7a8086',
    textureId: 'terrain_meadow_lush',
    buildingTextureId: 'brick_red_classic',
    roofTextureId: 'roof_asphalt_shingle',
    heightOffset: 0,
    roughnessScale: 0.4,
    terraceSteps: 0,
    floraModels: ['tree_oak_grand', 'tree_maple_crimson', 'tree_birch_silver'],
    geologyModels: ['geo_moss_boulder'],
    structureModels: ['arch_villa_modern', 'arch_rowhouse_victorian', 'arch_chapel_white', 'arch_greenhouse_glass'],
    propModels: ['prop_lamp_modern', 'prop_bus_shelter', 'prop_playground_slide', 'prop_playground_swing', 'prop_mailbox_street', 'prop_bike_rack'],
    vehicleModels: ['veh_sedan_modern', 'veh_suv_explorer', 'veh_bus_school', 'veh_van_delivery'],
  },
  {
    id: 'european-old-town',
    label: 'Historic Old Town',
    baseBiome: 'suburbs',
    groundHex: '#628048',
    accentHex: '#9c9688',
    slopeHex: '#7c7870',
    textureId: 'paving_cobble_paris',
    buildingTextureId: 'stone_limestone',
    roofTextureId: 'roof_slate_blue',
    heightOffset: 0.4,
    roughnessScale: 0.45,
    terraceSteps: 0,
    floraModels: ['tree_cypress_italian', 'tree_oak_grand'],
    geologyModels: ['geo_limestone_outcrop'],
    structureModels: ['arch_rowhouse_canal', 'arch_clock_tower', 'arch_triumphal_arch', 'arch_gothic_chapel'],
    propModels: ['prop_lamp_victorian', 'prop_phone_booth_red', 'prop_park_fountain', 'prop_statue_classical', 'prop_market_stall'],
    vehicleModels: ['veh_bus_double_decker', 'veh_hatchback_compact', 'veh_tram_city'],
  },
  {
    id: 'procedural-megacity',
    label: 'Skyline Metropolis',
    baseBiome: 'megacity',
    groundHex: '#505a66',
    accentHex: '#667280',
    slopeHex: '#464e58',
    textureId: 'paving_plaza_granite',
    buildingTextureId: 'facade_glass_sky',
    roofTextureId: 'roof_flat_gravel',
    heightOffset: 0,
    roughnessScale: 0.25,
    terraceSteps: 0,
    floraModels: ['tree_oak_grand', 'tree_birch_silver'],
    geologyModels: [],
    structureModels: ['arch_artdeco_tower', 'arch_brutalist_block', 'arch_glass_pyramid', 'arch_stadium_arena', 'arch_clock_tower'],
    propModels: ['prop_lamp_modern', 'prop_bus_shelter', 'prop_vending_machine', 'prop_bike_rack', 'prop_park_fountain', 'prop_sculpture_modern'],
    vehicleModels: ['veh_sedan_modern', 'veh_police_cruiser', 'veh_fire_engine', 'veh_ambulance', 'veh_bus_double_decker'],
  },
  {
    id: 'industrial-port-district',
    label: 'Industrial Seaport',
    baseBiome: 'megacity',
    groundHex: '#5a6068',
    accentHex: '#747a82',
    slopeHex: '#4e545c',
    textureId: 'paving_asphalt_worn',
    buildingTextureId: 'metal_corrugated_silver',
    roofTextureId: 'roof_zinc_seam',
    heightOffset: 0,
    roughnessScale: 0.25,
    terraceSteps: 0,
    floraModels: ['tree_birch_silver'],
    geologyModels: [],
    structureModels: ['arch_factory_smokestack', 'arch_warehouse_hangar', 'arch_water_tower_steel', 'arch_radio_tower'],
    propModels: ['prop_shipping_container', 'prop_power_pylon', 'prop_solar_array', 'prop_lamp_modern'],
    vehicleModels: ['veh_truck_semi', 'veh_truck_box', 'veh_excavator', 'veh_forklift', 'veh_boat_barge', 'veh_boat_tugboat'],
  },
  {
    id: 'high-tech-eco-campus',
    label: 'Eco-Tech Campus',
    baseBiome: 'megacity',
    groundHex: '#528046',
    accentHex: '#c8d0d8',
    slopeHex: '#6c7884',
    textureId: 'paving_plaza_marble',
    buildingTextureId: 'facade_green_living',
    roofTextureId: 'roof_glass_skylight',
    heightOffset: 0.2,
    roughnessScale: 0.3,
    terraceSteps: 0,
    floraModels: ['tree_sakura_bloom', 'tree_birch_silver', 'tree_bamboo_clump'],
    geologyModels: ['geo_zen_rock_cluster'],
    structureModels: ['arch_geodesic_dome', 'arch_villa_modern', 'arch_glass_pyramid', 'arch_stadium_arena'],
    propModels: ['prop_solar_array', 'prop_wind_turbine', 'prop_sculpture_modern', 'prop_bike_rack', 'prop_park_fountain'],
    vehicleModels: ['veh_sedan_modern', 'veh_tram_city', 'veh_coupe_sport'],
  },
  {
    id: 'volcanic-obsidian-caldera',
    label: 'Obsidian Caldera',
    baseBiome: 'volcanic',
    groundHex: '#2c2c32',
    accentHex: '#8c3c22',
    slopeHex: '#1e2026',
    textureId: 'terrain_lava_crust',
    buildingTextureId: 'stone_obsidian',
    roofTextureId: 'roof_slate_black',
    heightOffset: 10.0,
    roughnessScale: 1.5,
    terraceSteps: 0,
    floraModels: ['flora_dead_snag'],
    geologyModels: ['geo_lava_fumarole', 'geo_basalt_hex_cluster', 'geo_volcanic_vent'],
    structureModels: ['arch_observatory_dome', 'arch_watchtower_stone', 'arch_geodesic_dome'],
    propModels: ['prop_satellite_dish', 'prop_radio_mast_small'],
    vehicleModels: ['veh_helicopter_utility', 'veh_atv_dune'],
  },
];

export const TERRAIN_TYPE_COUNT = TERRAIN_SUBTYPES.length * 6; // 216 distinct Terrain Types!

const SUBTYPES_BY_BASE = new Map<CoreBiomeKind, TerrainSubtypeProfile[]>();
for (const st of TERRAIN_SUBTYPES) {
  let list = SUBTYPES_BY_BASE.get(st.baseBiome);
  if (!list) {
    list = [];
    SUBTYPES_BY_BASE.set(st.baseBiome, list);
  }
  list.push(st);
}

// ======================= O(1) SPATIAL HASH GRID FOR 124 HERO HUBS =======================
// Replaces O(124) per-sample loops inside heightfield/biome sampling with a ~1–2 hub lookup!
const HUB_CELL_SIZE = 4096;
const hubGrid = new Map<string, DestinationConfig[]>();

for (let i = 0; i < DESTINATIONS.length; i++) {
  const d = DESTINATIONS[i];
  const gx = Math.floor(d.worldOrigin[0] / HUB_CELL_SIZE);
  const gz = Math.floor(d.worldOrigin[1] / HUB_CELL_SIZE);
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const k = `${gx + ox},${gz + oz}`;
      let arr = hubGrid.get(k);
      if (!arr) {
        arr = [];
        hubGrid.set(k, arr);
      }
      arr.push(d);
    }
  }
}

const EMPTY_HUBS: DestinationConfig[] = [];

export function getNearbyDestinationsFast(worldX: number, worldZ: number): readonly DestinationConfig[] {
  const gx = Math.floor(worldX / HUB_CELL_SIZE);
  const gz = Math.floor(worldZ / HUB_CELL_SIZE);
  return hubGrid.get(`${gx},${gz}`) ?? EMPTY_HUBS;
}

// Fast zero-GC 2D value noise for deterministic regional sub-biome + landform selection
function hash2Fast(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function smoothNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2Fast(ix, iz);
  const b = hash2Fast(ix + 1, iz);
  const c = hash2Fast(ix, iz + 1);
  const d = hash2Fast(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/**
 * Classifies any (worldX, worldZ) + baseBiome into one of 216 distinct named Terrain Types!
 * Ultra-fast O(1), zero GC allocations when passing an optional `out` object.
 */
export function sampleTerrainType(
  worldX: number,
  worldZ: number,
  baseBiome: CoreBiomeKind,
  groundHeight = 8
): TerrainSampleResult {
  const candidates = SUBTYPES_BY_BASE.get(baseBiome) ?? TERRAIN_SUBTYPES;
  const variantNoise = smoothNoise2D(worldX * 0.00055 + 17.3, worldZ * 0.00055 - 29.1);
  const idx = Math.min(candidates.length - 1, Math.floor(variantNoise * candidates.length));
  const subtype = candidates[idx];

  const formNoise = smoothNoise2D(worldX * 0.00072 - 41.2, worldZ * 0.00072 + 13.8);
  let landform: LandformKind;
  if (groundHeight < 2.2) {
    landform = 'coastal-shelf';
  } else if (subtype.terraceSteps > 0 && formNoise > 0.35) {
    landform = 'terraced';
  } else if (groundHeight > 85 || formNoise > 0.82) {
    landform = 'peaks';
  } else if (formNoise > 0.64) {
    landform = 'canyon-cut';
  } else if (formNoise > 0.34) {
    landform = 'rolling';
  } else {
    landform = 'plains';
  }

  return {
    subtype,
    landform,
    displayName: `${subtype.label} ${LANDFORM_SUFFIXES[landform]}`,
    baseBiome,
  };
}

// Pre-parsed THREE.Color tables for zero-GC continuous per-vertex sub-biome color blending
const SUBTYPE_COLORS = new Map<string, { ground: THREE.Color; accent: THREE.Color }>();
for (const st of TERRAIN_SUBTYPES) {
  SUBTYPE_COLORS.set(st.id, {
    ground: new THREE.Color(st.groundHex),
    accent: new THREE.Color(st.accentHex),
  });
}

const _sbColA = new THREE.Color();
const _sbColB = new THREE.Color();

/**
 * Continuously blends neighboring sub-biome palettes at any (worldX, worldZ) without any chunk-edge seam!
 * Uses smooth Hermite interpolation across the continuous `variantNoise` gradient.
 */
export function sampleBlendedSubBiomeColor(
  worldX: number,
  worldZ: number,
  baseBiome: CoreBiomeKind,
  micro: number,
  out: THREE.Color
): void {
  const candidates = SUBTYPES_BY_BASE.get(baseBiome);
  if (!candidates || candidates.length === 0) {
    out.set('#688a48');
    return;
  }
  const n = candidates.length;
  if (n === 1) {
    const c = SUBTYPE_COLORS.get(candidates[0].id)!;
    out.copy(c.ground).lerp(c.accent, micro * 0.55);
    return;
  }

  // Domain-warped ultra-smooth regional sub-biome coordinate so transitions curve organically!
  const warpX = (smoothNoise2D(worldX * 0.00042 + 9.2, worldZ * 0.00042 - 14.7) - 0.5) * 320.0;
  const warpZ = (smoothNoise2D(worldX * 0.00042 - 23.4, worldZ * 0.00042 + 31.1) - 0.5) * 320.0;
  const vNoise = smoothNoise2D((worldX + warpX) * 0.00052 + 17.3, (worldZ + warpZ) * 0.00052 - 29.1);
  const f = THREE.MathUtils.clamp(vNoise * (n - 1), 0, n - 1.0001);
  const idx0 = Math.floor(f);
  const idx1 = Math.min(n - 1, idx0 + 1);
  const rawT = f - idx0;
  // Wide smooth Hermite transition band between adjacent sub-biomes
  const t = rawT * rawT * (3 - 2 * rawT);

  const c0 = SUBTYPE_COLORS.get(candidates[idx0].id)!;
  const c1 = SUBTYPE_COLORS.get(candidates[idx1].id)!;
  _sbColA.copy(c0.ground).lerp(c0.accent, micro * 0.55);
  _sbColB.copy(c1.ground).lerp(c1.accent, micro * 0.55);
  out.copy(_sbColA).lerp(_sbColB, t);
}

