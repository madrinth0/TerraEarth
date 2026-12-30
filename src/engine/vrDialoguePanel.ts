import * as THREE from 'three';
import { drawOverWorld, FONT, GO, HEAD, INK, PAPER } from './vrMenu';
import type { NpcDialogueSession } from '../types';

interface DialogueHitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: 'choice' | 'close';
  choiceId?: string;
}

const CANVAS_W = 940;
const CANVAS_H = 600;
const SHARPNESS = 1.6;
const PANEL_W = 1.12;
const PANEL_H = (PANEL_W * CANVAS_H) / CANVAS_W;
/** Letters a second in which a line appears, and seconds between drawings while it does. */
const LETTERS = 55;
const STEP = 0.13;

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

/**
 * Floating 3D WebXR NPC Dialogue Panel anchored comfortably in front of the VR player.
 * Supports Quest 3 laser-pointer hovering and trigger-clicking of branching dialogue replies.
 */
export class VrDialoguePanel {
  public readonly group: THREE.Group;
  public readonly panelMesh: THREE.Mesh;
  public isOpen = false;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private hitDot: THREE.Mesh;
  private regions: DialogueHitRegion[] = [];
  private hoveredId: string | null = null;
  private triggerWasDown = [false, false];
  private lastSessionKey = '';
  /** When the line on show began to be said, and how much of it was drawn the last time. */
  private said = 0;
  private shown = 0;

  private readonly _raycaster = new THREE.Raycaster();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3();
  private readonly _rayQuat = new THREE.Quaternion();
  private readonly _camPos = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector3();
  private readonly _localPos = new THREE.Vector3();
  private readonly _localTarget = new THREE.Vector3();

  private readonly onSelectChoice: (choiceId: string) => void;
  private readonly onClose: () => void;

