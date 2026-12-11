# World simulation and visual reference notes

These references guide the next realism and simulation passes. They are reference material, not assets copied into the game.

## Terrain, roads and landscape composition

- [Grand Canyon aerial reference — National Geographic](https://i.natgeofe.com/n/e8d1fcbc-6077-4585-b0a0-74268c8277b3/NationalGeographic_2444015_16x9.jpg?w=1200): broad plateau surfaces, deeply incised branching canyon systems, stratified rock, and a river that follows the lowest terrain.
- [Grand Canyon geological view — ABC Color](https://www.abc.com.py/ciencia/2024/11/29/el-gran-canon-desentranando-la-historia-geologica-de-2-mil-millones-de-anos/): layered sedimentary faces and scale cues for cliffs and river valleys.
- [Julier Pass aerial reference](https://www.gettyimages.com/): switchbacks, valley-following alignment, cut slopes and retaining structures.
- [Procedural road path generation discussion](https://www.reddit.com/r/proceduralgeneration/comments/1gfr2hp/procedural_road_path_generation/): slope-weighted routing and smoothing the heightfield under roads.
- [Terrain-aware procedural roads video](https://www.youtube.com/watch?v=jBjgRP4tObk): deterministic road networks, slope-weighted A*, water avoidance, graded road beds and seamless chunk generation.
- [Procedural world-generation survey](https://www.mdpi.com/2414-4088/1/4/27): spline roads, junction topology and intersection construction.

Implementation principles:
- Treat terrain as the source of truth. Roads, paths, buildings, vegetation, wildlife and landmarks must query the same height and slope functions.
- Penalize steep gradients during route selection. If a route cannot meet a safe grade, use a cut, retaining wall, bridge or tunnel, or reject the route.
- Blend road shoulders into the terrain and keep the same deterministic route function across chunk boundaries.
- Place vegetation and animals by biome, slope, elevation, water distance, road distance and urban exclusion, not just random radius around the player.
- Place landmarks on a terrain-supported footprint. A summit monument needs a flattened summit or an explicit structural foundation, not a tiny cone tip under a large platform.

## Buildings and interiors

- [Apple Store interior reference — TechSpot](https://www.techspot.com/images2/news/ts3_thumbs/2018/08/2018-08-20-ts3_thumbs-0e5.jpg): glass facade, open circulation, repeated timber product tables, device display surfaces and clear sightlines.
- [Apple flagship retail interior — Bloomberg](https://assets.bwbx.io/images/users/iqjWHBFdfxIU/iGLRK1EvFINU/v1/-1x-1.webp): two-level retail volume, demo tables, wall accessories and visible vertical circulation.

Implementation principles:
- Resolve named venue types before generic building archetypes. A technology shop should not fall through to a domestic room layout.
- Give retail interiors purpose-specific fixtures and objects: device tables, demo devices, accessory walls, service counter and storage.
- Keep interior structural layout linked to the building footprint. Damage to the building shell must not leave a pristine, unrelated room behind.
- Doors, stairs, counters and navigation surfaces must use the same coordinate frame and collision bounds.

## Space and planetary scale

- [James Webb imagery overview](https://www.elespectador.com/wp-content/uploads/elespectador/ASZ4HAUTZ5CW3IQTHXMCZFBAFU.jpg): reference for galaxy structure, nebula depth and planetary light.
- [Three.js planet terrain example](https://github.com/Allakazan/threejs-planet-terrain): quad-sphere LOD, worker-built chunks and floating-origin rendering.
- [Floating-origin precision notes](https://inertialref.jonjaques.com/docs/adr/0003-render-coordinates): keep render coordinates close to the camera and rebase large-world positions.
- [Large-world rendering notes](https://doc.babylonjs.com/features/featuresDeepDive/scene/large_world): why float32 precision fails at astronomical distances and why a floating origin is needed.

Implementation principles:
- Scale selection controls the cosmic hierarchy: planetary systems, galaxies, universes and larger structures.
- Flight is full 3D in every direction. Diagonal movement is normalized, and altitude does not silently multiply speed.
- A true astronomical scene eventually needs a floating origin plus camera-relative coordinates; a single float32 scene cannot accurately represent a human-scale object and intergalactic distances at once.
- Keep planetary terrain and orbital representations separate but connected through deterministic scale transitions.

## Destruction and simulation

- [Real-time fracture research paper](https://link.springer.com/article/10.1007/s11042-022-13049-x): impact-centred Voronoi fracture, smaller fragments near the impact and larger pieces farther away.
- [Real-time dynamic fracture paper](https://matthias-research.github.io/pages/publications/fractureSG2013.pdf): why pre-fractured hierarchies are often used for predictable real-time performance.
- [Unreal fracture and clustering tutorial](https://dev.epicgames.com/community/learning/tutorials/k84m/chaos-destruction-fracture-and-clustering): combining fracture patterns and clustering to control debris quality and cost.
- [Compute-shader destruction video](https://www.youtube.com/watch?v=2Ov7Boud89E): GPU-side particle simulation and procedural Voronoi breakup.
- [Procedural destruction discussion](https://www.reddit.com/r/gamedevscreens/comments/1ru3i06/built_a_custom_procedural_destruction_system_in/): structural damage and runtime fracture approaches.

Implementation principles:
- Damage should propagate through structure: remove support, crack connected surfaces, detach chunks, then settle debris.
- Use deterministic fracture seeds, impact-weighted fragment sizes, material-specific break behaviour and a bounded debris budget.
- Reuse pooled bodies and geometries. Do not allocate a new mesh/material for every fragment.
- Persist terrain deformation in the heightfield so later collision and placement queries agree with visible craters.
- Recycle distant debris and cap active simulation work.

## Performance and NPC behaviour

- [Three.js performance measurements](https://spareilleux.github.io/learn/threejs/08-performance-instancing-batching-lod/): draw-call costs, instancing, batching and tiled culling.
- [Three.js InstancedMesh documentation](https://threejs.org/docs/pages/InstancedMesh.html): update buffers and bounding volumes after changing instance transforms.
- [Three.js disposal guide](https://threejs.org/manual/pages/how-to-dispose-of-objects.html): explicitly release unused GPU resources and avoid disposing shared assets still in use.
- [10,000-car Three.js optimization discussion](https://www.reddit.com/r/threejs/comments/1vqx7zq/10000_cars_in_threejs_what_got_me_from_20_to_40/): pooled vehicle classes, chunked instances, static transforms and draw-call reduction.
- [Instanced skinned-character optimization discussion](https://www.reddit.com/r/threejs/comments/1hw39vs): distance-based animation updates, LOD and visibility-aware bone work.
- [NPC schedule architecture](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter36_Breathing_Life_into_Your_Background_Characters.pdf): data-driven schedules, task actions and lightweight state machines.
- [NPC schedule and needs discussion](https://www.reddit.com/r/gamedev/comments/irkqdu): utility scoring and needs-driven behaviour.
- [NPC cross-map routine discussion](https://www.reddit.com/r/godot/comments/1wg98km/how_our_npcs_walk_between_maps_that_arent_even/): off-screen schedule simulation and catch-up rather than continuously simulating every distant NPC.

Implementation principles:
- Optimize draw calls and visibility before chasing polygon count alone. Use instancing for repeated assets, tile large instance sets for useful culling, and LOD for distant geometry.
- Keep static transforms static. Update only changed instance ranges where possible.
- Use distance-tiered simulation: full AI nearby, simplified schedule/state updates at medium distance, and abstract catch-up for distant NPCs.
- NPC tasks should have destinations and actions. A parked car, petrol station, shop and building entrance should be linked by reachable paths and explicit interaction points.
- Track renderer draw calls, triangles, geometry and texture counts during profiling; dispose resources only when their ownership ends.


## Implemented controls and simulation hooks

- God Mode desktop spawner: F1 human, F2 tree, F3 car, F4 meteorite/boulder, F5 aircraft.
- Cosmic scale tiers are selected with the existing player-size control: planetary, galaxy, universe and hypercosmos.
- Space flight uses W/A/S/D plus Q/E for vertical movement; the camera direction supports diagonal and arbitrary 3D flight.
- God Mode shockwaves add persistent crater records, refresh nearby streamed terrain chunks and update subsequent ground-height queries.
- Nearby pedestrians can choose supported shop, café, office, house, chalet, garage and restaurant entrances, walk to the portal, remain inside for a visit interval, and leave again.


## VR-first implementation requirements

- [Meta locomotion comfort and usability](https://developers.meta.com/vr/design/locomotion-comfort-usability/): comfortable acceleration, seated support, predictable movement, snap turning and visual comfort cues.
- [Meta locomotion best practices](https://developers.meta.com/vr/design/locomotion-best-practices/): teleport and snap-turn alternatives, restrained acceleration and configurable comfort assistance.
- [Meta WebXR performance optimization](https://developers.meta.com/vr/documentation/web/webxr-perf/): measure on-device frame time, tune foveation and framebuffer scale, and use multiview where supported.

Implementation principles:
- Treat the headset frame budget as a hard requirement. The default headset profile targets a stable 72–90 Hz range before adding optional visual effects.
- Use fixed foveation as a measured quality/performance control, not a permanent maximum-blur setting. Increase it only when headset frame time needs help.
- Keep a comfort vignette available during high-speed artificial movement, with snap turning and smooth turning as user-selectable options.
- The same world, physics, God Mode tools and NPC behaviours must be usable from desktop controls. Desktop is a supported control surface, not a separate simulation.
- Planet impact damage deforms the sphere geometry itself and adds a crater rim/ejecta layer. A thrown planet is a pooled sphere body and uses the same impact query as meteorites.
- Interior visitors use task routes to approach object-adjacent positions, perform a short browse/service/checkout/exercise/eating interaction, and then continue to their next task. Named venues use routes tied to their actual fixture layout; other interiors receive a generic circulation route.
