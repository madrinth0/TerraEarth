import * as THREE from 'three';
import { archedWall, assemble, lathe } from './landmarkForms';
import type { ProceduralTextureBundle } from './proceduralTextures';
import { fbm } from './rockForms';
import type { UrbanShaderUniforms } from './urbanShader';

/** Signature landmarks and the centrepieces of ordinary cities. Each material is one mesh, however many parts it has. */

type Parts = THREE.BufferGeometry[];
type At = readonly [number, number, number];

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One mesh whose texture runs at the same size over every part. */
function mesh(parts: Parts, material: THREE.Material, metres = 9, shadow = true): THREE.Mesh {
  const geometry = assemble(parts), at = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
  for (let i = 0; i < at.count; i++) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    if (y > x && y > z) uv.setXY(i, at.getX(i) / metres, at.getZ(i) / metres);
    else uv.setXY(i, (x > z ? at.getZ(i) : at.getX(i)) / metres, at.getY(i) / metres);
  }
  const out = new THREE.Mesh(geometry, material);
  out.castShadow = shadow;
  out.receiveShadow = shadow;
  return out;
}

/** Square bars between points, without end caps. */
class Truss {
  private readonly at: number[] = [];
  private readonly normal: number[] = [];

  bar(a: At, b: At, width: number): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new THREE.Vector3(0, Math.abs(d.y) > 0.9 ? 0 : 1, Math.abs(d.y) > 0.9 ? 1 : 0).cross(d).normalize(), v = d.clone().cross(u), h = width / 2;
    const corner = (p: At, i: number): At => {
      const s = i === 1 || i === 2 ? h : -h, t = i > 1 ? h : -h;
      return [p[0] + u.x * s + v.x * t, p[1] + u.y * s + v.y * t, p[2] + u.z * s + v.z * t];
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, n = [v, u, v, u][i], sign = i === 0 || i === 3 ? -1 : 1;
      for (const p of [corner(a, i), corner(a, j), corner(b, j), corner(a, i), corner(b, j), corner(b, i)]) {
        this.at.push(...p);
        this.normal.push(n.x * sign, n.y * sign, n.z * sign);
      }
    }
  }

  finish(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((this.at.length / 3) * 2), 2));
    return g;
  }
}

/** Pane with a pointed head, facing +Z. */
function lancet(x: number, y: number, w: number, h: number, z: number): THREE.BufferGeometry {
  const s = w / 2, k = y + h - w * 0.8;
  return new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(x - s, y), new THREE.Vector2(x + s, y), new THREE.Vector2(x + s, k), new THREE.Vector2(x, y + h), new THREE.Vector2(x - s, k)])).translate(0, 0, z);
}

/** Ridge roof along Z with its gables closed. */
function gable(width: number, rise: number, length: number, y: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, rise)]), { depth: length, bevelEnabled: false }).translate(0, y, -length / 2);
}

/** Four-sided spire or hipped roof: half widths at foot and head. */
function hip(foot: number, head: number, height: number, y: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(head * Math.SQRT2, foot * Math.SQRT2, height, 4, 1).rotateY(Math.PI / 4).translate(0, y + height / 2, 0);
}

function onFourSides(into: Parts, make: () => Parts): void {
  for (let side = 0; side < 4; side++) for (const part of make()) into.push(part.rotateY((side * Math.PI) / 2));
}

const stone = (t: ProceduralTextureBundle, color: string) => new THREE.MeshStandardMaterial({ map: t.stuccoWall, normalMap: t.stuccoWallNormal, normalScale: new THREE.Vector2(0.45, 0.45), color, roughness: 0.88 });
const metal = (t: ProceduralTextureBundle, color: string, roughness: number, metalness: number) => new THREE.MeshStandardMaterial({ map: t.metal, color, roughness, metalness });
const pane = () => new THREE.MeshStandardMaterial({ color: '#27313b', roughness: 0.22, metalness: 0.35 });

