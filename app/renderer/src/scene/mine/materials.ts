import { Color, DoubleSide, MeshStandardMaterial, type Texture } from 'three';
import { fabricTexture, glassTexture, grilleTexture, matTexture, paintWear, treadPlate, tyreTexture } from './textures';

/** Cheap 3D value noise shared by the injected shader snippets. */
export const GLSL_NOISE = /* glsl */ `
float mnHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mnNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mnHash(i), mnHash(i + vec3(1,0,0)), f.x), mix(mnHash(i + vec3(0,1,0)), mnHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(mnHash(i + vec3(0,0,1)), mnHash(i + vec3(1,0,1)), f.x), mix(mnHash(i + vec3(0,1,1)), mnHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

export interface DirtOptions {
  /** Height (object space, m) below which grime builds up; 0 = none. */
  top?: number;
  /** Dust on up-facing surfaces, 0..1. */
  dust?: number;
  /** Overall strength, 0..1. */
  amount?: number;
  color?: string;
}

/**
 * Grime and dust for a machine material: dirt rises from the ground (object
 * space y = 0) with noisy edges and drips, and dust settles on surfaces that
 * face up. Done in the shader, so it costs no textures and no UV care.
 */
export function dirty<T extends MeshStandardMaterial>(mat: T, o: DirtOptions = {}): T {
  const top = (o.top ?? 1.2).toFixed(3);
  const dust = (o.dust ?? 0.5).toFixed(3);
  const amount = (o.amount ?? 0.85).toFixed(3);
  const c = new Color(o.color ?? '#7a6550');
  const col = `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDirtP;\nvarying vec3 vDirtN;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 dp = vec4(transformed, 1.0);
          vec3 dn = objectNormal;
          #ifdef USE_INSTANCING
            dp = instanceMatrix * dp;
            dn = mat3(instanceMatrix) * dn;
          #endif
          vDirtP = dp.xyz;
          vDirtN = dn;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDirtP;\nvarying vec3 vDirtN;\n${GLSL_NOISE}\nfloat dirtMix = 0.0;`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float n1 = mnNoise(vDirtP * 1.7);
          float n2 = mnNoise(vDirtP * 6.1);
          float streak = mnNoise(vec3(vDirtP.x * 7.0, vDirtP.y * 0.7, vDirtP.z * 7.0));
          float low = ${top} > 0.0 ? smoothstep(${top}, ${top} * 0.1, vDirtP.y + (n1 - 0.5) * 0.5) : 0.0;
          float up = smoothstep(0.5, 0.95, normalize(vDirtN).y);
          float d = low * (0.5 + 0.6 * n2) + low * streak * 0.35 + up * ${dust} * (0.3 + 0.7 * n1 * n2 * 1.6);
          dirtMix = clamp(d, 0.0, 1.0) * ${amount};
          diffuseColor.rgb = mix(diffuseColor.rgb, ${col} * (0.75 + 0.5 * n2), dirtMix);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.97, dirtMix);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - dirtMix;');
  };
  mat.customProgramCacheKey = () => `dirt:${top}:${dust}:${amount}:${col}`;
  return mat;
}

/** Every material the mine's machines use, built once. */
export class Kit {
  readonly textures: Texture[] = [];
  readonly yellow: MeshStandardMaterial;
  readonly yellowClean: MeshStandardMaterial;
  readonly truckYellow: MeshStandardMaterial;
  readonly white: MeshStandardMaterial;
  readonly black: MeshStandardMaterial;
  readonly darkSteel: MeshStandardMaterial;
  readonly steel: MeshStandardMaterial;
  readonly wornSteel: MeshStandardMaterial;
  readonly liner: MeshStandardMaterial;
  readonly bladeSteel: MeshStandardMaterial;
  readonly chrome: MeshStandardMaterial;
  readonly mirror: MeshStandardMaterial;
  readonly rubber: MeshStandardMaterial;
  readonly tyre: MeshStandardMaterial;
  readonly tread: MeshStandardMaterial;
  readonly grille: MeshStandardMaterial;
  readonly glass: MeshStandardMaterial;
  readonly windscreen: MeshStandardMaterial;
  readonly darkGlass: MeshStandardMaterial;
  readonly plastic: MeshStandardMaterial;
  readonly plasticLight: MeshStandardMaterial;
  readonly fabric: MeshStandardMaterial;
  readonly mat: MeshStandardMaterial;
  readonly lens: MeshStandardMaterial;
  readonly amber: MeshStandardMaterial;
  readonly red: MeshStandardMaterial;
  readonly orange: MeshStandardMaterial;
  readonly concrete: MeshStandardMaterial;
  readonly rust: MeshStandardMaterial;
  readonly hose: MeshStandardMaterial;

  constructor() {
    const wear = paintWear();
    const tread = treadPlate();
    const grille = grilleTexture();
    const mat = matTexture();
    const fabric = fabricTexture();
    const tyre = tyreTexture();
    const glass = glassTexture(false);
    const windscreen = glassTexture(true);
    this.textures.push(wear.map, wear.rough, tread, grille, mat, fabric, tyre, glass, windscreen);

    const paint = (color: string, dirt: DirtOptions) =>
      dirty(new MeshStandardMaterial({ color, map: wear.map, roughnessMap: wear.rough, metalnessMap: wear.rough, roughness: 1, metalness: 1 }), dirt);
    this.yellow = paint('#e3a412', { top: 1.6, dust: 0.55 });
    this.yellowClean = paint('#e3a412', { top: 0, dust: 0.25, amount: 0.6 });
    this.truckYellow = paint('#d9a521', { top: 2.6, dust: 0.6 });
    this.white = paint('#e8e6df', { top: 0.9, dust: 0.5 });
    this.black = paint('#1d1d1c', { top: 1.4, dust: 0.6 });
    this.darkSteel = dirty(new MeshStandardMaterial({ color: '#3a3936', metalness: 0.6, roughness: 0.6 }), { top: 1.6, dust: 0.6 });
    this.steel = dirty(new MeshStandardMaterial({ color: '#77736c', metalness: 0.85, roughness: 0.45 }), { top: 1.0, dust: 0.4 });
    // Grousers and cutting edges: polished by the dirt.
    this.wornSteel = dirty(new MeshStandardMaterial({ color: '#86807a', metalness: 0.85, roughness: 0.4 }), { top: 0.25, dust: 0.3, amount: 0.6 });
    // Inside a dump body or a bucket: scraped bare by rock, dulled with fines.
    this.liner = dirty(new MeshStandardMaterial({ color: '#6c6259', metalness: 0.35, roughness: 0.82 }), { top: 0.6, dust: 0.85, amount: 0.9 });
    // Moldboard face: scoured by the dirt it pushes, streaked with it low down.
    this.bladeSteel = dirty(new MeshStandardMaterial({ color: '#7d7468', metalness: 0.7, roughness: 0.5 }), { top: 1.1, dust: 0.25, amount: 0.75 });
    this.chrome = new MeshStandardMaterial({ color: '#d8d8d8', metalness: 1, roughness: 0.12 });
    // Rear-view mirror glass: a little dusty, so it doesn't flare white with sky.
    this.mirror = new MeshStandardMaterial({ color: '#7d878d', metalness: 1, roughness: 0.08 });
    this.rubber = new MeshStandardMaterial({ color: '#141414', roughness: 0.9 });
    this.hose = new MeshStandardMaterial({ color: '#101010', roughness: 0.6 });
    this.tyre = dirty(new MeshStandardMaterial({ color: '#ffffff', map: tyre, bumpMap: tyre, bumpScale: 3, roughness: 0.92 }), { top: 3.4, dust: 0.3 });
    this.tread = dirty(new MeshStandardMaterial({ color: '#8a8478', map: tread, bumpMap: tread, bumpScale: 2, metalness: 0.7, roughness: 0.5 }), { top: 0, dust: 0.8 });
    this.grille = dirty(new MeshStandardMaterial({ color: '#555048', map: grille, metalness: 0.5, roughness: 0.7 }), { top: 1.2, dust: 0.4 });

    // Windows: tint + dust film in the texture's alpha.
    const glassMat = (map: Texture) =>
      new MeshStandardMaterial({ color: '#ffffff', map, transparent: true, roughness: 0.06, metalness: 0, envMapIntensity: 1.4, depthWrite: false, side: DoubleSide });
    this.glass = glassMat(glass);
    this.windscreen = glassMat(windscreen);
    this.darkGlass = new MeshStandardMaterial({ color: '#1a2226', roughness: 0.1, metalness: 0.2, envMapIntensity: 1.2 });

    this.plastic = new MeshStandardMaterial({ color: '#2a2b2c', map: fabric, bumpMap: fabric, bumpScale: 0.4, roughness: 0.78, envMapIntensity: 0.5 });
    this.plasticLight = new MeshStandardMaterial({ color: '#6b6c6a', map: fabric, bumpMap: fabric, bumpScale: 0.3, roughness: 0.8, envMapIntensity: 0.5 });
    this.fabric = new MeshStandardMaterial({ color: '#3a3d40', map: fabric, bumpMap: fabric, bumpScale: 1.2, roughness: 0.95, envMapIntensity: 0.5 });
    this.mat = dirty(new MeshStandardMaterial({ color: '#3b3a37', map: mat, bumpMap: mat, bumpScale: 1.5, roughness: 0.9, envMapIntensity: 0.5 }), {
      top: 0.3,
      dust: 0.5,
      color: '#6e5b47',
    });
    this.lens = new MeshStandardMaterial({ color: '#d9e2e6', emissive: '#fff6e0', emissiveIntensity: 0.15, roughness: 0.15, metalness: 0.1 });
    this.amber = new MeshStandardMaterial({ color: '#ff9a1a', emissive: '#ff8a00', emissiveIntensity: 0.6, roughness: 0.3 });
    this.red = new MeshStandardMaterial({ color: '#b3140f', roughness: 0.5 });
    this.orange = new MeshStandardMaterial({ color: '#ff5a0a', roughness: 0.6, side: DoubleSide });
    this.concrete = dirty(new MeshStandardMaterial({ color: '#9b958a', roughness: 0.95 }), { top: 2, dust: 0.6 });
    this.rust = dirty(new MeshStandardMaterial({ color: '#7a4a2a', metalness: 0.4, roughness: 0.8 }), { top: 2, dust: 0.5 });
    // Name each material after its field: handy in the inspector and in merged-mesh names.
    for (const [key, value] of Object.entries(this)) if (value instanceof MeshStandardMaterial) value.name = key;
  }
}
