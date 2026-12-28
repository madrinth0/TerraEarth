import * as THREE from 'three';

/**
 * Ground contact for everything that moves. The sun's shadow map is only refreshed every few
 * seconds, so movers bring their own: a soft dark patch, drawn out away from the sun.
 */
export const moverUniforms = {
  /** Horizontal shadow direction times length per metre of height; z is strength. */
  uCast: { value: new THREE.Vector3(0.4, 0.4, 0.5) },
  uNight: { value: 0 },
};

export function setMoverLight(keyLight: THREE.Vector3, overcast: number, night: number): void {
  const flat = Math.hypot(keyLight.x, keyLight.z) || 1;
  const length = Math.min(2.2, flat / Math.max(0.12, keyLight.y));
  const sunny = 1 - Math.min(1, overcast);
  moverUniforms.uCast.value.set((-keyLight.x / flat) * length * sunny, (-keyLight.z / flat) * length * sunny, 0.42 + 0.16 * sunny - night * 0.12);
  moverUniforms.uNight.value = night;
}

export class GroundShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly footprints: THREE.InstancedBufferAttribute;
  private readonly places: THREE.InstancedBufferAttribute;
  private cursor = 0;

  constructor(private readonly capacity: number) {
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.places = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.footprints = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPlace', this.places);
    geometry.setAttribute('aFoot', this.footprints);
    const material = new THREE.ShaderMaterial({
      uniforms: moverUniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace; attribute vec4 aFoot;
        uniform vec3 uCast;
        varying vec2 vAt; varying vec2 vHalf; varying vec2 vCast; varying float vFade;
        void main() {
          float s = sin( aPlace.w ), c = cos( aPlace.w );
          vec2 thrownBy = uCast.xy * aFoot.z;
          // The shadow's direction seen in the mover's own frame.
          vCast = vec2( c * thrownBy.x - s * thrownBy.y, s * thrownBy.x + c * thrownBy.y );
          vHalf = aFoot.xy;
          vec2 centre = vCast * 0.5;
          vAt = centre + position.xz * ( vHalf + abs( vCast ) * 0.5 + 0.35 );
          vec3 world = aPlace.xyz + vec3( c * vAt.x + s * vAt.y, 0.035, - s * vAt.x + c * vAt.y );
          vec4 view = modelViewMatrix * vec4( world, 1.0 );
          vFade = aFoot.w * ( 1.0 - smoothstep( 130.0, 220.0, - view.z ) );
          view.xyz *= 0.9985;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCast;
        varying vec2 vAt; varying vec2 vHalf; varying vec2 vCast; varying float vFade;
        float blot( vec2 p, vec2 halfSize, float soft ) {
          vec2 d = abs( p ) - halfSize * 0.8;
          float edge = length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 );
          return 1.0 - smoothstep( - soft * 0.5, soft, edge );
        }
        void main() {
          float along = clamp( dot( vAt, vCast ) / max( 0.0001, dot( vCast, vCast ) ), 0.0, 1.0 );
          float soft = 0.16 + min( vHalf.x, vHalf.y ) * 0.35;
          float contact = blot( vAt, vHalf, soft );
          float thrown = blot( vAt - vCast * along, vHalf * ( 1.0 - along * 0.35 ), soft + along * 0.12 ) * ( 1.0 - along * 0.55 );
          float a = max( contact, thrown * 0.8 ) * uCast.z * vFade;
          if ( a < 0.01 ) discard;
          gl_FragColor = vec4( 0.012, 0.016, 0.026, a );
        }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = 'GroundShadows';
    // Its instance matrices are unused, so the instance culler must leave it alone.
    this.mesh.userData.placesItself = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  begin(): void {
    this.cursor = 0;
  }

  /** `halfWidth` and `halfLength` are the footprint, `height` how tall the caster is. */
  add(x: number, y: number, z: number, yaw: number, halfWidth: number, halfLength: number, height: number, strength = 1): void {
    if (this.cursor >= this.capacity) return;
    this.places.setXYZW(this.cursor, x, y, z, yaw);
    this.footprints.setXYZW(this.cursor++, halfWidth, halfLength, height, strength);
  }

  end(): void {
    this.mesh.count = this.cursor;
    this.mesh.visible = this.cursor > 0;
    for (const attribute of [this.places, this.footprints]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.cursor * 4);
      attribute.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Pools of headlight on the road ahead: one additive decal per vehicle, drawn only after dark. */
export function createHeadlightBeams(count: number): THREE.InstancedMesh {
  // Unit footprint: starts at the bumper (z = 0) and reaches 1 forward.
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.07, 0.5);
  const material = new THREE.ShaderMaterial({
    uniforms: moverUniforms,
    vertexShader: 'varying vec2 vUv; void main() { vUv = vec2( position.x * 2.0, position.z ); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `varying vec2 vUv; uniform float uNight;
      void main() {
        float spread = 0.22 + vUv.y * 0.78;
        float lamp = exp( - pow( ( abs( vUv.x ) - 0.2 * ( 1.0 - vUv.y * 0.6 ) ) / ( spread * 0.42 ), 2.0 ) );
        float a = lamp * smoothstep( 0.0, 0.12, vUv.y ) * pow( 1.0 - vUv.y, 1.5 ) * smoothstep( 0.3, 0.8, uNight ) * 0.62;
        if ( a < 0.004 ) discard;
        gl_FragColor = vec4( vec3( 1.0, 0.93, 0.78 ) * a, 1.0 );
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -8,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
  mesh.name = 'HeadlightBeams';
  mesh.frustumCulled = false;
  return mesh;
}

export function isMoverNight(): boolean {
  return moverUniforms.uNight.value > 0.3;
}
