import { Camera, Euler, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Vector3, type Object3D } from 'three';
import { canvasTexture, glassCard, makeCanvas, roundRect, UI_FONT } from './canvasKit';
import { directionFromAngles } from '../screens/VirtualScreen';

const PANEL_W = 0.5;
/** Picture aspect of the 360 display (16:10). */
const ASPECT = 10 / 16;
const FRAME_W = 1000;
const TITLE_H = 84;
const MARGIN = 22;
const PIC_W = PANEL_W * (1 - (2 * MARGIN) / FRAME_W);
const PIC_H = PIC_W * ASPECT;
const FRAME_H = Math.round(((PIC_H + (PANEL_W * (TITLE_H + MARGIN)) / FRAME_W) * FRAME_W) / PANEL_W);
const PILL_W = 300;
const PILL_H = 64;
const STORE = 'vow.mine.surroundPanel';

/**
 * The Dozer Cab's 360° view floating beside the windscreen (right, a mirror of the key guide):
 * the same picture as the display on the dash (the stitched bird's-eye, one camera, the drill's
 * numbers), big enough to drive by. It shares the dash display's shader and uniforms, so it costs
 * one quad. ⇧H folds it to a tab.
 */
export class SurroundPanel {
  readonly root = new Group();
  private readonly picture: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly frame: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly pill: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly frameCanvas = makeCanvas(FRAME_W, FRAME_H);
  private readonly pillCanvas = makeCanvas(PILL_W, PILL_H);
  private open = localStorage.getItem(STORE) !== '0';
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();

  constructor(parent: Object3D, source: Mesh<PlaneGeometry, ShaderMaterial>, yawDeg = -43, pitchDeg = 2, dist = 1.1) {
    const src = source.material;
    // Same uniforms object: whatever the mine sets on the dash display shows here too.
    const mat = new ShaderMaterial({
      uniforms: src.uniforms,
      vertexShader: src.vertexShader,
      fragmentShader: src.fragmentShader,
      depthTest: false,
      depthWrite: false,
      // In the transparent pass with the frame, so renderOrder puts it on top of the glass.
      transparent: true,
    });
    this.picture = new Mesh(new PlaneGeometry(PIC_W, PIC_H), mat);
    const frameH = PANEL_W * (FRAME_H / FRAME_W);
    const flat = (c: HTMLCanvasElement) =>
      new MeshBasicMaterial({ map: canvasTexture(c), transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.frame = new Mesh(new PlaneGeometry(PANEL_W, frameH), flat(this.frameCanvas[0]));
    // Picture in the frame's lower part, under the title bar.
    this.picture.position.y = -frameH / 2 + (PANEL_W * MARGIN) / FRAME_W + PIC_H / 2;
    this.frame.renderOrder = 40;
    this.picture.renderOrder = 41;
    const pillW = PANEL_W * (PILL_W / FRAME_W) * 1.1;
    const pillH = pillW * (PILL_H / PILL_W);
    this.pill = new Mesh(new PlaneGeometry(pillW, pillH), flat(this.pillCanvas[0]));
    this.pill.renderOrder = 40;
    this.pill.position.y = frameH / 2 - pillH / 2;
    this.root.add(this.frame, this.picture, this.pill);
    this.root.position.copy(directionFromAngles(yawDeg, pitchDeg).multiplyScalar(dist));
    this.root.quaternion.setFromEuler(new Euler(MathUtils.degToRad(pitchDeg), MathUtils.degToRad(yawDeg), 0, 'YXZ'));
    this.root.visible = false;
    parent.add(this.root);
    this.drawFrame();
    this.drawPill();
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(): void {
    this.open = !this.open;
    localStorage.setItem(STORE, this.open ? '1' : '0');
  }

  /** Per frame: shown with the mine (or not). */
  update(shown: boolean): void {
    this.root.visible = shown;
    this.frame.visible = this.picture.visible = this.open;
    this.pill.visible = !this.open;
  }

  /** Is the picture on screen and in front of the eyes (within 50° of where the head points)? */
  watched(camera: Camera, deg = 50): boolean {
    if (!this.root.visible || !this.open) return false;
    const eye = camera.getWorldPosition(this.tmp);
    const at = this.picture.getWorldPosition(this.tmp2).sub(eye).normalize();
    return camera.getWorldDirection(eye).dot(at) > Math.cos((deg * Math.PI) / 180);
  }

  private drawFrame(): void {
    const [, g] = this.frameCanvas;
    g.clearRect(0, 0, FRAME_W, FRAME_H);
    glassCard(g, 2, 2, FRAME_W - 4, FRAME_H - 4, 34, 0.9);
    g.textBaseline = 'middle';
    const cy = TITLE_H / 2 + 6;
    g.fillStyle = '#7be0a0';
    g.font = `700 36px ${UI_FONT}`;
    g.fillText('360° View', MARGIN + 12, cy);
    const w = g.measureText('360° View').width;
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = `500 22px ${UI_FONT}`;
    g.fillText('4 CAMERAS', MARGIN + 30 + w, cy + 3);
    // Key hints on the right, as key caps.
    let x = FRAME_W - MARGIN - 8;
    for (const [k, label] of [['⇧H', 'hide'], ['⇧Y', 'camera'], ['Y', 'see through']].reverse()) {
      g.font = `500 22px ${UI_FONT}`;
      const lw = g.measureText(label).width;
      x -= lw;
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillText(label, x, cy + 1);
      g.font = `700 20px ${UI_FONT}`;
      const kw = Math.max(36, g.measureText(k).width + 18);
      x -= kw + 8;
      roundRect(g, x, cy - 17, kw, 34, 8);
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 1.5;
      g.stroke();
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.fillText(k, x + kw / 2, cy);
      g.textAlign = 'left';
      x -= 22;
    }
    // A dark well behind the picture.
    const ph = Math.round((PIC_H / PANEL_W) * FRAME_W);
    roundRect(g, MARGIN - 4, FRAME_H - MARGIN - ph - 4, FRAME_W - 2 * MARGIN + 8, ph + 8, 12);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fill();
    this.frame.material.map!.needsUpdate = true;
  }

  private drawPill(): void {
    const [, g] = this.pillCanvas;
    g.clearRect(0, 0, PILL_W, PILL_H);
    glassCard(g, 2, 2, PILL_W - 4, PILL_H - 4, 30, 0.7);
    g.textBaseline = 'middle';
    roundRect(g, 14, 13, 50, 38, 9);
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fill();
    g.fillStyle = '#fff';
    g.font = `700 20px ${UI_FONT}`;
    g.textAlign = 'center';
    g.fillText('⇧H', 39, 33);
    g.textAlign = 'left';
    g.font = `600 24px ${UI_FONT}`;
    g.fillText('360° View', 78, 33);
    this.pill.material.map!.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [this.frame, this.pill]) {
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    }
    this.picture.geometry.dispose();
    this.picture.material.dispose();
    this.root.removeFromParent();
  }
}
