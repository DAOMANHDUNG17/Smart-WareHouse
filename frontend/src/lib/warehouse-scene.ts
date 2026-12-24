/**
 * Live version of assets/login-warehouse.webp: same model, camera and framing, so the still image
 * can cross-fade into it. Loaded lazily by LoginScene3D; nothing else should import this file.
 */
import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CustomToneMapping, CylinderGeometry, DirectionalLight,
  ExtrudeGeometry, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, Path, PerspectiveCamera,
  NearestFilter, PlaneGeometry, PointLight, RingGeometry, Scene, ShaderChunk, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
  VSMShadowMap, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import type { Material, Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const YARD = 0.22;

const paint = (color: string) => new MeshLambertMaterial({ color });

function buildWarehouse() {
  const root = new Group();
  const white = paint('#fffdfd'), off = paint('#f7e6e6'), red = paint('#cf2434'), deep = paint('#8a1521'), blush = paint('#f0b9ba'),
    kraft = paint('#f4cdbb'), dark = paint('#3a1218'), glass = paint('#7c2b36'), grey = paint('#d9c3c3'), slab = paint('#fdeff0'),
    line = paint('#d9485a'), inner = paint('#e9c9c6'), seam = paint('#de4553'), lamp = new MeshBasicMaterial({ color: '#ffe9c9' });

  const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number, parent: Object3D = root) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  /** Box standing on y, not centred on it. */
  const box = (w: number, h: number, d: number, material: Material, x: number, y: number, z: number, parent: Object3D = root, radius = 0.03) =>
    add(radius ? new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)) : new BoxGeometry(w, h, d), material, x, y + h / 2, z, parent);
  const cylinder = (top: number, bottom: number, h: number, material: Material, x: number, y: number, z: number, parent: Object3D = root) =>
    add(new CylinderGeometry(top, bottom, h, 36), material, x, y, z, parent);

  box(16, 0.22, 17.6, slab, 0.1, 0, 1.7, root, 0.11);
  box(16.5, 0.1, 18.1, red, 0.1, 0, 1.7, root, 0.05);

  // Building: the front faces +z.
  const house = new Group();
  house.position.y = YARD;
  root.add(house);
  const w = 9, h = 4.3, d = 10, peak = 6.9, doorW = 4.6, doorH = 3.35;
  const points = (list: Array<[number, number]>) => list.map(([x, y]) => new Vector2(x, y));
  const outline = points([[-w / 2, 0], [w / 2, 0], [w / 2, h], [0, peak], [-w / 2, h]]);
  const front = new Shape(outline);
  front.holes.push(new Path(points([[-doorW / 2, 0.001], [-doorW / 2, doorH], [doorW / 2, doorH], [doorW / 2, 0.001]])));
  const wall = { depth: 0.24, bevelEnabled: false };
  add(new ExtrudeGeometry(front, wall), white, 0, 0, d / 2 - 0.24, house);
  add(new ExtrudeGeometry(new Shape(outline), wall), white, 0, 0, -d / 2, house);
  for (const side of [-1, 1]) {
    box(0.24, h, d, white, side * (w / 2 - 0.12), 0, 0, house, 0);
    for (let z = -4.7; z <= 4.75; z += 0.47) box(0.07, h - 0.55, 0.13, off, side * (w / 2 + 0.02), 0.45, z, house);
    box(0.16, 0.45, d + 0.02, red, side * (w / 2 + 0.03), 0, 0, house);
    box(1.67, 0.45, 0.14, red, side * 3.585, 0, d / 2 + 0.03, house);
  }
  box(w - 0.4, 0.05, d - 0.4, inner, 0, 0, 0, house, 0);

  // Roof
  const slope = Math.atan2(peak - h, w / 2), length = (w / 2 + 0.75) / Math.cos(slope);
  for (const side of [-1, 1]) {
    const half = new Group();
    half.position.set(0, peak + 0.1, 0);
    half.rotation.z = -side * slope;
    house.add(half);
    const middle = side * length / 2;
    box(length, 0.24, d + 1.5, red, middle, 0, 0, half, 0.06);
    for (let z = -5.5; z <= 5.55; z += 0.61) box(length - 0.1, 0.12, 0.1, seam, middle, 0.22, z, half, 0.04);
    for (const end of [-1, 1]) box(length + 0.05, 0.38, 0.16, white, middle, -0.1, end * (d / 2 + 0.78), half, 0.05);
    for (const z of [2.1, -1.7]) {
      box(1.5, 0.16, 1.7, glass, middle, 0.33, z, half, 0.04);
      box(1.75, 0.24, 1.95, white, middle, 0.2, z, half, 0.05);
    }
    cylinder(0.13, 0.13, d + 1.5, white, side * length, -0.02, 0, half).rotation.x = Math.PI / 2;
  }
  box(0.62, 0.2, d + 1.62, white, 0, peak + 0.26, 0, house, 0.09);
  cylinder(0.42, 0.42, 0.7, white, 0, peak + 0.75, -2.8, house);
  cylinder(0.62, 0.5, 0.2, red, 0, peak + 1.2, -2.8, house);

  // Gable window
  add(new TorusGeometry(0.52, 0.1, 14, 44), red, 0, 5.72, d / 2 + 0.03, house);
  cylinder(0.5, 0.5, 0.08, glass, 0, 5.72, d / 2, house).rotation.x = Math.PI / 2;
  box(1, 0.07, 0.06, white, 0, 5.685, d / 2 + 0.04, house);
  box(0.07, 1, 0.06, white, 0, 5.22, d / 2 + 0.04, house);

  // Door, shutter and sign board
  for (const side of [-1, 1]) box(0.22, doorH + 0.1, 0.34, red, side * (doorW / 2 + 0.06), 0, d / 2 - 0.05, house, 0.05);
  box(doorW + 0.34, 0.24, 0.34, red, 0, doorH, d / 2 - 0.05, house, 0.05);
  for (let i = 0; i < 5; i++) box(doorW - 0.05, 0.2, 0.1, off, 0, doorH - 0.22 - i * 0.215, d / 2 - 0.16, house, 0.045);
  box(doorW - 0.05, 0.1, 0.16, red, 0, doorH - 1.2, d / 2 - 0.16, house, 0.04);
  box(5.5, 0.78, 0.16, red, 0, 4.06, d / 2 + 0.05, house, 0.06);

  // Racks seen through the door
  const goods = [kraft, white, blush];
  for (const x of [-1.15, 1.15, 3.3]) {
    for (const y of [0.25, 1.35, 2.45]) {
      box(2.1, 0.1, 1.1, red, x, y, 0.9, house, 0.02);
      for (let k = 0; k < 3; k++) box(0.56, 0.5 + 0.1 * ((k * 7 + Math.floor(y * 10)) % 3), 0.75, goods[(k + Math.floor(y * 3)) % 3]!, x - 0.68 + k * 0.68, y + 0.1, 0.9, house, 0.04);
    }
    for (const a of [-1.05, 1.05]) for (const b of [-0.5, 0.5]) box(0.09, 3.5, 0.09, deep, x + a, 0, 0.9 + b, house, 0.02);
  }

  // Side windows, side door, wall lamps
  const west = -w / 2;
  for (const z of [-3.3, -0.9, 1.5]) {
    box(0.14, 1.25, 1.5, white, west - 0.05, 1.95, z, house, 0.04);
    box(0.14, 1.02, 1.27, glass, west - 0.08, 2.065, z, house, 0.02);
    box(0.18, 1.02, 0.07, white, west - 0.08, 2.065, z, house, 0.02);
    box(0.18, 0.07, 1.27, white, west - 0.08, 2.54, z, house, 0.02);
    box(0.34, 0.09, 1.65, red, west - 0.13, 1.87, z, house);
    box(0.75, 0.07, 1.75, red, west - 0.38, 3.27, z, house).rotation.z = 0.42;
  }
  box(0.16, 2.45, 1.25, red, west - 0.06, 0, 3.6, house, 0.04);
  box(0.16, 2.25, 1.02, white, west - 0.1, 0, 3.6, house);
  add(new SphereGeometry(0.07, 16, 16), red, west - 0.2, 1.1, 3.25, house);
  box(0.95, 0.08, 1.6, red, west - 0.42, 2.68, 3.6, house).rotation.z = 0.3;
  box(0.8, 0.1, 1.5, off, west - 0.45, 0, 3.6, house, 0.04);
  for (const x of [-3.45, 3.45]) {
    box(0.36, 0.12, 0.4, red, x, 3.35, d / 2 + 0.18, house, 0.05);
    add(new SphereGeometry(0.13, 20, 20), lamp, x, 3.3, d / 2 + 0.22, house).castShadow = false;
  }

  // Yard: cartons, pallets, paint, cones, trees
  const carton = (size: number, material: Material, x: number, y: number, z: number, turn = 0) => {
    const group = new Group();
    group.position.set(x, YARD + y, z);
    group.rotation.y = turn;
    root.add(group);
    const height = size * 0.8;
    box(size, height, size, material, 0, 0, 0, group, 0.05);
    box(size * 0.2, height + 0.012, size + 0.012, material === red ? white : red, 0, 0, 0, group, 0.02);
    box(size * 0.3, size * 0.2, 0.02, material === white ? blush : white, size * 0.27, height * 0.2, size / 2 + 0.006, group, 0);
  };
  const pallet = (x: number, y: number, z: number, turn: number, parent: Object3D) => {
    const group = new Group();
    group.position.set(x, y, z);
    group.rotation.y = turn;
    parent.add(group);
    for (let i = 0; i < 5; i++) box(1.7, 0.07, 0.26, blush, 0, 0.2, -0.66 + i * 0.33, group, 0.02);
    for (const a of [-0.72, 0, 0.72]) box(0.16, 0.2, 1.58, off, a, 0, 0, group, 0.02);
  };
  pallet(5.9, YARD, 6.3, -0.12, root);
  carton(0.8, white, 5.5, 0.27, 5.95, -0.12); carton(0.8, red, 6.32, 0.27, 5.85, -0.12); carton(0.8, kraft, 5.58, 0.27, 6.73, -0.12);
  carton(0.8, white, 6.4, 0.27, 6.63, -0.12); carton(0.8, kraft, 5.55, 0.92, 6, 0.1); carton(0.75, white, 6.35, 0.92, 6.2, -0.3);
  carton(0.62, red, 5.75, 1.57, 6.05, 0.25); carton(0.95, kraft, 3.7, 0, 6.1, 0.25); carton(0.6, white, 3.95, 0.76, 6.15, -0.2);
  carton(0.9, white, -6.1, 0, 5.2, 0.35); carton(0.65, red, -5.85, 0.72, 5.2, 0.1); carton(0.7, kraft, -6.45, 0, 6.2, -0.25);
  carton(1, kraft, 1.35, 0.05, 3.1, 0.1); carton(0.8, white, 1.4, 0.86, 3.1, -0.2); carton(0.9, red, 0.25, 0.05, 2.5, 0.2);
  carton(0.9, white, -1.2, 0.05, 2.2); carton(0.7, kraft, -1.2, 0.77, 2.2, 0.3);
  for (const x of [-2.75, 2.75]) box(0.16, 0.02, 5.2, line, x, YARD - 0.005, 8, root, 0).castShadow = false;
  for (const x of [3.3, -3.4]) {
    box(0.55, 0.07, 0.55, red, x, YARD, 9.9);
    cylinder(0.05, 0.2, 0.7, white, x, YARD + 0.41, 9.9);
    cylinder(0.115, 0.15, 0.16, red, x, YARD + 0.45, 9.9);
  }
  const tree = (x: number, z: number, size: number, material: Material) => {
    cylinder(0.1 * size, 0.13 * size, size, white, x, 0.5 * size, z);
    add(new SphereGeometry(0.95 * size, 40, 30), material, x, 1.75 * size, z).scale.y = 1.22;
  };
  tree(-7, 0.2, 1.05, blush); tree(-6.9, -3.2, 1.35, white); tree(6.9, 2.4, 1.15, blush); tree(6.7, -1.2, 1.5, white);

  // Forklift (drives along its own +x); the lift carries the forks and the load.
  const truck = new Group(), lift = new Group();
  box(1.75, 0.62, 1.15, red, -0.1, 0.3, 0, truck, 0.14); box(0.62, 0.5, 1.12, deep, -0.86, 0.75, 0, truck, 0.16);
  box(0.75, 0.22, 0.95, dark, -0.2, 0.9, 0, truck, 0.08); box(0.14, 0.62, 0.85, dark, -0.56, 1.05, 0, truck, 0.06);
  for (const z of [-0.5, 0.5]) { box(0.09, 1.5, 0.09, white, 0.52, 0.85, z, truck); box(0.09, 1.35, 0.09, white, -0.72, 1, z, truck); }
  box(1.55, 0.1, 1.2, white, -0.1, 2.32, 0, truck, 0.04);
  cylinder(0.2, 0.2, 0.05, dark, 0.27, 1.35, 0, truck).rotation.z = -0.9;
  cylinder(0.035, 0.035, 0.6, dark, 0.38, 1.12, 0, truck).rotation.z = 0.5;
  for (const [x, radius] of [[0.5, 0.36], [-0.75, 0.3]] as const) for (const z of [-0.56, 0.56]) {
    cylinder(radius, radius, 0.26, dark, x, radius, z, truck).rotation.x = Math.PI / 2;
    cylinder(radius * 0.5, radius * 0.5, 0.29, white, x, radius, z, truck).rotation.x = Math.PI / 2;
  }
  for (const z of [-0.36, 0.36]) { box(0.12, 2.7, 0.12, grey, 0.95, 0.08, z, truck); box(1.35, 0.07, 0.17, grey, 1.68, 0.42, z, lift, 0.02); }
  box(0.1, 0.12, 0.8, grey, 0.95, 2.65, 0, truck); box(0.1, 0.6, 0.95, deep, 1.06, 0.42, 0, lift);
  pallet(1.92, 0.48, 0, Math.PI / 2, lift);
  const load: Array<[Material, number, number, number]> = [[white, 1.52, 0.76, -0.4], [kraft, 2.32, 0.76, -0.4], [kraft, 1.52, 0.76, 0.4], [white, 2.32, 0.76, 0.4], [red, 1.75, 1.44, 0]];
  for (const [material, x, y, z] of load) {
    box(0.76, 0.66, 0.76, material, x, y, z, lift, 0.05);
    box(0.77, 0.665, 0.15, material === red ? white : red, x, y, z, lift, 0.02);
  }
  return { root, truck, lift };
}