/** The iron tower: four trussed legs that lean together, arches between their feet and three platforms. */
export function buildEiffelTower(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group(), iron = new Truss(), decks: Parts = [], feet: Parts = [];
  const first = 48, second = 98, top = 246;
  const mix = THREE.MathUtils.lerp;
  /** Middle of a leg from the tower's axis, and half the leg's own thickness. */
  const lean = (y: number) => (y < first ? mix(38, 24.5, (y / first) ** 0.88) : y < second ? mix(24.5, 11.4, ((y - first) / (second - first)) ** 0.8) : mix(5.6, 1.5, ((y - second) / (top - second)) ** 0.62));
  const thick = (y: number) => (y < first ? mix(6.8, 5, y / first) : y < second ? mix(5, 3.2, (y - first) / (second - first)) : lean(y));
  const frame = (y: number, sx: number, sz: number): At[] => {
    const c = lean(y), t = thick(y);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [sx * c + a * t, y, sz * c + b * t] as const);
  };
  const run = (levels: number[], sx: number, sz: number, chord: number, brace: number) => {
    for (let i = 0; i + 1 < levels.length; i++) {
      const a = frame(levels[i], sx, sz), b = frame(levels[i + 1], sx, sz);
      for (let k = 0; k < 4; k++) {
        const n = (k + 1) % 4;
        iron.bar(a[k], b[k], chord);
        iron.bar(a[k], b[n], brace);
        iron.bar(a[n], b[k], brace);
        iron.bar(b[k], b[n], brace);
      }
    }
  };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    run([3, 14, 25, 36, 46], sx, sz, 1.5, 0.62);
    run([52, 62, 72, 82, 91, 97], sx, sz, 1.2, 0.5);
    feet.push(hip(9.6, 8.6, 5, -1).translate(sx * 38, 0, sz * 38));
  }
  // Above the second platform the four legs are one mast.
  run([99, 111, 123, 135, 147, 159, 171, 183, 195, 207, 219, 231, top], 0, 0, 1.15, 0.46);
  // Arches spring from the inner edge of each leg and follow the lean of the face.
  const reach = lean(8) - thick(8) + 1.2;
  for (let side = 0; side < 4; side++) {
    const rib = (radius: number, crown: number, i: number): At => {
      const a = (i / 22) * Math.PI, y = 8 + Math.sin(a) * crown, x = Math.cos(a) * radius, z = lean(y) + thick(y) - 0.4;
      return [[x, y, z], [z, y, -x], [-x, y, -z], [-z, y, x]][side] as unknown as At;
    };
    for (let i = 0; i < 22; i++) {
      iron.bar(rib(reach, 34, i), rib(reach, 34, i + 1), 1.3);
      iron.bar(rib(reach + 1.6, 37.4, i), rib(reach + 1.6, 37.4, i + 1), 0.9);
      iron.bar(rib(reach, 34, i), rib(reach + 1.6, 37.4, i + 1), 0.4);
      iron.bar(rib(reach + 1.6, 37.4, i), rib(reach, 34, i + 1), 0.4);
    }
  }
  // Platforms are frames round an open middle, with an arcaded gallery and a rail.
  const platform = (y: number, half: number, depth: number, height: number) => onFourSides(decks, () => {
    const parts = [box(half * 2, height, depth, 0, y, half - depth / 2), box(half * 2 + 1.6, 0.5, 1.4, 0, y + height / 2, half + 0.2), box(half * 2 + 1.6, 0.18, 0.18, 0, y + height / 2 + 1.6, half + 0.7), box(half * 2 + 1, 0.6, 1, 0, y - height / 2, half + 0.1)];
    const posts = Math.round(half / 1.6);
    for (let i = 0; i <= posts; i++) parts.push(box(0.26, height + 1.7, 0.5, (i / posts - 0.5) * half * 2, y + 0.7, half + 0.3));
    return parts;
  });
  platform(first, 31.5, 9, 4.4);
  platform(second, 16, 5.4, 3.6);
  decks.push(box(27, 0.7, 27, 0, second - 1.6, 0), box(9.6, 1.2, 9.6, 0, top, 0), box(7.6, 4.6, 7.6, 0, top + 2.8, 0), box(9, 0.6, 9, 0, top + 5.2, 0), lathe([[3.4, 0], [3.2, 2.4], [2, 4.4], [0.9, 6], [0.7, 14], [0.32, 15], [0.22, 34]], 10).translate(0, top + 5.4, 0));
  const paint = metal(textures, '#a88f77', 0.66, 0.12);
  g.add(mesh([iron.finish(), ...decks], paint, 7), mesh(feet, stone(textures, '#c9bfae')));
  return g;
}

/** A standing or striding figure in stone, about two metres tall before scaling. */
function figure(x: number, y: number, z: number, size: number, turn: number, arm: number): Parts {
  const parts = [new THREE.CapsuleGeometry(0.34, 1, 3, 7).scale(1, 1, 0.8).translate(0, 0.9, 0), new THREE.SphereGeometry(0.21, 7, 6).translate(0, 1.95, 0.06), new THREE.CapsuleGeometry(0.1, 0.75, 2, 5).translate(0, 0.42, 0).rotateZ(arm).translate(0.26, 1.45, 0.08), new THREE.CapsuleGeometry(0.11, 0.7, 2, 5).translate(0, -0.35, 0).rotateZ(-0.5).translate(-0.3, 1.5, 0.12)];
  return parts.map((p) => p.scale(size, size, size).rotateY(turn).translate(x, y, z));
}

