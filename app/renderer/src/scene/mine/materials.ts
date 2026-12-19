import { Color, DataTexture, DoubleSide, LinearFilter, MeshStandardMaterial, NearestFilter, RedFormat, RepeatWrapping, SRGBColorSpace, ShaderChunk, UnsignedByteType, Vector4, type Texture } from 'three';
import { fabricTexture, glassTexture, grilleTexture, matTexture, paintWear, treadPlate, tyreTexture } from './textures';

/**
 * The terrain's baked sun shadows as a map for everything else (machines,
 * props): visibility of the sun 1.6 m above the ground, over the pit. Without
 * it a machine in a bench's shadow would stand in full sun (most of all at
 * dusk). The terrain fills it (terrain.ts); outside the box, full sun.
 */
export const SUN_MAP = {
  tex: { value: whitePixel() },
  /** x0, z0, 1 / width, 1 / depth (metres). */
  box: { value: new Vector4(0, 0, 0, 0) },
};

function whitePixel(): DataTexture {
  const t = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat, UnsignedByteType);
  t.unpackAlignment = 1;
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Reflective tape lights up in your own lights: how strongly (0: lights off or daylight, 1: night
 * with the work lights on). MineScene sets it with the light; the tape shader reads it.
 */
export const RETRO = { value: 0 };

/**
 * How much of the sky and the sun the cab glass reflects (1: as glass does, 0: none; a dev
 * switch to compare). See glassMat.
 */
export const GLARE = { value: 1 };

/**
 * Window glass: a little tint and a dust film (the texture's alpha) you see through, and on top
 * of that the sky and the sun reflected, as real glass does: about 4 % face on, much more at a
 * slant, a hard white glint where the sun catches it. With ordinary blending a reflection on a
 * see-through pane is scaled down by its opacity (here a few per cent), so it vanished: instead
 * the pane's opacity grows by what it reflects (the light behind is dimmed by as much, as it is
 * by real glass) and its colour carries the film and the reflection between them. The sky in it
 * is as bright as the sky seen (the scene's environment light is kept at half, as fill).
 */
function glassMat(map: Texture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', map, transparent: true, roughness: 0.06, metalness: 0, envMapIntensity: 2, depthWrite: false, side: DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlare = GLARE;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlare;').replace(
      '#include <opaque_fragment>',
      `{
        float film = diffuseColor.a;
        vec3 spec = totalSpecular * uGlare;
        float glint = clamp(dot(spec, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
        float a = clamp(film + (1.0 - film) * glint, film, 1.0);
        gl_FragColor = vec4(((totalDiffuse + totalEmissiveRadiance) * film + spec) / max(a, 1e-3), a);
      }`,
    );
  };
  m.customProgramCacheKey = () => 'cab-glass';
  return m;
}

/**
 * Conspicuity tape: red and white, retroreflective. It sends the light back where it came from, so
 * from the cab, beside the lights, it shines when it faces you and is near; from the side, not.
 */
