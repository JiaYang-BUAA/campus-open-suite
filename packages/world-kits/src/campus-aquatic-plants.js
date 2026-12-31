/**
 * 全站统一水面植物与滨水芦苇固定模板（campus-aquatic-plants.js · 1:1 对齐学院路绿园标准）
 *
 * 硬性规范（AGENTS.md + ART_STYLE_GUIDE.md + verify_demo3d.js TEMPLATE_HANDMADE_AQUATIC）：
 *   全站所有校区的水面荷叶、粉白莲花、贴水睡莲、滨水芦苇/香蒲及水岸三角水草，
 *   一律严格复用本模块（或已接入本模块的 campus-prefab-kit.js `aquatic_*` 预设），
 *   严禁在各校区手拼尖锥假芦苇、球体假荷花或自定义水草几何！
 *
 * 几何与配色 100% 源自学院路绿园实装真源（zones/green-garden.js）：
 *   1. V 缺口翠绿荷叶：`createGreenGardenLilyPadGeo()`（notch=0.28, 18 段圆弧, 翠绿四色 0x76c23e/0x8ad24c/0x62ae38/0x7ec844）
 *   2. 双层十瓣饱满莲花：外 6 瓣舒展（0xf7a2bc / 0xfce6ee）+ 内 4 瓣微合（0xfdecf2）+ 嫩黄莲蓬心（0xf6d44e）
 *   3. 滨水香蒲/芦苇：纤细 6 边苇秆（r=0.015..0.022, h=1.22..1.58m, 扎入水面 -0.24m）+ 深棕圆柱香蒲穗（0x865736, 严禁尖锥）+ 每株 3 片外挑剑形三角苇叶
 *   4. 水岸三角水草簇：锐利单片斜挑三角草叶（DoubleSide + flatShading + 鲜亮水彩绿系）
 */
import * as THREE from '../../../vendor/three/build/three.module.js';

export const AQUATIC_GREEN_GARDEN_PALETTE = Object.freeze({
  lilyPads:     [0x76c23e, 0x8ad24c, 0x62ae38, 0x7ec844],
  lotusOuter:   [0xf7a2bc, 0xfce6ee],
  lotusInner:   0xfdecf2,
  lotusCore:    0xf6d44e,
  reedStalks:   [0x588a42, 0x679a4c, 0x4f7e3c],
  reedPlume:    0x865736,
  reedBlades:   [0x488f3d, 0x5aa649, 0x72bc4e],
  wetlandGrass: [0x4c9440, 0x5ca848, 0x7ac250, 0x84cc52],
});