/** Napoleon's arch: a great vault crossed by a lesser one, sculpture on the piers, frieze, cornice and attic. */
export function buildArcDeTriomphe(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group(), pale: Parts = [], relief: Parts = [], shade: Parts = [];
  const half = 22.4, deep = 11, vault = 7.3, top = 40, spring = 21.4;
  pale.push(box(58, 0.5, 34, 0, 0.25, 0), box(54, 0.5, 30, 0, 0.7, 0));
  // Each pier pair carries the lesser vault; the great vault's crown closes the middle.
  const pier = new THREE.Shape([new THREE.Vector2(-deep, 0), new THREE.Vector2(-4.2, 0), new THREE.Vector2(-4.2, 14.4)]);
  pier.absarc(0, 14.4, 4.2, Math.PI, 0, true);
  pier.lineTo(4.2, 0);
  for (const [x, y] of [[deep, 0], [deep, top], [-deep, top]]) pier.lineTo(x, y);
  const crown = new THREE.Shape([new THREE.Vector2(-vault, spring), new THREE.Vector2(-vault, top), new THREE.Vector2(vault, top), new THREE.Vector2(vault, spring)]);
  crown.absarc(0, spring, vault, 0, Math.PI, false);
  for (const s of [-1, 1]) pale.push(new THREE.ExtrudeGeometry(pier, { depth: half - vault, bevelEnabled: false, curveSegments: 14 }).rotateY(Math.PI / 2).translate(s > 0 ? vault : -half, 0.9, 0));
  pale.push(new THREE.ExtrudeGeometry(crown, { depth: deep * 2, bevelEnabled: false, curveSegments: 20 }).translate(0, 0.9, -deep));
  const rand = random(1836);
  for (const turn of [0, Math.PI]) {
    const put = (into: Parts, ...parts: Parts) => into.push(...parts.map((p) => p.rotateY(turn)));
    // Voussoirs and keystone of the great arch.
    for (let i = 0; i <= 14; i++) put(pale, box(1.9, 1.35, 0.5, vault + 0.95, 0, 0).rotateZ((i / 14) * Math.PI).translate(0, spring + 0.9, deep + 0.1));
    put(relief, box(2, 3.6, 1.3, 0, spring + vault + 2, deep + 0.5));
    for (const s of [-1, 1]) {
      put(pale, box(vault * 0.62, 0.9, 0.9, s * (vault + 1.4), spring + 0.6, deep + 0.25));
      const x = s * 15;
      put(pale, box(11.4, 3.4, 2.6, x, 2.6, deep + 1), box(12.2, 0.6, 3.2, x, 4.5, deep + 1.1));
      // The groups: a crowd that climbs to one winged figure.
      for (let i = 0; i < 9; i++) {
        const row = i < 5 ? 0 : 1, across = row ? (i - 6.5) * 2 : (i - 2) * 1.9;
        put(relief, ...figure(x + across, 4.8 + row * 2.9, deep + 1.5 - row * 0.55, 1.75 + rand() * 0.35, (rand() - 0.5) * 1.6, (rand() - 0.5) * 2.4));
      }
      put(relief, ...figure(x, 11, deep + 0.8, 2.3, 0.2 * s, 0.4), new THREE.SphereGeometry(1, 8, 6).scale(2.6, 0.55, 0.3).rotateZ(0.7).translate(x + 1.9, 15, deep + 0.4), new THREE.SphereGeometry(1, 8, 6).scale(2.6, 0.55, 0.3).rotateZ(-0.7).translate(x - 1.9, 15, deep + 0.4));
      // Framed battle scene above.
      put(shade, box(9.4, 5, 0.3, x, 23.6, deep + 0.02));
      for (const y of [20.9, 26.3]) put(pale, box(10.4, 0.5, 0.7, x, y, deep + 0.2));
      for (const e of [-1, 1]) put(pale, box(0.5, 5.9, 0.7, x + e * 4.95, 23.6, deep + 0.2));
      for (let i = 0; i < 6; i++) put(relief, ...figure(x - 3.7 + i * 1.48, 21.3, deep + 0.25, 1.6 + rand() * 0.4, (rand() - 0.5) * 2, (rand() - 0.5) * 2.6));
    }
  }
  // Entablature: architrave, frieze of a marching column, dentils and a deep cornice; then the attic with its shields.
  const around = (y: number, h: number, out: number) => box(half * 2 + out * 2, h, deep * 2 + out * 2, 0, y, 0);
  shade.push(around(33.4, 3, 0.12));
  pale.push(around(31.2, 0.7, 0.7), around(35.4, 0.6, 0.6), around(37.2, 0.9, 2), around(38, 0.7, 2.5), around(43.4, 9.6, -0.6), around(48.4, 0.9, 0.5), around(49.6, 1.6, -0.2));
  onLongSides((x, z, turn) => {
    relief.push(...[new THREE.CapsuleGeometry(0.32, 1.3, 2, 5).translate(0, 33.3, 0), new THREE.SphereGeometry(0.24, 6, 4).translate(0, 34.5, 0)].map((p) => p.translate(x, 0, z)));
    pale.push(box(0.6, 0.7, 0.9, 0, 36.4, 0).rotateY(turn).translate(x, 0, z));
  }, half, deep + 0.35, 1.5);
  onLongSides((x, z, turn) => relief.push(new THREE.CylinderGeometry(1.25, 1.25, 0.4, 10).rotateX(Math.PI / 2).rotateY(turn).translate(x, 43.6, z), box(1, 7.6, 0.5, 2.2, 43.4, 0).rotateY(turn).translate(x, 0, z)), half - 0.6, deep - 0.45, 4.4);
  const flame = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.3, 16), new THREE.MeshStandardMaterial({ color: '#453f37', roughness: 0.55, metalness: 0.65 }));
  flame.position.y = 1.05;
  g.add(mesh(pale, stone(textures, '#e5dccb')), mesh(relief, stone(textures, '#cfc4ae'), 5), mesh(shade, stone(textures, '#a89c86')), flame);
  return g;

  function onLongSides(put: (x: number, z: number, turn: number) => void, w: number, d: number, step: number): void {
    for (const [length, across, turn] of [[w, d, 0], [d, w, Math.PI / 2]]) {
      const count = Math.floor((length * 2) / step);
      for (const s of [-1, 1]) for (let i = 0; i < count; i++) {
        const along = ((i + 0.5) / count - 0.5) * length * 2;
        put(turn ? s * across : along, turn ? along : s * across, turn);
      }
    }
  }
}

