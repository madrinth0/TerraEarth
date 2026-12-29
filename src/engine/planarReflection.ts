import * as THREE from 'three';
import type { UrbanShaderUniforms } from './urbanShader';

/** Objects that appear in mirrors opt into this layer. */
export const REFLECTION_LAYER = 7;

/**
 * One low-resolution mirror pass shared by water, rivers and wet streets.
 *
 * Only skyline-scale geometry and the sky are drawn, and in VR a single mono pass serves both
 * eyes: receivers look the texture up by world position, so each eye still samples its own ray.
 */
export class PlanarReflection {
  private target: THREE.WebGLRenderTarget;
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly plane = new THREE.Plane();
  private readonly clip = new THREE.Vector4();
  private readonly q = new THREE.Vector4();
  private readonly position = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  private frame = 0;
  strength = 1;
  /** Render every Nth frame. */
  interval = 1;

  constructor(private readonly uniforms: UrbanShaderUniforms, width = 512) {
    this.target = new THREE.WebGLRenderTarget(width, width / 2, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.camera.layers.set(REFLECTION_LAYER);
    uniforms.tfReflMap.value = this.target.texture;
  }

  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, viewer: THREE.PerspectiveCamera, height: number, active: boolean): void {
    viewer.getWorldPosition(this.position);
    if (!active || this.strength < 0.01 || this.position.y <= height + 0.05 || this.position.y > height + 900) {
      this.uniforms.tfReflPlane.value.y = 0;
      return;
    }
    // The lookup is by world position, so a mirror a few frames old still lines up in a headset.
    if (this.frame++ % (renderer.xr.isPresenting ? Math.max(3, this.interval) : this.interval) !== 0 && this.uniforms.tfReflPlane.value.x === height && this.uniforms.tfReflPlane.value.y > 0) return;

    viewer.getWorldDirection(this.look);
    const camera = this.camera;
    camera.position.set(this.position.x, 2 * height - this.position.y, this.position.z);
    camera.up.set(0, -1, 0);
    camera.lookAt(camera.position.x + this.look.x, camera.position.y - this.look.y, camera.position.z + this.look.z);
    // A wide, fixed frustum covers both eyes plus head motion between updates.
    camera.fov = renderer.xr.isPresenting ? 104 : Math.min(110, viewer.fov * 1.15);
    camera.aspect = renderer.xr.isPresenting ? 1.25 : viewer.aspect;
    camera.near = 1;
    camera.far = 9000;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    // Oblique near plane: nothing beneath the mirror leaks into the reflection.
    this.plane.set(new THREE.Vector3(0, 1, 0), -(height - 0.1)).applyMatrix4(camera.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = camera.projectionMatrix;
    this.q.set(
      (Math.sign(this.clip.x) + p.elements[8]) / p.elements[0],
      (Math.sign(this.clip.y) + p.elements[9]) / p.elements[5],
      -1,
      (1 + p.elements[10]) / p.elements[14]
    );
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    p.elements[2] = this.clip.x;
    p.elements[6] = this.clip.y;
    p.elements[10] = this.clip.z + 1;
    p.elements[14] = this.clip.w;
    camera.projectionMatrixInverse.copy(p).invert();
    this.uniforms.tfReflMatrix.value.copy(this.bias).multiply(p).multiply(camera.matrixWorldInverse);

    const previousTarget = renderer.getRenderTarget();
    const xr = renderer.xr.enabled;
    const shadows = renderer.shadowMap.autoUpdate;
    // Receivers must not sample the texture that is being rendered.
    this.uniforms.tfReflMap.value = null;
    this.uniforms.tfReflPlane.value.set(height, 0);
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(previousTarget);
    renderer.xr.enabled = xr;
    renderer.shadowMap.autoUpdate = shadows;
    this.uniforms.tfReflMap.value = this.target.texture;
    this.uniforms.tfReflPlane.value.y = this.strength;
  }

  dispose(): void {
    this.target.dispose();
  }
}