  constructor(
    maxAnisotropy: number,
    onSelectChoice: (choiceId: string) => void,
    onClose: () => void
  ) {
    this.onSelectChoice = onSelectChoice;
    this.onClose = onClose;

    this.group = new THREE.Group();
    this.group.name = 'VrDialoguePanelGroup';
    this.group.visible = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W * SHARPNESS;
    this.canvas.height = CANVAS_H * SHARPNESS;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(SHARPNESS, SHARPNESS);

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(4, maxAnisotropy);

    this.panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        side: THREE.FrontSide,
        fog: false,
        toneMapped: false,
      })
    );

    this.hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.009, 12, 10),
      new THREE.MeshBasicMaterial({ color: '#ffc27a', fog: false })
    );
    this.hitDot.visible = false;

    drawOverWorld(this.panelMesh, new THREE.Object3D(), this.hitDot);
    this.group.add(this.panelMesh, this.hitDot);
  }

  public open(camera: THREE.Camera, flightRig: THREE.Group, session: NpcDialogueSession): void {
    this.isOpen = true;
    this.group.visible = true;
    this.hoveredId = null;
    this.lastSessionKey = '';

    camera.getWorldPosition(this._camPos);
    camera.getWorldDirection(this._camDir);
    this._camDir.y = 0;
    if (this._camDir.lengthSq() < 1e-4) this._camDir.set(0, 0, -1);
    this._camDir.normalize();

    this._localPos.copy(this._camPos);
    flightRig.worldToLocal(this._localPos);
    this._localTarget.copy(this._camPos).addScaledVector(this._camDir, 1.18 * flightRig.scale.x);
    flightRig.worldToLocal(this._localTarget);

    this.group.position.set(
      this._localTarget.x,
      // Below the eyes, so that whoever is speaking can be seen over it.
      Math.max(0.7, this._localPos.y - 0.46),
      this._localTarget.z
    );
    this.group.lookAt(this._camPos.x, this._camPos.y, this._camPos.z);

    this.said = performance.now();
    this.redraw(session);
  }

  public close(): void {
    this.isOpen = false;
    this.group.visible = false;
    this.hitDot.visible = false;
    this.hoveredId = null;
    this.lastSessionKey = '';
  }

  public syncSession(session: NpcDialogueSession | null): void {
    if (!session) {
      if (this.isOpen) this.close();
      return;
    }
    if (!this.isOpen) return;
    const key = `${session.npcId}|${session.mood}|${session.line}|${session.choices.map((c) => c.id).join(',')}`;
    if (key !== this.lastSessionKey) {
      this.lastSessionKey = key;
      this.said = performance.now();
      this.redraw(session);
    }
  }

  public updateInteraction(
    controllers: THREE.Object3D[],
    triggersDown: [boolean, boolean],
    session: NpcDialogueSession | null
  ): number {
    if (!this.isOpen || !session) {
      this.hitDot.visible = false;
      this.triggerWasDown[0] = this.triggerWasDown[1] = true;
      return 0;
    }

    let pointing = 0;
    let nextHovered: string | null = null;
    let clickedRegion: DialogueHitRegion | null = null;

    for (let i = 0; i < 2; i++) {
      const ctrl = controllers[i];
      const trig = triggersDown[i];
      const justPressed = trig && !this.triggerWasDown[i];
      this.triggerWasDown[i] = trig;

      ctrl.getWorldPosition(this._rayOrigin);
      ctrl.getWorldQuaternion(this._rayQuat);
      this._rayDir.set(0, 0, -1).applyQuaternion(this._rayQuat).normalize();
      this._raycaster.set(this._rayOrigin, this._rayDir);
      this._raycaster.far = 4.2 * (this.group.parent?.scale.x ?? 1);

      const hits = this._raycaster.intersectObject(this.panelMesh, false);
      if (hits.length > 0 && hits[0].uv) {
        const first = pointing === 0;
        pointing |= 1 << i;
        // One dot for two hands: it goes with the one pulling its trigger.
        if (!first && !trig) continue;
        const uv = hits[0].uv;
        const px = uv.x * CANVAS_W;
        const py = (1 - uv.y) * CANVAS_H;

        this.hitDot.visible = true;
        this.hitDot.position.set(
          (uv.x - 0.5) * PANEL_W,
          (uv.y - 0.5) * PANEL_H,
          0.012
        );

        for (const r of this.regions) {
          if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            nextHovered = r.id;
            if (justPressed) clickedRegion = r;
            break;
          }
        }
      }
    }

    if (!pointing) {
      this.hitDot.visible = false;
    }

    const due = ((performance.now() - this.said) / 1000) * LETTERS;
    if (this.shown < session.line.length && due - this.shown > LETTERS * STEP) this.redraw(session);
    if (nextHovered !== this.hoveredId) {
      this.hoveredId = nextHovered;
      this.redraw(session);
    }

    if (clickedRegion) {
      if (clickedRegion.action === 'close') {
        this.onClose();
      } else if (clickedRegion.choiceId) {
        this.onSelectChoice(clickedRegion.choiceId);
      }
    }

    return pointing;
  }

  private redraw(session: NpcDialogueSession): void {
    const { ctx } = this, { choices, line, like } = session, tall = 262 + choices.length * 60;
    this.regions = [];
    this.shown = ((performance.now() - this.said) / 1000) * LETTERS;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = 'rgba(19, 20, 23, 0.94)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(1, 1, CANVAS_W - 2, tall, 34);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PAPER;
    ctx.font = `600 30px ${HEAD}`;
    ctx.fillText(session.name, 34, 52, 420);
    ctx.fillStyle = 'rgba(244, 242, 238, 0.6)';
    ctx.font = `500 18px ${FONT}`;
    ctx.fillText(session.hint ? `${session.occupation}, ${session.hint}` : session.occupation, 34, 80, 560);
    if (like !== undefined) {
      ctx.textAlign = 'right';
      ctx.fillText(session.standing ?? '', 782, 48, 300);
      ctx.textAlign = 'left';
      for (let n = 1; n < 6; n++) {
        ctx.fillStyle = like >= n ? '#6fe0a5' : like <= -n ? '#ff6a5c' : 'rgba(255, 255, 255, 0.16)';
        ctx.beginPath();
        ctx.roundRect(782 - (6 - n) * 26, 64, 21, 7, 3.5);
        ctx.fill();
      }
    }
    const button = (region: DialogueHitRegion, label: string, quiet: boolean, number = 0) => {
      const { x, y, w, h } = region, lit = this.hoveredId === region.id;
      this.regions.push(region);
      ctx.fillStyle = lit ? PAPER : `rgba(255, 255, 255, ${quiet ? 0.05 : 0.1})`;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
      ctx.fill();
      ctx.fillStyle = lit ? 'rgba(18, 19, 22, 0.55)' : GO;
      ctx.font = `600 18px ${FONT}`;
      if (number) ctx.fillText(String(number), x + 22, y + h / 2 + 7);
      ctx.fillStyle = lit ? INK : quiet ? 'rgba(244, 242, 238, 0.7)' : PAPER;
      ctx.font = `500 20px ${FONT}`;
      ctx.fillText(label, x + (number ? 50 : 24), y + h / 2 + 7, w - (number ? 72 : 46));
    };
    button({ id: 'close', x: 804, y: 28, w: 102, h: 46, action: 'close' }, 'Leave', true);

    ctx.fillStyle = PAPER;
    ctx.font = `500 25px ${FONT}`;
    // Broken into lines whole, so that no word jumps to the next while it appears.
    let left = this.shown;
    wrapLines(ctx, line, CANVAS_W - 72, 4).forEach((part, i) => { if (left > 0) ctx.fillText(part.slice(0, left), 34, 130 + i * 34); left -= part.length + 1; });

    choices.slice(0, 5).forEach((choice, i) => button({ id: `choice-${choice.id}`, x: 24, y: 256 + i * 60, w: CANVAS_W - 48, h: 52, action: 'choice', choiceId: choice.id }, choice.label, choice.tone === 'goodbye', i + 1));

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
    this.panelMesh.geometry.dispose();
    (this.panelMesh.material as THREE.Material).dispose();
    this.hitDot.geometry.dispose();
    (this.hitDot.material as THREE.Material).dispose();
  }
}