/** Elizabeth Tower and the river range of the palace, all ribs, lancets and pinnacles. */
export function buildWestminster(textures: ProceduralTextureBundle, dial: THREE.Material): THREE.Group {
  const g = new THREE.Group(), body: Parts = [], trim: Parts = [], glass: Parts = [], slate: Parts = [], gilt: Parts = [];
  const pinnacle = (x: number, y: number, z: number, size = 1) => {
    trim.push(box(1.1 * size, 3 * size, 1.1 * size, x, y + 1.5 * size, z), hip(0.7 * size, 0.04, 4 * size, y + 3 * size).translate(x, 0, z));
    gilt.push(new THREE.SphereGeometry(0.24 * size, 6, 4).translate(x, y + 7.1 * size, z));
  };
  // The tower's shaft, seven panelled storeys between octagonal corner buttresses.
  const h = 7.6;
  body.push(box(h * 2, 78, h * 2, 0, 39, 0));
  trim.push(box(19, 3, 19, 0, 1.5, 0), box(18, 1, 18, 0, 3.6, 0));
  for (const x of [-h, h]) for (const z of [-h, h]) body.push(new THREE.CylinderGeometry(1.5, 1.7, 80, 8).translate(x, 40, z));
  onFourSides(trim, () => {
    const parts: Parts = [];
    for (let i = 0; i < 9; i++) parts.push(box(0.4, 70, 0.5, -5.6 + i * 1.4, 41, h + 0.15));
    for (let storey = 0; storey <= 7; storey++) parts.push(box(16.4, 0.7, 0.9, 0, 6 + storey * 10, h + 0.2));
    return parts;
  });
  onFourSides(glass, () => Array.from({ length: 28 }, (_, i) => lancet([-4.9, -2.1, 2.1, 4.9][i % 4], 8.4 + Math.floor(i / 4) * 10, 0.85, 6.4, h + 0.06)));
  // Clock stage, stepped out over a row of brackets.
  trim.push(hip(8.2, 9.6, 2.6, 76), box(20.4, 1, 20.4, 0, 97.6, 0), box(19.6, 0.8, 19.6, 0, 79, 0));
  body.push(box(18.6, 19, 18.6, 0, 88, 0));
  onFourSides(trim, () => [...[-8.6, 8.6].map((x) => box(1.6, 19, 1, x, 88, 9.4)), box(16, 1.6, 0.9, 0, 80.6, 9.4), ...Array.from({ length: 12 }, (_, i) => box(0.7, 1.5, 0.8, -8.2 + i * 1.49, 96.2, 9.5))]);
  onFourSides(gilt, () => [new THREE.TorusGeometry(6.5, 0.36, 6, 36).translate(0, 88, 9.5), ...[-1, 1].flatMap((s) => [box(0.3, 14, 0.3, s * 7, 88, 9.45), box(14.3, 0.3, 0.3, 0, 88 + s * 7, 9.45)]), ...[0, 1, 2, 3].map((i) => new THREE.TorusGeometry(0.9, 0.14, 4, 10).translate(i % 2 ? 5.6 : -5.6, i > 1 ? 93.6 : 82.4, 9.45))]);
  for (let side = 0; side < 4; side++) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(6.3, 40), dial);
    face.rotation.y = (side * Math.PI) / 2;
    face.position.set(0, 88, 0).add(new THREE.Vector3(0, 0, 9.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), face.rotation.y));
    g.add(face);
  }
  // Belfry arcade, cast-iron roof with rows of gablets, gilded lantern, spire.
  glass.push(box(13, 8, 13, 0, 102, 0));
  onFourSides(trim, () => [archedWall(16.4, 8.4, 1, Array.from({ length: 7 }, (_, i) => ({ x: -6.6 + i * 2.2, y: 0.8, width: 1.5, height: 6.2 }))).translate(0, 98, 8.2)]);
  trim.push(box(17.8, 0.8, 17.8, 0, 106.6, 0));
  for (const x of [-9, 9]) for (const z of [-9, 9]) pinnacle(x, 98, z, 1.5);
  slate.push(hip(8.6, 4.2, 15, 107), hip(3.6, 0.14, 17, 128.6));
  onFourSides(gilt, () => [0, 1, 2].flatMap((row) => Array.from({ length: 4 - row }, (_, i) => new THREE.ConeGeometry(0.75, 2, 4).translate((i - (3 - row) / 2) * 2.7, 110 + row * 4.2, 8.1 - row * 1.25))));
  gilt.push(box(9.2, 0.7, 9.2, 0, 122.2, 0), box(8.6, 0.6, 8.6, 0, 128.4, 0), new THREE.CylinderGeometry(0.12, 0.2, 5, 6).translate(0, 148, 0), new THREE.SphereGeometry(0.6, 8, 6).translate(0, 148.6, 0), box(2.2, 0.24, 0.24, 0, 149.8, 0));
  onFourSides(gilt, () => Array.from({ length: 6 }, (_, i) => box(0.42, 5.6, 0.42, -3.75 + i * 1.5, 125.2, 3.75)));
  slate.push(box(6.4, 5.4, 6.4, 0, 125.2, 0));

  // The long range: three storeys of traceried windows between buttresses that end in pinnacles.
  const west = -96, east = -8, middle = (west + east) / 2, long = east - west, bays = 11, bay = long / bays;
  body.push(box(long, 24, 26, middle, 12, 0));
  slate.push(gable(22, 9, long - 1, 24.6).rotateY(Math.PI / 2).translate(middle, 0, 0));
  for (const s of [-1, 1]) {
    const z = s * 13;
    for (const [y, height] of [[0.8, 1.6], [8.4, 0.6], [16.6, 0.6], [24.2, 0.9]]) trim.push(box(long + 0.8, height, 0.8, middle, y, z));
    for (let b = 0; b <= bays; b++) {
      const x = west + b * bay;
      trim.push(new THREE.CylinderGeometry(0.85, 1.15, 25.6, 6).translate(x, 12.8, z + s * 0.4));
      pinnacle(x, 25.4, z + s * 0.4, 1.1);
      if (b === bays) continue;
      for (const [y, height] of [[2.4, 5.2], [9.4, 6.4], [17.6, 5.6]]) {
        for (let w = 0; w < 3; w++) glass.push(lancet((w - 1) * 1.75, y, 1.4, height, 13.06).rotateY(s > 0 ? 0 : Math.PI).translate(x + bay / 2, 0, 0));
        trim.push(box(5.4, 0.26, 0.4, x + bay / 2, y + height * 0.55, z + s * 0.06));
      }
      for (let m = 0; m < 4; m++) trim.push(box(0.9, 1.2, 0.5, x + (m + 0.5) * (bay / 4), 25.2, z));
    }
  }
  // Square tower that ends the range.
  body.push(box(17, 62, 17, west - 6, 31, 0));
  onFourSidesAt(west - 6, trim, () => [12, 26, 40, 54, 62].map((y) => box(18, 0.8, 0.9, 0, y, 8.6)));
  onFourSidesAt(west - 6, glass, () => [13.6, 27.6, 41.6].flatMap((y) => [-4.6, 0, 4.6].map((x) => lancet(x, y, 2.6, 10.4, 8.56))));
  for (const x of [-8.5, 8.5]) for (const z of [-8.5, 8.5]) {
    body.push(new THREE.CylinderGeometry(1.9, 2.1, 66, 8).translate(west - 6 + x, 33, z));
    slate.push(new THREE.ConeGeometry(2, 7, 8).translate(west - 6 + x, 69.4, z));
  }
  slate.push(hip(7, 2.4, 6, 62).translate(west - 6, 0, 0));
  const limestone = stone(textures, '#d2bd92');
  g.add(mesh(body, limestone), mesh(trim, stone(textures, '#c3ae84'), 6), mesh(slate, metal(textures, '#4a545c', 0.55, 0.35)), mesh(gilt, metal(textures, '#d9ab3c', 0.34, 0.75), 4), mesh(glass, pane(), 9, false));
  return g;

  function onFourSidesAt(x: number, into: Parts, make: () => Parts): void {
    const from = into.length;
    onFourSides(into, make);
    for (let i = from; i < into.length; i++) into[i].translate(x, 0, 0);
  }
}