/** One mesh per material: hundreds of small boxes would otherwise be hundreds of draw calls. */
function merged(source: Group): Group {
  source.updateMatrixWorld(true);
  const buckets = new Map<string, { material: Material; cast: boolean; parts: BufferGeometry[] }>();
  source.traverse(node => {
    if (!(node instanceof Mesh)) return;
    const material = node.material as Material, original = node.geometry as BufferGeometry;
    const part = original.index ? original.toNonIndexed() : original.clone();
    for (const name of Object.keys(part.attributes)) if (name !== 'position' && name !== 'normal') part.deleteAttribute(name);
    part.clearGroups();
    part.applyMatrix4(node.matrixWorld);
    const key = `${material.uuid}:${node.castShadow}`;
    const bucket = buckets.get(key) ?? { material, cast: node.castShadow, parts: [] };
    bucket.parts.push(part);
    buckets.set(key, bucket);
    original.dispose();
  });
  const result = new Group();
  for (const { material, cast, parts } of buckets.values()) {
    const mesh = new Mesh(mergeGeometries(parts), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    result.add(mesh);
    parts.forEach(part => part.dispose());
  }
  return result;
}

function canvasTexture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export interface WarehouseScene { start(): void; stop(): void; resize(): void; look(x: number, y: number): void; dispose(): void }

/** Throws when WebGL is missing or software-only; the caller then keeps the still image. */
export async function createWarehouseScene(canvas: HTMLCanvasElement): Promise<WarehouseScene> {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, failIfMajorPerformanceCaveat: true, powerPreference: 'low-power' });
  await document.fonts.load('700 20px "Be Vietnam Pro"').catch(() => undefined);
  // Roll highlights off softly instead of clipping the white walls.
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
    'vec3 CustomToneMapping( vec3 color ) { return mix( color, 1.0 - exp( -( color - 0.6 ) / 0.4 ) * 0.4, step( 0.6, color ) ); }');
  renderer.toneMapping = CustomToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = VSMShadowMap;
  renderer.setClearAlpha(0);

  const scene = new Scene();
  const { root, truck, lift } = buildWarehouse();
  const building = merged(root), truckBody = merged(truck), truckLift = merged(lift);
  const forklift = new Group();
  forklift.rotation.y = -0.5;
  forklift.add(truckBody, truckLift);
  scene.add(building, forklift);

  const sign = new Mesh(new PlaneGeometry(5.2, 0.65), new MeshLambertMaterial({ map: canvasTexture(2048, 256, context => {
    context.fillStyle = '#cf2434'; context.fillRect(0, 0, 2048, 256);
    context.fillStyle = '#fff'; context.textAlign = 'center'; context.textBaseline = 'middle';
    context.font = '700 150px "Be Vietnam Pro", sans-serif'; context.letterSpacing = '10px';
    context.fillText('SMART WAREHOUSE', 1024, 136);
  }) }));
  sign.position.set(0, 4.45 + YARD, 5.14);
  scene.add(sign);
  // Soft contact shadow that travels with the forklift; the sky lights below are baked once without it.
  const contact = new Mesh(new PlaneGeometry(4.9, 2.5), new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: canvasTexture(256, 128, context => {
    context.filter = 'blur(14px)'; context.fillStyle = 'rgba(120, 22, 38, .5)'; context.fillRect(36, 34, 184, 60);
  }) }));
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0.75, 0.006, 0);
  forklift.add(contact);

  // Sun + nine dim lights spread over the sky: together they give soft, ambient-occlusion-like shading.
  const target = new Vector3(0, 2, 2), sunIntensity = 3.3, skyIntensity = 2.05;
  const light = (color: string, intensity: number, direction: Vector3, size: number, radius: number, samples: number) => {
    const item = new DirectionalLight(color, intensity);
    item.position.copy(target).addScaledVector(direction.normalize(), 42);
    item.target.position.copy(target);
    item.castShadow = true;
    item.shadow.mapSize.set(size, size);
    item.shadow.radius = radius;
    item.shadow.blurSamples = samples;
    item.shadow.bias = -0.0006;
    item.shadow.normalBias = 0.03;
    Object.assign(item.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 90 });
    item.shadow.autoUpdate = false;
    item.shadow.needsUpdate = true;
    scene.add(item, item.target);
    return item;
  };
  const sun = light('#fffaf6', sunIntensity, new Vector3(-0.8, 1, 1), 2048, 3, 12);
  const sky = [new Vector3(0.05, 0.95, 0.3)];
  for (let i = 0; i < 4; i++) {
    const high = i * Math.PI / 2 + 0.3, low = high + Math.PI / 4;
    sky.push(new Vector3(Math.cos(high) * 0.8, 0.62, Math.sin(high) * 0.8), new Vector3(Math.cos(low) * 0.95, 0.31, Math.sin(low) * 0.95));
  }
  const skyLights = sky.map(direction => light('#ffe6ea', skyIntensity / sky.length, direction, 512, 7, 16));
  const bounce = new HemisphereLight('#ffe9ea', '#d8606c', 0.5);
  const lamp = new PointLight('#ffd9a8', 26, 11, 1.6);
  lamp.position.set(0, 3.4 + YARD, 2.2);
  scene.add(bounce, lamp);

  // The floor is the page's own gradient: only the light missing from it is drawn, as a rose shadow.
  const lit = new Color(0, 0, 0);
  for (const item of [sun, ...skyLights]) lit.add(item.color.clone().multiplyScalar(item.intensity * item.position.clone().sub(target).normalize().y));
  lit.add(bounce.color.clone().multiplyScalar(bounce.intensity));
  const floorPaint = new MeshLambertMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  floorPaint.color.setScalar(Math.PI / lit.g);
  floorPaint.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      'gl_FragColor = vec4( 0.32, 0.03, 0.055, 0.62 * smoothstep( 0.02, 1.0, 1.0 - outgoingLight.g ) );');
  };
  const floor = new Mesh(new PlaneGeometry(120, 120), floorPaint);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.renderOrder = -1;
  scene.add(floor);
  for (const [radius, width, opacity] of [[13.4, 0.09, 0.5], [16.2, 0.05, 0.3], [19.6, 0.05, 0.18]] as const) {
    const ring = new Mesh(new RingGeometry(radius, radius + width, 160), new MeshBasicMaterial({ color: '#d2354a', transparent: true, opacity, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0.1, 0.01, 1.7);
    ring.renderOrder = -2;
    scene.add(ring);
  }

  // Balls and cartons floating around the building; they bob at their own pace.
  const rose = paint('#f2a9b4'), ruby = paint('#c81e36'), pearl = paint('#fff6f5');
  const floaters = ([
    [-11.5, 6.6, 0.5, 0.55, rose, false], [-12, 1.6, 6, 0.3, ruby, false], [-5.5, 11, -3, 0.38, ruby, false], [9.5, 8.4, 0, 0.55, ruby, false],
    [10.5, 5.4, 5.5, 0.36, rose, false], [5, 11, -4, 0.34, rose, false], [-10.5, 9.6, 1.5, 0.8, pearl, true], [8.4, 11, -3, 0.85, ruby, true],
  ] as const).map(([x, y, z, size, material, carton]) => {
    const mesh = new Mesh(carton ? new RoundedBoxGeometry(size, size, size, 3, 0.09) : new SphereGeometry(size, 32, 24), material);
    mesh.position.set(x, y, z);
    if (carton) mesh.rotation.set(0.35, 0.5, 0.2);
    scene.add(mesh);
    return { mesh, y, turn: carton ? 0.25 : 0 };
  });

  // Camera: same resting pose as the still image, orbiting around the building.
  const camera = new PerspectiveCamera(20, 16 / 9, 1, 300);
  const pivot = new Vector3(0.2, 3, 2.2), distance = 55;
  const restAzimuth = Math.atan2(-0.6, 0.9), restElevation = Math.atan2(0.34, Math.hypot(0.6, 0.9));
  let wantX = 0, wantY = 0, atX = 0, atY = 0, time = 0, last = 0, frame = 0, running = false;

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width, height, false);
    // Mirrors `background-size/position` of .login-canvas:before, so the still image and the model overlap.
    const narrow = window.innerWidth <= 1100;
    const imageWidth = narrow ? width * 1.18 : Math.min(width, height * 16 / 9), imageHeight = imageWidth * 9 / 16;
    const left = width - imageWidth + (narrow ? window.innerWidth * 0.04 : 0), top = (height - imageHeight) / 2;
    camera.aspect = 16 / 9;
    camera.setViewOffset(imageWidth, imageHeight, -left + (0.5 - 0.655) * imageWidth, -top + (0.5 - 0.52) * imageHeight, width, height);
    if (!running) draw(0);
  }

  function draw(delta: number) {
    time += delta;
    const ease = 1 - Math.exp(-delta * 3.2), warmUp = Math.min(1, time / 2.5);
    atX += (wantX - atX) * ease;
    atY += (wantY - atY) * ease;
    const azimuth = restAzimuth - atX * 0.24 + Math.sin(time * 0.45) * 0.035 * warmUp;
    const elevation = restElevation + atY * 0.075 + Math.sin(time * 0.31) * 0.008 * warmUp;
    camera.position.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(distance).add(pivot);
    camera.lookAt(pivot);

    // Forklift: back off, wait, return, raise the load, lower it. Starts and ends at the resting pose.
    const cycle = time % 14;
    const smooth = (from: number, to: number) => { const t = Math.min(1, Math.max(0, (cycle - from) / (to - from))); return t * t * (3 - 2 * t); };
    const travel = -1.5 * (smooth(1, 4.2) - smooth(5, 8.2));
    forklift.position.set(-1.5 + travel * Math.cos(0.5), YARD, 8.1 + travel * Math.sin(0.5));
    truckLift.position.y = 0.75 * (smooth(8.8, 10.6) - smooth(11.6, 13.4));
    floaters.forEach(({ mesh, y, turn }, index) => { mesh.position.y = y + Math.sin(time * 0.8 + index * 1.7) * 0.28 * warmUp; mesh.rotation.y += turn * delta; });
    sun.shadow.needsUpdate = true;
    renderer.render(scene, camera);
  }

  function tick(now: number) {
    if (!running) return;
    draw(Math.min(0.05, (now - last) / 1000));
    last = now;
    frame = requestAnimationFrame(tick);
  }

  const forkliftMeshes = [...truckBody.children, ...truckLift.children];
  forkliftMeshes.forEach(mesh => { mesh.castShadow = false; });
  resize();
  draw(0);
  // VSM maps pack depth into bytes; three samples them linearly, which hatches every surface. Swap in unfiltered ones.
  for (const { shadow } of [sun, ...skyLights]) {
    const { x, y } = shadow.mapSize, plain = { minFilter: NearestFilter, magFilter: NearestFilter } as const;
    shadow.map?.dispose(); shadow.mapPass?.dispose();
    shadow.map = new WebGLRenderTarget(x, y, plain);
    shadow.mapPass = new WebGLRenderTarget(x, y, plain);
    shadow.needsUpdate = true;
  }
  draw(0);
  forkliftMeshes.forEach(mesh => { mesh.castShadow = true; });
  draw(0);

  return {
    resize,
    look(x, y) { wantX = x; wantY = y; },
    start() { if (running) return; running = true; last = performance.now(); frame = requestAnimationFrame(tick); },
    stop() { running = false; cancelAnimationFrame(frame); },
    dispose() {
      running = false;
      cancelAnimationFrame(frame);
      scene.traverse(node => {
        if (node instanceof DirectionalLight) node.dispose();
        if (!(node instanceof Mesh)) return;
        node.geometry.dispose();
        const material = node.material as MeshLambertMaterial;
        material.map?.dispose();
        material.dispose();
      });
      renderer.dispose();
    },
  };
}
