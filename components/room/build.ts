/**
 * 3088，一间封闭幽暗的屋子。
 * 相机固定在屋子中间，只能在这个视角里环顾——不能走动。
 * 场景里所有物件都是基本几何体拼出来的，贴图来自 textures.ts。
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { HotspotId } from './copy';
import type { RoomCanvases } from './textures';
import { SCENE_NODES, isScenePartId, scenePart } from './scene-descriptors';
import type {
  LampBeam, LampMaterial, LampShape, SceneMood, SceneNodeEdit, SceneRunResult,
} from './scene-descriptors';
import { createSceneObjectLayer, type SceneObjectLayer } from './scene-objects';

/**
 * 整体氛围预设：只调背景、雾、环境光和墙面泛光，不换贴图也不动故事。
 * 数值都收敛在屋内，断电时仍由 setBlackout 接管主灯。
 */
const MOODS: Record<SceneMood, {
  background: number; fog: number; fogDensity: number;
  ambient: number; ambientStrength: number;
  hemiSky: number; hemiGround: number; hemiStrength: number;
  bulb: number; key: number; lampStrength: number;
  wash: number; washStrength: number;
}> = {
  default: {
    background: 0x0a0806, fog: 0x13100b, fogDensity: 0.075,
    ambient: 0x453d33, ambientStrength: 1, hemiSky: 0x6a5f4c, hemiGround: 0x120f0a, hemiStrength: 1,
    bulb: 0xffb877, key: 0xffc48f, lampStrength: 1, wash: 0x000000, washStrength: 0,
  },
  ktv: {
    background: 0x090314, fog: 0x1a0a2e, fogDensity: 0.11,
    ambient: 0x2b1652, ambientStrength: 0.72, hemiSky: 0x4a1d78, hemiGround: 0x07020f, hemiStrength: 0.68,
    bulb: 0xff4fd8, key: 0x6ce8ff, lampStrength: 0.62, wash: 0x3a0f66, washStrength: 0.24,
  },
  night: {
    background: 0x03070d, fog: 0x0a1824, fogDensity: 0.095,
    ambient: 0x1d3040, ambientStrength: 0.7, hemiSky: 0x2a4a63, hemiGround: 0x05090e, hemiStrength: 0.66,
    bulb: 0x8fb8d8, key: 0x7fa6c8, lampStrength: 0.55, wash: 0x0a2338, washStrength: 0.16,
  },
  warm: {
    background: 0x0d0804, fog: 0x24160b, fogDensity: 0.07,
    ambient: 0x59402a, ambientStrength: 1.15, hemiSky: 0x8a6540, hemiGround: 0x1c1108, hemiStrength: 1.1,
    bulb: 0xffc98a, key: 0xffb265, lampStrength: 1.12, wash: 0x3a1d08, washStrength: 0.12,
  },
  cold: {
    background: 0x06090b, fog: 0x111c20, fogDensity: 0.085,
    ambient: 0x33454a, ambientStrength: 0.88, hemiSky: 0x5a7378, hemiGround: 0x0a1012, hemiStrength: 0.9,
    bulb: 0xc8e8f0, key: 0xa9d5e2, lampStrength: 0.9, wash: 0x0e2b30, washStrength: 0.14,
  },
};

/** 房间尺寸（米） */
const ROOM = { w: 6.4, h: 2.55, d: 5.2 };
/** 固定机位：站在屋子靠前的位置，看向屋里 */
export const CAMERA_POS = new THREE.Vector3(0, 1.5, 1.9);

export type RoomHotspot = { id: HotspotId; target: THREE.Object3D };

/** 陪护机能做的几个动作：关节只有一只左臂和一个头，靠晃、点、摆拼出来 */
export type DancePattern = 'groove' | 'bob' | 'spin' | 'shimmy' | 'bow' | 'nod';
export const DANCE_PATTERNS: DancePattern[] = ['groove', 'bob', 'spin', 'shimmy', 'bow', 'nod'];

export function isDancePattern(value: unknown): value is DancePattern {
  return typeof value === 'string' && (DANCE_PATTERNS as string[]).includes(value);
}

/** 面罩上能画出来的表情 */
export type FaceKind = 'neutral' | 'happy' | 'sad' | 'angry' | 'surprise' | 'sleepy' | 'love' | 'dizzy' | 'wink';
export const FACE_KINDS: FaceKind[] = ['neutral', 'happy', 'sad', 'angry', 'surprise', 'sleepy', 'love', 'dizzy', 'wink'];

export function isFaceKind(value: unknown): value is FaceKind {
  return typeof value === 'string' && (FACE_KINDS as string[]).includes(value);
}

const FACE_COLOR: Record<FaceKind, string> = {
  neutral: '#4ff0d0',
  happy: '#4ff0d0',
  sad: '#7fb2ff',
  angry: '#ff7a5c',
  surprise: '#7ff3ff',
  sleepy: '#8fa6a0',
  love: '#ff8fb0',
  dizzy: '#ffd166',
  wink: '#4ff0d0',
};

/** 电脑终端里能调用的「场景 API」：只暴露这些，不让代码碰渲染器 */
export type RoomControl = {
  robot: {
    /** 在屋里走动，坐标范围大约 x[-2.6, 2.6]、z[-2.2, 2.1] */
    moveTo: (x: number, z: number) => void;
    /** 原地转多少度（正数向左） */
    turn: (degrees: number) => void;
    /** 挥一下胳膊 */
    wave: () => void;
    /** 跳一段：groove 摇摆 / bob 蹲起 / spin 转圈 / shimmy 抖 / bow 鞠躬 / nod 点头 */
    dance: (pattern: DancePattern, seconds?: number) => void;
    /** 停下正在跳的动作 */
    stopDance: () => void;
    /** 换面罩上的表情；给 hold（秒）就是临时的，不给就换成常驻表情 */
    setFace: (kind: FaceKind, hold?: number) => void;
    /** 换胸腔核心的颜色，颜色名或 #rrggbb */
    setCore: (color: string) => void;
    /** 回到废铁堆里的样子 */
    reset: () => void;
  };
  room: {
    /** 顶灯亮度倍率，0.2 ~ 2 */
    light: (level: number) => void;
    /** 闪一下灯 */
    flicker: () => void;
  };
  breaker: {
    /** 分享信号回到屋里时，指示灯亮一下 */
    pulse: () => void;
  };
};

export type RoomScene = {
  scene: THREE.Scene;
  hotspots: RoomHotspot[];
  update: (elapsed: number) => void;
  setHover: (id: HotspotId | null) => void;
  /** 铁皮箱被打开后，箱盖要抬起来 */
  setBoxOpen: (open: boolean) => void;
  /** 最上面那根钢梁下面的暗格：盖板被撬开之后要留着开着的样 */
  setCacheOpen: (open: boolean) => void;
  /** 窗台铁罐里的种子：0 还没种，1 出芽，2 长叶，3 长高 */
  setPlantStage: (stage: number) => void;
  /** 陪护机主动说话时，胸口核心会加速 */
  setRobotActive: (active: boolean) => void;
  /** 机器人身上的电源开关：关掉时胸口是暗的 */
  setRobotPowered: (powered: boolean) => void;
  /** 断电：顶灯灭、屏幕灭；环境光保留 */
  setBlackout: (active: boolean) => void;
  /** 那台电脑自己开着还是关了：关机后屏幕必须真的黑下去，不能只关窗口 */
  setComputerOn: (on: boolean) => void;
  /** 电脑这个 group：房间里的音乐声源就挂在它身上 */
  musicAnchor: THREE.Object3D;
  /** 给电脑终端用的受控场景接口 */
  control: RoomControl;
  /** P-9 生成式改造：把补丁物件叠加到场景里 */
  custom: {
    apply: (result: SceneRunResult) => void;
    clear: () => void;
  };
  dispose: () => void;
};

/* ---------- 小工具 ---------- */

type GlowEntry = { id: HotspotId; material: THREE.MeshStandardMaterial; target: number };

function box(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
}

function cyl(rt: number, rb: number, h: number, material: THREE.Material, seg = 12): THREE.Mesh {
  return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
}

/** 圆角块：一体成型的家具和外壳都用它，别的地方还是用 box */
function rbox(w: number, h: number, d: number, r: number, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
}

function at<T extends THREE.Object3D>(obj: T, x: number, y: number, z: number): T {
  obj.position.set(x, y, z);
  return obj;
}

function faceCamera(obj: THREE.Object3D) {
  obj.rotation.y = Math.atan2(CAMERA_POS.x - obj.position.x, CAMERA_POS.z - obj.position.z);
}

/** 颜色贴图：走 sRGB */
function canvasTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/** 凹凸贴图：必须是线性数据，不能当颜色读 */
function dataTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/** 让整组物件参与投影/接收阴影 */
function shade(obj: THREE.Object3D, cast: boolean, receive: boolean): void {
  obj.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
    }
  });
}

/* ---------- 场景 ---------- */