/** 学院路绿园 1:1 缺口圆形荷叶几何（半径 1.0，XZ 平面） */
export function createGreenGardenLilyPadGeo() {
  const shape = new THREE.Shape();
  const r = 1.0;
  const notch = 0.28;
  shape.moveTo(0, 0);
  shape.absarc(0, 0, r, notch, Math.PI * 2 - notch, false);
  shape.lineTo(0, 0);
  const geo = new THREE.ShapeGeometry(shape, 18);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** 学院路绿园 1:1 双层莲花外瓣几何 */
export function createGreenGardenLotusPetalOuterGeo() {
  return new THREE.ConeGeometry(0.115, 0.30, 5);
}

/** 学院路绿园 1:1 双层莲花内瓣几何 */
export function createGreenGardenLotusPetalInnerGeo() {
  return new THREE.ConeGeometry(0.085, 0.24, 5);
}

/** 学院路绿园 1:1 嫩黄莲蓬心几何 */
export function createGreenGardenLotusCoreGeo() {
  return new THREE.CylinderGeometry(0.085, 0.06, 0.09, 7);
}

/** 学院路绿园 1:1 纤细芦苇/香蒲秆（底端在 y=0，高 1.0） */
export function createGreenGardenReedStalkGeo() {
  const geo = new THREE.CylinderGeometry(0.015, 0.022, 1.0, 6);
  geo.translate(0, 0.5, 0);
  return geo;
}

/** 学院路绿园 1:1 深棕圆柱香蒲穗（底端在 y=0，高 1.0，严禁尖锥！） */
export function createGreenGardenReedPlumeGeo() {
  const geo = new THREE.CylinderGeometry(0.032, 0.037, 1.0, 6);
  geo.translate(0, 0.5, 0);
  return geo;
}

/**
 * 学院路绿园 1:1 锐利单片斜挑剑形苇叶/三角水草几何
 * 局部坐标：底宽 [-1..+1] (沿 X)，高 [0..1] (沿 Y)，外挑倾尖 +0.35 (沿 Z)
 * 通过 scale(halfW, height, leanFactor * height) 即可实例化任意宽窄与斜度！
 */
export function createGreenGardenSwordBladeGeo() {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array([
    -1.0, 0.0, 0.0,
     1.0, 0.0, 0.0,
     0.0, 1.0, 1.0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function _seeded(seed) {
  let s = (Math.floor(seed * 9301 + 49297) % 233280 + 233280) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/**
 * 批量铺设学院路绿园标准水面植物与芦苇（InstancedMesh 合批，零闪烁、极低 DrawCall）
 * @param {THREE.Object3D} parent
 * @param {Array<{type:'lotus'|'waterlily'|'reed'|'wetland_grass'|'iris', x:number, z:number, waterY?:number, scale?:number, rotY?:number, seed?:number}>} specs
 * @param {{ namePrefix?: string, waterY?: number, disposable?: boolean }} opts
 */
export function addCampusAquaticFloraBatch(parent, specs = [], {
  namePrefix = 'CampusAquaticFlora',
  waterY = 0,
  disposable = true,
} = {}) {
  const group = new THREE.Group();
  group.name = namePrefix;
  group.userData.noBuildingFade = true;
  if (parent) parent.add(group);
  if (!Array.isArray(specs) || !specs.length) return group;

  const geos = {
    pad:     createGreenGardenLilyPadGeo(),
    pOuter:  createGreenGardenLotusPetalOuterGeo(),
    pInner:  createGreenGardenLotusPetalInnerGeo(),
    core:    createGreenGardenLotusCoreGeo(),
    stalk:   createGreenGardenReedStalkGeo(),
    plume:   createGreenGardenReedPlumeGeo(),
    blade:   createGreenGardenSwordBladeGeo(),
  };

  const mkMat = (roughness, { flatShading = false, doubleSide = false } = {}) => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness,
      metalness: 0,
      envMapIntensity: 0,
      flatShading,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      shadowSide: THREE.DoubleSide,
    });
    m.userData._campus3to2Patched = 'prefab_aquatic';
    m.userData.noSnow = true;
    if (disposable) m.userData._disposableCampusMat = true;
    return m;
  };

  const mats = {
    pad:   mkMat(0.72, { doubleSide: true }),
    petal: mkMat(0.58),
    reed:  mkMat(0.86, { flatShading: true }),
    blade: mkMat(0.84, { flatShading: true, doubleSide: true }),
  };

  const buckets = {
    pad:    { geo: geos.pad,    mat: mats.pad,   castShadow: false, items: [] },
    pOuter: { geo: geos.pOuter, mat: mats.petal, castShadow: false, items: [] },
    pInner: { geo: geos.pInner, mat: mats.petal, castShadow: false, items: [] },
    core:   { geo: geos.core,   mat: mats.petal, castShadow: false, items: [] },
    stalk:  { geo: geos.stalk,  mat: mats.reed,  castShadow: true,  items: [] },
    plume:  { geo: geos.plume,  mat: mats.reed,  castShadow: true,  items: [] },
    blade:  { geo: geos.blade,  mat: mats.blade, castShadow: true,  items: [] },
  };

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _s = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _dir = new THREE.Vector3();

  const pushEuler = (bk, x, y, z, sx, sy, sz, hex, rx = 0, ry = 0, rz = 0) => {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    buckets[bk].items.push({ matrix: _m.clone(), color: hex });
  };

  const pushQuat = (bk, x, y, z, sx, sy, sz, hex, quat) => {
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    _m.compose(_p, quat, _s);
    buckets[bk].items.push({ matrix: _m.clone(), color: hex });
  };

  const emitLotusFlower = (fx, fy, fz, fScale, petalHex, yaw) => {
    const cY = Math.cos(yaw), sY = Math.sin(yaw);
    const rotXZ = (lx, lz) => [fx + lx * cY + lz * sY, fz - lx * sY + lz * cY];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const [px, pz] = rotXZ(Math.cos(a) * 0.16 * fScale, Math.sin(a) * 0.16 * fScale);
      pushEuler('pOuter', px, fy + 0.09 * fScale, pz, fScale, fScale, fScale, petalHex, Math.sin(a) * 0.96, yaw, -Math.cos(a) * 0.96);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const [px, pz] = rotXZ(Math.cos(a) * 0.085 * fScale, Math.sin(a) * 0.085 * fScale);
      pushEuler('pInner', px, fy + 0.14 * fScale, pz, fScale, fScale, fScale, AQUATIC_GREEN_GARDEN_PALETTE.lotusInner, Math.sin(a) * 0.45, yaw, -Math.cos(a) * 0.45);
    }
    pushEuler('core', fx, fy + 0.11 * fScale, fz, fScale, fScale, fScale, AQUATIC_GREEN_GARDEN_PALETTE.lotusCore, 0, yaw, 0);
  };

  let idx = 0;
  for (const sp of specs) {
    if (!sp) continue;
    const type = sp.type || 'lotus';
    const x = sp.x || 0;
    const z = sp.z || 0;
    const wy = Number.isFinite(sp.waterY) ? sp.waterY : waterY;
    const sc = sp.scale || 1.0;
    const rotY = sp.rotY || 0;
    const rand = _seeded((sp.seed || 17) + idx * 31.7 + x * 13.1 + z * 7.9);
    const stagger = (idx % 6) * 0.005;
    idx++;

    if (type === 'reed') {
      const nStalks = 3 + (idx % 2);
      for (let i = 0; i < nStalks; i++) {
        const ang = (i / nStalks) * Math.PI * 2 + rand() * 0.8;
        const rad = (0.08 + rand() * 0.28) * sc;
        const rx = x + Math.cos(ang) * rad;
        const rz = z + Math.sin(ang) * rad;
        const h = (1.22 + rand() * 0.36) * sc;
        const baseY = wy - 0.24;
        _dir.set((rand() - 0.5) * 0.12, 1.0, (rand() - 0.5) * 0.12).normalize();
        const qStalk = new THREE.Quaternion().setFromUnitVectors(_up, _dir);
        const sCol = AQUATIC_GREEN_GARDEN_PALETTE.reedStalks[(idx + i) % AQUATIC_GREEN_GARDEN_PALETTE.reedStalks.length];
        pushQuat('stalk', rx, baseY, rz, sc, h, sc, sCol, qStalk);
        const headStart = h * 0.72;
        pushQuat('plume', rx + _dir.x * headStart, baseY + _dir.y * headStart, rz + _dir.z * headStart, sc, h * 0.20, sc, AQUATIC_GREEN_GARDEN_PALETTE.reedPlume, qStalk);
        for (let b = 0; b < 3; b++) {
          const yaw = (b / 3) * Math.PI * 2 + rand() * 1.4;
          const bh = h * (0.48 + rand() * 0.24);
          const lean = 0.22 + rand() * 0.26;
          const hw = (0.038 + rand() * 0.016) * sc;
          const bCol = AQUATIC_GREEN_GARDEN_PALETTE.reedBlades[(i + b) % AQUATIC_GREEN_GARDEN_PALETTE.reedBlades.length];
          pushEuler('blade', rx, baseY + 0.12, rz, hw, bh, lean * bh, bCol, 0, yaw, 0);
        }
      }
    } else if (type === 'wetland_grass' || type === 'iris') {
      const nBlades = 6;
      const baseY = wy - 0.10;
      for (let b = 0; b < nBlades; b++) {
        const angP = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * 0.28 * sc;
        const bx = x + Math.cos(angP) * dist;
        const bz = z + Math.sin(angP) * dist;
        const bh = (0.48 + rand() * 0.28) * sc;
        const hw = (0.048 + rand() * 0.036) * sc;
        const lean = 0.10 + rand() * 0.26;
        const yaw = rand() * Math.PI * 2;
        const gCol = AQUATIC_GREEN_GARDEN_PALETTE.wetlandGrass[Math.floor(rand() * AQUATIC_GREEN_GARDEN_PALETTE.wetlandGrass.length)];
        pushEuler('blade', bx, baseY, bz, hw, bh, lean * bh, gCol, 0, yaw, 0);
      }
    } else if (type === 'waterlily') {
      const nPads = 3;
      for (let k = 0; k < nPads; k++) {
        const a = rotY + (k / nPads) * Math.PI * 2 + rand() * 0.5;
        const d = k === 0 ? 0.0 : (0.42 + rand() * 0.28) * sc;
        const r = (0.36 + rand() * 0.16) * sc;
        const col = AQUATIC_GREEN_GARDEN_PALETTE.lilyPads[(idx + k) % AQUATIC_GREEN_GARDEN_PALETTE.lilyPads.length];
        pushEuler('pad', x + Math.cos(a) * d, wy + 0.020 + stagger + k * 0.004, z + Math.sin(a) * d, r, 1, r, col, 0, rand() * Math.PI * 2, 0);
      }
      emitLotusFlower(x, wy + 0.036 + stagger, z, 0.72 * sc, 0xfce6ee, rotY);
    } else {
      // 'lotus' — 绿园标志性 V 缺口翠绿荷叶 + 双层十瓣饱满粉白莲花
      const nPads = 3;
      for (let k = 0; k < nPads; k++) {
        const a = rotY + (k / nPads) * Math.PI * 2 + rand() * 0.6;
        const d = k === 0 ? 0.0 : (0.62 + rand() * 0.36) * sc;
        const r = (0.52 + rand() * 0.28) * sc;
        const col = AQUATIC_GREEN_GARDEN_PALETTE.lilyPads[(idx + k) % AQUATIC_GREEN_GARDEN_PALETTE.lilyPads.length];
        pushEuler('pad', x + Math.cos(a) * d, wy + 0.022 + stagger + k * 0.004, z + Math.sin(a) * d, r, 1, r, col, 0, rand() * Math.PI * 2, 0);
      }
      const pHex = AQUATIC_GREEN_GARDEN_PALETTE.lotusOuter[idx % AQUATIC_GREEN_GARDEN_PALETTE.lotusOuter.length];
      emitLotusFlower(x, wy + 0.042 + stagger, z, 0.96 * sc, pHex, rotY);
    }
  }

  const colObj = new THREE.Color();
  for (const [k, bk] of Object.entries(buckets)) {
    if (!bk.items.length) { bk.geo.dispose(); continue; }
    const inst = new THREE.InstancedMesh(bk.geo, bk.mat, bk.items.length);
    inst.name = `${namePrefix}_${k}`;
    inst.castShadow = bk.castShadow;
    inst.receiveShadow = false;
    for (let i = 0; i < bk.items.length; i++) {
      inst.setMatrixAt(i, bk.items[i].matrix);
      colObj.setHex(bk.items[i].color);
      inst.setColorAt(i, colObj);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }
  return group;
}

/**
 * 通用湖泊/河道岸际水草、香蒲芦苇与浅湾荷花自动采样器（供全站共享基座与精雕校复用）
 * - 沿真实湖岸与湖心岛多边形按自然聚落节律（~55% 成丛生长 + ~45% 开阔倒影呼吸口）布设：
 *   1. 水际紧贴（0.28..0.72m）：wetland_grass 鲜亮水彩三角水草簇；
 *   2. 浅水弯段（0.65..1.35m）：reed 绿园同源香蒲/芦苇丛；
 *   3. 宽阔静水湾（2.0..3.8m，仅 >450m² 湖泊点缀）：lotus / waterlily 翠绿荷叶粉白莲花；
 * - 严格校验所有点落于真实水面内且距跨水桥梁 ≥ 3.6m，硬控单校总量 ≤ maxSpecs 保障极速合批。
 */
export function generateLakeShoreAquaticSpecs({
  waterRecords = [],
  waterways = [],
  bridges = [],
  isInWaterBody = null,
  focusPos = null,
  seed = 17,
  maxSpecs = 560,
} = {}) {
  const specs = [];
  const rawSeed = typeof seed === 'string'
    ? Array.from(seed).reduce((acc, ch) => ((acc * 33) ^ ch.charCodeAt(0)) >>> 0, 5381)
    : (Number(seed) || 17);
  const rand = _seeded(rawSeed % 100000);
  const fx = Array.isArray(focusPos) ? Number(focusPos[0] || 0) : (Number(focusPos?.x) || 0);
  const fz = Array.isArray(focusPos) ? Number(focusPos[1] || 0) : (Number(focusPos?.z) || 0);

  const distPtSeg = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-10) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  };
  const nearBridge = (px, pz, margin = 3.6) => {
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (distPtSeg(px, pz, br.x0, br.z0, br.x1, br.z1) <= (br.w || 4.0) * 0.5 + margin) return true;
    }
    return false;
  };
  const polyAreaAbs = (poly) => {
    let a = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
    }
    return Math.abs(a) * 0.5;
  };
  const isSafeWater = (px, pz, pad = 0.20) => {
    if (typeof isInWaterBody !== 'function') return true;
    if (!isInWaterBody(px, pz, 0)) return false;
    if (pad <= 0.05) return true;
    return (
      isInWaterBody(px + pad, pz, 0) &&
      isInWaterBody(px - pad, pz, 0) &&
      isInWaterBody(px, pz + pad, 0) &&
      isInWaterBody(px, pz - pad, 0)
    );
  };

  // 按面积 × 距核心区近度排序：优先保障前 2 座核心主湖饱满水草密度，绝不被远端长水沟摊薄！
  const rankedLakes = (waterRecords || [])
    .filter((wb) => Array.isArray(wb?.shore) && wb.shore.length >= 3)
    .map((wb, origIdx) => {
      const area = polyAreaAbs(wb.shore);
      const cx = wb.bbox ? (wb.bbox.minX + wb.bbox.maxX) * 0.5 : 0;
      const cz = wb.bbox ? (wb.bbox.minZ + wb.bbox.maxZ) * 0.5 : 0;
      const dist = Math.hypot(cx - fx, cz - fz);
      return { wb, area, origIdx, score: area / (1.0 + dist / 260.0) };
    })
    .filter((rec) => rec.area >= 40)
    .sort((a, b) => b.score - a.score);

  const primaryClusters = [];
  const secondaryClusters = [];
  const lotusSpecs = [];
  const lotusPlaced = [];
  let seqIdx = 0;

  const sampleClosedRing = (ring, lakeArea, lakeIdx, isIsland, isPrimary) => {
    if (!Array.isArray(ring) || ring.length < 3) return;
    let ringPerim = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      ringPerim += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const step = isPrimary
      ? Math.max(3.2, Math.min(5.2, ringPerim / 56))
      : Math.max(5.0, Math.min(9.0, ringPerim / 24));
    const targetList = isPrimary ? primaryClusters : secondaryClusters;
    const rhythmCut = isPrimary ? -0.22 : -0.06;

    let accum = 0;
    let distAlong = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.2) continue;
      const ux = (b[0] - a[0]) / segLen;
      const uz = (b[1] - a[1]) / segLen;
      let cursor = accum;
      while (cursor < segLen) {
        const px = a[0] + ux * cursor;
        const pz = a[1] + uz * cursor;
        const dTotal = distAlong + cursor;
        cursor += step;
        seqIdx++;
        if (nearBridge(px, pz, 3.6)) continue;

        // 有机聚落节律（~18m 周期）：主湖 ~60% 岸段饱满成丛，留出 ~40% 清爽倒影水岸
        const rhythm = Math.sin(dTotal * 0.34 + lakeIdx * 1.9 + (isIsland ? 1.1 : 0))
                     + 0.36 * Math.cos(dTotal * 0.71 + lakeIdx * 0.7);
        if (rhythm < rhythmCut) continue;

        let inX = -uz, inZ = ux;
        if (!isSafeWater(px + inX * 0.70, pz + inZ * 0.70, 0.05)) {
          inX = -inX; inZ = -inZ;
          if (!isSafeWater(px + inX * 0.70, pz + inZ * 0.70, 0.05)) continue;
        }

        const r1 = rand(), r2 = rand(), r3 = rand();
        const grp = [];
        const tuftN = rhythm > 0.36 ? 4 : 3;
        for (let ti = 0; ti < tuftN; ti++) {
          const along = (ti - (tuftN - 1) * 0.5) * (0.76 + r1 * 0.36);
          const dGrass = 0.44 + (ti % 2) * 0.26 + rand() * 0.32;
          const gx = px + ux * along + inX * dGrass;
          const gz = pz + uz * along + inZ * dGrass;
          if (isSafeWater(gx, gz, 0.18)) {
            grp.push({
              type: 'wetland_grass',
              x: gx, z: gz,
              scale: 1.12 + rand() * 0.42,
              seed: (rawSeed + seqIdx * 7 + ti * 31) % 100000,
            });
          }
        }

        if (rhythm > 0.06) {
          const reedN = rhythm > 0.48 ? 2 : 1;
          for (let ri = 0; ri < reedN; ri++) {
            const along = (ri - (reedN - 1) * 0.5) * 0.95 + (r2 - 0.5) * 0.42;
            const dReed = 0.65 + rand() * 0.68;
            const rx = px + ux * along + inX * dReed;
            const rz = pz + uz * along + inZ * dReed;
            if (isSafeWater(rx, rz, 0.38)) {
              grp.push({
                type: 'reed',
                x: rx, z: rz,
                scale: 0.98 + rand() * 0.36,
                seed: (rawSeed + seqIdx * 13 + ri * 41) % 100000,
              });
            }
          }
        }
        if (grp.length) targetList.push(grp);

        // 宽阔湖湾点缀翠绿荷叶粉白莲花（主湖优先，独立保留不被水草抽稀误删）
        if (!isIsland && lakeArea >= 300 && rhythm > 0.28 && lotusPlaced.length < 28) {
          const dLot = 2.0 + r2 * 2.1;
          const lx = px + inX * dLot;
          const lz = pz + inZ * dLot;
          if (!nearBridge(lx, lz, 4.4) && isSafeWater(lx, lz, 1.25)) {
            let tooClose = false;
            for (let k = 0; k < lotusPlaced.length; k++) {
              if (Math.hypot(lx - lotusPlaced[k][0], lz - lotusPlaced[k][1]) < 9.0) {
                tooClose = true; break;
              }
            }
            if (!tooClose) {
              lotusPlaced.push([lx, lz]);
              lotusSpecs.push({
                type: (lotusPlaced.length % 3 === 0) ? 'waterlily' : 'lotus',
                x: lx, z: lz,
                scale: 1.0 + r3 * 0.28,
                rotY: r1 * Math.PI * 2,
                seed: (rawSeed + seqIdx * 19) % 100000,
              });
            }
          }
        }
      }
      accum = cursor - segLen;
      distAlong += segLen;
    }
  };

  for (let ri = 0; ri < rankedLakes.length; ri++) {
    const { wb, area, origIdx } = rankedLakes[ri];
    const isPrimary = ri < 2;
    sampleClosedRing(wb.shore, area, origIdx, false, isPrimary);
    for (let ii = 0; ii < (wb.islands || []).length; ii++) {
      sampleClosedRing(wb.islands[ii], area, origIdx * 10 + ii + 1, true, isPrimary);
    }
  }

  // 校内较宽河道（width >= 4.2m）两侧贴岸点缀成对水草与芦苇（归入次级预算，不抢占主湖份额）
  const wwStep = 10.5;
  for (let wi = 0; wi < waterways.length; wi++) {
    const ww = waterways[wi];
    const pts = ww?.pts;
    const hw = (ww?.width || 5.5) * 0.5;
    if (!Array.isArray(pts) || pts.length < 2 || hw < 2.1) continue;
    let accum = 2.0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.5) continue;
      const ux = (b[0] - a[0]) / segLen, uz = (b[1] - a[1]) / segLen;
      const nx = -uz, nz = ux;
      let cursor = accum;
      while (cursor < segLen) {
        const mx = a[0] + ux * cursor, mz = a[1] + uz * cursor;
        cursor += wwStep;
        seqIdx++;
        if (nearBridge(mx, mz, 4.0)) continue;
        const side = (seqIdx % 2 === 0) ? 1 : -1;
        const off = Math.max(0.55, hw - 0.65);
        const gx = mx + nx * side * off;
        const gz = mz + nz * side * off;
        secondaryClusters.push([
          { type: 'wetland_grass', x: gx, z: gz, scale: 1.05 + rand() * 0.30, seed: (rawSeed + seqIdx * 23) % 100000 },
          { type: 'reed', x: gx + ux * 0.65, z: gz + uz * 0.65, scale: 0.92 + rand() * 0.28, seed: (rawSeed + seqIdx * 29) % 100000 },
        ]);
      }
      accum = cursor - segLen;
    }
  }

  // 分层保真配额：荷花全保留 + 主湖独占 >=68% 水草芦苇预算 + 次级水体/河道均匀分享剩余预算
  const appendClusterSlice = (list, budget) => {
    if (!list.length || budget <= 0) return;
    const totalItems = list.reduce((s, c) => s + c.length, 0);
    if (totalItems <= budget) {
      for (let i = 0; i < list.length; i++) {
        for (let j = 0; j < list[i].length; j++) specs.push(list[i][j]);
      }
      return;
    }
    const avg = totalItems / Math.max(1, list.length);
    const keepN = Math.max(4, Math.floor(budget / Math.max(1, avg)));
    const stride = list.length / keepN;
    for (let i = 0; i < keepN; i++) {
      const grp = list[Math.floor(i * stride)];
      for (let j = 0; j < grp.length; j++) specs.push(grp[j]);
    }
  };

  for (let i = 0; i < lotusSpecs.length; i++) specs.push(lotusSpecs[i]);
  const remainBudget = Math.max(60, maxSpecs - specs.length);
  const secTotal = secondaryClusters.reduce((s, c) => s + c.length, 0);
  const priBudget = secTotal > 0 ? Math.round(remainBudget * 0.72) : remainBudget;
  const beforePri = specs.length;
  appendClusterSlice(primaryClusters, priBudget);
  const usedPri = specs.length - beforePri;
  appendClusterSlice(secondaryClusters, Math.max(0, remainBudget - usedPri));
  return specs;
}
