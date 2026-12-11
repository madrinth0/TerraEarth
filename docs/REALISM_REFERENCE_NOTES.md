# TerraEarth realism reference notes

This document records the visual principles used while tuning procedural generation. The reference photographs are inspiration for composition, material response and natural variation; they are not bundled into the game or redistributed as textures.

## Landscape references

- [Great Bear Rainforest aerial photography — National Geographic](https://www.nationalgeographic.com/science/article/160303-great-bear-rainforest-protected-photos-british-columbia): steep forested slopes, snowline transitions, dark water, and irregular coast geometry.
- [New Polaris aerial landscape](https://www.cordilleran.ca/projects/new-polaris): braided river channels, gravel bars, dense conifer coverage and exposed rock.
- [Alpine terrain modelling research](https://www.mdpi.com/2072-4292/13/8/1588): terrain should carry multiscale topographic structure rather than one smooth noise layer.

## Architecture and interiors

- [Weathered Tuscan masonry](https://www.gettyimages.com/): irregular stone blocks, mortar variation, recessed openings, shutters, stains and softened edges.
- [Rustic stone interior](https://www.casafan.fr/news/ventilateurs-silencieux/ventilation-naturelle-maison-ancienne): exposed timber structure, mixed warm materials, practical furniture placement and daylight from actual openings.
- [Weathered brick and plaster](https://www.gettyimages.com/): layered material history, chipped plaster, exposed brick, uneven colour and non-uniform wear.

## Translation into game systems

1. Landscapes combine broad continental forms with smaller continuous erosion and talus detail. Detail must remain deterministic in world coordinates so chunk borders agree.
2. Biome transitions should be driven by geography and moisture, not abrupt palette swaps.
3. Materials need restrained roughness and reflectance variation. Avoid uniformly glossy surfaces and identical albedo across every instance.
4. Buildings should communicate construction: believable wall thickness, roof profiles, openings, trim, structural rhythm and regionally appropriate materials.
5. Interiors should be composed as usable rooms, not furniture piles: circulation, lighting, storage, seating and focal points matter.
6. Detail must be budgeted by distance and device capability. A distant building does not need the same geometry and simulation as a room the player is standing inside.

Reference links are used as visual study material only. No third-party photographs are copied into the project.