/** Hallgrimskirkja: basalt columns sweeping up to the tower, and a steep white nave behind. The door faces +Z at z = 0. */
export function buildHallgrimskirkja(textures: ProceduralTextureBundle): THREE.Group {
  const g = new THREE.Group(), pale: Parts = [], glass: Parts = [], roof: Parts = [];
  // Column with a slanted head, higher on the side toward the tower.
  const column = (x: number, z: number, r: number, height: number, slope: number) => {
    const c = new THREE.CylinderGeometry(r, r, height, 6).rotateY(Math.PI / 6).translate(0, height / 2, 0), at = c.attributes.position;
    for (let i = 0; i < at.count; i++) if (at.getY(i) > height * 0.9) at.setY(i, at.getY(i) - at.getX(i) * slope);
    c.computeVertexNormals();
    pale.push(c.toNonIndexed().translate(x, 0, z));
  };
  pale.push(box(13, 62, 11, 0, 31, -7.4));
  for (const x of [-5.6, -3.9, 3.9, 5.6]) column(x, -1.6, 1.05, 60 - Math.abs(x) * 1.2, Math.sign(x) * 0.6);
  for (const x of [-2.2, 2.2]) column(x, -1.9, 1, 66, Math.sign(x) * 0.5);
  // Wings: every column a little lower and further back, in a hanging curve.
  for (let i = 0; i < 17; i++) {
    const height = 52 * Math.exp(-i * 0.19) + 5.5, z = -2.1 - i * 0.34;
    for (const s of [-1, 1]) {
      column(s * (7.6 + i * 1.28), z, 0.86, height, s * 0.9);
      if (i % 2 === 0) pale.push(box(1.3, height * 0.93, 5, s * (7.6 + i * 1.28), height * 0.465, z - 2.6));
    }
  }
  // Lantern, spire and cross.
  pale.push(box(8.4, 7, 8.4, 0, 64.5, -7.4), hip(4.4, 0.6, 7.5, 68).translate(0, 0, -7.4), box(0.34, 4.4, 0.34, 0, 77.4, -7.4), box(2.3, 0.34, 0.34, 0, 78.2, -7.4));
  glass.push(lancet(0, 5.4, 3, 15, -0.86), lancet(0, 24, 1.8, 13, -0.86), lancet(-1.3, 42, 1, 11, -0.86), lancet(1.3, 42, 1, 11, -0.86));
  for (const turn of [0, 1, 2, 3]) for (const x of [-2.4, 0, 2.4]) glass.push(lancet(x, 62, 1.2, 4.6, 4.26).rotateY((turn * Math.PI) / 2).translate(0, 0, -7.4));
  pale.push(box(4.6, 24, 1.3, 0, 32, -1.7), box(0.4, 34, 0.7, 0, 22, -0.8));
  // Nave and the round chancel.
  const nave = 46, back = -12.5;
  pale.push(box(16, 15, nave, 0, 7.5, back - nave / 2));
  roof.push(gable(17.4, 11.5, nave + 0.6, 15).translate(0, 0, back - nave / 2), new THREE.ConeGeometry(8.7, 11.5, 14).translate(0, 20.7, back - nave));
  pale.push(new THREE.CylinderGeometry(8, 8, 15, 18).translate(0, 7.5, back - nave));
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
    const z = back - 4 - i * 5.6;
    pale.push(box(1.5, 15.6, 0.8, s * 8.5, 7.8, z - 2.8));
    glass.push(lancet(0, 2.6, 1.5, 11, 8.06).rotateY((s * Math.PI) / 2).translate(0, 0, z));
  }
  const concrete = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.35, 0.35), color: '#dad8d1', roughness: 0.88 });
  g.add(mesh(pale, concrete, 8), mesh(roof, metal(textures, '#8d9496', 0.62, 0.3)), mesh(glass, pane(), 9, false));
  return g;
}

