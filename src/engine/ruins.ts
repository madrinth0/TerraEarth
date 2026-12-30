import * as THREE from 'three';
import { dye, join } from './skin';

/** One surface of a building as it stood before it was hit. */
export interface SkinPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
  tint?: THREE.Color;
  /** Built for this ruin alone, so it is thrown away with it. */
  owned?: boolean;
}

export interface Grid {
  minX: number; minY: number; minZ: number;
  nx: number; ny: number; nz: number;
  cellW: number; cellH: number; cellD: number;
}

const CUT_PARS = /* glsl */ `
uniform sampler3D tfCut;
uniform vec3 tfCutMin, tfCutSize;
varying vec3 vTfCut;
`;

/** Makes a copy of any surface that disappears where the building has been broken away. */
function cuttable(source: THREE.Material, matrix: THREE.Matrix4, cut: THREE.Data3DTexture, grid: Grid, tint?: THREE.Color): THREE.Material {
  const material = source.clone() as THREE.MeshStandardMaterial;
  // Three's own copy forgets these, and with them the colours of each building.
  material.defines = { ...(source as THREE.MeshStandardMaterial).defines };
  if (tint) material.color?.multiply(tint);
  material.side = THREE.DoubleSide;
  material.shadowSide = THREE.FrontSide;
  material.visible = true;
  const uniforms = {
    tfCut: { value: cut },
    tfCutMin: { value: new THREE.Vector3(grid.minX, grid.minY, grid.minZ) },
    tfCutSize: { value: new THREE.Vector3(grid.nx * grid.cellW, grid.ny * grid.cellH, grid.nz * grid.cellD) },
    tfCutSpace: { value: matrix },
  };
  material.customProgramCacheKey = () => `${source.customProgramCacheKey()}/cut`;
  material.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 tfCutSpace;\nvarying vec3 vTfCut;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTfCut = ( tfCutSpace * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CUT_PARS}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  float tfWhole = texture( tfCut, ( vTfCut - tfCutMin ) / tfCutSize ).r;
  if ( tfWhole < 0.98 ) {
    // Masonry breaks along its courses, so the edge is torn in blocks over a slower wander.
    vec3 course = floor( vTfCut * vec3( 1.7, 3.2, 1.7 ) + vec3( 0.0, 0.0, 0.37 ) );
    float block = fract( sin( dot( course, vec3( 12.99, 78.23, 37.72 ) ) ) * 43758.55 );
    float wander = sin( vTfCut.x * 1.3 + sin( vTfCut.y * 1.9 ) ) * sin( vTfCut.z * 1.6 + vTfCut.y * 0.8 );
    if ( tfWhole + ( block - 0.5 ) * 0.2 + wander * 0.13 < 0.5 ) discard;
  }`)
      .replace('#include <lights_physical_fragment>', `if ( ! gl_FrontFacing ) {
    diffuseColor.rgb = vec3( 0.33, 0.31, 0.29 );
    totalEmissiveRadiance *= 0.0;
    metalnessFactor = 0.0;
    roughnessFactor = 0.95;
  }
  diffuseColor.rgb *= mix( 0.3, 1.0, smoothstep( 0.45, 0.97, tfWhole ) );
  #include <lights_physical_fragment>`);
  };
  return material;
}

/** A building's own surfaces with holes cut in them; `grid` says where, one texel per cell. */
export class RuinSkin {
  readonly group = new THREE.Group();
  private readonly texels: Uint8Array;
  private readonly cut: THREE.Data3DTexture;
  private readonly materials: THREE.Material[] = [];

  constructor(private readonly parts: SkinPart[], grid: Grid) {
    this.group.name = 'Ruin';
    this.texels = new Uint8Array(grid.nx * grid.ny * grid.nz).fill(255);
    // The grid runs x, z, y in memory and the texture x, y, z, so `show` turns it round.
    this.cut = new THREE.Data3DTexture(this.texels, grid.nx, grid.ny, grid.nz);
    this.cut.format = THREE.RedFormat;
    this.cut.minFilter = this.cut.magFilter = THREE.LinearFilter;
    this.cut.unpackAlignment = 1;
    this.cut.needsUpdate = true;
    for (const part of parts) {
      const material = cuttable(part.material, part.matrix, this.cut, grid, part.tint);
      this.materials.push(material);
      const mesh = new THREE.Mesh(part.geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(part.matrix);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.raycast = () => {};
      mesh.userData.nonDestructibleBuilding = true;
      this.group.add(mesh);
    }
  }

  /** Leaves standing only the cells for which `kept` is true. */
  show(grid: Grid, kept: (index: number) => boolean): void {
    const { nx, ny, nz } = grid;
    for (let iy = 0; iy < ny; iy++) for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      this.texels[(iz * ny + iy) * nx + ix] = kept((iy * nz + iz) * nx + ix) ? 255 : 0;
    }
    this.cut.needsUpdate = true;
  }

