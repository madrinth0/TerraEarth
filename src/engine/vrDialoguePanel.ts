import * as THREE from 'three';
import { drawOverWorld } from './vrMenu';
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

const CANVAS_W = 860;
const CANVAS_H = 500;
const PANEL_W = 1.16;
const PANEL_H = 0.675;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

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
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(4, maxAnisotropy);

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(PANEL_W + 0.032, PANEL_H + 0.032, 0.016),
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        emissive: '#0b1222',
        emissiveIntensity: 0.4,
        roughness: 0.42,
        metalness: 0.5,
        fog: false,
      })
    );
    frame.position.z = -0.011;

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
      new THREE.SphereGeometry(0.011, 10, 10),
      new THREE.MeshBasicMaterial({ color: '#f59e0b', fog: false })
    );
    this.hitDot.visible = false;

    drawOverWorld(frame, this.panelMesh, new THREE.Object3D(), this.hitDot);
    this.group.add(frame, this.panelMesh, this.hitDot);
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
    this._localTarget.copy(this._camPos).addScaledVector(this._camDir, 1.38 * flightRig.scale.x);
    flightRig.worldToLocal(this._localTarget);

    this.group.position.set(
      this._localTarget.x,
      Math.max(1.05, this._localPos.y - 0.06),
      this._localTarget.z
    );
    this.group.lookAt(this._camPos.x, this._camPos.y - 0.04, this._camPos.z);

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
    const ctx = this.ctx;
    this.regions = [];

    // Dark translucent-feel panel background
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle top accent line
    const moodAccent =
      session.mood === 'angry'
        ? '#f97316'
        : session.mood === 'chatting'
          ? '#38bdf8'
          : session.mood === 'nervous'
            ? '#eab308'
            : '#f59e0b';
    ctx.fillStyle = moodAccent;
    ctx.fillRect(0, 0, CANVAS_W, 5);

    // Header: NPC Name + Occupation + Mood pill + Close button
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(session.name, 28, 48);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(`${session.occupation} · ${session.cityLabel}`, 28, 76);

    // Mood badge
    const moodLabel =
      session.mood === 'angry'
        ? 'Irritated'
        : session.mood === 'chatting'
          ? 'Friendly'
          : session.mood === 'nervous'
            ? 'In a Hurry'
            : 'Relaxed';
    drawRoundedRect(ctx, 560, 24, 134, 34, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = moodAccent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = moodAccent;
    ctx.font = '600 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(moodLabel, 582, 47);

    // Close button
    const closeRegion: DialogueHitRegion = {
      id: 'close',
      x: 714,
      y: 22,
      w: 118,
      h: 38,
      action: 'close',
    };
    this.regions.push(closeRegion);
    drawRoundedRect(ctx, closeRegion.x, closeRegion.y, closeRegion.w, closeRegion.h, 8);
    ctx.fillStyle = this.hoveredId === 'close' ? '#ef4444' : 'rgba(255,255,255,0.1)';
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 16px system-ui, -apple-system, sans-serif';
    ctx.fillText('End Chat', 738, 47);

    // Divider
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(24, 96);
    ctx.lineTo(CANVAS_W - 24, 96);
    ctx.stroke();

    // Dialogue speech box
    drawRoundedRect(ctx, 28, 114, CANVAS_W - 56, 138, 12);
    ctx.fillStyle = '#0e1628';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '500 22px system-ui, -apple-system, sans-serif';
    const lines = wrapLines(ctx, `“${session.line}”`, CANVAS_W - 104, 4);
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, 50, 152 + idx * 30);
    });

    // Choice buttons
    const startY = 272;
    const btnH = 46;
    const gap = 10;
    session.choices.slice(0, 4).forEach((choice, idx) => {
      const y = startY + idx * (btnH + gap);
      const region: DialogueHitRegion = {
        id: `choice-${choice.id}`,
        x: 28,
        y,
        w: CANVAS_W - 56,
        h: btnH,
        action: 'choice',
        choiceId: choice.id,
      };
      this.regions.push(region);

      const isHover = this.hoveredId === region.id;
      drawRoundedRect(ctx, region.x, region.y, region.w, region.h, 10);
      ctx.fillStyle = isHover
        ? '#f59e0b'
        : choice.tone === 'apologize'
          ? 'rgba(245, 158, 11, 0.18)'
          : choice.tone === 'goodbye'
            ? 'rgba(148, 163, 184, 0.10)'
            : 'rgba(56, 189, 248, 0.12)';
      ctx.fill();
      ctx.strokeStyle = isHover
        ? '#fbbf24'
        : choice.tone === 'apologize'
          ? 'rgba(245, 158, 11, 0.55)'
          : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isHover ? '#0f172a' : '#f8fafc';
      ctx.font = '600 18px system-ui, -apple-system, sans-serif';
      ctx.fillText(`[${idx + 1}]  ${choice.label}`, 46, y + 29);
    });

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
