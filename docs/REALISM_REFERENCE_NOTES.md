# TerraEarth realism reference notes

This document records the visual and technical principles used while tuning procedural generation. The reference photographs and tutorials are study material only; third-party images are not bundled into the game or redistributed as textures.

## Terrain and roads

- [Great Bear Rainforest aerial photography — National Geographic](https://www.nationalgeographic.com/science/article/160303-great-bear-rainforest-protected-photos-british-columbia): steep forested slopes, snowline transitions, dark water, and irregular coast geometry.
- [New Polaris aerial landscape](https://www.cordilleran.ca/projects/new-polaris): braided river channels, gravel bars, dense conifer coverage and exposed rock.
- [Alpine terrain modelling research](https://www.mdpi.com/2072-4292/13/8/1588): terrain should carry multiscale topographic structure rather than one smooth noise layer.
- [Stelvio Pass and Alpine hairpins — Porsche Christophorus](https://christophorus.porsche.com/dam/jcr%3Ace365006-1cdb-4d8f-bb34-583ebc5031f4/Stelvio_Buchexzerpt_DE%2BEN.pdf#page=8): switchbacks, retaining walls, cut slopes, and road placement that follows the valley rather than crossing ridgelines.
- [Procedural road generation research](https://m.sheaf.less.rest/XDEFZS): constrain road trajectories by terrain slope, curvature, rivers, lakes and other obstacles.
- [Procedural road network implementation](https://github.com/KrolGoggle/UE5-Procedural-Road-Network): surface roads follow topography; elevated roads require clearance and deliberate ramp connections.

## People, vehicles and urban streets

- [New York street crossing photography](https://35awards.com/author/hasandimdik/): human scale, varied pedestrian spacing, crossings, parked and moving traffic, and layered street frontage.
- [Pedestrians and cars on a city sidewalk — Unsplash](https://unsplash.com/photos/people-walking-on-sidewalk-near-cars-parked-on-sidewalk-during-daytime-nmTpbX8nQiA): separation between pedestrian routes, parked vehicles, trees and road space.
- [Urban street scene — Pexels](https://www.pexels.com/photo/urban-street-scene-with-pedestrians-and-cars-33116137/): mixed vehicle silhouettes, street furniture and people moving through a coherent public space.

## Architecture and interiors

- [Electronics mega-store modular environment — Fab](https://www.fab.com/fr/listings/94d5e04b-7f3c-4983-b2f9-6296e443d5ec): large-format electronics retail with product islands, long aisles, display walls and service zones.
- [University bookstore retail interior](https://universitystores.org/): books, apparel, merchandise tables, browsing aisles and realistic customer circulation.
- [Modern multi-section retail store interior](https://sorou.jp/spot/gp-ChIJf7vl-yjd4): separate product departments, wide central aisles and varied shelf heights.
- [Procedural settlements and terrain-following roads — threejs-city](https://askalice.github.io/threejs-worldgen/city/): lot planning, population density, road gradients, bridges and terrain grading.
- [Apple Sanlitun flagship store — New Atlas](https://newatlas.com/architecture/foster-partners-apple-store-china/): display tables, actual phones and computers, glass walls, timber ceiling, service areas and staff circulation.
- [Apple Brompton Road — Foster + Partners](https://www.metalocus.es/es/noticias/foster-partners-finaliza-la-tienda-de-apple-brompton-road): timber ceiling, stone columns, planted interior and a clear central circulation route.
- [Weathered Tuscan masonry](https://www.gettyimages.com/): irregular stone blocks, mortar variation, recessed openings, shutters, stains and softened edges.
- [Rustic stone interior](https://www.casafan.fr/news/ventilateurs-silencieux/ventilation-naturelle-maison-ancienne): exposed timber structure, mixed warm materials, practical furniture placement and daylight from actual openings.
- [Weathered brick and plaster](https://www.gettyimages.com/): layered material history, chipped plaster, exposed brick, uneven colour and non-uniform wear.

## Major landmark visual checks

The destination catalogue currently exposes these named landmark groups, and the hero-city builder now has a dedicated Disneyland resort assembly rather than falling through to the generic city monument:

- New York: Empire State Building, One World Trade Center, Chrysler Building, Statue of Liberty and Brooklyn Bridge.
- San Francisco: Golden Gate Bridge, Transamerica Pyramid and Alcatraz.
- Disneyland: Sleeping Beauty Castle, Space Mountain, Main Street, rides and resort kiosks.
- Grand Canyon: stratified gorge, Colorado River and glass skywalk.
- Rio: Corcovado summit, Christ the Redeemer, Sugarloaf and bay.
- Reykjavik: Hallgrímskirkja, basalt cliffs, geothermal lagoon and ice.
- London: The Shard, Gherkin, Big Ben, Tower Bridge and London Eye.
- Paris: Eiffel Tower, Arc de Triomphe, Louvre pyramid and Seine crossings.
- Swiss Alps: Matterhorn, alpine chalets, glacier lake and gondola.
- Rome and Athens: Colosseum, Pantheon, Roman Forum and Acropolis/Parthenon.
- Giza: Khufu, Khafre and Menkaure pyramids, Great Sphinx and plateau.
- Dubai: Burj Khalifa, Burj Al Arab and waterfront.
- Agra: Taj Mahal, minarets, gardens and sandstone gate.
- Great Wall: winding wall, watchtowers and mountain ridge.
- Tokyo: Tokyo Tower, Skytree, Shibuya and Mount Fuji.
- Sydney: Opera House and Harbour Bridge.

Visual references used for silhouette, proportion, context and street-level scale:
- [Eiffel Tower and surrounding Paris landmarks — operator photo gallery](https://www.eiffeltowerparistours.com/gallery/)
- [Paris architecture and street photography](https://sadghav.com/portfolio/travel-france/)
- [London riverside skyline and landmarks](https://tourspilot.com/blog/things-to-do-in-london)
- [Tokyo Tower and Mount Fuji city context](https://am.jpmorgan.com/es/en/asset-management/liq/insights/liquidity-insights/updates/boj-hitting-a-17-year-high/)
- [Giza pyramid complex aerial context](https://newatlas.com/science/pyramids-egyptians-nile-river-branch/)
- [Great Sphinx aerial context](https://arabic.cnn.com/travel/article/2025/07/17/sphinx-from-above-giza-egypt-photos)
- [Paris landmarks from street level — 4K walking tour](https://www.youtube.com/watch?v=P9j2WqIP-AY)

This is a coverage inventory, not a claim that every landmark has passed visual/runtime QA. Each named destination still needs a playable scene check for scale, terrain contact, collision, portal alignment and navigation.

## Destruction and simulation

- [RBDLab: staged building collapse](https://www.youtube.com/watch?v=Fx-8uCiJIPQ): activate only the struck region first, preserve unaffected sections, and release chunks in controlled stages.
- [RBDLab: breakable constraints and clusters](https://www.youtube.com/watch?v=VdohVzSXHI8): connect adjacent walls, floors and columns with breakable bonds; use stronger intra-cluster bonds and weaker inter-cluster bonds.
- [SideFX Houdini destruction overview](https://www.sidefx.com/docs/houdini/destruction/overview.html): pre-fracture materials separately, tune glue strength, and treat concrete, wood and glass differently.
- [Real-time fracturing in video games](https://link.springer.com/article/10.1007/s11042-022-13049-x): pre-fractured variants can be swapped in and then physically displaced, avoiding expensive full-mesh fracture at impact time.

The uploaded destruction example is the visual target for staged structural failure and coherent debris. Its frame-rate collapse at very high rigid-body counts is also a warning: the game should not attempt to simulate every visible fragment as an independent high-cost body.

## Space and planetary surfaces

- [NASA image and media library](https://images.nasa.gov/): planetary surface, cloud, atmosphere, nebula and deep-space visual references.
- [NASA Earth Observatory](https://earthobservatory.nasa.gov/): real cloud systems, atmospheric scattering, landform scale and day/night lighting.

## Performance references

- [Three.js performance measurements](https://spareilleux.github.io/learn/threejs/08-performance-instancing-batching-lod/): measure CPU and GPU costs; use instancing for repeated geometry and distance-based LOD for detail.
- [Three.js optimization discussion](https://discourse.threejs.org/t/how-can-i-optimise-my-three-js-rendering/42251): preserve frustum culling, avoid merging entire landscapes into one giant mesh, and use instancing and spatial indexes.
- [Three.js performance guide](https://github.com/CloudAI-X/threejs-skills/blob/main/skills/threejs-performance/SKILL.md): profile draw calls, geometry, texture memory and frame time before selecting an optimization.
- [100K procedural rocks, optimized — three.js forum](https://discourse.threejs.org/t/100k-procedural-rocks-brutally-optimized/89578): multi-level LOD, distant shader simplification, precomputed transforms, dirty-buffer uploads and pooling.

## Translation into game systems

1. Landscapes combine broad continental forms with smaller continuous erosion and talus detail. Detail must remain deterministic in world coordinates so chunk borders agree.
2. Roads must reject unsafe gradients, respect waterways and natural barriers, and use cuttings, embankments, retaining walls and switchbacks where terrain requires them.
3. Biome transitions should be driven by geography and moisture, not abrupt palette swaps.
4. Materials need restrained roughness and reflectance variation. Avoid uniformly glossy surfaces and identical albedo across every instance.
5. Buildings should communicate construction: believable wall thickness, roof profiles, openings, trim, structural rhythm and regionally appropriate materials.
6. Named interiors must contain the things their use requires. A technology shop needs product tables and devices; a petrol station needs pumps and a shop counter; a home needs rooms and domestic furniture.
7. Structural destruction should progress through local damage, exposed materials, support loss, cluster release and secondary fracture. Unaffected sections should remain standing until their supports fail.
8. Planet impacts should leave persistent surface marks and ejecta. Ground deformation must update both the visible heightfield and the collision/placement queries.
9. Detail and simulation must be budgeted by distance and device capability. A distant building does not need the same geometry and simulation as a room the player is standing inside. Repeated geometry should be instanced, debris should be pooled, and distant fragments should be simplified or retired.

Reference links are used as visual and technical study material only. No third-party photographs are copied into the project.

## Additional image and production references (December 2026)

These were reviewed as visual references during the latest pass. They are not copied into the game's assets.

- [Stelvio Pass aerial switchbacks](https://www.bocescapes.com/products/boc-stelvio-escape-2026): road geometry follows the slope with repeated hairpins, retaining structures, exposed rock and vegetation transitions.
- [Stelvio Pass high-angle photography](https://www.gettyimages.com/): reference for the relationship between road width, bend radius, rock cuts, guard edges and surrounding terrain.
- [Mexico City pedestrian and traffic street scene](https://www.etc.se/utrikes/dragkamp-om-staden-nar-mexico-city-vaxer): human-scale street density, crosswalks, mixed traffic and sidewalks.
- [Electronics retail store interior — Edion Yokohama](https://www.okamura.co.jp/casestudy/store/240402/): exposed services, bright aisle lighting, display islands, department signage and dense product-specific shelves.
- [Best Buy store floorplan concept](https://www.behance.net/gallery/61759975/Best-Buy-Rebrand): distinct departments, demo areas, customer service, back stock and checkout placement.
- [Hospital lobby interior — Gimpo Woori Hospital](https://www.oplandesign.com/GimpoWooriHospital): public reception, waiting, escalators, upper-level circulation and clear sightlines.
- [Hospital clinical room — St Andrew's Hospital](https://www.mossop.com.au/st-andrews-hospital-eastern-clinic-development-ecd): clinical equipment belongs in treatment rooms rather than generic living-room furniture.
- [NASA planetary and astronomical imagery](https://images.nasa.gov/): surface geology, impact scars, atmospheric layers, nebulae and planetary lighting.
- [Three.js performance guide with measured examples](https://spareilleux.github.io/learn/threejs/08-performance-instancing-batching-lod/): instance repeated props, keep spatial batches small enough to cull, and measure draw calls and triangles rather than merging an entire world into one mesh.
- [Three.js forum optimization discussion](https://discourse.threejs.org/t/how-can-i-optimise-my-three-js-rendering/42251): instancing, LOD, spatial indexing for raycasts, and not rendering objects too far away.
- [Three.js physics and instancing discussion](https://iodiot.github.io/3d-tutorial/part-8-interaction-physics/): keep physics body counts bounded and render repeated dynamic bodies through shared instances.

## Latest implementation notes

- All 17 configured destinations now have an explicit buildHeroCity dispatch branch. Destinations with specialized landmark groups use those builders; the remaining city landmarks are assembled in their destination-specific branch.
- The Grand Canyon Skywalk visitor entrance samples the same terrain height function as the east-rim skywalk instead of assuming sea-level ground.
- The Great Wall beacon watchtower entrance samples the ridge height and follows the local wall tangent, avoiding a flat-world placement on the mountain route.
- Retail footprints are authored in metres and paired with exterior venue scale factors. Additional category-specific floorplans cover transit concourses and market halls, rather than treating them as generic apartments or office rooms.