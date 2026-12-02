import * as THREE from 'three';
import type { SceneObjectDesc, SceneRunResult } from './scene-descriptors';

type Animated = {
  object: THREE.Object3D;
  type: 'float' | 'spin' | 'pulse' | 'flicker';
  axis: 'x' | 'y' | 'z';
  amplitude: number;
  speed: number;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
};

export type SceneObjectLayer = {
  group: THREE.Group;
  apply: (result: SceneRunResult) => void;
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

function makeObject(desc: SceneObjectDesc): THREE.Object3D {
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
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: desc.kind === 'box' || desc.kind === 'sphere' || desc.kind === 'torus' ? 0.35 : 0,
    roughness: 0.42,
    metalness: 0.25,
  });
  if (desc.kind === 'box') {
    return new THREE.Mesh(new THREE.BoxGeometry(desc.width ?? 0.4, desc.height ?? 0.4, desc.depth ?? 0.1), material);
  }
  if (desc.kind === 'sphere') {
    return new THREE.Mesh(new THREE.SphereGeometry(desc.radius ?? 0.3, 20, 14), material);
  }
  return new THREE.Mesh(new THREE.TorusGeometry(desc.radius ?? 0.3, desc.tube ?? 0.05, 10, 32), material);
}

export function createSceneObjectLayer(): SceneObjectLayer {
  const group = new THREE.Group();
  group.name = 'room-generated-objects';
  const nodes = new Map<string, THREE.Object3D>();
  let animated: Animated[] = [];

  function clear() {
    for (const child of [...group.children]) group.remove(child);
    nodes.clear();
    animated = [];
  }

  function apply(result: SceneRunResult) {
    clear();
    for (const desc of result.objects) {
      const object = makeObject(desc);
      object.name = desc.id;
      object.position.set(desc.position[0], desc.position[1], desc.position[2]);
      if (desc.rotation) object.rotation.set(desc.rotation[0], desc.rotation[1], desc.rotation[2]);
      if (typeof desc.scale === 'number') object.scale.setScalar(desc.scale);
      else if (Array.isArray(desc.scale)) object.scale.set(desc.scale[0], desc.scale[1], desc.scale[2]);
      group.add(object);
      nodes.set(desc.id, object);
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
      }];
    });
  }

  function update(elapsed: number) {
    for (const item of animated) {
      const phase = elapsed * item.speed;
      if (item.type === 'float') {
        item.object.position.copy(item.basePosition);
        item.object.position[item.axis] += Math.sin(phase) * item.amplitude;
      } else if (item.type === 'spin') {
        item.object.rotation.copy(item.baseRotation);
        item.object.rotation[item.axis] += phase;
      } else if (item.type === 'pulse') {
        const factor = 1 + Math.sin(phase) * item.amplitude;
        item.object.scale.copy(item.baseScale).multiplyScalar(factor);
      } else {
        item.object.visible = Math.sin(phase * 3.1) > -0.45;
      }
    }
  }

  return { group, apply, clear, update };
}
