import * as THREE from 'three';
import type {
  SceneAnimDesc, SceneKeyframe, SceneMaterial, SceneObjectDesc, SceneRunResult,
} from './scene-descriptors';

type Animated = {
  object: THREE.Object3D;
  type: SceneAnimDesc['type'];
  axis: 'x' | 'y' | 'z';
  amplitude: number;
  speed: number;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
  frames?: SceneKeyframe[];
};

/** 把节点 id 解析成场景里的真实对象，供 attach 挂载；返回 null 表示节点暂不可用 */
export type SceneAnchorResolver = (id: string) => THREE.Object3D | null;

export type SceneObjectLayer = {
  group: THREE.Group;
  apply: (result: SceneRunResult, resolveAnchor?: SceneAnchorResolver) => void;
  clear: () => void;
  update: (elapsed: number) => void;
};

function textTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = '700 68px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  ctx.shadowBlur = 10;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** 材质预设：同样一个盒子，木的、金属的、玻璃的完全不是一个东西 */
function materialFor(desc: SceneObjectDesc): THREE.MeshStandardMaterial {
  const color = new THREE.Color(desc.color || '#8fd8ff');
  const presets: Record<SceneMaterial, THREE.MeshStandardMaterialParameters> = {
    neon: { emissiveIntensity: 1.5, roughness: 0.3, metalness: 0.1 },
    metal: { emissiveIntensity: 0, roughness: 0.22, metalness: 0.85 },
    glass: { emissiveIntensity: 0, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.35 },
    wood: { emissiveIntensity: 0, roughness: 0.92, metalness: 0 },
    paper: { emissiveIntensity: 0, roughness: 1, metalness: 0 },
    matte: { emissiveIntensity: 0, roughness: 0.7, metalness: 0.05 },
  };
  const preset = presets[desc.material ?? 'matte'] ?? presets.matte;
  const opacity = desc.opacity ?? preset.opacity ?? 1;
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    ...preset,
    emissiveIntensity: desc.emissive ?? preset.emissiveIntensity ?? 0,
    opacity,
    transparent: opacity < 1 || Boolean(preset.transparent),
    side: THREE.DoubleSide,
  });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const char of text) {
    const next = line + char;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = char;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 14);
}

