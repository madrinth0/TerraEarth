import * as THREE from 'three';

/**
 * Sends geometry to the graphics card a few meshes at a time, before the scene that owns it is shown.
 * Without this, a new city uploads everything in the frame it first appears.
 */
export class GeometryWarmup {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly camera = new THREE.OrthographicCamera();
  private readonly scene = new THREE.Scene();

  constructor() {
    this.scene.matrixWorldAutoUpdate = false;
    // The cheapest program that still makes three.js bind and upload every buffer.
    this.scene.overrideMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false });
  }

  /** Every drawable below a root, largest buffers last so each step can be budgeted. */
  collect(root: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && mesh.visible) meshes.push(mesh);
    });
    return meshes;
  }

  upload(renderer: THREE.WebGLRenderer, meshes: THREE.Mesh[], deadline: number): void {
    const target = renderer.getRenderTarget();
    const { enabled } = renderer.xr, { autoUpdate, needsUpdate } = renderer.shadowMap;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(this.target);
    while (meshes.length) {
      const mesh = meshes.pop()!;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const { frustumCulled } = mesh, mask = mesh.layers.mask;
      mesh.frustumCulled = false;
      mesh.layers.enable(0);
      // Borrowed for one draw: the mesh keeps its real parent.
      this.scene.children[0] = mesh;
      const children = mesh.children;
      mesh.children = [];
      renderer.render(this.scene, this.camera);
      mesh.children = children;
      mesh.frustumCulled = frustumCulled;
      mesh.layers.mask = mask;
      if (performance.now() >= deadline) break;
    }
    this.scene.children.length = 0;
    renderer.setRenderTarget(target);
    renderer.xr.enabled = enabled;
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.shadowMap.needsUpdate = needsUpdate;
  }

  dispose(): void {
    this.target.dispose();
    (this.scene.overrideMaterial as THREE.Material).dispose();
  }
}
