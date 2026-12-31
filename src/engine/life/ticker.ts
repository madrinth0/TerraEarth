import * as THREE from 'three';
import { drawOverWorld } from '../vrMenu';
import { wrap } from './news';

/** News and small notices in the headset, low in the view. Nothing is drawn while there is nothing to say. */
export class Ticker {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private shown = '';
  constructor() {
    this.canvas.width = 1024; this.canvas.height = 192;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.15), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, fog: false, toneMapped: false }));
    this.mesh.visible = false;
    drawOverWorld(this.mesh);
  }
  /** Behind a wheel it hangs above the view: low down it would cover the dashboard. */
  show(breaking: string | null, note: string | null, driving: boolean): void {
    const text = breaking ?? note ?? '';
    this.mesh.position.set(0, driving ? 0.42 : -0.46, -1.5);
    this.mesh.rotation.x = driving ? 0.25 : -0.25;
    this.mesh.visible = text !== '';
    if (!text || text === this.shown) return;
    this.shown = text;
    const ctx = this.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 1024, 192);
    ctx.fillStyle = 'rgba(18,19,22,0.92)';
    ctx.fillRect(0, breaking ? 0 : 60, 1024, breaking ? 192 : 90);
    ctx.textBaseline = 'middle';
    if (breaking) {
      ctx.fillStyle = '#ff6a5c'; ctx.fillRect(0, 0, 1024, 48);
      ctx.fillStyle = '#121316'; ctx.font = '800 30px system-ui, sans-serif'; ctx.fillText('BREAKING NEWS', 24, 26);
      ctx.fillStyle = '#f4f2ee';
      wrap(ctx, breaking, 24, 86, 976, 52, 2, '600 40px system-ui, sans-serif');
    } else { ctx.fillStyle = '#ffc27a'; ctx.textAlign = 'center'; ctx.font = '600 40px system-ui, sans-serif'; ctx.fillText(text, 512, 106, 980); ctx.textAlign = 'left'; }
    this.texture.needsUpdate = true;
  }
  dispose(): void { this.texture.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