  /** The same surfaces for a piece that has come loose; it shares the geometry, so the original owns that. */
  twin(grid: Grid): RuinSkin {
    return new RuinSkin(this.parts.map((part) => ({ ...part, owned: false })), grid);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.cut.dispose();
    for (const material of this.materials) material.dispose();
    for (const part of this.parts) if (part.owned) part.geometry.dispose();
  }
}

const noise = (a: number, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** What a hole opens onto: one storey of a unit cell, with broken floors, columns, partitions and bent bars. `plain` leaves out what cannot be made out from across a street. */
export function storeyGeometry(plain = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, torn = 0) => {
    const g = new THREE.BoxGeometry(w, h, d, torn && !plain ? 5 : 1, 1, torn && !plain ? 5 : 1);
    const p = g.attributes.position;
    if (torn) for (let i = 0; i < p.count; i++) {
      const k = Math.round((p.getX(i) + 1) * 40) * 13 + Math.round((p.getZ(i) + 1) * 40);
      p.setXYZ(i, p.getX(i) + (noise(k, 1) - 0.5) * torn, p.getY(i) + (noise(k, 2) - 0.5) * torn * 0.12, p.getZ(i) + (noise(k, 3) - 0.5) * torn);
    }
    g.translate(x, y, z);
    g.computeVertexNormals();
    parts.push(dye(g, color));
  };
  box(0.98, 0.075, 0.98, 0, -0.46, 0, '#a9a49a', 0.1);
  box(0.98, 0.03, 0.98, 0, 0.44, 0, '#d2cec4', 0.1);
  for (const [x, z] of [[-0.41, -0.41], [0.41, 0.41]]) box(0.09, 0.9, 0.09, x, 0, z, '#98938a');
  box(0.4, 0.86, 0.03, -0.24, 0, 0.08, '#cdbfa6');
  box(0.03, 0.5, 0.42, 0.16, -0.2, -0.24, '#b9c0bd');
  if (plain) return join(parts);
  for (let i = 0; i < 7; i++) {
    const size = 0.04 + noise(i, 4) * 0.07;
    box(size, size * 0.5, size * 1.3, noise(i, 5) * 0.8 - 0.4, -0.4, noise(i, 6) * 0.8 - 0.4, ['#8f8a80', '#b5aea1', '#7c5a48'][i % 3]);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + noise(i, 7), out = 0.46, x = Math.cos(a) * out, z = Math.sin(a) * out;
    const bend = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x * 0.85, -0.46, z * 0.85),
      new THREE.Vector3(x * 1.15, -0.46, z * 1.15),
      new THREE.Vector3(x * 1.2 + (noise(i, 8) - 0.5) * 0.1, -0.46 - 0.05 - noise(i, 9) * 0.1, z * 1.2)
    );
    parts.push(dye(new THREE.TubeGeometry(bend, 3, 0.0045, 3).toNonIndexed(), '#6b4a35'));
  }
  return join(parts);
}

/** A heap of broken floors, one unit across and one high at the middle. */
export function rubbleHeapGeometry(): THREE.BufferGeometry {
  const mound = new THREE.RingGeometry(0.01, 0.62, 36, 10).rotateX(-Math.PI / 2);
  const p = mound.attributes.position;
  const rise = (x: number, z: number) => {
    const r = Math.hypot(x, z) / 0.62, lump = Math.sin(x * 19 + 2) * Math.sin(z * 23) * 0.12 + Math.sin(x * 41) * Math.sin(z * 37 + 1) * 0.07;
    return Math.max(0, Math.pow(Math.max(0, 1 - r), 0.8) * (0.86 + lump * 2)) - 0.01;
  };
  for (let i = 0; i < p.count; i++) p.setY(i, rise(p.getX(i), p.getZ(i)));
  mound.computeVertexNormals();
  const parts = [dye(mound, '#8d877c')];
  for (let i = 0; i < 90; i++) {
    const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 90) * 0.6, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const long = 0.03 + noise(i, 1) ** 2 * 0.13, kind = i % 5;
    const piece = kind === 0 ? new THREE.BoxGeometry(long * 0.16, long * 0.1, long * 2) : new THREE.BoxGeometry(long, long * (0.12 + noise(i, 2) * 0.3), long * (0.6 + noise(i, 3) * 0.7));
    piece.rotateX((noise(i, 4) - 0.5) * 1.7).rotateZ((noise(i, 5) - 0.5) * 1.7).rotateY(noise(i, 6) * 6.3);
    piece.translate(x, rise(x, z) + long * 0.1, z);
    parts.push(dye(piece, ['#a8a297', '#8f897d', '#c1bbaf', '#7d6455', '#9a958b'][i % 5]));
  }
  return join(parts);
}