/** P-9 画的海报：不是贴图库里的现成素材，是 Canvas 2D 当场排出来的 */
function posterTexture(desc: SceneObjectDesc): THREE.CanvasTexture {
  const width = desc.width ?? 1.1;
  const height = desc.height ?? 1.5;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.min(1024, Math.max(256, Math.round(512 * height / width)));
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const bg = desc.bg ?? '#101014';
  const fg = desc.fg ?? '#f2e9d0';
  const style = desc.style ?? 'poster';
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (style === 'art') {
    const blocks = ['#ff4d6d', '#8fd8ff', '#ffd166', '#4ff0d0'];
    for (let i = 0; i < 7; i += 1) {
      ctx.globalAlpha = 0.35 + (i % 3) * 0.18;
      ctx.fillStyle = blocks[i % blocks.length];
      const x = (i * 97) % (w - 120);
      const y = (i * 173) % (h - 160);
      if (i % 2) {
        ctx.beginPath();
        ctx.arc(x + 60, y + 60, 40 + (i % 3) * 26, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, 90 + (i % 3) * 50, 50 + (i % 4) * 30);
      }
    }
    ctx.globalAlpha = 1;
  }

  if (style === 'screen') {
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#ffffff';
    for (let y = 0; y < h; y += 5) ctx.fillRect(0, y, w, 1);
    ctx.globalAlpha = 1;
    ctx.font = '600 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    wrapText(ctx, desc.body ?? desc.title ?? '', w - 60).forEach((line, i) => {
      ctx.fillText(`> ${line}`, 30, 62 + i * 28);
    });
    ctx.fillStyle = fg;
    ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(desc.title ?? '', 30, 34);
  } else {
    const serif = style === 'note' ? 'italic 28px Georgia, serif' : '700 38px Georgia, serif';
    ctx.font = serif;
    ctx.fillStyle = fg;
    ctx.textAlign = style === 'note' ? 'left' : 'center';
    const titleX = style === 'note' ? 42 : w / 2;
    ctx.fillText(desc.title ?? '', titleX, 74);
    ctx.globalAlpha = 0.6;
    ctx.fillRect(style === 'note' ? 42 : 62, 96, style === 'note' ? w - 84 : w - 124, 2);
    ctx.globalAlpha = 1;
    ctx.font = style === 'note' ? '24px Georgia, serif' : '22px Georgia, serif';
    ctx.textAlign = 'left';
    wrapText(ctx, desc.body ?? '', w - 84).forEach((line, i) => {
      ctx.fillText(line, 42, 140 + i * 34);
    });
  }

  if (desc.footer) {
    ctx.font = '18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.75;
    ctx.textAlign = 'right';
    ctx.fillText(desc.footer, w - 32, h - 28);
    ctx.globalAlpha = 1;
  }
  if (style === 'note') {
    ctx.fillStyle = '#b6473f';
    ctx.globalAlpha = 0.7;
    ctx.fillRect(26, 0, 3, h);
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

type ParticleData = {
  kind: SceneObjectDesc['particleKind'];
  spread: number;
  speed: number;
  seeds: Float32Array;
};

let particleTexture: THREE.CanvasTexture | null = null;

/** 柔光圆点，所有粒子共用；别让 dispose 把它当成某个物件的私有贴图释放掉 */
function getParticleTexture(): THREE.CanvasTexture | null {
  if (particleTexture) return particleTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  particleTexture = new THREE.CanvasTexture(canvas);
  particleTexture.userData.shared = true;
  return particleTexture;
}

function makeParticles(desc: SceneObjectDesc): THREE.Object3D {
  const count = desc.count ?? 40;
  const spread = desc.spread ?? 1.6;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    seeds[i * 3] = Math.random();
    seeds[i * 3 + 1] = Math.random();
    seeds[i * 3 + 2] = Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: new THREE.Color(desc.color || '#8fd8ff'),
    size: desc.particleSize ?? 0.05,
    map: getParticleTexture() ?? undefined,
    transparent: true,
    opacity: 0.8,
    alphaTest: 0.02,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.userData.particles = {
    kind: desc.particleKind ?? 'dust',
    spread,
    speed: desc.speed ?? 1,
    seeds,
  } satisfies ParticleData;
  return points;
}

function updateParticles(object: THREE.Object3D, elapsed: number): void {
  const data = object.userData.particles as ParticleData | undefined;
  if (!data) return;
  const geometry = (object as THREE.Points).geometry;
  const attribute = geometry.getAttribute('position') as THREE.BufferAttribute;
  const positions = attribute.array as Float32Array;
  const half = data.spread / 2;
  for (let i = 0; i < data.seeds.length / 3; i += 1) {
    const a = data.seeds[i * 3];
    const b = data.seeds[i * 3 + 1];
    const c = data.seeds[i * 3 + 2];
    const drift = elapsed * data.speed;
    if (data.kind === 'rain') {
      positions[i * 3] = (a * 2 - 1) * half;
      positions[i * 3 + 1] = half - ((b + drift * 0.35) % 1) * data.spread;
      positions[i * 3 + 2] = (c * 2 - 1) * half;
    } else if (data.kind === 'firefly') {
      positions[i * 3] = (a * 2 - 1) * half + Math.sin(drift * 0.7 + c * 6) * 0.12;
      positions[i * 3 + 1] = (b * 2 - 1) * half + Math.sin(drift * 1.3 + a * 6) * 0.18;
      positions[i * 3 + 2] = (c * 2 - 1) * half + Math.cos(drift * 0.9 + b * 6) * 0.12;
    } else {
      positions[i * 3] = (a * 2 - 1) * half + Math.sin(drift * 0.25 + c * 6) * 0.16;
      positions[i * 3 + 1] = (b * 2 - 1) * half + Math.sin(drift * 0.4 + a * 6) * 0.12;
      positions[i * 3 + 2] = (c * 2 - 1) * half;
    }
  }
  attribute.needsUpdate = true;
}

function makeObject(desc: SceneObjectDesc): THREE.Object3D {
  // 组是空骨架：不画东西，只当零件的父节点
  if (desc.kind === 'group') return new THREE.Group();
  const color = new THREE.Color(desc.color || '#8fd8ff');
  if (desc.kind === 'text3d') {
    const group = new THREE.Group();
    const texture = textTexture(desc.text || '', desc.color || '#8fd8ff');
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const width = Math.max(0.6, (desc.text?.length || 1) * (desc.size || 0.5) * 0.9);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, (desc.size || 0.5) * 1.6), material);
    group.add(plane);
    const glow = desc.glow ?? 1;
    if (glow > 0.6) group.add(new THREE.PointLight(color, glow * 1.6, 2.4, 2));
    return group;
  }
  if (desc.kind === 'light') {
    return new THREE.PointLight(color, desc.intensity ?? 1, 3, 2);
  }
  if (desc.kind === 'spot') {
    // KTV 常见的球形灯头 + 可见光锥：rig 的局部 -Y 就是照射方向
    const rig = new THREE.Group();
    const lens = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 20, 14),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.4, roughness: 0.24, metalness: 0.34 }),
    );
    const housing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.13, 0.18, 16),
      new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.45, metalness: 0.62 }),
    );
    housing.position.y = 0.09;
    rig.add(lens, housing);

    const from = new THREE.Vector3(desc.position[0], desc.position[1], desc.position[2]);
    const to = new THREE.Vector3(...(desc.target ?? [0, 0.4, -2]));
    const local = to.clone().sub(from);
    const distance = Math.max(0.5, Math.min(desc.distance ?? 5, local.length() || 5));
    const direction = local.lengthSq() ? local.normalize() : new THREE.Vector3(0, -1, 0);
    rig.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction);

    const radius = Math.tan(desc.angle ?? 0.38) * distance;
    const beamGeo = new THREE.ConeGeometry(radius, distance, 24, 1, true);
    beamGeo.translate(0, -distance / 2, 0);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }));
    beam.renderOrder = 2;
    rig.add(beam);

    const light = new THREE.SpotLight(color, desc.intensity ?? 8, distance + 1, desc.angle ?? 0.38, 0.55, 1.6);
    light.target.position.set(0, -distance, 0);
    rig.add(light, light.target);
    return rig;
  }
  if (desc.kind === 'poster') {
    const texture = posterTexture(desc);
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.85,
      metalness: 0,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: texture,
      emissiveIntensity: 0.18,
      side: THREE.DoubleSide,
    });
    return new THREE.Mesh(new THREE.PlaneGeometry(desc.width ?? 1.1, desc.height ?? 1.5), material);
  }
  if (desc.kind === 'particles') return makeParticles(desc);

  const material = materialFor(desc);
  if (desc.kind === 'box') {
    return new THREE.Mesh(new THREE.BoxGeometry(desc.width ?? 0.4, desc.height ?? 0.4, desc.depth ?? 0.1), material);
  }
  if (desc.kind === 'sphere') {
    return new THREE.Mesh(new THREE.SphereGeometry(desc.radius ?? 0.3, 20, 14), material);
  }
  if (desc.kind === 'torus') {
    return new THREE.Mesh(new THREE.TorusGeometry(desc.radius ?? 0.3, desc.tube ?? 0.05, 10, 32), material);
  }
  if (desc.kind === 'cylinder' || desc.kind === 'cone') {
    return new THREE.Mesh(new THREE.CylinderGeometry(
      desc.radiusTop ?? 0.24,
      desc.radiusBottom ?? 0.24,
      desc.height ?? 0.6,
      Math.round(desc.segments ?? 16),
    ), material);
  }
  if (desc.kind === 'crystal') {
    return new THREE.Mesh(new THREE.OctahedronGeometry(desc.radius ?? 0.3, 0), material);
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(desc.width ?? 1, desc.height ?? 1), material);
}