/** Milky hot water held in a hollow of black lava, silica on the rocks at its edge, and steam drifting off it. */
export function buildBlueLagoon(textures: ProceduralTextureBundle, uniforms: UrbanShaderUniforms): THREE.Group {
  const g = new THREE.Group(), rand = random(64);
  const shore = (angle: number) => 40 + Math.sin(angle * 2 + 0.7) * 7 + Math.sin(angle * 3 - 1.1) * 5 + Math.sin(angle * 5) * 2.5;
  // One skin of lava: it climbs from the town's paving, crests, and drops steeply below the water. A gap faces the street.
  const rows = [22, 17, 12, 8, 4.5, 1.6, 0, -2, -5], sectors = 96, at: number[] = [], colors: number[] = [], index: number[] = [], uv: number[] = [];
  const lava = new THREE.Color('#3b3a3d'), moss = new THREE.Color('#5d6b3e'), silica = new THREE.Color('#dfe6e4'), tone = new THREE.Color();
  for (const [r, out] of rows.entries()) for (let i = 0; i <= sectors; i++) {
    const a = ((i % sectors) / sectors) * Math.PI * 2, radius = shore(a) + out, x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    const gap = Math.min(1, Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) / 0.3), rough = fbm(x * 0.16, z * 0.16, 5);
    const y = r === 0 ? -0.3 : out < 0 ? -0.5 - r * 0.1 : (Math.sin(Math.min(1, (22 - out) / 13) * Math.PI * 0.5) * (1.5 + rough * 3.4) * (out < 3 ? 0.4 : 1)) * gap * gap + 0.1;
    at.push(x, y, z);
    uv.push(x / 7, z / 7);
    tone.copy(lava).lerp(moss, out > 5 ? Math.max(0, fbm(x * 0.07, z * 0.07, 9)) : 0).lerp(silica, out < 3 ? 0.85 : 0).toArray(colors, colors.length);
    if (r && i < sectors) {
      const p = r * (sectors + 1) + i, q = p - sectors - 1;
      index.push(q, p, q + 1, q + 1, p, p + 1);
    }
  }
  const rock = new THREE.BufferGeometry();
  rock.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  rock.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  rock.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  rock.setIndex(index);
  rock.computeVertexNormals();
  const basalt = new THREE.MeshStandardMaterial({ map: textures.mountainRock, normalMap: textures.mountainRockNormal, color: '#ffffff', vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  const rim = new THREE.Mesh(rock, basalt);
  rim.receiveShadow = true;
  // Loose blocks on the crest and standing out of the water.
  const block = new THREE.IcosahedronGeometry(1, 1), points = block.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const k = 0.78 + 0.4 * Math.abs(Math.sin(points.getX(i) * 7 + points.getY(i) * 11 + points.getZ(i) * 5));
    points.setXYZ(i, points.getX(i) * k, points.getY(i) * k * 0.8, points.getZ(i) * k);
  }
  block.computeVertexNormals();
  const blocks = new THREE.InstancedMesh(block, new THREE.MeshStandardMaterial({ map: textures.mountainRock, normalMap: textures.mountainRockNormal, color: '#4a494c', roughness: 0.95 }), 70), pose = new THREE.Object3D();
  for (let i = 0; i < 70; i++) {
    const a = Math.PI / 2 + 0.34 + rand() * (Math.PI * 2 - 0.68), inside = i > 56, out = inside ? -8 - rand() * 18 : -1 + rand() * 14, size = inside ? 0.8 + rand() * 1.3 : 0.6 + rand() * 1.9;
    pose.position.set(Math.cos(a) * (shore(a) + out), inside ? 0.1 : 0.9 + rand() * 1.3, Math.sin(a) * (shore(a) + out));
    pose.rotation.set(rand() * 3, rand() * 6, rand() * 3);
    pose.scale.set(size, size * 0.7, size);
    pose.updateMatrix();
    blocks.setMatrixAt(i, pose.matrix);
  }
  const outline = Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2, r = shore(a) + 0.6; return new THREE.Vector2(Math.cos(a) * r, -Math.sin(a) * r); });
  const water = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(outline)).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#86cfdc', roughness: 0.16, normalMap: textures.stuccoWallNormal, normalScale: new THREE.Vector2(0.12, 0.12) }));
  water.position.y = 0.34;
  water.name = 'LagoonWater';
  const uvs = water.geometry.attributes.uv;
  for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) / 14, uvs.getY(i) / 14);
  // Steam: soft sheets that turn to the viewer, rise and thin out, all in one call.
  const steam = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uUfTime, uNight: uniforms.uUfNightFactor, tfNoise: uniforms.tfNoise }, transparent: true, depthWrite: false,
    vertexShader: `varying vec2 vUv; varying float vAge; uniform float uTime;
      void main() {
        vec3 seat = instanceMatrix[3].xyz; float size = length( instanceMatrix[0].xyz ), own = fract( seat.x * 0.371 + seat.z * 0.173 );
        vAge = fract( uTime * 0.045 + own ); vUv = uv + own;
        vec4 p = modelViewMatrix * vec4( seat + vec3( vAge * 6.0, vAge * 7.0, vAge * 2.5 ), 1.0 );
        p.xy += position.xy * size * ( 0.55 + vAge ); gl_Position = projectionMatrix * p; vUv = uv;
      }`,
    fragmentShader: `varying vec2 vUv; varying float vAge; uniform sampler2D tfNoise; uniform float uNight;
      void main() { float d = length( vUv - 0.5 ) * 2.0, n = texture2D( tfNoise, vUv * 0.35 + vAge * 0.2 ).r;
        gl_FragColor = vec4( vec3( mix( 0.94, 0.1, uNight ) ), max( 0.0, 1.0 - d ) * n * 0.62 * smoothstep( 0.0, 0.2, vAge ) * ( 1.0 - vAge ) ); }`,
  }), 26);
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 36, size = 9 + rand() * 9;
    steam.setMatrixAt(i, new THREE.Matrix4().makeScale(size, size, size).setPosition(Math.cos(a) * r, 1.6, Math.sin(a) * r));
  }
  steam.name = 'LagoonSteam';
  steam.renderOrder = 4;
  g.add(rim, blocks, water, steam);
  return g;
}

export type CentreForm = 'cathedral' | 'cityhall' | 'tower' | 'concert' | 'pagoda' | 'palace' | 'chapel';