export function buildRoom(canvases: RoomCanvases): RoomScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0806);
  scene.fog = new THREE.FogExp2(0x13100b, 0.075);
  scene.environmentIntensity = 0.3;

  const objectLayer: SceneObjectLayer = createSceneObjectLayer();
  scene.add(objectLayer.group);

  const hotspots: RoomHotspot[] = [];
  const glows: GlowEntry[] = [];
  let hovered: HotspotId | null = null;
  let boxOpen = false;
  let robotActive = false;
  let robotPowered = false;
  let blackout = false;
  /** 断电前的顶灯档位：闪两下再灭时要用，来电后也要按它恢复 */
  let preBlackoutLamp = 1;
  /** 断电动画的起点（elapsed 秒），-1 表示没有在播 */
  let blackoutFlashAt = -1;
  // 桌上的旧机器：默认是开着的（屏幕亮着），关机后要真的黑下去
  let computerOn = true;
  let lidAngle = 0;
  // 暗格盖板、窗台那罐东西：都靠每帧缓动，别瞬移
  let cacheOpen = false;
  let cacheAngle = 0;
  let plantStage = 0;
  let plantGrow = 0;
  let plantInit = false;
  // 终端控制用的状态；每帧向这些目标值缓动，避免瞬移
  let robotTargetX = -1.95;
  let robotTargetZ = -1.85;
  let robotTurn = 0;
  let robotWave = 0;
  // 舞蹈：只记「跳哪个、从什么时候到什么时候」，姿态每帧现算，不占内存
  let dancePattern: DancePattern | null = null;
  let danceStart = 0;
  let danceEnd = 0;
  // 表情：一张 canvas 贴图，改内容就换脸；临时表情到期会退回常驻那张
  let faceKind: FaceKind = 'neutral';
  let faceHold: FaceKind = 'neutral';
  let faceUntil = 0;
  let blinkAt = 0;
  let blinkUntil = 0;
  let faceSignatureCache = '';
  let coreOverride: THREE.Color | null = null;
  let lightLevel = 1;
  let currentMood: SceneMood = 'default';
  let flickerUntil = 0;
  let breakerPulse = 0;
  let breakerLed: THREE.MeshStandardMaterial | null = null;
  const hitMaterial = new THREE.MeshBasicMaterial();

  function glowMaterial(id: HotspotId, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial(params);
    material.emissive = new THREE.Color(0x58a6c4);
    material.emissiveIntensity = 0;
    glows.push({ id, material, target: 0 });
    return material;
  }

  /**
   * 统一寻址的可编辑实体：每个 id 对应一组对象与专属材质副本。
   * 材质必须是克隆的——家具大量共享 MAT.wood / MAT.metal，直接改色会污染整屋。
   */
  type EditablePart = {
    objects: THREE.Object3D[];
    mats: Array<{ mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; base: number }>;
    baseScale: THREE.Vector3;
    baseVisible: boolean;
    basePosition: THREE.Vector3;
    /** 局部包围盒中心：家具子件多用绝对坐标，缩放时用它补偿位移，避免家具跑位 */
    center: THREE.Vector3;
  };
  const editableParts = new Map<string, EditablePart>();
  const FURNITURE_NODE_IDS = new Set(
    SCENE_NODES.filter((node) => node.kind === 'furniture').map((node) => node.id),
  );
  /** 给若干对象建独立材质副本并登记，供 room.set 改色/缩放/显隐 */
  function trackEditableObjects(id: string, targets: THREE.Object3D[]): void {
    if (editableParts.has(id) || targets.length === 0) return;
    const mats: EditablePart['mats'] = [];
    for (const target of targets) {
      target.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.material === hitMaterial) return;
        const replace = (mat: THREE.Material): THREE.Material => {
          if (mat !== hitMaterial && (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial)) {
            const copy = mat.clone();
            mats.push({ mat: copy, base: copy.color.getHex() });
            // 同步 hover 发光与配电箱指示灯的引用，否则克隆后旧材质仍在动、新材质没反应
            if (copy instanceof THREE.MeshStandardMaterial) {
              for (const glow of glows) if (glow.material === mat) glow.material = copy;
              if (breakerLed === mat) breakerLed = copy;
            }
            return copy;
          }
          return mat;
        };
        obj.material = Array.isArray(obj.material) ? obj.material.map(replace) : replace(obj.material);
      });
    }
    const first = targets[0];
    // 单个 mesh（机器人部件）几何以自身原点居中，center 视为 0，不做位移补偿；
    // 家具 group 的子件多用绝对坐标，取包围盒中心，缩放时补偿位移避免跑位。
    let center = new THREE.Vector3();
    if (targets.length > 1 || (first instanceof THREE.Group && first.children.length > 1)) {
      const box = new THREE.Box3();
      for (const target of targets) box.expandByObject(target);
      center = box.getCenter(new THREE.Vector3()).sub(first.position);
      // 家具在原点时上面就是局部中心；有位移的 group 也得到局部中心
    }
    editableParts.set(id, {
      objects: targets,
      mats,
      baseScale: first.scale.clone(),
      baseVisible: first.visible,
      basePosition: first.position.clone(),
      center,
    });
  }
  /** 家具统一从 register 登记（门/窗由 fixedParts 管，机器人单独处理） */
  function trackEditable(id: string, group: THREE.Object3D): void {
    if (!FURNITURE_NODE_IDS.has(id)) return;
    trackEditableObjects(id, [group]);
  }

  /**
   * 家具部件：desk.top / bed.mattress 这类点号 id 指向具体几个 mesh。
   * 必须在 register/trackEditable 之后调用——那时子件的材质已经被克隆成
   * 各自独立的副本，这里记下的才是真正会被渲染的那一份，改色也不会漏到别的家具上。
   */
  type PartEntry = {
    objects: THREE.Object3D[];
    mats: Array<{ mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; base: number }>;
    visible: boolean[];
  };
  const partObjects = new Map<string, PartEntry>();
  function trackPart(
    id: string,
    targets: THREE.Object3D[],
    pick?: (mat: THREE.Material) => boolean,
  ): void {
    if (!scenePart(id) || targets.length === 0) return;
    const mats: PartEntry['mats'] = [];
    const seen = new Set<THREE.Material>();
    for (const target of targets) {
      target.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of list) {
          if (seen.has(mat)) continue;
          if (!(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial)) continue;
          if (pick && !pick(mat)) continue;
          seen.add(mat);
          mats.push({ mat, base: mat.color.getHex() });
        }
      });
    }
    partObjects.set(id, {
      objects: targets,
      mats,
      visible: targets.map((obj) => obj.visible),
    });
  }

  function register(id: HotspotId, parent: THREE.Object3D, center: [number, number, number], size: [number, number, number]) {
    const hit = box(size[0], size[1], size[2], hitMaterial);
    hit.position.set(center[0], center[1], center[2]);
    // 拾取盒放在第 1 层：参与射线检测，但不参与渲染
    hit.layers.set(1);
    parent.add(hit);
    hotspots.push({ id, target: hit });
    // 家具类 hotspot 同时登记为可寻址节点（门/窗由 fixedParts 管，机器人单独处理）
    trackEditable(id, parent);
  }

  /* ---- 房间本体 ---- */

  const wallTex = canvasTex(canvases.wall, 3.2, 1.3);
  const wallBumpTex = dataTex(canvases.wallBump, 3.2, 1.3);
  const floorTex = canvasTex(canvases.floor, 3.2, 2.6);
  const floorBumpTex = dataTex(canvases.floorBump, 3.2, 2.6);
  const ceilTex = canvasTex(canvases.ceil, 3.2, 2.6);
  const ceilBumpTex = dataTex(canvases.wallBump, 3.2, 2.6);

  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    bumpMap: wallBumpTex,
    bumpScale: 1.1,
    roughness: 0.95,
    metalness: 0.02,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    bumpMap: floorBumpTex,
    bumpScale: 0.7,
    roughness: 0.82,
    metalness: 0.08,
  });
  const ceilMat = new THREE.MeshStandardMaterial({
    map: ceilTex,
    bumpMap: ceilBumpTex,
    bumpScale: 0.5,
    roughness: 0.95,
    metalness: 0.03,
  });

  // 四面墙各自一份材质：P-9 刷墙时只改目标那一面，不连带其它墙
  const wallFaceMats = {
    right: wallMat.clone(),
    left: wallMat.clone(),
    front: wallMat.clone(),
    back: wallMat.clone(),
  };
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(ROOM.w, ROOM.h, ROOM.d),
    [wallFaceMats.right, wallFaceMats.left, ceilMat, floorMat, wallFaceMats.front, wallFaceMats.back],
  );
  for (const material of shell.material) material.side = THREE.BackSide;
  at(shell, 0, ROOM.h / 2, 0);
  // 墙面只接收阴影，自己是房间的边界
  shade(shell, false, true);
  scene.add(shell);

  /* ---- 共用材质 ---- */

  const woodTex = canvasTex(canvases.wood);
  const woodBumpTex = dataTex(canvases.woodBump);

  const MAT = {
    // 旧铁：铁皮、铁架、门窗框
    metal: new THREE.MeshStandardMaterial({ color: 0x8b8f90, roughness: 0.52, metalness: 0.62 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2c2c, roughness: 0.68, metalness: 0.5 }),
    blackPlastic: new THREE.MeshStandardMaterial({ color: 0x1b1e1f, roughness: 0.5, metalness: 0.08 }),
    // 锈：屋里最不缺的东西
    rust: new THREE.MeshStandardMaterial({ color: 0x53381f, roughness: 0.96, metalness: 0.2 }),
    rustLight: new THREE.MeshStandardMaterial({ color: 0x7a4f27, roughness: 0.97, metalness: 0.18 }),
    // 旧木头：桌面、床架、木箱
    wood: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: woodTex,
      bumpMap: woodBumpTex,
      bumpScale: 0.35,
      roughness: 0.92,
      metalness: 0,
    }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x2f2618, roughness: 0.94, metalness: 0 }),
    paper: new THREE.MeshStandardMaterial({ color: 0x9b9482, roughness: 0.98, metalness: 0 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x413f34, roughness: 1, metalness: 0 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.98, metalness: 0 }),
    // 旧床：粗布床垫 + 一条羊毛毯
    bedding: new THREE.MeshStandardMaterial({ color: 0xb6ab93, roughness: 0.98, metalness: 0 }),
    blanket: new THREE.MeshStandardMaterial({ color: 0x6a563a, roughness: 1, metalness: 0 }),
    // 窗玻璃：脏了，但还没碎
    glass: new THREE.MeshStandardMaterial({
      color: 0xa9b8b4,
      roughness: 0.2,
      metalness: 0.08,
      transparent: true,
      opacity: 0.24,
    }),
  };

  /* ---- 光 ---- */

  const ambientLight = new THREE.AmbientLight(0x453d33, 0.9);
  const hemiLight = new THREE.HemisphereLight(0x6a5f4c, 0x120f0a, 0.68);
  scene.add(ambientLight);
  scene.add(hemiLight);

  // 顶灯：一盏吊下来的白炽灯，屋里的主光
  const bulbLight = new THREE.PointLight(0xffb877, 5.6, 9, 2);
  at(bulbLight, 0.05, 2.0, 0.35);
  scene.add(bulbLight);

  const keyLight = new THREE.SpotLight(0xffc48f, 11, 9, Math.PI / 2.4, 0.8, 1.4);
  keyLight.position.set(0.05, 2.0, 0.35);
  keyLight.target.position.set(0, 0.15, -0.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.camera.near = 0.3;
  keyLight.shadow.camera.far = 9;
  // 屋里只有箱盖会动，阴影不必每帧重画，需要时再手动开一次
  keyLight.shadow.autoUpdate = false;
  keyLight.shadow.needsUpdate = true;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // 显示器自己发出来的冷光
  const monitorLight = new THREE.PointLight(0x9fdcff, 4.6, 5, 2);
  at(monitorLight, 0, 1.2, -1.6);
  scene.add(monitorLight);

  // 窗缝里漏进来的海光
  const windowLight = new THREE.PointLight(0x8aacbb, 3.4, 6, 2);
  at(windowLight, -2.05, 1.8, -2.1);
  scene.add(windowLight);

  const backFill = new THREE.PointLight(0x2a2118, 2.2, 9, 2);
  at(backFill, 0, 1.4, 2.4);
  scene.add(backFill);

  // 天窗漏下来的天光，落在开口正下方那一小片地上
  const skyLight = new THREE.PointLight(0xc4dcea, 2.8, 6.5, 2);
  at(skyLight, 0.9, 2.3, -0.8);
  scene.add(skyLight);

  const shellMats = [...Object.values(wallFaceMats), floorMat, ceilMat];
  function applyMood(next: SceneMood): void {
    const preset = MOODS[next] ?? MOODS.default;
    currentMood = next;
    (scene.background as THREE.Color).setHex(preset.background);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.setHex(preset.fog);
      scene.fog.density = preset.fogDensity;
    }
    ambientLight.color.setHex(preset.ambient);
    hemiLight.color.setHex(preset.hemiSky);
    hemiLight.groundColor.setHex(preset.hemiGround);
    bulbLight.color.setHex(preset.bulb);
    keyLight.color.setHex(preset.key);
    for (const mat of shellMats) {
      mat.emissive.setHex(preset.wash);
      mat.emissiveIntensity = preset.washStrength;
    }
  }

  /* ---- 天花板：吊灯、管线 ---- */

  // 一根电线吊下来的白炽灯：旧铁灯罩、钨丝灯泡
  const cord = cyl(0.004, 0.004, 0.32, MAT.blackPlastic, 6);
  at(cord, 0.05, 2.39, 0.35);
  scene.add(cord);
  const socket = cyl(0.034, 0.03, 0.09, MAT.darkMetal, 10);
  at(socket, 0.05, 2.19, 0.35);
  scene.add(socket);
  // 灯罩只是遮光的深色金属壳，不该自己发亮：用不受光的暗材质，避免被正下方的点光源照成第二个光源
  const shadeMat = new THREE.MeshBasicMaterial({ color: 0x463b2f, toneMapped: false });
  const shadeCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.15, 20, 1, false), shadeMat);
  at(shadeCone, 0.05, 2.16, 0.35);
  scene.add(shadeCone);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
  const originalBulbGeo: THREE.BufferGeometry = new THREE.SphereGeometry(0.055, 14, 12);
  const bulb = new THREE.Mesh(originalBulbGeo, bulbMat);
  at(bulb, 0.05, 2.01, 0.35);
  scene.add(bulb);

  /* ---- 原有灯具的可编辑状态：改灯本身，而不是再 room.add 一盏 ----
   * 强度是倍率，update 里仍乘在电量档位 lamp 上——断电时灯照旧灭。 */
  type LampState = {
    color: THREE.Color | null;
    intensity: number;
    beam: LampBeam;
    shape: LampShape | null;
    material: LampMaterial;
  };
  const freshLamp = (): LampState => ({ color: null, intensity: 1, beam: 'point', shape: null, material: 'filament' });
  const lampState = {
    ceiling: freshLamp(), monitor: freshLamp(), window: freshLamp(), sky: freshLamp(),
  } satisfies Record<'ceiling' | 'monitor' | 'window' | 'sky', LampState>;
  const bulbShapes: Record<LampShape, () => THREE.BufferGeometry> = {
    cone: () => new THREE.ConeGeometry(0.07, 0.13, 16),
    globe: () => new THREE.SphereGeometry(0.1, 20, 16),
    ring: () => new THREE.TorusGeometry(0.075, 0.022, 10, 24),
    bare: () => new THREE.SphereGeometry(0.032, 12, 10),
  };
  const NEON_FALLBACK = new THREE.Color(0xff4fd8);
  const FROSTED_FALLBACK = new THREE.Color(0xdfe8ff);

  // 管线让开屋子中间，好给天窗留出开口
  for (const z of [-2.0, 0.75]) {
    const pipe = cyl(0.035, 0.035, ROOM.w - 0.1, MAT.metal, 10);
    pipe.rotation.z = Math.PI / 2;
    at(pipe, 0, 2.44, z);
    pipe.castShadow = true;
    scene.add(pipe);
  }
  const pipeBend = cyl(0.035, 0.035, 2.75, MAT.metal, 10);
  pipeBend.rotation.x = Math.PI / 2;
  at(pipeBend, 3.1, 2.44, -0.625);
  scene.add(pipeBend);

  /* ---- 天窗：抬头能看见 3088 年的海 ---- */

  const SKY = { hw: 0.82, hd: 0.62, x: 0.9, z: -0.8 };
  const skyGroup = new THREE.Group();

  // 开口里那一片天与海
  const skyView = new THREE.Mesh(
    new THREE.PlaneGeometry(SKY.hw * 2, SKY.hd * 2),
    new THREE.MeshBasicMaterial({ map: canvasTex(canvases.sky), toneMapped: false }),
  );
  skyView.rotation.x = Math.PI / 2;
  at(skyView, SKY.x, 2.53, SKY.z);
  skyGroup.add(skyView);

  // 还有一层没碎的玻璃
  const skyGlass = new THREE.Mesh(new THREE.PlaneGeometry(SKY.hw * 2, SKY.hd * 2), MAT.glass);
  skyGlass.rotation.x = Math.PI / 2;
  at(skyGlass, SKY.x, 2.505, SKY.z);
  skyGroup.add(skyGlass);

  // 开口的侧壁：给天窗一点厚度
  for (const dz of [-1, 1]) {
    const lip = box(SKY.hw * 2 + 0.02, 0.09, 0.015, MAT.darkMetal);
    at(lip, SKY.x, 2.5, SKY.z + dz * SKY.hd);
    skyGroup.add(lip);
  }
  for (const dx of [-1, 1]) {
    const lip = box(0.015, 0.09, SKY.hd * 2 + 0.02, MAT.darkMetal);
    at(lip, SKY.x + dx * SKY.hw, 2.5, SKY.z);
    skyGroup.add(lip);
  }
  // 一圈铝框，压住开口的边
  for (const dz of [-1, 1]) {
    const bar = rbox(SKY.hw * 2 + 0.28, 0.08, 0.1, 0.02, MAT.metal);
    at(bar, SKY.x, 2.48, SKY.z + dz * (SKY.hd + 0.045));
    skyGroup.add(bar);
  }
  for (const dx of [-1, 1]) {
    const bar = rbox(0.1, 0.08, SKY.hd * 2 + 0.02, 0.02, MAT.metal);
    at(bar, SKY.x + dx * (SKY.hw + 0.045), 2.48, SKY.z);
    skyGroup.add(bar);
  }

  // 舱盖的铰链装在远边，翻起来是一整块玻璃板
  for (const dx of [-0.45, 0.45]) {
    const hinge = cyl(0.02, 0.02, 0.14, MAT.darkMetal, 8);
    hinge.rotation.z = Math.PI / 2;
    at(hinge, SKY.x + dx, 2.525, SKY.z - (SKY.hd + 0.045));
    skyGroup.add(hinge);
  }
  // 近边一个锁扣和一根把手：推一下就能顶出去
  const latchPlate = rbox(0.22, 0.05, 0.05, 0.015, MAT.darkMetal);
  at(latchPlate, SKY.x, 2.42, SKY.z + (SKY.hd + 0.045));
  skyGroup.add(latchPlate);
  const latchPull = rbox(0.14, 0.03, 0.03, 0.012, MAT.metal);
  at(latchPull, SKY.x, 2.38, SKY.z + (SKY.hd + 0.045));
  skyGroup.add(latchPull);

  shade(skyGroup, true, true);
  scene.add(skyGroup);

  /* ---- 左后角落：一张旧木床，头靠着后墙 ---- */

  const bed = new THREE.Group();
  at(bed, -2.05, 0, 1.7);
  // 头朝后墙，脚朝着屋里
  bed.rotation.y = Math.PI;

  // 床架：一块厚木板拼的底座。棱角分明，不做圆角软化
  const bedBase = box(0.86, 0.26, 1.5, MAT.woodDark);
  at(bedBase, 0, 0.15, 0);
  bed.add(bedBase);
  const bedSill = box(0.92, 0.06, 1.56, MAT.wood);
  at(bedSill, 0, 0.3, 0);
  bed.add(bedSill);

  const mattress = box(0.78, 0.18, 1.42, MAT.bedding);
  at(mattress, 0, 0.42, 0);
  bed.add(mattress);

  const pillow = box(0.44, 0.1, 0.24, MAT.bedding);
  at(pillow, 0, 0.55, -0.52);
  pillow.rotation.y = 0.06;
  bed.add(pillow);

  // 羊毛毯：只盖住靠脚的那半张床
  const blanket = box(0.82, 0.11, 0.92, MAT.blanket);
  at(blanket, 0, 0.5, 0.28);
  bed.add(blanket);

  // 床头一块旧木板
  const headboard = box(0.9, 0.56, 0.06, MAT.wood);
  at(headboard, 0, 0.5, -0.78);
  bed.add(headboard);

  shade(bed, true, true);
  scene.add(bed);
  trackEditable('bed', bed);
  trackPart('bed.frame', [bedBase, bedSill, headboard]);
  trackPart('bed.mattress', [mattress]);
  trackPart('bed.pillow', [pillow]);
  trackPart('bed.blanket', [blanket]);

  /* ---- 爬梯：踩着它就能顶开天窗 ---- */

  const ladder = new THREE.Group();
  at(ladder, 1.7, 0, -0.7);
  const ladderRails: THREE.Object3D[] = [];
  const ladderRungs: THREE.Object3D[] = [];
  // 两根立杆从地面一直顶到天窗框
  for (const dz of [-0.17, 0.17]) {
    const rail = rbox(0.05, 2.5, 0.05, 0.015, MAT.metal);
    at(rail, 0, 1.25, dz);
    ladder.add(rail);
    ladderRails.push(rail);
  }
  // 一级一级的横档
  for (let i = 0; i < 7; i++) {
    const rung = cyl(0.017, 0.017, 0.4, MAT.metal, 8);
    rung.rotation.x = Math.PI / 2;
    at(rung, 0, 0.34 + i * 0.33, 0);
    ladder.add(rung);
    ladderRungs.push(rung);
  }
  // 落地脚板
  const ladderFoot = rbox(0.24, 0.03, 0.5, 0.015, MAT.darkMetal);
  at(ladderFoot, 0, 0.015, 0);
  ladder.add(ladderFoot);
  shade(ladder, true, true);
  scene.add(ladder);
  // 热区覆盖整架梯子；小目标优先的拾取规则会保证门边水痕仍能被点中
  register('ladder', ladder, [0, 1.25, 0], [0.62, 2.7, 0.62]);
  trackPart('ladder.rails', ladderRails);
  trackPart('ladder.rungs', ladderRungs);

  /* ---- 电脑桌（正对门的那面墙） ---- */

  const desk = new THREE.Group();
  const deskTop = box(1.75, 0.06, 0.72, MAT.wood);
  at(deskTop, 0, 0.74, -2.2);
  desk.add(deskTop);
  const deskLegs: THREE.Object3D[] = [];
  for (const dx of [-0.82, 0.82]) {
    for (const dz of [-1.9, -2.5]) {
      const leg = box(0.06, 0.72, 0.06, MAT.darkMetal);
      at(leg, dx, 0.36, dz);
      desk.add(leg);
      deskLegs.push(leg);
    }
  }
  const deskRail = box(1.6, 0.05, 0.05, MAT.metal);
  at(deskRail, 0, 0.2, -2.5);
  desk.add(deskRail);

  // 桌边堆的几本旧书和纸
  const deskBooks: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const book = box(0.05, 0.22, 0.16, i % 2 === 0 ? MAT.cloth : MAT.paper);
    at(book, 0.72, 0.88, -2.34 - i * 0.035);
    book.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.05;
    desk.add(book);
    deskBooks.push(book);
  }
  const paperStack = box(0.22, 0.05, 0.3, MAT.paper);
  at(paperStack, -0.62, 0.8, -2.3);
  desk.add(paperStack);

  // 桌角的小相框：用的是真的图片文件，不是画在 canvas 上的假照片
  const photoTex = new THREE.TextureLoader().load('/room/photo-family-thumb.jpg');
  photoTex.colorSpace = THREE.SRGBColorSpace;
  photoTex.anisotropy = 4;
  // 整只相框斜靠在显示器左侧，正面朝着屋里：平放在桌上会被桌沿和纸堆挡住
  const photoFrame = new THREE.Group();
  const frameBack = box(0.2, 0.18, 0.012, MAT.woodDark);
  photoFrame.add(at(frameBack, 0, 0, 0));
  const frameMat = box(0.174, 0.154, 0.002, new THREE.MeshStandardMaterial({ color: 0xd8d0b9, roughness: 0.98 }));
  photoFrame.add(at(frameMat, 0, 0, 0.008));
  const photoFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.15, 0.132),
    new THREE.MeshStandardMaterial({ map: photoTex, color: 0xc9c5b6, roughness: 0.94, metalness: 0, side: THREE.DoubleSide }),
  );
  photoFrame.add(at(photoFace, 0, 0, 0.01));
  for (const [w, h, x, y] of [
    [0.2, 0.014, 0, 0.083], [0.2, 0.014, 0, -0.083],
    [0.014, 0.152, -0.093, 0], [0.014, 0.152, 0.093, 0],
  ] as const) {
    photoFrame.add(at(box(w, h, 0.018, MAT.wood), x, y, 0.011));
  }
  photoFrame.rotation.x = -0.35;
  desk.add(at(photoFrame, -0.48, 0.89, -2.045));

  // 一只搪瓷杯
  const cup = cyl(0.045, 0.038, 0.1, MAT.metal, 14);
  at(cup, -0.2, 0.83, -2.02);
  desk.add(cup);
  const cupHandle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.007, 6, 12), MAT.metal);
  at(cupHandle, -0.152, 0.84, -2.02);
  cupHandle.rotation.y = Math.PI / 2;
  desk.add(cupHandle);

  // 桌角试着种活的一株苗
  const pot = cyl(0.05, 0.042, 0.075, MAT.rust, 14);
  at(pot, 0.42, 0.8, -2.04);
  desk.add(pot);
  const sprout = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3f6b3a, roughness: 0.9 }));
  at(sprout, 0.42, 0.86, -2.04);
  sprout.scale.set(1, 0.7, 1);
  desk.add(sprout);

  register('photo', desk, [-0.48, 0.89, -2.04], [0.28, 0.26, 0.2]);

  shade(desk, true, true);
  scene.add(desk);
  trackEditable('desk', desk);
  trackPart('desk.top', [deskTop]);
  trackPart('desk.legs', deskLegs);
  trackPart('desk.rail', [deskRail]);
  trackPart('desk.books', deskBooks);
  trackPart('desk.paper', [paperStack]);
  trackPart('desk.cup', [cup, cupHandle]);
  trackPart('desk.sprout', [pot, sprout]);
  // 相框只改框：照片面上有真的图片贴图，别把人物一起染成纯色
  trackPart('desk.photo', [photoFrame], (mat) => !(mat as THREE.MeshStandardMaterial).map);

  /* ---- 电脑主机 + 屏幕 ---- */

  const computer = new THREE.Group();
  const bodyMat = glowMaterial('computer', { color: 0x322f28, roughness: 0.68, metalness: 0.24 });
  const monitorBody = box(0.58, 0.46, 0.44, bodyMat);
  at(monitorBody, 0, 1.05, -2.28);
  computer.add(monitorBody);

  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.35),
    new THREE.MeshBasicMaterial({ map: canvasTex(canvases.monitor), toneMapped: false }),
  );
  at(screen, 0, 1.07, -2.055);
  computer.add(screen);
  const screenGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.58, 0.46),
    new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.1, toneMapped: false, side: THREE.DoubleSide }),
  );
  at(screenGlow, 0, 1.07, -2.045);
  computer.add(screenGlow);

  const keyboard = box(0.44, 0.022, 0.15, MAT.blackPlastic);
  at(keyboard, 0, 0.79, -1.86);
  keyboard.rotation.x = -0.05;
  computer.add(keyboard);
  const mouse = box(0.06, 0.03, 0.1, MAT.blackPlastic);
  at(mouse, 0.3, 0.79, -1.86);
  computer.add(mouse);

  const fan = cyl(0.07, 0.07, 0.03, MAT.darkMetal, 14);
  at(fan, -0.34, 1.1, -2.1);
  fan.rotation.x = Math.PI / 2;
  computer.add(fan);

  shade(computer, true, true);
  scene.add(computer);

  register('computer', computer, [0, 1.07, -2.24], [0.8, 0.66, 0.6]);
  trackPart('computer.body', [monitorBody]);
  trackPart('computer.screen', [screen, screenGlow]);
  trackPart('computer.keyboard', [keyboard, mouse]);
  trackPart('computer.fan', [fan]);

  /* ---- 桌下：铁皮箱（四位密码的那只） ---- */

  // 箱子还是老的：铁皮磕出了坑，边角全是锈
  const tinMat = glowMaterial('box', { color: 0x8d8f8a, roughness: 0.62, metalness: 0.45 });
  const boxGroup = new THREE.Group();
  at(boxGroup, 0.34, 0, -2.32);
  const tinBody = box(0.44, 0.2, 0.3, tinMat);
  at(tinBody, 0, 0.1, 0);
  boxGroup.add(tinBody);
  const tinStrapA = box(0.45, 0.21, 0.03, MAT.darkMetal);
  at(tinStrapA, 0, 0.1, -0.1);
  boxGroup.add(tinStrapA);
  const tinStrapB = box(0.45, 0.21, 0.03, MAT.darkMetal);
  at(tinStrapB, 0, 0.1, 0.1);
  boxGroup.add(tinStrapB);

  // 箱盖绕后沿翻转
  const lidPivot = new THREE.Group();
  at(lidPivot, 0, 0.2, -0.15);
  boxGroup.add(lidPivot);
  const lid = box(0.46, 0.045, 0.32, tinMat);
  at(lid, 0, 0.022, 0.15);
  lidPivot.add(lid);
  const lidBand = box(0.47, 0.05, 0.05, MAT.darkMetal);
  at(lidBand, 0, 0.03, 0.15);
  lidPivot.add(lidBand);

  const lock = box(0.07, 0.07, 0.02, MAT.metal);
  at(lock, 0, 0.14, 0.152);
  boxGroup.add(lock);
  const tagFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.14),
    glowMaterial('box', { map: canvasTex(canvases.boxTag), roughness: 0.94, metalness: 0.02 }),
  );
  at(tagFace, 0.06, 0.1, 0.152);
  boxGroup.add(tagFace);

  // 开箱后才露出的纸片：工作证和几张淡水配给卡
  const boxContents = new THREE.Group();
  boxContents.visible = false;
  const badge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.17, 0.105),
    new THREE.MeshStandardMaterial({ map: canvasTex(canvases.workBadge), roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  badge.rotation.x = -Math.PI / 2;
  at(badge, -0.1, 0.205, 0.03);
  boxContents.add(badge);
  const cards = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.13),
    new THREE.MeshStandardMaterial({ map: canvasTex(canvases.rationCards), roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  cards.rotation.x = -Math.PI / 2;
  cards.rotation.z = 0.08;
  at(cards, 0.1, 0.204, -0.03);
  boxContents.add(cards);
  boxGroup.add(boxContents);

  shade(boxGroup, true, true);
  scene.add(boxGroup);

  register('box', boxGroup, [0, 0.14, 0.02], [0.56, 0.34, 0.42]);
  trackPart('box.body', [tinBody, tinStrapA, tinStrapB]);
  trackPart('box.lid', [lidPivot]);
  trackPart('box.lock', [lock, tagFace]);

  /* ---- 桌面左前：摊开的日记 ---- */

  const diaryGroup = new THREE.Group();
  at(diaryGroup, 0.42, 0.79, -2.22);
  diaryGroup.rotation.x = -1.14;
  diaryGroup.rotation.y = 0.12;
  const diaryCover = box(0.31, 0.02, 0.22, MAT.woodDark);
  at(diaryCover, 0, -0.014, 0);
  diaryGroup.add(diaryCover);
  const diaryPage = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.2),
    glowMaterial('diary', { map: canvasTex(canvases.diary), roughness: 0.88, metalness: 0.02, side: THREE.DoubleSide }),
  );
  diaryGroup.add(diaryPage);
  shade(diaryGroup, true, true);
  scene.add(diaryGroup);

  register('diary', diaryGroup, [0, 0, 0], [0.34, 0.14, 0.3]);

  /* ---- 右侧：旧电视 + 设备柜 ---- */

  const tv = new THREE.Group();
  at(tv, 2.72, 0, -1.55);
  const crate = rbox(0.78, 0.56, 0.78, 0.08, MAT.woodDark);
  at(crate, 0, 0.28, 0);
  tv.add(crate);
  const crateBand = rbox(0.8, 0.05, 0.8, 0.018, MAT.metal);
  at(crateBand, 0, 0.5, 0);
  tv.add(crateBand);

  const tvBodyMat = glowMaterial('tv', { color: 0x2a2722, roughness: 0.72, metalness: 0.28 });
  const tvBody = rbox(0.66, 0.55, 0.56, 0.06, tvBodyMat);
  at(tvBody, 0, 0.85, 0);
  tv.add(tvBody);
  const tvGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.38),
    new THREE.MeshStandardMaterial({ color: 0x0a0e10, roughness: 0.14, metalness: 0.82, emissive: new THREE.Color(0x12222a), emissiveIntensity: 0.7 }),
  );
  at(tvGlass, 0, 0.88, 0.285);
  tv.add(tvGlass);
  const tvLeg = box(0.5, 0.03, 0.4, MAT.darkMetal);
  at(tvLeg, 0, 0.56, 0);
  tv.add(tvLeg);
  const antennaL = cyl(0.006, 0.006, 0.5, MAT.metal, 6);
  at(antennaL, -0.08, 1.35, -0.05);
  antennaL.rotation.z = 0.5;
  tv.add(antennaL);
  const antennaR = cyl(0.006, 0.006, 0.5, MAT.metal, 6);
  at(antennaR, 0.08, 1.35, -0.05);
  antennaR.rotation.z = -0.5;
  tv.add(antennaR);
  faceCamera(tv);
  shade(tv, true, true);
  scene.add(tv);

  register('tv', tv, [0, 0.9, 0.25], [0.9, 1.0, 0.9]);
  trackPart('tv.crate', [crate, crateBand]);
  trackPart('tv.body', [tvBody]);
  trackPart('tv.screen', [tvGlass]);
  trackPart('tv.antenna', [antennaL, antennaR]);

  /* ---- 左侧：小桌 + 收音机 ---- */

  const radio = new THREE.Group();
  at(radio, -2.78, 0, -1.5);
  const tableTop = box(0.6, 0.05, 0.44, MAT.wood);
  at(tableTop, 0, 0.52, 0);
  radio.add(tableTop);
  const tableLegs: THREE.Object3D[] = [];
  for (const dx of [-0.24, 0.24]) {
    for (const dz of [-0.16, 0.16]) {
      const leg = rbox(0.045, 0.52, 0.045, 0.015, MAT.darkMetal);
      at(leg, dx, 0.26, dz);
      radio.add(leg);
      tableLegs.push(leg);
    }
  }
  const lowerShelf = rbox(0.6, 0.04, 0.44, 0.015, MAT.metal);
  at(lowerShelf, 0, 0.24, 0);
  radio.add(lowerShelf);

  const radioFaceMat = glowMaterial('radio', { color: 0x3a332c, roughness: 0.62, metalness: 0.18, map: canvasTex(canvases.radio) });
  const radioSideMat = glowMaterial('radio', { color: 0x2b2621, roughness: 0.75 });
  const radioBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.17), [
    radioSideMat,
    radioSideMat,
    radioSideMat,
    radioSideMat,
    radioFaceMat,
    radioSideMat,
  ]);
  at(radioBody, 0, 0.66, 0.02);
  radio.add(radioBody);
  const radioFoot = box(0.4, 0.02, 0.19, MAT.darkMetal);
  at(radioFoot, 0, 0.55, 0.02);
  radio.add(radioFoot);
  faceCamera(radio);
  shade(radio, true, true);
  scene.add(radio);

  register('radio', radio, [0, 0.68, 0.02], [0.7, 0.9, 0.7]);
  trackPart('radio.table', [tableTop, lowerShelf, ...tableLegs]);
  // 面板那张是画好的刻度贴图，跟着外壳一起染色会糊掉，单独拆出来
  trackPart('radio.body', [radioBody], (mat) => !(mat as THREE.MeshStandardMaterial).map);
  trackPart('radio.face', [radioBody], (mat) => Boolean((mat as THREE.MeshStandardMaterial).map));

  /* ---- 左墙：自给种植计划 + 雨水桶 ---- */

  const farm = new THREE.Group();
  at(farm, -3.16, 1.42, -0.55);
  farm.rotation.y = Math.PI / 2;
  const farmSheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.66, 0.86),
    glowMaterial('farm', { map: canvasTex(canvases.farm), roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  farmSheet.rotation.z = 0.012;
  farm.add(farmSheet);
  for (let i = 0; i < 2; i++) {
    const note = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.2), MAT.paper);
    at(note, 0.5 + i * 0.1, -0.2 + i * 0.34, 0.004);
    note.rotation.z = i === 0 ? 0.08 : -0.05;
    farm.add(note);
  }
  scene.add(farm);

  register('farm', farm, [0, 0, 0.08], [1.1, 1.1, 0.4]);

  const barrel = cyl(0.26, 0.28, 0.72, MAT.rust, 18);
  at(barrel, -2.75, 0.36, 0.55);
  barrel.castShadow = true;
  barrel.receiveShadow = true;
  scene.add(barrel);
  const barrelLid = cyl(0.29, 0.29, 0.05, MAT.metal, 18);
  at(barrelLid, -2.75, 0.74, 0.55);
  scene.add(barrelLid);
  const barrelBand = cyl(0.285, 0.285, 0.05, MAT.darkMetal, 18);
  at(barrelBand, -2.75, 0.42, 0.55);
  scene.add(barrelBand);

  /* ---- 左墙偏后：三层铁架 ---- */

  const rack = new THREE.Group();
  at(rack, -2.86, 0, 0.85);
  rack.rotation.y = Math.PI / 2;
  const rackPosts: THREE.Object3D[] = [];
  const rackBoards: THREE.Object3D[] = [];
  for (const dx of [-0.3, 0.3]) {
    for (const dz of [-0.17, 0.17]) {
      const post = box(0.04, 1.5, 0.04, MAT.darkMetal);
      at(post, dx, 0.75, dz);
      rack.add(post);
      rackPosts.push(post);
    }
  }
  for (let i = 0; i < 3; i++) {
    const board = rbox(0.68, 0.03, 0.42, 0.012, MAT.metal);
    at(board, 0, 0.32 + i * 0.44, 0);
    rack.add(board);
    rackBoards.push(board);
  }
  // 架上剩下的东西，一年比一年少
  const rackRandom = (() => {
    let seed = 5511;
    return () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
  })();
  const canMat = new THREE.MeshStandardMaterial({ color: 0x6a6a5c, roughness: 0.6, metalness: 0.45 });
  const rackJars: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const jar = cyl(0.038, 0.038, 0.11, i % 2 === 0 ? canMat : MAT.paper, 12);
    at(jar, -0.2 + i * 0.14, 0.39, -0.05 + rackRandom() * 0.1);
    rack.add(jar);
    rackJars.push(jar);
  }
  const cannedBox = box(0.2, 0.12, 0.14, MAT.paper);
  at(cannedBox, 0.16, 0.4, 0.06);
  rack.add(cannedBox);
  const crankRadio = box(0.18, 0.09, 0.1, MAT.blackPlastic);
  at(crankRadio, -0.1, 0.83, 0.04);
  crankRadio.rotation.y = 0.3;
  rack.add(crankRadio);
  const foldedCloth = box(0.3, 0.09, 0.26, MAT.cloth);
  at(foldedCloth, 0.04, 1.26, 0);
  rack.add(foldedCloth);

  shade(rack, true, true);
  scene.add(rack);

  register('shelf', rack, [0, 0.76, 0], [0.9, 1.6, 0.56]);
  trackPart('shelf.posts', rackPosts);
  trackPart('shelf.boards', rackBoards);
  trackPart('shelf.stuff', [...rackJars, cannedBox, crankRadio, foldedCloth]);

  /* ---- 右前：还在烧的铁炉 ---- */

  const stove = new THREE.Group();
  at(stove, 1.92, 0, 0.98);
  const stoveBodyMat = glowMaterial('stove', { color: 0x2a2825, roughness: 0.74, metalness: 0.42 });
  const stoveBody = cyl(0.27, 0.3, 0.66, stoveBodyMat, 20);
  at(stoveBody, 0, 0.33, 0);
  stove.add(stoveBody);
  const stoveTop = cyl(0.31, 0.31, 0.045, MAT.darkMetal, 20);
  at(stoveTop, 0, 0.68, 0);
  stove.add(stoveTop);
  const stoveLegA = box(0.05, 0.06, 0.36, MAT.darkMetal);
  at(stoveLegA, 0, 0.03, 0);
  stove.add(stoveLegA);
  const stoveLegB = box(0.36, 0.06, 0.05, MAT.darkMetal);
  at(stoveLegB, 0, 0.03, 0);
  stove.add(stoveLegB);

  const stoveDoor = box(0.28, 0.26, 0.04, MAT.darkMetal);
  at(stoveDoor, 0, 0.32, 0.27);
  stove.add(stoveDoor);
  const fireMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, toneMapped: false });
  const fire = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.14), fireMat);
  at(fire, 0, 0.3, 0.295);
  stove.add(fire);
  const stovePipe = cyl(0.062, 0.062, 1.85, MAT.darkMetal, 14);
  at(stovePipe, 0, 1.62, 0);
  stove.add(stovePipe);
  const stoveCollar = cyl(0.09, 0.09, 0.08, MAT.darkMetal, 14);
  at(stoveCollar, 0, 1.4, 0);
  stove.add(stoveCollar);

  const fireLight = new THREE.PointLight(0xff7a2a, 3.6, 3.6, 2);
  at(fireLight, 0, 0.32, 0.28);
  stove.add(fireLight);

  shade(stove, true, true);
  scene.add(stove);

  // 铁炉的拾取盒只贴住炉身，别伸到通往马桶的视线上；否则从机位看马桶会先命中炉子
  register('stove', stove, [0, 0.38, 0.08], [0.56, 0.78, 0.44]);
  trackPart('stove.body', [stoveBody, stoveDoor]);
  trackPart('stove.top', [stoveTop]);
  trackPart('stove.fire', [fire]);
  trackPart('stove.pipe', [stovePipe, stoveCollar]);

  // 炉边的柴
  const firewood = new THREE.Group();
  at(firewood, 1.3, 0, 1.4);
  for (let i = 0; i < 5; i++) {
    const log = cyl(0.045, 0.05, 0.5 + (i % 3) * 0.14, MAT.wood, 8);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = i * 0.5;
    at(log, 0, 0.05 + Math.floor(i / 3) * 0.1, (i % 3) * 0.06 - 0.06);
    firewood.add(log);
  }
  shade(firewood, true, true);
  scene.add(firewood);

  /* ---- 右墙：海报 ---- */

  const posters = new THREE.Group();
  const notice = new THREE.Mesh(
    new THREE.PlaneGeometry(0.58, 0.82),
    glowMaterial('notice', { map: canvasTex(canvases.posterNotice), roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  at(notice, 1.2, 1.44, -2.56);
  notice.rotation.x = 0.02;
  posters.add(notice);

  const ad = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.8),
    glowMaterial('poster', { map: canvasTex(canvases.posterAd), roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  at(ad, 3.14, 1.42, -0.85);
  ad.rotation.y = -Math.PI / 2 - 0.05;
  posters.add(ad);
  scene.add(posters);
  trackEditable('poster', posters);

  // 告示和旧广告是两张纸，点开要各说各的
  register('notice', posters, [1.2, 1.44, -2.5], [0.8, 0.95, 0.4]);
  {
    const hit = box(0.34, 0.95, 0.7, hitMaterial);
    at(hit, 3.08, 1.42, -0.72);
    hit.layers.set(1);
    posters.add(hit);
    hotspots.push({ id: 'poster', target: hit });
  }

  /* ---- 后墙：日历 ---- */

  const calendar = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.4),
    glowMaterial('calendar', { map: canvasTex(canvases.calendar), roughness: 1, metalness: 0, side: THREE.DoubleSide }),
  );
  at(calendar, -0.78, 1.72, -2.57);
  calendar.rotation.x = 0.02;
  scene.add(calendar);
  register('calendar', calendar, [0, 0, 0], [0.42, 0.54, 0.2]);

  /* ---- 中间偏左：一叠受潮的报纸 ---- */

  const newspaper = new THREE.Group();
  at(newspaper, -1.35, 0, -1.0);
  const stool = rbox(0.44, 0.42, 0.44, 0.07, MAT.woodDark);
  at(stool, 0, 0.21, 0);
  newspaper.add(stool);
  const stoolTop = rbox(0.48, 0.05, 0.48, 0.02, MAT.metal);
  at(stoolTop, 0, 0.44, 0);
  newspaper.add(stoolTop);

  const sheetMat = glowMaterial('newspaper', { map: canvasTex(canvases.newspaper), roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.31), sheetMat);
  at(sheet, 0, 0.475, 0.01);
  sheet.rotation.x = -Math.PI / 2 + 0.12;
  sheet.rotation.z = 0.16;
  newspaper.add(sheet);
  for (let i = 0; i < 3; i++) {
    const under = box(0.4, 0.012, 0.3, MAT.paper);
    at(under, (i - 1) * 0.02, 0.455 - i * 0.013, (i - 1) * 0.02);
    under.rotation.y = (i - 1) * 0.12;
    newspaper.add(under);
  }
  shade(newspaper, true, true);
  scene.add(newspaper);

  register('newspaper', newspaper, [0, 0.48, 0], [0.6, 0.5, 0.6]);

  // 地上再散两张
  for (let i = 0; i < 2; i++) {
    const loose = box(0.34, 0.006, 0.26, MAT.paper);
    at(loose, -2.0 + i * 0.5, 0.004, -0.3 + i * 0.4);
    loose.rotation.y = 0.4 + i * 0.7;
    loose.receiveShadow = true;
    scene.add(loose);
  }

  /* ---- 右前角：马桶（水箱空了，但还在那儿） ---- */

  const toilet = new THREE.Group();
  at(toilet, 2.82, 0, 1.18);
  // 背靠右墙，坐圈朝屋子中间
  toilet.rotation.y = -Math.PI / 2;
  const ceramic = new THREE.MeshStandardMaterial({ color: 0xb9b6aa, roughness: 0.46, metalness: 0.02 });
  const ceramicDark = new THREE.MeshStandardMaterial({ color: 0x8b887e, roughness: 0.62, metalness: 0.02 });

  const tank = box(0.44, 0.42, 0.2, ceramic);
  at(tank, 0, 0.62, -0.28);
  toilet.add(tank);
  const tankLid = box(0.47, 0.04, 0.23, ceramicDark);
  at(tankLid, 0, 0.85, -0.28);
  toilet.add(tankLid);
  const flush = box(0.05, 0.02, 0.1, MAT.metal);
  at(flush, 0.14, 0.79, -0.16);
  toilet.add(flush);

  const pedestal = cyl(0.15, 0.19, 0.18, ceramic, 16);
  at(pedestal, 0, 0.09, 0.08);
  toilet.add(pedestal);
  const bowl = cyl(0.24, 0.17, 0.3, ceramic, 20);
  at(bowl, 0, 0.24, 0.08);
  toilet.add(bowl);
  const water = cyl(0.165, 0.165, 0.01, new THREE.MeshStandardMaterial({ color: 0x193b3a, roughness: 0.22, metalness: 0.1 }), 20);
  at(water, 0, 0.39, 0.08);
  toilet.add(water);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.022, 8, 24), ceramic);
  rim.rotation.x = Math.PI / 2;
  at(rim, 0, 0.4, 0.08);
  toilet.add(rim);
  const seat = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.018, 8, 24), MAT.blackPlastic);
  seat.rotation.x = Math.PI / 2;
  at(seat, 0, 0.415, 0.08);
  toilet.add(seat);

  shade(toilet, true, true);
  scene.add(toilet);
  register('toilet', toilet, [0, 0.45, 0.02], [0.56, 0.92, 0.78]);

  /* ---- 左后角：报废的陪护机 ---- */

  const robot = new THREE.Group();
  at(robot, -1.95, 0, -1.85);
  // 金属外壳 + 冷色发光：废铁堆里还剩一点科技感
  const robotBodyMat = glowMaterial('robot', { color: 0x5c6970, roughness: 0.36, metalness: 0.76 });
  const robotTrim = new THREE.MeshStandardMaterial({ color: 0x20282e, roughness: 0.34, metalness: 0.84 });
  const techGlow = new THREE.MeshBasicMaterial({ color: 0x4ff0d0, toneMapped: false });
  const torso = box(0.44, 0.62, 0.3, robotBodyMat);
  at(torso, 0, 0.92, 0);
  robot.add(torso);

  // 胸口的检修面板：铭牌 + 一排数据灯
  const chestPanel = box(0.32, 0.42, 0.014, robotTrim);
  at(chestPanel, 0, 0.98, 0.156);
  robot.add(chestPanel);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.19),
    glowMaterial('robot', { map: canvasTex(canvases.robotPlate), roughness: 0.8, metalness: 0.35 }),
  );
  at(plate, 0, 1.02, 0.17);
  robot.add(plate);
  for (let i = 0; i < 4; i++) {
    const strip = box(0.2 - i * 0.025, 0.005, 0.006, techGlow);
    at(strip, -0.01, 0.87 - i * 0.026, 0.17);
    robot.add(strip);
  }

  const head = box(0.34, 0.26, 0.3, robotTrim);
  at(head, 0, 1.36, 0.01);
  head.rotation.y = 0.18;
  robot.add(head);
  const visorMat = new THREE.MeshBasicMaterial({ color: 0x2a6b64, toneMapped: false });
  const visor = box(0.3, 0.13, 0.02, visorMat);
  at(visor, 0, 1.375, 0.158);
  visor.rotation.y = 0.18;
  robot.add(visor);

  // 面罩上贴一块 canvas：表情是画上去的，改一张图就换一张脸
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 288;
  faceCanvas.height = 120;
  const faceCtx = faceCanvas.getContext('2d');
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.288, 0.12),
    new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, toneMapped: false, depthWrite: false }),
  );
  at(face, 0, 1.375, 0.172);
  face.rotation.y = 0.18;
  robot.add(face);

  const visorLight = new THREE.PointLight(0x4ff0d0, 0.7, 1.2, 2);
  at(visorLight, 0, 1.38, 0.3);
  robot.add(visorLight);

  /**
   * 把一张脸画到面罩的 canvas 上。
   * 只用线条和圆点拼，够表达情绪就行——这台机器的屏幕本来就旧。
   */
  function paintFace(kind: FaceKind, blink: boolean, talk: boolean): void {
    const ctx = faceCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, 288, 120);
    const color = FACE_COLOR[kind];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const L = 92;
    const R = 196;
    const Y = 46;
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    const curve = (x1: number, y1: number, cx: number, cy: number, x2: number, y2: number) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke();
    };
    const dot = (x: number, y: number, r: number) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    };

    // 眼睛
    if (blink) {
      line(L - 18, Y, L + 18, Y);
      line(R - 18, Y, R + 18, Y);
    } else if (kind === 'happy' || kind === 'wink') {
      curve(L - 18, Y + 7, L, Y - 15, L + 18, Y + 7);
      if (kind === 'wink') line(R - 18, Y, R + 18, Y);
      else curve(R - 18, Y + 7, R, Y - 15, R + 18, Y + 7);
    } else if (kind === 'sad') {
      curve(L - 18, Y - 6, L, Y + 15, L + 18, Y - 6);
      curve(R - 18, Y - 6, R, Y + 15, R + 18, Y - 6);
    } else if (kind === 'angry') {
      line(L - 18, Y - 13, L + 16, Y + 9);
      line(R + 18, Y - 13, R - 16, Y + 9);
    } else if (kind === 'surprise') {
      dot(L, Y, 13);
      dot(R, Y, 13);
    } else if (kind === 'sleepy') {
      line(L - 18, Y, L + 18, Y);
      line(R - 18, Y, R + 18, Y);
      line(L - 12, Y + 9, L + 12, Y + 9);
      line(R - 12, Y + 9, R + 12, Y + 9);
    } else if (kind === 'love') {
      const heart = (x: number, y: number) => {
        ctx.beginPath();
        ctx.moveTo(x, y + 12);
        ctx.bezierCurveTo(x - 22, y - 4, x - 10, y - 18, x, y - 7);
        ctx.bezierCurveTo(x + 10, y - 18, x + 22, y - 4, x, y + 12);
        ctx.fill();
      };
      heart(L, Y);
      heart(R, Y);
    } else if (kind === 'dizzy') {
      line(L - 14, Y - 14, L + 14, Y + 14);
      line(L + 14, Y - 14, L - 14, Y + 14);
      line(R - 14, Y - 14, R + 14, Y + 14);
      line(R + 14, Y - 14, R - 14, Y + 14);
    } else {
      // neutral
      line(L, Y - 14, L, Y + 14);
      line(R, Y - 14, R, Y + 14);
    }

    // 嘴
    if (talk) {
      ctx.beginPath();
      ctx.ellipse(144, 92, 13, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    if (kind === 'happy' || kind === 'wink' || kind === 'love') {
      curve(120, 84, 144, 108, 168, 84);
    } else if (kind === 'sad') {
      curve(120, 98, 144, 74, 168, 98);
    } else if (kind === 'surprise') {
      ctx.beginPath();
      ctx.ellipse(144, 92, 9, 13, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'dizzy') {
      curve(122, 92, 133, 82, 144, 92);
      curve(144, 92, 155, 102, 166, 92);
    } else if (kind === 'sleepy') {
      line(132, 92, 156, 92);
    } else if (kind === 'angry') {
      line(126, 96, 162, 96);
    } else {
      line(124, 92, 164, 92);
    }
  }


  const antenna = cyl(0.006, 0.006, 0.34, MAT.metal, 6);
  at(antenna, 0.11, 1.64, -0.02);
  antenna.rotation.z = -0.18;
  robot.add(antenna);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), techGlow);
  at(antennaTip, 0.14, 1.8, -0.02);
  robot.add(antennaTip);

  const armL = cyl(0.045, 0.04, 0.52, MAT.metal, 10);
  at(armL, -0.27, 0.98, 0.02);
  armL.rotation.z = 0.22;
  robot.add(armL);
  const wrist = cyl(0.035, 0.035, 0.12, robotTrim, 10);
  at(wrist, -0.34, 0.72, 0.02);
  wrist.rotation.z = 0.22;
  robot.add(wrist);
  const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), robotTrim);
  at(shoulder, 0.25, 1.16, 0.02);
  robot.add(shoulder);
  const shoulderRing = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 16), techGlow);
  at(shoulderRing, 0.25, 1.16, 0.02);
  shoulderRing.rotation.y = Math.PI / 2;
  robot.add(shoulderRing);
  const stump = cyl(0.042, 0.038, 0.12, MAT.rust, 10);
  at(stump, 0.3, 1.06, 0.03);
  stump.rotation.z = -0.5;
  robot.add(stump);

  // 胸腔核心：说话时转得更快、亮得更明显
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x4ff0d0, toneMapped: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), coreMat);
  at(core, -0.13, 1.11, 0.18);
  robot.add(core);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.007, 6, 20), coreMat);
  at(coreRing, -0.13, 1.11, 0.18);
  robot.add(coreRing);
  const coreLight = new THREE.PointLight(0x4ff0d0, 1.3, 1.8, 2);
  at(coreLight, -0.13, 1.11, 0.3);
  robot.add(coreLight);
  const statusLeds: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const material = new THREE.MeshBasicMaterial({ color: 0x1c3c3a, toneMapped: false });
    const led = box(0.016, 0.016, 0.01, material);
    at(led, 0.15, 1.08 - i * 0.045, 0.17);
    robot.add(led);
    statusLeds.push(material);
  }

  robot.rotation.z = -0.07;
  faceCamera(robot);
  const robotBaseYaw = robot.rotation.y;
  shade(robot, true, true);
  // 面罩是透明贴图，别让它投出一块方形阴影
  face.castShadow = false;
  face.receiveShadow = false;
  scene.add(robot);
  // 机器人部件也纳入统一寻址；core 走供电驱动的 coreOverride，其余建材质副本
  trackEditableObjects('robot-body', [torso]);
  trackEditableObjects('robot-head', [head]);
  trackEditableObjects('robot-visor', [visor]);
  trackEditableObjects('robot-antenna', [antenna]);

  register('robot', robot, [0, 0.85, 0.05], [0.8, 1.5, 0.6]);
  // 胸口核心就是电源开关，碰撞盒放到身体盒子前面一点点，保证能点到
  register('robotSwitch', robot, [-0.13, 1.11, 0.37], [0.2, 0.2, 0.08]);

  /* ---- 废铜烂铁 ---- */

  const junk = new THREE.Group();
  at(junk, -1.85, 0, -1.5);
  const junkRandom = (() => {
    let seed = 8823;
    return () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
  })();
  const junkMats = [MAT.rust, MAT.rustLight, MAT.metal, MAT.darkMetal];
  for (let i = 0; i < 26; i++) {
    const kind = junkRandom();
    const material = junkMats[Math.floor(junkRandom() * junkMats.length)];
    let piece: THREE.Mesh;
    if (kind < 0.45) piece = box(0.1 + junkRandom() * 0.4, 0.08 + junkRandom() * 0.3, 0.1 + junkRandom() * 0.35, material);
    else if (kind < 0.8) piece = cyl(0.02 + junkRandom() * 0.05, 0.02 + junkRandom() * 0.05, 0.3 + junkRandom() * 0.8, material, 8);
    else piece = cyl(0.12 + junkRandom() * 0.1, 0.12 + junkRandom() * 0.1, 0.04, material, 14);
    const r = 0.5 + junkRandom() * 0.7;
    const a = junkRandom() * Math.PI * 2;
    at(piece, Math.cos(a) * r, 0.06 + junkRandom() * 0.42, Math.sin(a) * r * 0.7);
    piece.rotation.set(junkRandom() * 3, junkRandom() * 3, junkRandom() * 3);
    junk.add(piece);
  }
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 8, 16), MAT.rubber);
  at(wheel, 0.55, 0.15, 0.2);
  wheel.rotation.set(1.4, 0.3, 0.2);
  junk.add(wheel);
  shade(junk, true, true);
  scene.add(junk);

  /* ---- 后墙：封死的门 ---- */

  const door = new THREE.Group();
  const doorMat = glowMaterial('door', { color: 0x342a1e, roughness: 0.9, metalness: 0.08 });
  // 门框和钢梁单独一份材质，刷门时不会把全屋金属一起改色
  const doorFrameMat = MAT.darkMetal.clone();
  const doorBeamMat = MAT.metal.clone();
  const panel = box(0.98, 2.0, 0.08, doorMat);
  at(panel, 2.15, 1.0, -2.55);
  door.add(panel);
  const frameTop = box(1.14, 0.08, 0.12, doorFrameMat);
  at(frameTop, 2.15, 2.04, -2.53);
  door.add(frameTop);
  for (const dx of [-0.55, 0.55]) {
    // 左边框加宽，才有地方刻水痕；右边框保持原样
    const width = dx < 0 ? 0.18 : 0.08;
    const centerX = dx < 0 ? 1.57 : 2.7;
    const frameSide = box(width, 2.08, 0.12, doorFrameMat);
    at(frameSide, centerX, 1.0, -2.53);
    door.add(frameSide);
  }
  for (let i = 0; i < 3; i++) {
    const beam = box(1.3, 0.13, 0.11, doorBeamMat);
    at(beam, 2.15, 0.52 + i * 0.52, -2.48);
    beam.rotation.z = i === 1 ? -0.012 : 0.008;
    door.add(beam);
  }
  const handle = cyl(0.02, 0.02, 0.16, doorBeamMat, 8);
  at(handle, 2.5, 1.0, -2.44);
  handle.rotation.z = Math.PI / 2;
  door.add(handle);

  /* ---- 最上面那根钢梁下面的一道缝：主人把家底藏在门板里 ---- */

  // 偏门轴那一侧：中间那块正好被梯子挡着，人根本看不见也够不到
  const cacheGroup = new THREE.Group();
  at(cacheGroup, 1.93, 1.34, -2.5);
  // 里面是空的，所以画成一块黑：撬开之后才看得见东西
  // 黑洞比盖板四周各大出 3.5 公分，留出一圈真正的暗缝——远看也要认得出这里有块板
  const cacheHollow = box(0.51, 0.33, 0.02, new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 1, metalness: 0 }));
  at(cacheHollow, 0, 0, -0.017);
  cacheGroup.add(cacheHollow);
  // 缝里的漆早掉光了，露出来的铁比门板亮：上下各一条窄边，缝才不是一条糊在暗处的黑线
  const cacheEdgeMat = new THREE.MeshStandardMaterial({ color: 0x9a8763, roughness: 0.5, metalness: 0.4 });
  for (const dy of [-0.168, 0.168]) {
    const edge = box(0.51, 0.008, 0.01, cacheEdgeMat);
    at(edge, 0, dy, -0.004);
    cacheGroup.add(edge);
  }
  // 里面垫着油布：东西本身在面板里给你看，这里只留那块布
  const cacheCloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 0.2),
    // 凹槽里没有直射光，只靠自发光抬一点点，撬开之后才看得见那块布
    new THREE.MeshStandardMaterial({ color: 0x9d8a62, roughness: 0.95, metalness: 0.02, emissive: 0x39301f, emissiveIntensity: 0.26 }),
  );
  at(cacheCloth, 0, 0, -0.004);
  cacheGroup.add(cacheCloth);
  // 盖板：绕左边那条合页往外掀，撬开之后就一直是开着的
  const cacheLidPivot = new THREE.Group();
  cacheLidPivot.position.set(-0.22, 0, 0);
  cacheGroup.add(cacheLidPivot);
  const cacheLid = box(0.44, 0.26, 0.012, doorMat);
  at(cacheLid, 0.22, 0, 0);
  cacheLidPivot.add(cacheLid);
  // 盖板右边缘被撬过：一个小缺口，旁边两道划痕。有人试过，只是没打开
  const cachePryMat = new THREE.MeshStandardMaterial({ color: 0x1a140f, roughness: 1, metalness: 0.1 });
  const cachePry = box(0.03, 0.048, 0.014, cachePryMat);
  at(cachePry, 0.436, 0, -0.002);
  cacheLidPivot.add(cachePry);
  for (const scratchSpec of [{ y: 0.042, r: 0.68 }, { y: -0.036, r: 0.52 }]) {
    const scratch = box(0.08, 0.005, 0.004, cacheEdgeMat);
    at(scratch, 0.272, scratchSpec.y, -0.008);
    scratch.rotation.z = scratchSpec.r;
    cacheGroup.add(scratch);
  }
  // 锁孔：一块比门板亮的旧铁片，中间钻了个眼。缝再暗，这一点亮也最容易先被看见
  const cacheKeyPlate = box(0.07, 0.09, 0.006, cacheEdgeMat);
  at(cacheKeyPlate, 0.22, 0, 0.004);
  cacheLidPivot.add(cacheKeyPlate);
  const cacheKeyHoleMat = new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1 });
  const cacheKeyHole = cyl(0.012, 0.012, 0.002, cacheKeyHoleMat, 14);
  at(cacheKeyHole, 0.22, 0.006, 0.0075);
  cacheKeyHole.rotation.x = Math.PI / 2;
  cacheLidPivot.add(cacheKeyHole);
  const cacheKeySlot = box(0.007, 0.026, 0.002, cacheKeyHoleMat);
  at(cacheKeySlot, 0.22, -0.012, 0.0075);
  cacheLidPivot.add(cacheKeySlot);
  shade(cacheGroup, true, true);
  door.add(cacheGroup);
  // 门上的告示挪到把手那一侧：原来那张正好压在暗格上
  const noticeSheet = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.36), MAT.paper);
  at(noticeSheet, 2.4, 1.5, -2.5);
  noticeSheet.rotation.z = -0.06;
  door.add(noticeSheet);
  const noticeFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.36),
    new THREE.MeshStandardMaterial({ map: canvasTex(canvases.doorNotice), roughness: 1, metalness: 0 }),
  );
  at(noticeFace, 2.4, 1.5, -2.495);
  noticeFace.rotation.z = -0.06;
  door.add(noticeFace);
  shade(door, true, true);
  scene.add(door);

  /* ---- 马桶右侧墙上的配电箱：外面递回来的信号落在这里 ---- */
  const breakerBodyMat = glowMaterial('breaker', { color: 0x303739, roughness: 0.8, metalness: 0.35 });
  const breaker = new THREE.Group();
  at(breaker, 3.12, 1.35, 1.82);
  breaker.rotation.y = -Math.PI / 2;
  const breakerBody = box(0.5, 0.72, 0.14, breakerBodyMat);
  breaker.add(breakerBody);
  for (const dx of [-0.13, 0.13]) {
    const switchBlade = box(0.035, 0.18, 0.06, MAT.darkMetal);
    at(switchBlade, dx, 0.1, 0.09);
    switchBlade.rotation.z = dx < 0 ? -0.22 : 0.18;
    breaker.add(switchBlade);
  }
  breakerLed = new THREE.MeshStandardMaterial({ color: 0x0f2b22, emissive: new THREE.Color(0x6df2bd), emissiveIntensity: 0.15 });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), breakerLed);
  at(led, 0, -0.2, 0.095);
  breaker.add(led);
  const wire = cyl(0.012, 0.012, 0.34, MAT.darkMetal, 8);
  at(wire, 0, -0.5, 0.03);
  breaker.add(wire);
  shade(breaker, true, true);
  scene.add(breaker);
  register('breaker', breaker, [0, 0, 0.08], [0.62, 0.84, 0.26]);

  register('door', door, [2.15, 1.05, -2.45], [1.3, 2.1, 0.45]);
  // 暗格的拾取盒比门小得多，就近命中时会优先选中它
  register('cache', door, [1.93, 1.34, -2.49], [0.58, 0.42, 0.2]);

  /* ---- 门左侧框：水退后刻下的一道道线 ---- */
  const floodMarkMat = glowMaterial('floodMark', {
    map: canvasTex(canvases.floodMarks),
    transparent: true,
    roughness: 0.9,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const floodMark = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.92), floodMarkMat);
  at(floodMark, 1.57, 1.3, -2.46);
  floodMark.rotation.y = 0;
  scene.add(floodMark);
  register('floodMark', floodMark, [0, 0, 0.03], [0.2, 1, 0.12]);

  /* ---- 后墙左：封了胶带的窗，外面是海 ---- */

  const windowGroup = new THREE.Group();
  const hole = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.68),
    new THREE.MeshBasicMaterial({ map: canvasTex(canvases.window), toneMapped: false }),
  );
  at(hole, -2.05, 1.82, -2.58);
  windowGroup.add(hole);
  // 还有一块没碎的玻璃；挂在左侧铰链上，room.style('window',{open}) 才能真正推开
  const windowGlassMat = MAT.glass.clone();
  const windowFrameMat = MAT.metal.clone();
  const panePivot = new THREE.Group();
  at(panePivot, -2.47, 1.82, -2.565);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.68), windowGlassMat);
  at(pane, 0.42, 0, 0);
  panePivot.add(pane);
  windowGroup.add(panePivot);
  for (const dx of [-0.45, 0.45]) {
    const frameSide = box(0.06, 0.78, 0.1, windowFrameMat);
    at(frameSide, -2.05 + dx, 1.82, -2.56);
    windowGroup.add(frameSide);
  }
  for (const dy of [-0.37, 0.37]) {
    const frameBar = box(0.96, 0.06, 0.1, windowFrameMat);
    at(frameBar, -2.05, 1.82 + dy, -2.56);
    windowGroup.add(frameBar);
  }
  const mullionV = box(0.03, 0.68, 0.06, windowFrameMat);
  at(mullionV, -2.05, 1.82, -2.55);
  windowGroup.add(mullionV);
  const mullionH = box(0.84, 0.03, 0.06, windowFrameMat);
  at(mullionH, -2.05, 1.82, -2.55);
  windowGroup.add(mullionH);
  for (let i = 0; i < 2; i++) {
    const tape = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.07),
      new THREE.MeshStandardMaterial({ color: 0x9b9379, roughness: 0.88, transparent: true, opacity: 0.6 }),
    );
    at(tape, -2.05, 1.72 + i * 0.22, -2.54);
    tape.rotation.z = i === 0 ? 0.04 : -0.03;
    windowGroup.add(tape);
  }
  scene.add(windowGroup);

  register('window', windowGroup, [-2.05, 1.82, -2.5], [1.1, 1.0, 0.5]);

  /* ---- 窗台：一只旧铁罐，里面是去年干掉的土 ---- */

  const sill = new THREE.Group();
  const sillBoard = box(1.04, 0.045, 0.2, windowFrameMat);
  at(sillBoard, -2.05, 1.4, -2.44);
  sill.add(sillBoard);
  const potMat = new THREE.MeshStandardMaterial({ color: 0x6b5943, roughness: 0.92, metalness: 0.22 });
  const sillPot = cyl(0.078, 0.064, 0.2, potMat, 14);
  at(sillPot, -1.78, 1.52, -2.4);
  sill.add(sillPot);
  const soil = cyl(0.068, 0.068, 0.018, new THREE.MeshStandardMaterial({ color: 0x2b2219, roughness: 1 }), 14);
  at(soil, -1.78, 1.61, -2.4);
  sill.add(soil);
  // 芽：种下去之后一节一节长，种之前一直缩在土里
  const plantStem = cyl(0.005, 0.008, 0.18, new THREE.MeshStandardMaterial({ color: 0x5d7843, roughness: 0.82 }), 6);
  at(plantStem, -1.78, 1.72, -2.4);
  plantStem.visible = false;
  sill.add(plantStem);
  const plantLeaves: THREE.Mesh[] = [];
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6f8f4c, roughness: 0.76, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const geometry = new THREE.PlaneGeometry(0.078, 0.036);
    geometry.translate(0.039, 0, 0);
    const leaf = new THREE.Mesh(geometry, leafMat);
    at(leaf, -1.78, 1.66 + i * 0.03, -2.4);
    leaf.rotation.y = (i - 1.5) * 0.9;
    leaf.rotation.x = -0.3;
    leaf.rotation.z = 0.35;
    leaf.visible = false;
    leaf.scale.setScalar(0.002);
    sill.add(leaf);
    plantLeaves.push(leaf);
  }
  shade(sill, true, true);
  scene.add(sill);
  register('sill', sill, [-1.78, 1.54, -2.4], [0.26, 0.36, 0.24]);

  /* ---- 地上的零碎 ---- */

  const bucket = cyl(0.15, 0.12, 0.3, MAT.rust, 16);
  at(bucket, 2.5, 0.15, 0.28);
  bucket.castShadow = true;
  bucket.receiveShadow = true;
  scene.add(bucket);

  const crate2 = rbox(0.42, 0.42, 0.42, 0.06, MAT.woodDark);
  at(crate2, 2.42, 0.21, 1.5);
  crate2.rotation.y = 0.22;
  crate2.castShadow = true;
  crate2.receiveShadow = true;
  scene.add(crate2);
  const crate2Band = rbox(0.44, 0.04, 0.44, 0.015, MAT.metal);
  at(crate2Band, 2.42, 0.36, 1.5);
  crate2Band.rotation.y = 0.22;
  scene.add(crate2Band);

  const roll = cyl(0.1, 0.1, 0.72, MAT.cloth, 14);
  at(roll, -3.0, 0.36, 1.6);
  roll.rotation.z = 0.12;
  roll.castShadow = true;
  scene.add(roll);

  /* ---- 尘埃 ---- */

  const DUST = 320;
  const dustPositions = new Float32Array(DUST * 3);
  const dustSpeed = new Float32Array(DUST);
  const dustRand = (() => {
    let seed = 4242;
    return () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
  })();
  for (let i = 0; i < DUST; i++) {
    dustPositions[i * 3] = (dustRand() - 0.5) * ROOM.w;
    dustPositions[i * 3 + 1] = dustRand() * ROOM.h;
    dustPositions[i * 3 + 2] = (dustRand() - 0.5) * ROOM.d;
    dustSpeed[i] = 0.01 + dustRand() * 0.035;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(
    dustGeometry,
    new THREE.PointsMaterial({
      color: 0xd6c9ab,
      size: 0.012,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  scene.add(dust);

  /* ---- 每帧更新 ---- */

  let last = -1;
  let ledPhase = 0;

  function update(elapsed: number) {
    const dt = last < 0 ? 0.016 : Math.min(0.06, elapsed - last);
    last = elapsed;
    objectLayer.update(elapsed);

    // 白炽灯：钨丝接触不良，时不时抖一下
    const flick = 0.8 + 0.12 * Math.sin(elapsed * 6.7) + 0.07 * Math.sin(elapsed * 21.3) + 0.05 * Math.sin(elapsed * 47.1);
    const level = 0.5 + Math.max(0, flick) * 0.5;
    // 终端可以调灯；flicker() 是临时故障效果
    const flickerBoost = elapsed < flickerUntil ? 1 + Math.abs(Math.sin(elapsed * 37)) * 1.4 : 1;
    let lamp = lightLevel * flickerBoost;

    // 断电瞬间：灯闪两下再灭。闪的时候用断电前的档位，别因为账本已把灯记为 0 就直接黑掉。
    if (blackout && blackoutFlashAt >= 0) {
      const t = elapsed - blackoutFlashAt;
      const blink = t < 0.22 ? 1 : t < 0.38 ? 0.05 : t < 0.62 ? 0.85 : t < 0.78 ? 0.04 : t < 0.95 ? 0.5 : 0;
      lamp = preBlackoutLamp * blink;
      if (t > 1.1) blackoutFlashAt = -1;
    } else if (blackout) {
      lamp = 0;
    }
    const mood = MOODS[currentMood] ?? MOODS.default;
    const ceil = lampState.ceiling;

    // 顶灯的发光方式：聚光把光收成一束、微光只留灯泡附近、全向维持原样
    const beamBulb = ceil.beam === 'spot' ? 0.28 : ceil.beam === 'glow' ? 0.22 : 1;
    const beamKey = ceil.beam === 'spot' ? 1.5 : ceil.beam === 'glow' ? 0.12 : 1;
    bulbLight.intensity = (4.2 + level * 3.6) * lamp * mood.lampStrength * beamBulb * ceil.intensity;
    keyLight.intensity = (5 + level * 7.5) * lamp * mood.lampStrength * beamKey * ceil.intensity;

    // 顶灯颜色：编辑色优先，否则跟随 mood
    if (ceil.color) {
      bulbLight.color.copy(ceil.color);
      keyLight.color.copy(ceil.color);
    } else {
      bulbLight.color.setHex(mood.bulb);
      keyLight.color.setHex(mood.key);
    }

    // 灯泡质感：灯泡是光源本身，亮度要压过被它照亮的灯罩；断电时只留一点余温
    const bulbGlow = Math.min(1.2, Math.max(lamp * 0.85, 0.05)) * ceil.intensity;
    if (ceil.material === 'neon') {
      const c = ceil.color ?? NEON_FALLBACK;
      bulbMat.color.setRGB(c.r * bulbGlow, c.g * bulbGlow * 0.9, c.b * bulbGlow);
    } else if (ceil.material === 'frosted') {
      const c = ceil.color ?? FROSTED_FALLBACK;
      const soft = 0.82 + (0.72 + level * 0.14) * 0.18;
      bulbMat.color.setRGB((0.7 + c.r * 0.3) * soft * bulbGlow, (0.7 + c.g * 0.3) * soft * bulbGlow, (0.72 + c.b * 0.28) * soft * bulbGlow);
    } else if (ceil.color) {
      bulbMat.color.setRGB(ceil.color.r * bulbGlow, ceil.color.g * bulbGlow, ceil.color.b * bulbGlow);
    } else {
      bulbMat.color.setRGB(bulbGlow, (0.72 + level * 0.14) * bulbGlow, (0.44 + level * 0.2) * bulbGlow);
    }

    // 断电或者关机时屏幕都直接灭掉，只留环境光勾出轮廓
    const screenLit = computerOn && !blackout;
    const monitorState = lampState.monitor;
    monitorLight.intensity = (screenLit ? 5.1 + Math.sin(elapsed * 1.7) * 0.45 : 0) * monitorState.intensity;
    if (monitorState.color) monitorLight.color.copy(monitorState.color);
    else monitorLight.color.setHex(0x9fdcff);
    screen.material.color.setHex(screenLit ? 0xffffff : 0x000000).multiply(screenTint);
    screenGlow.visible = screenLit && screenGlowAllowed;
    screenGlow.scale.setScalar(1 + Math.sin(elapsed * 1.7) * 0.012);

    // 配电箱：分享信号回来时亮一下，然后慢慢暗下去
    if (breakerLed) breakerLed.emissiveIntensity = 0.15 + breakerPulse * 2.6;
    breakerPulse = Math.max(0, breakerPulse - dt * 0.7);

    // 断电：环境光缓慢退到只剩轮廓，让炉火成为屋里唯一的主光源
    const ambTarget = (blackout ? 0.28 : 0.9) * mood.ambientStrength;
    const hemiTarget = (blackout ? 0.2 : 0.68) * mood.hemiStrength;
    // 窗缝的海光（windowLight）保持原强度：断电后它是唯一还看得清的冷光，勾着屋子的轮廓
    ambientLight.intensity += (ambTarget - ambientLight.intensity) * Math.min(1, dt * 2.2);
    hemiLight.intensity += (hemiTarget - hemiLight.intensity) * Math.min(1, dt * 2.2);

    const windowState = lampState.window;
    windowLight.intensity = 3.4 * windowState.intensity;
    if (windowState.color) windowLight.color.copy(windowState.color);
    else windowLight.color.setHex(0x8aacbb);
    const skyState = lampState.sky;
    skyLight.intensity = 2.8 * skyState.intensity;
    if (skyState.color) skyLight.color.copy(skyState.color);
    else skyLight.color.setHex(0xc4dcea);

    // 炉火：不规则地跳；断电时它接管屋子，光稍强一点
    const burn = 0.66 + 0.2 * Math.sin(elapsed * 9.1) + 0.14 * Math.sin(elapsed * 23.3);
    fireLight.intensity = (2.2 + burn * 2.6) * (blackout && blackoutFlashAt < 0 ? 1.25 : 1);
    fireMat.color.setRGB(
      (0.7 + burn * 0.3) * fireTint.r,
      (0.28 + burn * 0.22) * fireTint.g,
      (0.06 + burn * 0.08) * fireTint.b,
    );
    fire.scale.set(1, 0.84 + burn * 0.2, 1);

    // 机器人：胸口核心呼吸，主动说话时转得更快、面部更亮
    ledPhase += dt * (robotActive ? 3.4 : 1.5);
    const ledLevel = robotPowered ? Math.max(0, Math.sin(ledPhase)) : 0;
    if (!robotPowered) {
      // 开关关掉：胸口只剩一点残余的暗红，面罩整个熄掉
      coreMat.color.setHex(0x4a2a26);
      visorMat.color.setHex(0x142222);
    } else if (coreOverride) {
      coreMat.color.copy(coreOverride);
      visorMat.color.setRGB(0.1 + ledLevel * 0.12, 0.32 + ledLevel * 0.36, 0.3 + ledLevel * 0.34);
    } else {
      coreMat.color.setRGB(0.14 + ledLevel * 0.34, 0.62 + ledLevel * 0.32, 0.54 + ledLevel * 0.36);
      visorMat.color.setRGB(0.1 + ledLevel * 0.12, 0.32 + ledLevel * 0.36, 0.3 + ledLevel * 0.34);
    }
    coreLight.intensity = robotPowered ? (0.5 + ledLevel * 1.6) * (robotActive ? 1.7 : 1) : 0;
    coreRing.rotation.z += dt * (robotActive && robotPowered ? 2.4 : 0.5);
    coreRing.rotation.x = Math.sin(elapsed * 0.8) * 0.35;
    visorLight.intensity = robotPowered ? (0.35 + ledLevel * 0.5) * (robotActive ? 2 : 1) : 0;
    // 面罩灯条 / 天线尖 / 肩环共用这份材质：关机时一起熄掉
    techGlow.color.setHex(robotPowered ? 0x4ff0d0 : 0x0e1c1a);
    statusLeds.forEach((material, i) => {
      const on = robotPowered && Math.sin(elapsed * 2.1 + i * 1.5) > (0.1 + i * 0.25);
      material.color.setHex(on ? 0x4ff0d0 : 0x12302e);
    });

    // 面罩表情：临时表情到期退回常驻那张；闲着会自己眨眼，说话时嘴动
    if (faceUntil && elapsed >= faceUntil) {
      faceKind = faceHold;
      faceUntil = 0;
    }
    if (elapsed >= blinkAt) {
      blinkUntil = elapsed + 0.13;
      blinkAt = elapsed + 2.2 + Math.random() * 3.6;
    }
    const blinking = robotPowered && !robotActive && elapsed < blinkUntil;
    const talking = robotPowered && robotActive && Math.floor(elapsed * 7) % 2 === 0;
    const faceSignature = `${robotPowered ? faceKind : 'off'}|${blinking ? 1 : 0}|${talking ? 1 : 0}`;
    if (faceSignature !== faceSignatureCache) {
      faceSignatureCache = faceSignature;
      face.visible = robotPowered;
      if (robotPowered) {
        paintFace(faceKind, blinking, talking);
        faceTex.needsUpdate = true;
      }
    }

    // 终端指令：走位 / 转身 / 挥手都做缓动，像一台旧机器在费力地动
    robot.position.x += (robotTargetX - robot.position.x) * Math.min(1, dt * 3.4);
    robot.position.z += (robotTargetZ - robot.position.z) * Math.min(1, dt * 3.4);

    // 舞蹈：关节少，所以只调姿态（晃、点、摆、前倾），不去动位置
    if (dancePattern && elapsed >= danceEnd) dancePattern = null;
    let danceSway = 0;
    let danceBob = 0;
    let danceLean = 0;
    let danceNod = 0;
    let danceTilt = 0;
    let danceArm = 0;
    if (dancePattern) {
      const span = Math.max(0.001, danceEnd - danceStart);
      const progress = Math.min(1, Math.max(0, (elapsed - danceStart) / span));
      switch (dancePattern) {
        case 'groove': {
          const beat = Math.sin(elapsed * 5.4);
          danceSway = beat * 0.1;
          danceBob = Math.abs(beat) * 0.035;
          danceNod = Math.sin(elapsed * 5.4 + 0.7) * 0.14;
          danceArm = beat * 0.5;
          break;
        }
        case 'bob': {
          const beat = Math.sin(elapsed * 7.2);
          danceBob = (beat * 0.5 + 0.5) * 0.07;
          danceNod = -beat * 0.09;
          danceArm = beat * 0.28;
          break;
        }
        case 'spin': {
          robotTurn += dt * 2.7;
          danceSway = Math.sin(elapsed * 9) * 0.035;
          danceArm = 0.6;
          break;
        }
        case 'shimmy': {
          const beat = Math.sin(elapsed * 16);
          danceSway = beat * 0.035;
          danceTilt = beat * 0.1;
          danceArm = -0.3 + beat * 0.22;
          break;
        }
        case 'bow': {
          // 一次深鞠躬：起手 → 到底 → 起身，用半个正弦包住
          danceLean = Math.sin(progress * Math.PI) * 0.5;
          danceArm = -Math.sin(progress * Math.PI) * 0.4;
          break;
        }
        case 'nod': {
          danceNod = Math.sin(elapsed * 8) * 0.22;
          break;
        }
      }
    }

    robot.position.y = danceBob;
    robot.rotation.z = -0.07 + danceSway;
    robot.rotation.x = danceLean;
    robot.rotation.y += (robotBaseYaw + robotTurn - robot.rotation.y) * Math.min(1, dt * 4);
    robotWave = Math.max(0, robotWave - dt * 0.55);
    head.rotation.x = danceNod;
    head.rotation.z = danceTilt;
    armL.rotation.z = 0.22 + Math.sin(elapsed * 13) * 0.85 * robotWave + danceArm;

    // 铁皮箱的盖子：屋里唯一会动的挡光物，动的时候才重画阴影
    const lidTarget = boxOpen ? -1.75 : 0;
    const lidDelta = lidTarget - lidAngle;
    lidAngle += lidDelta * Math.min(1, dt * 5);
    lidPivot.rotation.x = lidAngle;
    if (lidDelta > 0.003 || lidDelta < -0.003) keyLight.shadow.needsUpdate = true;

    // 门后暗格的盖板：撬开就往外掀起，之后一直开着
    const cacheTarget = cacheOpen ? -2.1 : 0;
    const cacheDelta = cacheTarget - cacheAngle;
    cacheAngle += cacheDelta * Math.min(1, dt * 4.5);
    cacheLidPivot.rotation.y = cacheAngle;

    // 窗台那株：按屋里的日子一档一档长，缓着长上来，不是跳变
    plantGrow += (plantStage - plantGrow) * Math.min(1, dt * 1.4);
    const stemRatio = Math.max(0, Math.min(1, plantGrow));
    plantStem.visible = stemRatio > 0.04;
    plantStem.scale.y = Math.max(0.002, stemRatio);
    plantStem.position.y = 1.62 + 0.09 * stemRatio;
    plantLeaves.forEach((leaf, index) => {
      const leafGrow = Math.max(0, Math.min(1, plantGrow - 1.2 - index * 0.55));
      leaf.visible = leafGrow > 0.04;
      leaf.scale.setScalar(0.002 + leafGrow * 0.998);
    });

    // 尘埃
    const positions = dustGeometry.getAttribute('position') as THREE.BufferAttribute;
    const array = positions.array as Float32Array;
    for (let i = 0; i < DUST; i++) {
      const y = i * 3 + 1;
      array[y] -= dustSpeed[i] * dt;
      array[i * 3] += Math.sin(elapsed * 0.35 + i) * 0.0007;
      if (array[y] < 0.02) array[y] = ROOM.h - 0.02;
    }
    positions.needsUpdate = true;

    // 悬停高亮：断电时屏幕那台机器已经没电，别再给它描一圈青光
    for (const entry of glows) {
      const deadScreen = blackout && entry.id === 'computer';
      entry.target = !deadScreen && entry.id === hovered ? 0.9 : 0;
      entry.material.emissiveIntensity += (entry.target - entry.material.emissiveIntensity) * Math.min(1, dt * 9);
    }
  }

  function setHover(id: HotspotId | null) {
    hovered = id;
  }

  function setBoxOpen(open: boolean) {
    boxOpen = open;
    boxContents.visible = open;
  }

  function setCacheOpen(open: boolean) {
    cacheOpen = open;
  }

  function setPlantStage(stage: number) {
    plantStage = Math.max(0, Math.min(3, stage));
    // 第一次同步（场景刚建好）直接到位：刷新回来不该看它重新长一遍
    if (!plantInit) {
      plantInit = true;
      plantGrow = plantStage;
    }
  }

  function setRobotActive(active: boolean) {
    robotActive = active;
  }

  function setRobotPowered(powered: boolean) {
    robotPowered = powered;
  }

  function setBlackout(active: boolean) {
    if (active && !blackout) {
      // 闪两下要用断电前的档位；账本这时可能已经把灯记为 0 了
      preBlackoutLamp = Math.max(lightLevel, 1);
      blackoutFlashAt = last < 0 ? 0 : last;
    } else if (!active) {
      blackoutFlashAt = -1;
    }
    blackout = active;
  }

  function setComputerOn(on: boolean) {
    computerOn = on;
  }

  const control: RoomControl = {
    robot: {
      moveTo(x, z) {
        robotTargetX = THREE.MathUtils.clamp(Number(x) || 0, -2.6, 2.6);
        robotTargetZ = THREE.MathUtils.clamp(Number(z) || 0, -2.2, 2.1);
      },
      turn(degrees) {
        robotTurn += THREE.MathUtils.degToRad(Number(degrees) || 0);
      },
      wave() {
        robotWave = 1;
        // 打招呼的时候笑一下，两秒后收回常驻表情
        faceKind = 'happy';
        faceUntil = (last < 0 ? 0 : last) + 2;
      },
      dance(pattern, seconds) {
        if (!isDancePattern(pattern)) return;
        const now = last < 0 ? 0 : last;
        const length = THREE.MathUtils.clamp(Number(seconds) || 4, 0.6, 30);
        dancePattern = pattern;
        danceStart = now;
        danceEnd = now + length;
        faceKind = pattern === 'bow' ? 'wink' : pattern === 'spin' ? 'dizzy' : 'happy';
        faceUntil = now + length;
      },
      stopDance() {
        dancePattern = null;
      },
      setFace(kind, hold) {
        if (!isFaceKind(kind)) return;
        const now = last < 0 ? 0 : last;
        const seconds = Number(hold);
        if (Number.isFinite(seconds) && seconds > 0) {
          faceKind = kind;
          faceUntil = now + Math.min(60, seconds);
          return;
        }
        // 没给时长就是换成常驻表情
        faceHold = kind;
        faceKind = kind;
        faceUntil = 0;
      },
      setCore(color) {
        try {
          coreOverride = new THREE.Color(color);
        } catch {
          coreOverride = null;
        }
      },
      reset() {
        robotTargetX = -1.95;
        robotTargetZ = -1.85;
        robotTurn = 0;
        robotWave = 0;
        dancePattern = null;
        faceKind = 'neutral';
        faceHold = 'neutral';
        faceUntil = 0;
        coreOverride = null;
        lightLevel = 1;
        flickerUntil = 0;
      },
    },
    room: {
      light(level) {
        // 0 = 关灯，别再被夹到 0.2，否则用户说「关灯」其实灯还亮着
        lightLevel = THREE.MathUtils.clamp(Number(level) || 0, 0, 2);
      },
      flicker() {
        flickerUntil = last + 1.3;
      },
    },
    breaker: {
      pulse() {
        breakerPulse = 1;
      },
    },
  };

  function dispose() {
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!material) return;
      const list = Array.isArray(material) ? material : [material];
      for (const item of list) {
        const withMap = item as THREE.MeshStandardMaterial;
        if (withMap.map) withMap.map.dispose();
        if (withMap.bumpMap) withMap.bumpMap.dispose();
        item.dispose();
      }
    });
  }

  /** room.set(id, ...) 的结构目标：只碰专属材质副本，绝不改共享 MAT */
  type FixedPart = {
    mats: THREE.MeshStandardMaterial[];
    baseColor: number;
    setOpen?: (open: number) => void;
  };
  const fixedParts: Record<string, FixedPart> = {
    'wall-back': { mats: [wallFaceMats.back], baseColor: wallFaceMats.back.color.getHex() },
    'wall-left': { mats: [wallFaceMats.left], baseColor: wallFaceMats.left.color.getHex() },
    'wall-right': { mats: [wallFaceMats.right], baseColor: wallFaceMats.right.color.getHex() },
    'wall-front': { mats: [wallFaceMats.front], baseColor: wallFaceMats.front.color.getHex() },
    ceiling: { mats: [ceilMat], baseColor: ceilMat.color.getHex() },
    floor: { mats: [floorMat], baseColor: floorMat.color.getHex() },
    window: {
      mats: [windowGlassMat, windowFrameMat],
      baseColor: windowGlassMat.color.getHex(),
      // 框和玻璃的基色不同，分别记住，避免 reset 时把框刷成玻璃色
      setOpen: (open) => { panePivot.rotation.y = -open * 1.15; },
    },
    door: { mats: [doorMat, doorFrameMat, doorBeamMat], baseColor: doorMat.color.getHex() },
  };
  // 同一目标里各材质基色可能不同：逐材质记住，reset 时各回各家
  for (const part of Object.values(fixedParts)) {
    part.mats.forEach((mat, index) => {
      mat.userData.baseColor = index === 0 ? part.baseColor : mat.color.getHex();
    });
  }
  const windowBaseOpacity = windowGlassMat.opacity;
  const LAMP_IDS = ['ceiling', 'monitor', 'window', 'sky'] as const;
  /**
   * 屏幕和炉火每帧自己算颜色，room.set 写进去的色会被下一帧冲掉。
   * 改成乘法染色：每帧先算原本的亮度，再乘这部分人为染色，复位回白就还原。
   */
  const screenTint = new THREE.Color(0xffffff);
  const fireTint = new THREE.Color(0xffffff);
  /** 屏幕泛光每帧跟着开关走，部件被要求隐藏时不能再亮起来 */
  let screenGlowAllowed = true;

  /**
   * 统一应用节点编辑表：一份 nodes 同时驱动结构、灯、机器人和家具。
   * 先把各类恢复到基态，再逐条按 id 覆盖；这样 room.reset(id) 只要不写该 id 就生效。
   */
  function applyNodeEdits(nodes: SceneNodeEdit[] = []): void {
    // 结构复位
    for (const part of Object.values(fixedParts)) {
      for (const mat of part.mats) mat.color.setHex(Number(mat.userData.baseColor) || 0xffffff);
      part.setOpen?.(0);
    }
    windowGlassMat.opacity = windowBaseOpacity;
    windowGlassMat.transparent = true;
    // 灯复位
    for (const id of LAMP_IDS) lampState[id] = freshLamp();
    if (bulb.geometry !== originalBulbGeo) {
      const oldGeo = bulb.geometry;
      bulb.geometry = originalBulbGeo;
      oldGeo.dispose();
    }
    // 家具 / 机器人部件复位
    editableParts.forEach((part) => {
      for (const entry of part.mats) entry.mat.color.setHex(entry.base);
      for (const obj of part.objects) {
        obj.scale.copy(part.baseScale);
        obj.position.copy(part.basePosition);
        obj.visible = part.baseVisible;
      }
    });
    // 家具部件复位：材质可能在整件复位时已经回过一次，这里再各自回自己的基色
    partObjects.forEach((entry) => {
      for (const item of entry.mats) item.mat.color.setHex(item.base);
      entry.objects.forEach((obj, index) => { obj.visible = entry.visible[index]; });
    });
    // 每帧自己算颜色的那两处：染色复位成白，等于没染
    screenTint.setHex(0xffffff);
    fireTint.setHex(0xffffff);
    screenGlowAllowed = true;
    // 机器人核心：无编辑则用供电默认色，由 update 每帧接管
    coreOverride = null;

    // 父节点先应用、部件后应用：先给整张桌子刷成绿的，再把桌面盖回木色，
    // 顺序反了就会变成「改了桌面结果整张桌子又绿了」。
    const ordered = [
      ...nodes.filter((edit) => !isScenePartId(edit.id)),
      ...nodes.filter((edit) => isScenePartId(edit.id)),
    ];

    for (const edit of ordered) {
      const id = edit.id;
      if (fixedParts[id]) {
        const part = fixedParts[id];
        if (edit.color) for (const mat of part.mats) mat.color.set(edit.color);
        if (id === 'window') {
          if (edit.opacity !== undefined) {
            const opacity = Math.min(1, Math.max(0.1, edit.opacity));
            windowGlassMat.opacity = opacity;
            windowGlassMat.transparent = opacity < 1;
          }
          if (edit.open !== undefined) part.setOpen?.(Math.min(1, Math.max(0, edit.open)));
        }
        continue;
      }
      if (id.startsWith('lamp-')) {
        const key = id.slice(5) as typeof LAMP_IDS[number];
        const state = lampState[key];
        if (!state) continue;
        if (edit.color) state.color = new THREE.Color(edit.color);
        if (edit.intensity !== undefined) state.intensity = edit.intensity;
        if (key === 'ceiling') {
          if (edit.beam) state.beam = edit.beam;
          if (edit.material) state.material = edit.material;
          if (edit.shape) {
            state.shape = edit.shape;
            const nextGeo = bulbShapes[edit.shape]();
            const oldGeo = bulb.geometry;
            bulb.geometry = nextGeo;
            if (oldGeo !== originalBulbGeo) oldGeo.dispose();
          }
        }
        continue;
      }
      if (id === 'robot-core') {
        if (edit.color) { try { coreOverride = new THREE.Color(edit.color); } catch { coreOverride = null; } }
        continue;
      }
      const part = editableParts.get(id);
      if (!part) {
        // 家具部件：desk.top / bed.mattress 这类点号 id，只动它自己的那几个 mesh
        const piece = partObjects.get(id);
        if (piece) {
          if (edit.color) {
            for (const item of piece.mats) item.mat.color.set(edit.color);
            // 屏幕画面和炉火由 update 每帧重写颜色，静态改色会被冲掉，改走染色乘子
            if (id === 'computer.screen') screenTint.set(edit.color);
            if (id === 'stove.fire') fireTint.set(edit.color);
          }
          if (edit.visible !== undefined) {
            for (const obj of piece.objects) obj.visible = edit.visible;
            if (id === 'computer.screen') screenGlowAllowed = edit.visible;
          }
        }
        continue;
      }
      if (edit.color) for (const entry of part.mats) entry.mat.color.set(edit.color);
      if (edit.visible !== undefined) for (const obj of part.objects) obj.visible = edit.visible;
      if (edit.scale !== undefined) {
        const s = Math.min(3, Math.max(0.3, edit.scale));
        for (const obj of part.objects) {
          obj.scale.set(part.baseScale.x * s, part.baseScale.y * s, part.baseScale.z * s);
          // 缩放后补偿位移，让家具围绕自身中心变化而不是飞向原点
          obj.position.set(
            part.basePosition.x + part.center.x * (1 - s),
            part.basePosition.y + part.center.y * (1 - s),
            part.basePosition.z + part.center.z * (1 - s),
          );
        }
      }
    }
  }

  return {
    scene, hotspots, update, setHover, setBoxOpen, setCacheOpen, setPlantStage, setRobotActive, setRobotPowered, setBlackout, setComputerOn,
    musicAnchor: computer, control,
    custom: {
      apply: (result) => {
        // attach 的物件挂到节点本体下（局部坐标、跟随转向）；节点对象在 editableParts 里有引用
        const resolveAnchor = (id: string): THREE.Object3D | null => editableParts.get(id)?.objects[0] ?? null;
        objectLayer.apply(result, resolveAnchor);
        applyNodeEdits(result.nodes ?? []);
        applyMood(result.mood ?? 'default');
      },
      clear: () => {
        objectLayer.clear();
        applyNodeEdits([]);
        applyMood('default');
      },
    },
    dispose,
  };
}
