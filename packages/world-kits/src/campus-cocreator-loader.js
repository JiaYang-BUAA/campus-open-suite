import * as THREE from '../../../vendor/three/build/three.module.js';
import {
  CAMPUS_LAWN_MAT,
  CAMPUS_HEDGE_MAT,
  CAMPUS_ASPHALT_MAT,
} from './campus-materials.js';
import { applyCocreatorWorldTex } from './campus-cocreator-worldtex.js';

/**
 * 通用共创资产包运行时加载器（campus-cocreator-loader.js · hiunigo-pack/1.0）
 *
 * 彻底消灭「1 所外部共创校写 3,700 行正则与坐标手术胶水」：
 *   1. 原生识别显式语义材质前缀 `hiu_mat:*` 与节点插槽前缀 `hiu_slot:*`（0 正则猜语义）；
 *   2. 严格贯彻「地建分离」：
 *      - `layerMode === 'buildings_only'`（推荐默认）：自动剥离标记为 `hiu_slot:ground_strip` 的外部地盘，
 *        道路/道牙/草坪/水体/树/载具 100% 交由平台 Layer 0/1 编译器接管；
 *      - `layerMode === 'hybrid_legacy'`（存量整校 GLB 如沙河 V5）：支持声明式 `legacyRules` 映射，
 *        仍统一享受合规自动脱敏、共享水彩草坪/绿篱/沥青、#764 三时段物理玻璃、防闪阴影约束与模板化植被/长椅/单车/灯杆提取；
 *   3. 内置通用 AABB 精确三角形裁剪（门洞净空/屋顶清零）与多态显隐组（蓄水/放水切换）。
 */

export const HIUNIGO_PACK_SCHEMA_VERSION = 'hiunigo-pack/1.0';

const _packModelCache = new Map();

export function normPackName(s) {
  return String(s || '')
    .replace(/[\s_]+/g, ' ')
    .replace(/\./g, '')
    .trim();
}

function matchSpecList(list, rawName, parentRawName) {
  if (!Array.isArray(list) || !list.length) return null;
  const n1 = normPackName(rawName);
  const n2 = normPackName(parentRawName);
  for (let i = 0; i < list.length; i++) {
    const sp = list[i];
    const re = sp.re instanceof RegExp ? sp.re : new RegExp(sp.pattern, sp.flags || 'i');
    if (re.test(n1) || (n2 && re.test(n2))) return sp;
  }
  return null;
}

function parseSemanticMatRole(matName) {
  const m = String(matName || '').trim().match(/^hiu_mat[:\s_]+([a-z0-9_-]+)(?:[:\s_]+([a-z0-9_-]+))?/i);
  if (!m) return null;
  return { role: m[1].toLowerCase(), sub: m[2] ? m[2].toLowerCase() : '' };
}

const _SLOT_KINDS_RE = /^hiu_slot(ground_strip|water_state|placard|scooter|shrub|bench|tree|bike|lamp|door)(?:([a-z0-9_-]+))?/i;

function parseSemanticSlot(...candidates) {
  for (const raw of candidates) {
    const s = String(raw || '').trim().replace(/\.\d+$/, '');
    if (!s) continue;
    const m = s.match(/^hiu_slot[:\s_]+([a-z0-9_-]+)(?:[:\s_]+([a-z0-9_-]+))?(?:[:\s_]+([a-z0-9_-]+))?/i);
    if (m) {
      return {
        kind: m[1].toLowerCase(),
        arg1: m[2] ? m[2].toLowerCase() : '',
        arg2: m[3] ? m[3].toLowerCase() : '',
      };
    }
    // 兼容 Three.js GLTFLoader.PropertyBinding.sanitizeNodeName 剥离冒号后的名字（如 hiu_slottreeginkgo）
    const mSan = s.match(_SLOT_KINDS_RE);
    if (mSan) {
      return {
        kind: mSan[1].toLowerCase(),
        arg1: mSan[2] ? mSan[2].toLowerCase().replace(/^_+|_\d+$/g, '') : '',
        arg2: '',
      };
    }
  }
  return null;
}

/**
 * 通用异步共创包预加载器（支持标准 .glb 或自定义压缩 .bin 解码器，解析后立即释放原始字节缓冲）
 */