/** What stands in the middle of a city that has no landmark of its own here. The door is at (0, 0, front). */
export function buildCentrepiece(form: CentreForm, textures: ProceduralTextureBundle, seed: number, wall: string): { group: THREE.Group; front: number } {
  const g = new THREE.Group(), rand = random(seed);
  const body: Parts = [], trim: Parts = [], roof: Parts = [], glass: Parts = [];
  let front = 24, roofs = metal(textures, ['#6d8f7f', '#7b5145', '#57636c', '#8a6a4e'][seed % 4], 0.6, 0.3);
  const steps = (half: number, depth: number) => { for (let i = 0; i < 3; i++) trim.push(box((half + 3 - i) * 2, 0.24, (depth + 3 - i) * 2, 0, 0.12 + i * 0.2, 0)); };
  const belfry = (x: number, z: number, w: number, height: number, cap: number) => {
    body.push(box(w, height, w, x, height / 2, z));
    for (let y = 9; y < height; y += 9.5) trim.push(box(w + 0.8, 0.5, w + 0.8, x, y, z));
    const from = glass.length;
    onFourSides(glass, () => [lancet(-w * 0.2, height - 8, w * 0.22, 6.2, w / 2 + 0.05), lancet(w * 0.2, height - 8, w * 0.22, 6.2, w / 2 + 0.05), lancet(0, height * 0.4, w * 0.16, 5, w / 2 + 0.05)]);
    for (let i = from; i < glass.length; i++) glass[i].translate(x, 0, z);
    trim.push(box(w + 1.4, 0.8, w + 1.4, x, height, z));
    roof.push(hip(w / 2 + 0.3, 0.1, cap, height + 0.4).translate(x, 0, z));
  };
  if (form === 'cathedral' || form === 'chapel') {
    const small = form === 'chapel', w = small ? 11 : 20 + rand() * 5, tall = small ? 7 : 21 + rand() * 6, long = small ? 20 : 54;
    front = small ? 11 : 26;
    body.push(box(w, tall, long, 0, tall / 2, front - long / 2 - 0.4));
    roof.push(gable(w + 1.4, w * (small ? 0.42 : 0.55), long + 0.4, tall).translate(0, 0, front - long / 2 - 0.4));
    glass.push(new THREE.CircleGeometry(w * 0.13, 20).translate(0, tall * 0.78, front - 0.32));
    trim.push(new THREE.TorusGeometry(w * 0.145, 0.22, 5, 20).translate(0, tall * 0.78, front - 0.36));
    for (const s of [-1, 1]) for (let i = 0; i < (small ? 4 : 8); i++) {
      const z = front - (small ? 3 : 5) - i * (small ? 4.4 : 6);
      glass.push(lancet(0, tall * 0.24, small ? 1 : 2.2, tall * 0.55, w / 2 + 0.05).rotateY((s * Math.PI) / 2).translate(0, 0, z));
      trim.push(box(small ? 0.5 : 1.6, tall * 0.94, small ? 0.6 : 1.2, s * (w / 2 + 0.3), tall * 0.47, z - (small ? 2.2 : 3)));
    }
    if (small) belfry(seed % 2 ? 7.4 : -7.4, front - 4, 4.4, 14 + rand() * 4, 3);
    else {
      const pair = rand() < 0.55, height = 38 + rand() * 20;
      for (const s of pair ? [-1, 1] : [seed % 2 ? 1 : -1]) belfry(s * (w / 2 + 4), front - 5, 9, height, 8 + rand() * 12);
      if (rand() < 0.65) {
        const r = w * 0.42, z = front - long * 0.72;
        body.push(new THREE.CylinderGeometry(r, r, 10, 20).translate(0, tall + 9, z));
        for (let i = 0; i < 12; i++) glass.push(lancet(0, tall + 6, 1.4, 6, r + 0.04).rotateY((i / 12) * Math.PI * 2).translate(0, 0, z));
        roof.push(lathe([[r + 0.5, 0], [r, 3], [r * 0.86, r * 0.62], [r * 0.52, r * 0.98], [r * 0.16, r * 1.12], [1.1, r * 1.2], [1, r * 1.2 + 4], [0.06, r * 1.2 + 7]], 22).translate(0, tall + 14, z));
      } else body.push(box(w * 2.1, tall * 0.94, 14, 0, tall * 0.47, front - long * 0.7));
    }
    steps(w / 2 + (small ? 1 : 9), 0);
    trim.forEach((p, i) => { if (i >= trim.length - 3) p.translate(0, 0, front - 1); });
  } else if (form === 'cityhall') {
    const w = 44 + rand() * 14, tall = 17 + rand() * 5, bays = Math.round(w / 5), bay = w / bays;
    front = 21;
    body.push(archedWall(w, tall, 2.4, Array.from({ length: bays }, (_, i) => ({ x: (i - (bays - 1) / 2) * bay, y: 0, width: bay * 0.66, height: 6.6 }))).translate(0, 0, front + 1.8), box(w, tall, 22, 0, tall / 2, front - 11.4));
    for (const s of [-1, 1]) for (let i = 0; i < bays; i++) for (const y of tall > 19 ? [8.6, 14.4] : [9.4]) {
      const at = (i - (bays - 1) / 2) * bay;
      glass.push(lancet(at, y, 1.7, 3.9, s > 0 ? front + 1.86 : 22.46 - front).rotateY(s > 0 ? 0 : Math.PI));
      if (s > 0) trim.push(box(2.6, 0.35, 0.7, at, y - 0.2, front + 2));
    }
    for (const y of [7.4, tall]) trim.push(box(w + 1.4, 0.8, 26, 0, y, front - 10));
    roof.push(gable(24, 6.5, w - 1, tall + 0.4).rotateY(Math.PI / 2).translate(0, 0, front - 10.6));
    belfry(rand() < 0.5 ? 0 : (seed % 2 ? 1 : -1) * (w / 2 - 5), front - 9, 8.6, 40 + rand() * 26, 7 + rand() * 11);
  } else if (form === 'tower') {
    // A concrete stem with a round house near the top, no two of the same outline.
    const height = 105 + rand() * 85, stem = 5.2 + rand() * 2.4, pod = 11 + rand() * 6, at = height * (0.68 + rand() * 0.14);
    front = 17;
    body.push(lathe([[stem * 2.1, 0], [stem * 1.35, height * 0.09], [stem, height * 0.24], [stem * 0.62, height * 0.92], [stem * 0.3, height]], 20, 18));
    body.push(box(26, 5.4, 26, 0, 2.7, front - 13.3));
    trim.push(box(28, 0.6, 28, 0, 5.6, front - 13.3), lathe([[0.55, 0], [0.4, 14], [0.14, 15], [0.1, 34]], 8).translate(0, height, 0));
    for (let i = 0; i < 9; i++) glass.push(box(2.3, 3.4, 0.1, -10.6 + i * 2.65, 2.6, front - 0.26));
    for (const [y, r] of rand() < 0.5 ? [[at, pod]] : [[at, pod], [at - 13, pod * 0.72]]) {
      trim.push(lathe([[stem * 0.7, -5], [r * 0.82, -1.4], [r, 0], [r, 1]], 28).translate(0, y, 0), lathe([[r, 4.6], [r + 0.5, 5.2], [r * 0.7, 7], [stem * 0.6, 8.4]], 28).translate(0, y, 0));
      glass.push(new THREE.CylinderGeometry(r - 0.2, r - 0.4, 3.8, 28, 1, true).translate(0, y + 2.8, 0));
      for (let i = 0; i < 28; i++) trim.push(box(0.16, 3.8, 0.24, 0, y + 2.8, r - 0.24).rotateY((i / 28) * Math.PI * 2));
    }
  } else if (form === 'concert') {
    // Shells of one sphere standing one behind the other on a broad terrace.
    front = 25;
    trim.push(box(58, 0.8, 50, 0, 0.4, 0));
    glass.push(box(36, 8, 30, 0, 4.8, front - 15.4));
    trim.push(box(40, 1, 34, 0, 9.2, front - 16));
    const count = 3 + Math.floor(rand() * 2), size = 24 + rand() * 8;
    for (const [row, x] of [[0, -9], [1, 10]]) for (let i = 0; i < count; i++) {
      const r = size * (1 - i * 0.18) * (row ? 0.82 : 1);
      roof.push(new THREE.SphereGeometry(r, 12, 8, 0, Math.PI, 0, Math.PI / 2).scale(0.5, 1.15, 0.72).rotateX(-0.32).translate(x, 6, front - 26 + i * 9.5 - row * 4));
    }
    roofs = new THREE.MeshStandardMaterial({ map: textures.stuccoWall, color: '#ece8de', roughness: 0.5, side: THREE.DoubleSide });
  } else if (form === 'pagoda') {
    const tiers = 4 + Math.floor(rand() * 3), foot = 11 + rand() * 2.5;
    front = 14;
    steps(foot + 3, foot + 3);
    let y = 0.6;
    for (let t = 0; t < tiers; t++) {
      const half = foot * (1 - t * 0.12), height = t ? 5 : 7.4;
      body.push(box(half * 2, height, half * 2, 0, y + height / 2, 0));
      onFourSides(trim, () => [...Array.from({ length: 5 }, (_, i) => box(0.6, height, 0.6, (i / 2 - 1) * (half - 0.3), y + height / 2, half + 0.1)), box(half * 2 + 1.6, 0.3, 1.2, 0, y + height - 0.4, half + 0.4)]);
      onFourSides(glass, () => [-1, 1].map((s) => box(half * 0.62, height * 0.5, 0.1, s * half * 0.5, y + height * 0.5, half + 0.04)));
      // Eaves sweep up toward the corners.
      const eaves = new THREE.CylinderGeometry(half * 0.92 * Math.SQRT2, (half + 4.4) * Math.SQRT2, 3.4, 4, 4).rotateY(Math.PI / 4), at = eaves.attributes.position;
      for (let i = 0; i < at.count; i++) {
        const k = (1.7 - at.getY(i)) / 3.4;
        at.setY(i, at.getY(i) - Math.sin(k * Math.PI) * 0.75 + k * k * 0.5);
      }
      eaves.computeVertexNormals();
      roof.push(eaves.translate(0, y + height + 1.5, 0));
      y += height + 2.6;
    }
    roof.push(hip(foot * 0.42, 0.2, 4, y - 0.4));
    trim.push(lathe([[0.6, 0], [0.3, 1], [0.8, 1.6], [0.2, 3], [0.6, 3.8], [0.14, 5.4], [0.1, 9]], 8).translate(0, y + 3, 0));
    front = foot + 0.4;
    roofs = metal(textures, ['#3f4a4c', '#8c4a35', '#4b6a58'][seed % 3], 0.75, 0.1);
  } else {
    // Domed hall behind an arcade, with slender corner towers.
    const w = 40 + rand() * 10, tall = 14 + rand() * 4, r = 9 + rand() * 3.5, corner = 26 + rand() * 24;
    front = 22;
    const arches = 7;
    body.push(archedWall(w, tall, 2.6, Array.from({ length: arches }, (_, i) => ({ x: (i - 3) * (w / arches), y: 0, width: i === 3 ? w / arches * 0.8 : w / arches * 0.66, height: i === 3 ? tall * 0.8 : tall * 0.62 }))).translate(0, 0, front + 2), box(w, tall, w * 0.86, 0, tall / 2, front - 0.4 - w * 0.43));
    trim.push(box(w + 1.2, 0.9, w * 0.86 + 4.2, 0, tall, front + 0.8 - w * 0.43));
    const z = front - w * 0.45;
    body.push(new THREE.CylinderGeometry(r, r, 6, 24).translate(0, tall + 3, z));
    for (let i = 0; i < 14; i++) glass.push(lancet(0, tall + 1.4, 1.2, 3.8, r + 0.05).rotateY((i / 14) * Math.PI * 2).translate(0, 0, z));
    const bulge = 1 + rand() * 0.12;
    roof.push(lathe([[r, 0], [r * bulge, r * 0.32], [r * 0.92, r * 0.78], [r * 0.52, r * 1.16], [r * 0.14, r * 1.36], [0.24, r * 1.6], [0.1, r * 1.85]], 24, 20).translate(0, tall + 6, z));
    for (const x of [-w / 2 - 1.6, w / 2 + 1.6]) for (const depth of [front - 1, front - w * 0.86]) {
      body.push(new THREE.CylinderGeometry(1.25, 1.7, corner, 10).translate(x, corner / 2, depth));
      trim.push(new THREE.CylinderGeometry(2.1, 1.3, 1.2, 10).translate(x, corner * 0.78, depth), new THREE.CylinderGeometry(2, 1.3, 1.1, 10).translate(x, corner, depth));
      roof.push(lathe([[1.3, 0], [1.5, 1], [1.1, 2.4], [0.2, 3.6], [0.06, 5]], 10).translate(x, corner + 0.5, depth));
    }
  }
  const facing = form === 'tower' || form === 'concert' ? new THREE.MeshStandardMaterial({ map: textures.concrete, normalMap: textures.concreteNormal, color: wall, roughness: 0.84 }) : stone(textures, wall);
  const light = facing.clone();
  light.color.lerp(new THREE.Color('#ffffff'), 0.35);
  g.add(...([[body, facing], [trim, light], [roof, roofs]] as const).filter(([parts]) => parts.length).map(([parts, material]) => mesh(parts, material)), mesh(glass, pane(), 9, false));
  return { group: g, front };
}
