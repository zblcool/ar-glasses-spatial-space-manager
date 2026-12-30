import { BufferGeometry, Group, LoadingManager, Mesh, MeshStandardMaterial, Object3D, Points, PointsMaterial } from 'three';
import type { ModelFile } from '../../../shared/types';

/** File types the viewer opens (the main file; textures etc. come along). */
export const MODEL_EXTENSIONS = ['glb', 'gltf', 'obj', 'usdz', 'usd', 'usda', 'usdc', 'stl', 'ply', 'fbx', '3mf', 'dae'];

export const extOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
const baseName = (p: string) => p.split(/[\\/]/).pop()!.toLowerCase();

/** How far a file is: its shape is being read, or its pictures (so many of those known by now). */
export type LoadStep = { step: 'shape' } | { step: 'pictures'; done: number; of: number };

/**
 * Turn a model file (plus the textures / .mtl / .bin it refers to, if given)
 * into a three.js object. Every file becomes a blob URL; the loaders' requests
 * for "texture.png" or "textures/wood.jpg" are redirected to the matching
 * file by name.
 */
export async function loadModel(files: ModelFile[], report: (s: LoadStep) => void = () => {}): Promise<{ root: Object3D; name: string }> {
  const main = files.find((f) => MODEL_EXTENSIONS.includes(extOf(f.name)));
  if (!main) throw new Error(`not a supported model (${MODEL_EXTENSIONS.join(', ')})`);
  const ext = extOf(main.name);

  const urls = new Map<string, string>();
  const made: string[] = [];
  for (const f of files) {
    const url = URL.createObjectURL(new Blob([f.data]));
    made.push(url);
    urls.set(f.name.toLowerCase().replace(/\\/g, '/'), url);
    if (!urls.has(baseName(f.name))) urls.set(baseName(f.name), url);
  }
  const ours = new Set(made);
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (ours.has(url)) return url;
    const clean = decodeURIComponent(url.split(/[?#]/)[0]).replace(/\\/g, '/');
    // Relative to a blob URL ("blob:http://host/textures/a.png"): try the relative path, then the name.
    const rel = clean.replace(/^blob:[^/]+\/\/[^/]+\//, '').toLowerCase();
    return urls.get(rel) ?? urls.get(baseName(clean)) ?? url;
  });
  // (The loaders count the model file among them; what follows it are its pictures.)
  manager.onProgress = (_url, done, of) => {
    if (of > 1) report({ step: 'pictures', done: Math.max(0, done - 1), of: of - 1 });
  };
  const mainUrl = urls.get(main.name.toLowerCase().replace(/\\/g, '/'))!;
  // Textures keep loading for a moment after the model is ready.
  const release = () => setTimeout(() => made.forEach((u) => URL.revokeObjectURL(u)), 60_000);

  report({ step: 'shape' });
  try {
    const read = await parse(ext, main, mainUrl, urls, manager);
    // STL and PLY give a bare mesh: findParts needs something round it (it may put pieces in its place).
    const root = read instanceof Mesh || read instanceof Points ? new Group().add(read) : read;
    root.name ||= main.name;
    // Files for printing have their height along Z.
    if (ext === 'stl' || ext === '3mf') root.rotation.x -= Math.PI / 2;
    return { root, name: baseName(main.name).replace(/\.[^.]+$/, '') };
  } finally {
    release();
  }
}

async function parse(ext: string, main: ModelFile, url: string, urls: Map<string, string>, manager: LoadingManager): Promise<Object3D> {
  switch (ext) {
    case 'glb':
    case 'gltf': {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
      const gltf = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
      return gltf.scene;
    }
    case 'obj': {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
      const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js');
      const text = new TextDecoder().decode(main.data);
      const loader = new OBJLoader(manager);
      const lib = /^\s*mtllib\s+(.+?)\s*$/m.exec(text)?.[1];
      const mtlUrl = lib ? (urls.get(lib.toLowerCase()) ?? urls.get(baseName(lib))) : undefined;
      if (mtlUrl) {
        const materials = await new MTLLoader(manager).loadAsync(mtlUrl);
        materials.preload();
        loader.setMaterials(materials);
      }
      const root = loader.parse(text);
      if (!mtlUrl) root.traverse((o) => o instanceof Mesh && (o.material = new MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.6, metalness: 0.1 })));
      return root;
    }
    case 'usdz':
    case 'usd':
    case 'usda':
    case 'usdc': {
      const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js');
      return await new USDLoader(manager).loadAsync(url);
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      const geo = new STLLoader(manager).parse(main.data);
      const colored = (geo as BufferGeometry & { hasColors?: boolean }).hasColors === true;
      return new Mesh(geo, new MeshStandardMaterial({ color: colored ? 0xffffff : 0xc9ced6, vertexColors: colored, roughness: 0.55, metalness: 0.15 }));
    }
    case 'ply': {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
      const geo = new PLYLoader(manager).parse(main.data);
      const colored = !!geo.attributes.color;
      if (!geo.index) {
        // A point cloud (no faces).
        return new Points(geo, new PointsMaterial({ size: 0.004, vertexColors: colored, color: colored ? 0xffffff : 0xc9ced6 }));
      }
      if (!geo.attributes.normal) geo.computeVertexNormals();
      return new Mesh(geo, new MeshStandardMaterial({ color: colored ? 0xffffff : 0xc9ced6, vertexColors: colored, roughness: 0.6 }));
    }
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      return await new FBXLoader(manager).loadAsync(url);
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
      return await new ThreeMFLoader(manager).loadAsync(url);
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
      const c = await new ColladaLoader(manager).loadAsync(url);
      if (!c) throw new Error('could not read the Collada file');
      return c.scene;
    }
    default:
      throw new Error(`.${ext} is not supported`);
  }
}