function retroTape(): MeshStandardMaterial {
  const data = new Uint8Array(16 * 4);
  for (let i = 0; i < 16; i++) {
    const red = Math.floor(i / 4) % 2 === 0;
    data.set(red ? [196, 22, 18, 255] : [236, 236, 228, 255], i * 4);
  }
  const map = new DataTexture(data, 16, 1);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = NearestFilter;
  map.needsUpdate = true;
  const mat = new MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.35, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRetro = RETRO;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRetro;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        float facing = max(dot(normal, normalize(vViewPosition)), 0.0);
        float d = length(vViewPosition);
        totalEmissiveRadiance += diffuseColor.rgb * uRetro * pow(facing, 3.0) * clamp(1600.0 / (d * d + 40.0), 0.0, 8.0);
      }`,
    );
  };
  mat.customProgramCacheKey = () => 'retro-tape';
  return mat;
}

/** Sunlight on this material dimmed by SUN_MAP where it stands (keeps any onBeforeCompile it has). */
export function sunMapped<T extends MeshStandardMaterial>(mat: T): T {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.tSunMap = SUN_MAP.tex;
    sh.uniforms.uSunMap = SUN_MAP.box;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSunXZ;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 sw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sw = instanceMatrix * sw;
        #endif
        vSunXZ = (modelMatrix * sw).xz;
      }`,
    );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSunXZ;\nuniform sampler2D tSunMap;\nuniform vec4 uSunMap;')
      .replace(
        '#include <lights_fragment_begin>',
        `float sunHere = 1.0;
        {
          vec2 st = (vSunXZ - uSunMap.xy) * uSunMap.zw;
          if (uSunMap.z > 0.0 && all(greaterThan(st, vec2(0.0))) && all(lessThan(st, vec2(1.0)))) sunHere = texture2D(tSunMap, st).r;
        }
        ${ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= sunHere;')}`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey.call(mat)}:sunmap`;
  return mat;
}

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
  /**
   * Paint worn through at the parts' edges: chips of primer, and bare steel
   * where it's worst. Needs the `edge` attribute the Builder writes for
   * materials marked `userData.edgeWear`; parts without it don't wear.
   */
  wear?: number;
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
  const wear = (o.wear ?? 0).toFixed(3);
  if (o.wear) mat.userData.edgeWear = true;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDirtP;\nvarying vec3 vDirtN;${o.wear ? '\nattribute vec4 edge;\nvarying vec4 vEdge;' : ''}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${o.wear ? 'vEdge = edge;' : ''}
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
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vDirtP;\nvarying vec3 vDirtN;\n${GLSL_NOISE}\nfloat dirtMix = 0.0;\nfloat wearMix = 0.0;\nfloat wearBare = 0.0;${o.wear ? '\nvarying vec4 vEdge;' : ''}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${
          o.wear
            ? `{
          // Metres to the nearest edge of this face (none for parts without the attribute).
          vec2 ec = min(vEdge.xy, vEdge.zw - vEdge.xy);
          float ed = (vEdge.z > 0.001 && vEdge.w > 0.001) ? min(ec.x, ec.y) : 9.0;
          float wn = mnNoise(vDirtP * 13.0) * 0.6 + mnNoise(vDirtP * 37.0) * 0.4;
          // Worn in patches along an edge (where it gets knocked), not all the way round.
          float wPatch = smoothstep(0.42, 0.66, mnNoise(vDirtP * 3.1 + 7.0));
          // A ragged band a few centimetres wide, never more than a quarter of a thin part's face.
          float wide = min(0.012 + wn * 0.05, 0.22 * min(vEdge.z, vEdge.w));
          float band = 1.0 - smoothstep(0.0, wide, ed);
          float chip = band * wPatch * (0.45 + wn * 0.9) * ${wear};
          wearMix = smoothstep(0.35, 0.6, chip);
          wearBare = smoothstep(0.7, 0.95, chip);
          // Grey primer, then steel rubbed bright.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.17), wearMix);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.41, 0.39), wearBare);
        }`
            : ''
        }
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
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(roughnessFactor, 0.8, wearMix), 0.38, wearBare), 0.97, dirtMix);',
      )
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(mix(metalnessFactor, 0.0, wearMix), 0.9, wearBare) * (1.0 - dirtMix);');
  };
  mat.customProgramCacheKey = () => `dirt:${top}:${dust}:${amount}:${col}:${wear}`;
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
  readonly dozerLamp: MeshStandardMaterial;
  readonly truckLamp: MeshStandardMaterial;
  readonly amber: MeshStandardMaterial;
  readonly red: MeshStandardMaterial;
  readonly orange: MeshStandardMaterial;
  readonly concrete: MeshStandardMaterial;
  readonly rust: MeshStandardMaterial;
  readonly hose: MeshStandardMaterial;
  readonly reflector: MeshStandardMaterial;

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
    // Machines worked hard: the paint is through at the edges. The cab's inside (yellowClean) isn't.
    this.yellow = paint('#e3a412', { top: 1.6, dust: 0.55, wear: 1 });
    this.yellowClean = paint('#e3a412', { top: 0, dust: 0.25, amount: 0.6 });
    this.truckYellow = paint('#d9a521', { top: 2.6, dust: 0.6, wear: 1 });
    this.white = paint('#e8e6df', { top: 0.9, dust: 0.5, wear: 0.7 });
    this.black = paint('#1d1d1c', { top: 1.4, dust: 0.6, wear: 0.8 });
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

    // Windows: tint + dust film in the texture's alpha, the sky and the sun reflected.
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
    // The lamps of the dozer and the truck you drive: lit with their work lights (F), not with the night.
    this.dozerLamp = this.lens.clone();
    this.truckLamp = this.lens.clone();
    this.amber = new MeshStandardMaterial({ color: '#ff9a1a', emissive: '#ff8a00', emissiveIntensity: 0.6, roughness: 0.3 });
    this.red = new MeshStandardMaterial({ color: '#b3140f', roughness: 0.5 });
    this.orange = new MeshStandardMaterial({ color: '#ff5a0a', roughness: 0.6, side: DoubleSide });
    this.concrete = dirty(new MeshStandardMaterial({ color: '#9b958a', roughness: 0.95 }), { top: 2, dust: 0.6 });
    this.reflector = retroTape();
    this.rust = dirty(new MeshStandardMaterial({ color: '#7a4a2a', metalness: 0.4, roughness: 0.8 }), { top: 2, dust: 0.5 });
    // Name each material after its field: handy in the inspector and in merged-mesh names.
    // Every one is in the pit's shadows when its machine is.
    for (const [key, value] of Object.entries(this)) {
      if (!(value instanceof MeshStandardMaterial)) continue;
      value.name = key;
      sunMapped(value);
    }
  }
}
