# TerraEarth

A browser game where you can fly around a procedural Earth, visit cities, mess about in the countryside, and eventually head out into space. It's still a work in progress, so expect the odd weird bit.

## Play

TerraEarth is hosted on Vercel. The first time, import the repository using the button below. Vercel will build it and give you a public URL.

[**Deploy TerraEarth to Vercel**](https://vercel.com/new/import?s=https%3A%2F%2Fgithub.com%2Fmadrinth0%2FTerraEarth)

After that, pushes to the connected GitHub repository deploy automatically.

## What can you do?

- Fly around a streamed world with different biomes, roads, mountains and coastlines.
- Visit detailed cities, landmarks and buildings.
- Find wildlife, traffic and crowds going about their day.
- Take off from Earth and explore planets, stars, galaxies and more.
- Play on desktop or use a WebXR browser on a supported headset.

## Run it yourself

You'll need Node.js and npm.

```bash
git clone https://github.com/madrinth0/TerraEarth.git
cd TerraEarth
npm install
npm run dev
```

Vite will print the local address in your terminal.

For a production build:

```bash
npm run build
npm run preview
```

## VR

Open your Vercel deployment in a WebXR-compatible browser on your headset. VR needs HTTPS and browser/device support.

## Performance check

`npm run perf` renders eight fixed views and prints draw calls, triangles and simulation time for each. It fails if a view goes over the Quest 3 budget. Setup notes are at the top of [`scripts/perf-probe.mjs`](scripts/perf-probe.mjs).

How the renderer stays inside that budget:

- City buildings are merged per district, with windows, frames and room interiors drawn by one shared façade shader (`cityArchitecture.ts`, `facadeAtlas.ts`, `urbanShader.ts`).
- Instances are culled and swapped to simpler models by distance (`instanceLod.ts`), and static props are batched (`staticBatcher.ts`).
- Fog and colour grading are part of every material (`renderCore.ts`), so they cost no extra pass and look the same in VR.
- Bloom is a desktop post pass (`postPipeline.ts`). Headsets skip it and use glow sprites on street lamps instead.

## Credits

The Earth seen from space uses public NASA Blue Marble, Black Marble and topography imagery, as packaged by the [three-globe](https://github.com/vasturiano/three-globe) examples (MIT).

## Source

[GitHub repository](https://github.com/madrinth0/TerraEarth)