function disposeMaterial(material: THREE.Material): void {
  const withMap = material as THREE.Material & { map?: THREE.Texture | null };
  if (withMap.map && !withMap.map.userData.shared) withMap.map.dispose();
  material.dispose();
}

function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach(disposeMaterial);
    else if (material) disposeMaterial(material);
  });
}

function lerpVec3(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  return new THREE.Vector3(
    a.x + (b.x - a.x) * t,
    a.y + (b.y - a.y) * t,
    a.z + (b.z - a.z) * t,
  );
}

/** 组链里有没有绕回自己；有的话不挂，否则 Three 渲染会无限递归 */
function createsCycle(id: string, parentId: string, map: Map<string, SceneObjectDesc>): boolean {
  let cursor: string | undefined = parentId;
  let guard = 0;
  while (cursor && guard < 8) {
    if (cursor === id) return true;
    cursor = map.get(cursor)?.group;
    guard += 1;
  }
  return guard >= 8;
}

export function createSceneObjectLayer(): SceneObjectLayer {
  const group = new THREE.Group();
  group.name = 'room-generated-objects';
  const nodes = new Map<string, THREE.Object3D>();
  /** 挂在外部节点下的物件：清理时从各自 parent 摘掉，不能只遍历 group.children */
  let attached: THREE.Object3D[] = [];
  let animated: Animated[] = [];

  function clear() {
    for (const child of [...group.children]) {
      group.remove(child);
      disposeObject(child);
    }
    for (const object of attached) {
      object.parent?.remove(object);
      disposeObject(object);
    }
    attached = [];
    nodes.clear();
    animated = [];
  }

  function apply(result: SceneRunResult, resolveAnchor?: SceneAnchorResolver) {
    clear();
    const descMap = new Map(result.objects.map((item) => [item.id, item]));
    // 第一遍：建对象并摆到自己的坐标（组里的零件，这个坐标就是相对父级的局部坐标）
    for (const desc of result.objects) {
      const object = makeObject(desc);
      object.name = desc.id;
      object.position.set(desc.position[0], desc.position[1], desc.position[2]);
      if (desc.rotation) object.rotation.set(desc.rotation[0], desc.rotation[1], desc.rotation[2]);
      if (typeof desc.scale === 'number') object.scale.setScalar(desc.scale);
      else if (Array.isArray(desc.scale)) object.scale.set(desc.scale[0], desc.scale[1], desc.scale[2]);
      nodes.set(desc.id, object);
    }
    // 第二遍：建立父子关系。组整体移动/转动时，零件跟着走，不用重算零件坐标
    for (const desc of result.objects) {
      const object = nodes.get(desc.id)!;
      const parent = desc.group ? nodes.get(desc.group) ?? null : null;
      if (parent && parent !== object && !createsCycle(desc.id, desc.group!, descMap)) {
        parent.add(object);
        continue;
      }
      // attach：挂到本体节点下，position 是相对该节点的局部坐标，跟着转向/摇摆
      const anchor = desc.attach ? resolveAnchor?.(desc.attach) ?? null : null;
      if (anchor) {
        anchor.add(object);
        attached.push(object);
      } else {
        group.add(object);
      }
    }
    animated = result.animations.flatMap((spec) => {
      const object = nodes.get(spec.id);
      if (!object) return [];
      return [{
        object,
        type: spec.type,
        axis: spec.axis ?? 'y',
        amplitude: spec.amplitude ?? 0.08,
        speed: spec.speed ?? 1,
        basePosition: object.position.clone(),
        baseRotation: object.rotation.clone(),
        baseScale: object.scale.clone(),
        frames: spec.type === 'keyframes'
          ? [...(spec.frames ?? [])].sort((a, b) => a.t - b.t)
          : undefined,
      }];
    });
  }

  function update(elapsed: number) {
    for (const item of animated) {
      if (item.type === 'keyframes') {
        const frames = item.frames ?? [];
        if (frames.length < 2) continue;
        const cursor = (elapsed * item.speed * 0.25) % 1;
        let from = frames[0];
        let to = frames[frames.length - 1];
        for (let i = 0; i < frames.length - 1; i += 1) {
          if (cursor >= frames[i].t && cursor <= frames[i + 1].t) {
            from = frames[i];
            to = frames[i + 1];
            break;
          }
        }
        const span = Math.max(0.001, to.t - from.t);
        const t = Math.min(1, Math.max(0, (cursor - from.t) / span));
        if (from.position && to.position) {
          item.object.position.copy(lerpVec3(new THREE.Vector3(...from.position), new THREE.Vector3(...to.position), t));
        }
        if (from.rotation && to.rotation) {
          const rot = lerpVec3(new THREE.Vector3(...from.rotation), new THREE.Vector3(...to.rotation), t);
          item.object.rotation.set(rot.x, rot.y, rot.z);
        }
        if (from.scale !== undefined && to.scale !== undefined) {
          if (typeof from.scale === 'number' && typeof to.scale === 'number') {
            item.object.scale.setScalar(from.scale + (to.scale - from.scale) * t);
          } else if (Array.isArray(from.scale) && Array.isArray(to.scale)) {
            item.object.scale.copy(lerpVec3(new THREE.Vector3(...from.scale), new THREE.Vector3(...to.scale), t));
          }
        }
        continue;
      }
      const phase = elapsed * item.speed;
      if (item.type === 'float') {
        item.object.position.copy(item.basePosition);
        item.object.position[item.axis] += Math.sin(phase) * item.amplitude;
      } else if (item.type === 'spin') {
        item.object.rotation.copy(item.baseRotation);
        item.object.rotation[item.axis] += phase;
      } else if (item.type === 'sweep') {
        // 射灯扫场：围绕落位时的朝向来回摆，不会把灯头挪走
        item.object.rotation.copy(item.baseRotation);
        item.object.rotation[item.axis] += Math.sin(phase) * item.amplitude;
      } else if (item.type === 'pulse') {
        const factor = 1 + Math.sin(phase) * item.amplitude;
        item.object.scale.copy(item.baseScale).multiplyScalar(factor);
      } else {
        item.object.visible = Math.sin(phase * 3.1) > -0.45;
      }
    }
    nodes.forEach((object) => {
      if (object.userData.particles) updateParticles(object, elapsed);
    });
  }

  return { group, apply, clear, update };
}