export async function preloadCocreatorPack(packSpec, { GLTFLoader, decoder = null } = {}) {
  const url = packSpec?.asset?.url;
  if (!url) throw new Error('preloadCocreatorPack: missing packSpec.asset.url');
  const cacheKey = `${packSpec.campusId || 'pack'}:${url}`;
  if (_packModelCache.has(cacheKey)) return _packModelCache.get(cacheKey);
  const p = (async () => {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Cocreator pack fetch failed (${url}): HTTP ${resp.status}`);
    const rawBuf = await resp.arrayBuffer();
    const glbBuf = typeof decoder === 'function'
      ? await decoder(new Uint8Array(rawBuf), packSpec)
      : rawBuf;
    const loader = new GLTFLoader();
    return await loader.parseAsync(glbBuf, '');
  })().catch((err) => {
    _packModelCache.delete(cacheKey);
    throw err;
  });
  _packModelCache.set(cacheKey, p);
  return p;
}

/**
 * 提亮顶点色偏暗的建筑玻璃，对齐全站 #764 晴空蓝灰物理玻璃区间
 */
export function liftDarkWindowGlassVertexColors(mesh) {
  const col = mesh?.geometry?.attributes?.color;
  if (!col || col.count <= 0 || !col.array) return;
  const itemSize = col.itemSize || 3;
  const isU8 = col.array instanceof Uint8Array;
  const isU16 = col.array instanceof Uint16Array;
  const maxV = isU8 ? 255 : (isU16 ? 65535 : 1.0);
  const arr = col.array;
  const tgtR = 0.34, tgtG = 0.54, tgtB = 0.68;
  let touched = false;
  for (let i = 0; i < col.count; i++) {
    const off = i * itemSize;
    const r = arr[off] / maxV, g = arr[off + 1] / maxV, b = arr[off + 2] / maxV;
    if (r * 0.299 + g * 0.587 + b * 0.114 < 0.28) {
      const k = 0.54;
      const nr = r + (tgtR - r) * k, ng = g + (tgtG - g) * k, nb = b + (tgtB - b) * k;
      arr[off] = isU8 || isU16 ? Math.round(nr * maxV) : nr;
      arr[off + 1] = isU8 || isU16 ? Math.round(ng * maxV) : ng;
      arr[off + 2] = isU8 || isU16 ? Math.round(nb * maxV) : nb;
      touched = true;
    }
  }
  if (touched) col.needsUpdate = true;
}

/**
 * 通用 AABB 精确三角形裁剪（用于门洞自动门开口、清理屋顶设备盒或剥离误标地块）
 */
export function stripMeshTrianglesInBoxes(mesh, boxes) {
  if (!mesh?.geometry || mesh.isInstancedMesh || !Array.isArray(boxes) || !boxes.length) return 0;
  const geo = mesh.geometry;
  const pos = geo.attributes?.position;
  if (!pos || !pos.array) return 0;
  const idx = geo.index;
  if (!idx || !idx.array) return 0;
  mesh.updateMatrixWorld(true);
  const e = mesh.matrixWorld.elements;
  const isId = (
    e[0] === 1 && e[5] === 1 && e[10] === 1 && e[15] === 1 &&
    e[1] === 0 && e[2] === 0 && e[3] === 0 && e[4] === 0 &&
    e[6] === 0 && e[7] === 0 && e[8] === 0 && e[9] === 0 &&
    e[11] === 0 && e[12] === 0 && e[13] === 0 && e[14] === 0
  );
  const arr = pos.array;
  const srcIdx = idx.array;
  const triCount = Math.floor(idx.count / 3);
  if (triCount <= 0) return 0;

  const boxHit = (cx, cy, cz, maxY, triMaxEdge) => {
    for (let b = 0; b < boxes.length; b++) {
      const bx = boxes[b];
      if (bx.maxEdge && triMaxEdge > bx.maxEdge) continue;
      if (cx >= bx.minX && cx <= bx.maxX && cz >= bx.minZ && cz <= bx.maxZ && cy >= bx.minY && cy <= bx.maxY) return true;
      if (bx.includeTallSide && cx >= bx.minX && cx <= bx.maxX && cz >= bx.minZ && cz <= bx.maxZ && maxY > bx.minY + 0.04 && cy >= bx.minY - 0.15 && cy <= bx.maxY) return true;
    }
    return false;
  };

  let removed = 0;
  const kept = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = srcIdx[t * 3], i1 = srcIdx[t * 3 + 1], i2 = srcIdx[t * 3 + 2];
    let ax = arr[i0 * 3], ay = arr[i0 * 3 + 1], az = arr[i0 * 3 + 2];
    let bx = arr[i1 * 3], by = arr[i1 * 3 + 1], bz = arr[i1 * 3 + 2];
    let cx = arr[i2 * 3], cy = arr[i2 * 3 + 1], cz = arr[i2 * 3 + 2];
    if (!isId) {
      let tx = e[0]*ax+e[4]*ay+e[8]*az+e[12], ty = e[1]*ax+e[5]*ay+e[9]*az+e[13], tz = e[2]*ax+e[6]*ay+e[10]*az+e[14];
      ax = tx; ay = ty; az = tz;
      tx = e[0]*bx+e[4]*by+e[8]*bz+e[12]; ty = e[1]*bx+e[5]*by+e[9]*bz+e[13]; tz = e[2]*bx+e[6]*by+e[10]*bz+e[14];
      bx = tx; by = ty; bz = tz;
      tx = e[0]*cx+e[4]*cy+e[8]*cz+e[12]; ty = e[1]*cx+e[5]*cy+e[9]*cz+e[13]; tz = e[2]*cx+e[6]*cy+e[10]*cz+e[14];
      cx = tx; cy = ty; cz = tz;
    }
    const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
    const maxY = Math.max(ay, by, cy);
    const triMaxEdge = Math.max(
      Math.abs(ax - bx), Math.abs(bx - cx), Math.abs(cx - ax),
      Math.abs(ay - by), Math.abs(by - cy), Math.abs(cy - ay),
      Math.abs(az - bz), Math.abs(bz - cz), Math.abs(cz - az)
    );
    if (boxHit(mx, my, mz, maxY, triMaxEdge)) removed++;
    else kept.push(i0, i1, i2);
  }
  if (removed > 0) {
    const cloned = geo.clone();
    const NewArr = srcIdx instanceof Uint32Array ? Uint32Array : Uint16Array;
    cloned.setIndex(new THREE.BufferAttribute(new NewArr(kept), 1));
    mesh.geometry = cloned;
  }
  return removed;
}

/**
 * 通用材质适配器：优先按 `hiu_mat:*` 显式语义协议适配，兼容可选 `legacyRules`
 */
export function adaptCocreatorMaterial(mat, waterMaterials, legacyRules = null) {
  if (!mat || mat.userData?._cocreatorAdapted) return;
  mat.userData = mat.userData || {};
  mat.userData._cocreatorAdapted = true;
  mat.userData._sharedSingleton = true;

  const name = mat.name || '';
  const layer = mat.userData.layer || '';
  const sem = parseSemanticMatRole(name);

  // 1) 物理建筑窗玻璃（#764 三时段昼/昏/夜管线 + 哑光零闪烁 + 防窗框共面）
  if (sem?.role === 'window_glass' || legacyRules?.windowGlassRe?.test(name) || legacyRules?.windowGlassLayers?.includes(layer)) {
    mat.userData._isWindowGlass = true;
    mat.roughness = 0.78;
    mat.metalness = 0.0;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1;
    mat.polygonOffsetUnits = 1;
    if (mat.color && !mat.vertexColors && (mat.color.r + mat.color.g + mat.color.b) < 0.75) {
      mat.color.lerp(new THREE.Color(0x6c9ab8), 0.62);
    }
    return;
  }

  // 2) 采光天窗/展柜玻璃
  if (sem?.role === 'skylight_glass' || legacyRules?.skylightGlassRe?.test(name) || legacyRules?.skylightGlassLayers?.includes(layer)) {
    mat.userData._isSkylightGlass = true;
    mat.roughness = 0.76;
    mat.metalness = 0.0;
    if (legacyRules?.transparentSkylightRe?.test(name)) {
      mat.transparent = true;
      mat.opacity = 0.42;
      mat.depthWrite = false;
    }
    return;
  }

  // 3) 特殊浅碧池水（如 TD 跳跃水池）
  if (sem?.role === 'td_water' || legacyRules?.tdWaterRe?.test(name) || layer === 'td-water') {
    mat.vertexColors = false;
    mat.roughness = 0.34;
    mat.metalness = 0.04;
    mat.transparent = true;
    mat.opacity = 0.84;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -2;
    if (mat.color) mat.color.setHex(0x4ca9cc);
    applyCocreatorWorldTex(mat, 'td_water');
    waterMaterials.push(mat);
    return;
  }

  // 4) 标准水体兜底（清透晴空碧蓝，哑光防闪）
  if (sem?.role === 'water' || legacyRules?.waterRe?.test(name) || legacyRules?.waterLayers?.includes(layer)) {
    mat.vertexColors = false;
    mat.roughness = 0.74;
    mat.metalness = 0.0;
    if (mat.color) {
      const hex = legacyRules?.waterHexByLayer?.[layer]
        || (name === 'Reflective water' ? 0x479bb8 : 0x528ea8);
      mat.color.setHex(hex);
    }
    mat.needsUpdate = true;
    waterMaterials.push(mat);
    return;
  }

  // 5) 金属/铜像/深色窗框限幅（防死黑与闪烁）
  if (sem?.role === 'metal_trim' || (mat.metalness ?? 0) > 0.30 || legacyRules?.metalLayers?.includes(layer)) {
    mat.metalness = Math.min(mat.metalness ?? 0.28, 0.25);
    mat.roughness = Math.max(mat.roughness ?? 0.52, 0.50);
    if (mat.color && !mat.vertexColors) {
      const lum = mat.color.r * 0.3 + mat.color.g * 0.59 + mat.color.b * 0.11;
      if (lum < 0.08) mat.color.offsetHSL(0, 0, 0.08);
    }
    return;
  }

  // 6) 建筑外墙 / 广场铺装 / 屋面：柔提亮度 + 哑光 + 世界空间水彩肌理（彻底去塑料白模感）
  mat.roughness = Math.max(mat.roughness ?? 0.80, 0.74);
  mat.metalness = Math.min(mat.metalness ?? 0.0, 0.06);
  if (mat.color && !mat.vertexColors && !/asphalt|road|charcoal|dark/i.test(name)) {
    const hsl = { h: 0, s: 0, l: 0 };
    mat.color.getHSL(hsl);
    if (hsl.l < 0.72 && hsl.l > 0.12) {
      mat.color.setHSL(hsl.h, hsl.s, Math.min(0.84, hsl.l * 1.12));
    }
  }

  let wtexMode = null;
  if (sem?.role === 'plaza_stone') wtexMode = 'paving';
  else if (sem?.role === 'wall_warm') wtexMode = 'wall';
  else if (sem?.role === 'brick_warm') wtexMode = 'brick_warm';
  else if (sem?.role === 'roof_slate') wtexMode = 'roof';
  else if (sem?.role === 'cobblestone') wtexMode = 'cobblestone';
  else if (legacyRules?.resolveWorldTexMode) wtexMode = legacyRules.resolveWorldTexMode(name, layer);

  if (wtexMode === 'roof') {
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -2;
  }
  if (wtexMode) applyCocreatorWorldTex(mat, wtexMode);
}

/**
 * 通用共创场景入库装配器（适用于所有 hiunigo-pack/1.0 规范 GLB 与 hybrid_legacy 兼容包）
 */
export function ingestCocreatorScene(gltf, packSpec, opts = {}) {
  const root = gltf.scene.clone(true);
  root.name = opts.rootName || `${packSpec?.campusId || 'Cocreator'}_Pack_Root`;
  root.userData.noBuildingFade = true;
  root.userData.noHLOD = true;

  const layerMode = packSpec?.layerMode || 'buildings_only';
  const legacy = opts.legacyRules || null;
  const waterMaterials = [];
  const waterMeshes = new Map();
  const stateGroups = new Map();
  const extracted = { trees: [], shrubs: [], benches: [], vehicles: [], placards: [], lamps: [] };
  const dedupe = { tree: new Set(), shrub: new Set(), bench: new Set(), vehicle: new Set() };
  const toRemove = [];
  const stats = { meshesVisited: 0, strippedCompliance: 0, strippedGround: 0, strippedBoxesTris: 0 };

  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const headVec = new THREE.Vector3();

  const registerStateMesh = (groupKey, stateKey, obj) => {
    if (!stateGroups.has(groupKey)) stateGroups.set(groupKey, new Map());
    const gm = stateGroups.get(groupKey);
    if (!gm.has(stateKey)) gm.set(stateKey, []);
    gm.get(stateKey).push(obj);
  };

  const extractInstances = (obj, onEach) => {
    obj.updateMatrixWorld(true);
    if (obj.isInstancedMesh && obj.count > 0) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, m4);
        m4.premultiply(obj.matrixWorld);
        m4.decompose(pos, quat, scl);
        if (Number.isFinite(pos.x) && Number.isFinite(pos.z)) onEach(pos, quat, scl, m4, i);
      }
    } else {
      m4.copy(obj.matrixWorld);
      m4.decompose(pos, quat, scl);
      if (Number.isFinite(pos.x) && Number.isFinite(pos.z)) onEach(pos, quat, scl, m4, 0);
    }
  };

  root.traverse((obj) => {
    // 原生支持 Blender 零顶点 Empty/Null 锚点节点（无 Mesh 仅有位移/朝向/缩放的 hiu_slot:* 叶子节点！）
    if (!obj.isMesh) {
      if (obj.children && obj.children.length > 0) return;
      const empSlot = parseSemanticSlot(obj.userData?.name, obj.name);
      if (!empSlot) return;
      extractInstances(obj, (p, q, s, wm) => {
        euler.setFromQuaternion(q, 'YXZ');
        if (empSlot.kind === 'tree') {
          const dk = `${Math.round(p.x / 1.8)},${Math.round(p.z / 1.8)}`;
          if (!dedupe.tree.has(dk)) {
            dedupe.tree.add(dk);
            const avgS = (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3;
            extracted.trees.push({ x: p.x, y: p.y, z: p.z, scale: THREE.MathUtils.clamp(avgS || 1.0, 0.58, 1.32), species: empSlot.arg1 || 'auto', snapToGround: true });
          }
        } else if (empSlot.kind === 'shrub') {
          const sk = `${Math.round(p.x / 1.35)},${Math.round(p.z / 1.35)}`;
          if (!dedupe.shrub.has(sk)) {
            dedupe.shrub.add(sk);
            const avgS = (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3;
            extracted.shrubs.push({ x: p.x, y: p.y, z: p.z, scale: THREE.MathUtils.clamp(avgS || 0.85, 0.45, 1.25) });
          }
        } else if (empSlot.kind === 'bench') {
          const bk = `${Math.round(p.x * 1.25)},${Math.round(p.z * 1.25)}`;
          if (!dedupe.bench.has(bk)) {
            dedupe.bench.add(bk);
            extracted.benches.push({ x: p.x, y: p.y, z: p.z, rotY: euler.y });
          }
        } else if (empSlot.kind === 'bike' || empSlot.kind === 'scooter') {
          const vk = `${Math.round(p.x * 1.4)},${Math.round(p.z * 1.4)}`;
          if (!dedupe.vehicle.has(vk)) {
            dedupe.vehicle.add(vk);
            extracted.vehicles.push({ x: p.x, y: p.y, z: p.z, yaw: euler.y, color: empSlot.kind === 'scooter' ? 0x3d4856 : 0x2a7de1, isScooter: empSlot.kind === 'scooter', isKickScooter: false });
          }
        } else if (empSlot.kind === 'placard') {
          extracted.placards.push({ index: extracted.placards.length, slotId: empSlot.arg1 || '', x: p.x, y: p.y, z: p.z, yaw: euler.y });
        } else if (empSlot.kind === 'lamp') {
          const ly = empSlot.arg1 === 'bollard' ? 0.5 : (empSlot.arg1 === 'garden' ? 3.0 : 6.0);
          headVec.set(0, ly, 0).applyMatrix4(wm);
          extracted.lamps.push({ x: headVec.x, y: headVec.y, z: headVec.z, gx: headVec.x, gy: p.y, gz: headVec.z, r: 0.24, poolR: 4.6, kind: empSlot.arg1 || 'street' });
        }
      });
      return;
    }
    stats.meshesVisited++;
    const matName = obj.material?.name || '';
    const matLayer = obj.material?.userData?.layer || '';
    const objName = obj.userData?.name || obj.name || '';
    const parentName = obj.parent?.userData?.name || obj.parent?.name || '';
    const semMat = parseSemanticMatRole(matName);
    const semSlot = parseSemanticSlot(obj.userData?.name, obj.name, obj.parent?.userData?.name, obj.parent?.name);

    // 1. 合规自动脱敏（剥离校徽/Logo/违禁面片）
    if (semMat?.role === 'compliance_strip' || legacy?.complianceStripMatRe?.test(matName)) {
      obj.visible = false;
      toRemove.push(obj);
      stats.strippedCompliance++;
      return;
    }

    // 2. 地建分离硬锁：buildings_only 模式自动剥离外部地盘参考层
    if (semSlot?.kind === 'ground_strip' || (layerMode === 'buildings_only' && (semMat?.role === 'asphalt' || semMat?.role === 'lawn'))) {
      obj.visible = false;
      toRemove.push(obj);
      stats.strippedGround++;
      return;
    }

    // 3. 乔木提取 → CozyTrees v2.0
    const treeSpec = semSlot?.kind === 'tree'
      ? { species: semSlot.arg1 || 'auto', scaleMul: 1.0, extract: true, snapToGround: true }
      : matchSpecList(legacy?.treeSpecs, objName, parentName);
    if (treeSpec) {
      if (treeSpec.extract !== false && (!treeSpec.instancedOnly || (obj.isInstancedMesh && obj.count > 0))) {
        extractInstances(obj, (p, _q, s) => {
          const dk = `${Math.round(p.x / 1.8)},${Math.round(p.z / 1.8)}`;
          if (dedupe.tree.has(dk)) return;
          dedupe.tree.add(dk);
          const avgS = ((Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3) * (treeSpec.scaleMul || 1.0);
          extracted.trees.push({
            x: p.x, y: p.y, z: p.z,
            scale: THREE.MathUtils.clamp(avgS || 1.0, 0.58, 1.32),
            species: treeSpec.species || 'auto',
            snapToGround: !!treeSpec.snapToGround,
          });
        });
      }
      obj.visible = false;
      toRemove.push(obj);
      return;
    }

    // 4. 灌木提取 → LushShrubs
    const shrubSpec = semSlot?.kind === 'shrub'
      ? { scaleMul: 0.9 }
      : matchSpecList(legacy?.shrubSpecs, objName, parentName);
    if (shrubSpec) {
      if (!shrubSpec.instancedOnly || (obj.isInstancedMesh && obj.count > 0)) {
        extractInstances(obj, (p, _q, s) => {
          if (legacy?.skipShrubFilter?.(p)) return;
          const sk = `${Math.round(p.x / 1.35)},${Math.round(p.z / 1.35)}`;
          if (dedupe.shrub.has(sk)) return;
          dedupe.shrub.add(sk);
          const avgS = ((Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3) * (shrubSpec.scaleMul || 0.85);
          extracted.shrubs.push({ x: p.x, y: p.y, z: p.z, scale: THREE.MathUtils.clamp(avgS || 0.85, 0.45, 1.25) });
        });
      }
      obj.visible = false;
      toRemove.push(obj);
      return;
    }

    // 5. 移除非模板零碎草簇/芦苇
    if (legacy?.removeFloraRe && (legacy.removeFloraRe.test(normPackName(objName)) || legacy.removeFloraRe.test(normPackName(parentName)))) {
      obj.visible = false;
      toRemove.push(obj);
      return;
    }

    // 6. 静态长椅 → 交互坐椅
    const benchSpec = semSlot?.kind === 'bench'
      ? { yawOffset: 0 }
      : matchSpecList(legacy?.benchSpecs, objName, parentName);
    if (benchSpec) {
      if (!benchSpec.instancedOnly || (obj.isInstancedMesh && obj.count > 0)) {
        extractInstances(obj, (p, q) => {
          const bk = `${Math.round(p.x * 1.25)},${Math.round(p.z * 1.25)}`;
          if (dedupe.bench.has(bk)) return;
          dedupe.bench.add(bk);
          euler.setFromQuaternion(q, 'YXZ');
          extracted.benches.push({ x: p.x, y: p.y, z: p.z, rotY: euler.y + (benchSpec.yawOffset || 0) });
        });
      }
      obj.visible = false;
      toRemove.push(obj);
      return;
    }

    // 7. 静态单车/电摩 → 可骑载具
    const vehSpec = (semSlot?.kind === 'bike' || semSlot?.kind === 'scooter')
      ? { isScooter: semSlot.kind === 'scooter', color: semSlot.kind === 'scooter' ? 0x3d4856 : 0x2a7de1, yawOffset: 0 }
      : matchSpecList(legacy?.vehicleSpecs, objName, parentName);
    if (vehSpec) {
      if (!vehSpec.instancedOnly || (obj.isInstancedMesh && obj.count > 0)) {
        extractInstances(obj, (p, q) => {
          const vk = `${Math.round(p.x * 1.4)},${Math.round(p.z * 1.4)}`;
          if (dedupe.vehicle.has(vk)) return;
          dedupe.vehicle.add(vk);
          euler.setFromQuaternion(q, 'YXZ');
          extracted.vehicles.push({
            x: p.x, y: p.y, z: p.z,
            yaw: euler.y + (vehSpec.yawOffset || 0),
            color: vehSpec.color,
            isScooter: !!vehSpec.isScooter,
            isKickScooter: false,
          });
        });
      }
      obj.visible = false;
      toRemove.push(obj);
      return;
    }

    // 8. 展签/地标交互点提取（保留实体网格）
    if (semSlot?.kind === 'placard' || (legacy?.placardRe && (legacy.placardRe.test(normPackName(objName)) || legacy.placardRe.test(normPackName(parentName))))) {
      if (!legacy?.placardInstancedOnly || semSlot?.kind === 'placard' || (obj.isInstancedMesh && obj.count > 0)) {
        extractInstances(obj, (p, q, _s, _m, idx) => {
          euler.setFromQuaternion(q, 'YXZ');
          extracted.placards.push({ index: idx, slotId: semSlot?.arg1 || '', x: p.x, y: p.y, z: p.z, yaw: euler.y });
        });
      }
    }

    // 9. 灯杆灯头提取（保留灯杆，夜间自动点亮）
    const lampSpec = semSlot?.kind === 'lamp'
      ? { kind: semSlot.arg1 || 'street', heads: [[0, semSlot.arg1 === 'bollard' ? 0.5 : (semSlot.arg1 === 'garden' ? 3.0 : 6.0), 0]], r: 0.24, poolR: 4.6 }
      : matchSpecList(legacy?.lampSpecs, objName, parentName);
    if (lampSpec) {
      extractInstances(obj, (p, _q, _s, wm) => {
        for (let h = 0; h < lampSpec.heads.length; h++) {
          const [lx, ly, lz] = lampSpec.heads[h];
          headVec.set(lx, ly, lz).applyMatrix4(wm);
          extracted.lamps.push({
            x: headVec.x, y: headVec.y, z: headVec.z,
            gx: headVec.x, gy: p.y, gz: headVec.z,
            r: lampSpec.r, poolR: h === 0 ? lampSpec.poolR : 0, kind: lampSpec.kind,
          });
        }
      });
    }

    // 10. 多态显隐组（hiu_slot:state:<group>:<state> 或 legacy.onSpecialMesh 钩子）
    if (semSlot?.kind === 'state' && semSlot.arg1 && semSlot.arg2) {
      obj.userData.dynamic = true;
      obj.userData.noBuildingFade = true;
      obj.userData.noHLOD = true;
      registerStateMesh(semSlot.arg1, semSlot.arg2, obj);
    }

    // 11. 共享地盘水彩材质直绑（草坪/绿篱/沥青）
    if (semMat?.role === 'lawn' || legacy?.lawnMatRe?.test(matName) || legacy?.lawnLayers?.includes(matLayer)) {
      obj.material = CAMPUS_LAWN_MAT;
      obj.castShadow = false;
      obj.receiveShadow = true;
      return;
    }
    if (semMat?.role === 'hedge' || legacy?.hedgeMatRe?.test(matName) || legacy?.hedgeLayers?.includes(matLayer)) {
      obj.material = CAMPUS_HEDGE_MAT;
      obj.castShadow = true;
      obj.receiveShadow = false;
      return;
    }
    if (semMat?.role === 'asphalt' || legacy?.asphaltMatRe?.test(matName) || legacy?.asphaltLayers?.includes(matLayer)) {
      obj.material = CAMPUS_ASPHALT_MAT;
      obj.castShadow = false;
      obj.receiveShadow = true;
      return;
    }

    // 12. 动态水体平面捕获（交由平台 60Hz 镜面反射控制器）
    if (semMat?.role === 'water' && semMat.sub) {
      obj.userData.dynamic = true;
      obj.userData.noBuildingFade = true;
      obj.userData.noHLOD = true;
      obj.castShadow = false;
      obj.receiveShadow = true;
      waterMeshes.set(semMat.sub, obj);
      return;
    }

    // 13. 可选 legacy 特殊网格接管钩子（如沙河天空之镜双态池底/喷头/围栏）
    if (typeof opts.onSpecialMesh === 'function') {
      if (opts.onSpecialMesh(obj, { matName, matLayer, objName, parentName, waterMeshes, registerStateMesh }) === true) {
        return;
      }
    }

    // 14. 常规建筑/玻璃/水体/铺装材质适配
    if (Array.isArray(obj.material)) {
      obj.material.forEach((m) => adaptCocreatorMaterial(m, waterMaterials, legacy));
    } else if (obj.material) {
      adaptCocreatorMaterial(obj.material, waterMaterials, legacy);
      if (obj.material.userData?._isWindowGlass && obj.geometry?.attributes?.color) {
        liftDarkWindowGlassVertexColors(obj);
      }
    }

    // 15. 全站阴影与防闪硬约束（贴地低矮平铺板/水体禁投阴影）
    const normObjName = normPackName(objName);
    let isLowFlatSlab = false;
    if (obj.geometry) {
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      const bb = obj.geometry.boundingBox;
      if (bb) {
        const hSpan = bb.max.y - bb.min.y;
        const xSpan = bb.max.x - bb.min.x;
        const zSpan = bb.max.z - bb.min.z;
        if ((hSpan < 1.25 && bb.max.y < 1.8) || ((xSpan > 80 || zSpan > 80) && hSpan < 3.6 && bb.max.y < 3.2)) {
          isLowFlatSlab = true;
        }
      }
    }
    const isFlatGround = isLowFlatSlab || !!legacy?.flatGroundRe?.test(matName) || !!legacy?.flatGroundRe?.test(normObjName) || !!legacy?.flatGroundObjRe?.test(normObjName);
    const isWater = semMat?.role === 'water' || !!legacy?.waterRe?.test(matName);
    const isTransparent = !!obj.material?.transparent;
    if (isFlatGround || isWater) {
      obj.castShadow = false;
      obj.receiveShadow = true;
    } else {
      obj.castShadow = !isTransparent;
      obj.receiveShadow = true;
    }
  });

  for (let i = 0; i < toRemove.length; i++) toRemove[i].removeFromParent();

  // 16. 声明式 AABB 精确裁剪盒（门洞开口/清理屋顶设备/剥离误标地块）
  const stripBoxes = Array.isArray(packSpec?.stripBoxes) ? packSpec.stripBoxes : [];
  const asphaltStripBoxes = Array.isArray(packSpec?.asphaltStripBoxes) ? packSpec.asphaltStripBoxes : [];
  if (stripBoxes.length || asphaltStripBoxes.length) {
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.visible || obj.isInstancedMesh) return;
      if (stripBoxes.length) stats.strippedBoxesTris += stripMeshTrianglesInBoxes(obj, stripBoxes);
      if (asphaltStripBoxes.length && obj.material === CAMPUS_ASPHALT_MAT) {
        stats.strippedBoxesTris += stripMeshTrianglesInBoxes(obj, asphaltStripBoxes);
      }
    });
  }

  return { group: root, waterMeshes, waterMaterials, stateGroups, extracted, stats };
}
