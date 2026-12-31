/**
 * 全站通用高校 · 紧邻外围市政街景精修套件（maps/_shared/campus-streetscape-kit.js v2.0）
 *
 * 与校内 `buildStandardRoadsV3` 及北航大运村外围共享同一套材料谱系与施工标准（零割裂感、极低 DrawCall）：
 *   1. 世界米制 / 路缘对齐静态 UV 铺装（彻底消除拉伸贴图与大面积裸灰空隙）：
 *      - 贴墙人行道与外围主路对侧人行道：复用校内同源 `XYL_SIDEWALK_PAVER_MAT`（2.4m 路缘对齐工字砖 UV）；
 *      - 围墙/底商至外围主路路缘间的全部缓冲前坪与校门前广场（支持宽至 26m）：满铺校内同源 `XYL_PLAZA_GRANITE_MAT`（3.2m 世界平面花岗岩板 UV）；
 *      - 外围主路双侧、中央分幅隔离带、树池与绿化槽：统一采用 `getSharedGraniteCurbMat()` 3D 抬高花岗岩路缘石；
 *   2. 校内同源一级市政标线（`XYL_ROAD_MARKING_WHITE_MAT` / `XYL_ROAD_MARKING_YELLOW_MAT` / `XYL_CROSSING_PAD_MAT`）：
 *      - 0.16m 标准白实边线、3.40m/7.00m 虚线分道、双黄实线、3.40×0.52m 斑马线、停止线、直行导向箭头、人行道导流垫石与路侧平行停车泊位；
 *   3. 大运村级外围市政小品（100% 纯几何无字合规，InstancedMesh 合批）：
 *      - 主干道悬臂式交通龙门架（纯蓝底白框几何牌面，零文字/零标识）；
 *      - 校门前坪与街角黑黄反光阻车柱 + 花岗岩阻车球；
 *      - 贴墙宽幅前坪路缘修剪绿篱槽（`CAMPUS_HEDGE_MAT`, receiveShadow=false，严格限定校园临街侧，远景灰影区零杂绿）；
 *      - 双臂 Y 型主干道灯、单臂细银人行道路灯、无字合规深灰玻璃公交站亭、校内同源 `createCozyTreeGroup` 行道树、共享单车与车辆、跨河石砌桥栏。
 *
 * 严格遵守全站防闪与合规红线：
 *   - 全站纯几何无字化（零站名/文字/商标）；
 *   - 所有相邻水平层严格错开 >= 18mm 高差，零远距 Z-fighting；
 *   - 零 bare CanvasTexture，100% 复用共享单例与纯 CPU DataTexture。
 */
import * as THREE from '../../../../vendor/three/build/three.module.js';
import {
  CAMPUS_ASPHALT_MAT,
  CAMPUS_CURB_GRAY_MAT,
  CAMPUS_HEDGE_MAT,
  CAMPUS_STEEL_MAT,
  CAMPUS_SOIL_MAT,
  XYL_SIDEWALK_PAVER_MAT,
  XYL_PLAZA_GRANITE_MAT,
  XYL_CROSSING_PAD_MAT,
  XYL_ROAD_MARKING_WHITE_MAT,
  XYL_ROAD_MARKING_YELLOW_MAT,
} from '../../../world-kits/src/campus-materials.js';
import { getSharedGraniteCurbMat } from '../../../world-kits/src/campus-lawn-curbs.js';
import { createCozyTreeGroup } from '../../../world-kits/src/campus-cozy-trees.js';
import { createCampusCar } from '../../../world-kits/src/campus-cars.js';
import { addCampusBikesBatch } from '../../../world-kits/src/campus-bikes.js';

// 严格非共面分层标高（所有相邻层间隔 >= 18mm；外围沥青与 campus-base-world.js Y_OUT_ROAD=-0.066 严丝合缝）
const Y_OUT_ASPHALT  = -0.066; // 统一外围净化沥青路面顶高
const Y_OUT_MARK     = -0.044; // 标线/斑马线/导向箭头/泊位线顶高 (+22mm)
const Y_OUT_APRON    = -0.024; // 贴墙至路缘满铺花岗岩广场/门前坪顶高 (+20mm)
const Y_OUT_FAR_WALK = -0.004; // 外围主路对侧 3.0m 工字砖人行道顶高 (+20mm)
const Y_OUT_WALK     =  0.016; // 贴墙校园侧工字砖人行道顶高 (+20mm)
const Y_OUT_TACTILE  =  0.036; // 淡黄盲道条顶高 (+20mm)
const Y_OUT_MEDIAN   =  0.038; // 双向分幅中央硬质隔离带顶高（位于道路中分带，与盲道空间互斥）
const Y_OUT_CURB     =  0.056; // 3D 抬高花岗岩路缘石顶高 (+20mm)
const Y_OUT_BASE     =  0.016; // 路侧小品/路灯/站亭/单车/树池基准面
const Y_OUT_BRIDGE   =  0.092; // 外围跨河桥面顶高

// ========================
// 1. 世界米制 / 路缘对齐静态盒子几何合批工具（杜绝 InstancedMesh 拉伸铺砖贴图！）
// ========================
function createStaticBucket() {
  return { pos: [], norm: [], uv: [] };
}

function pushAlignedBox(bkt, cx, yBot, yTop, cz, len, thick, ux, uz, tileM = 2.4, worldPlanar = false) {
  if (len < 0.08 || thick < 0.04 || yTop <= yBot) return;
  const hx = len * 0.5;
  const hz = thick * 0.5;
  const nx = -uz, nz = ux;
  const inv = 1.0 / Math.max(0.05, tileM);
  const p = (lx, y, lz) => [cx + ux * lx + nx * lz, y, cz + uz * lx + nz * lz];

  const b00 = p(-hx, yBot, -hz), b10 = p(hx, yBot, -hz), b11 = p(hx, yBot, hz), b01 = p(-hx, yBot, hz);
  const t00 = p(-hx, yTop, -hz), t10 = p(hx, yTop, -hz), t11 = p(hx, yTop, hz), t01 = p(-hx, yTop, hz);

  const emitQuad = (q0, q1, q2, q3, fnx, fny, fnz, u0, v0, u1, v1, u2, v2, u3, v3) => {
    bkt.pos.push(
      q0[0], q0[1], q0[2], q1[0], q1[1], q1[2], q2[0], q2[1], q2[2],
      q0[0], q0[1], q0[2], q2[0], q2[1], q2[2], q3[0], q3[1], q3[2],
    );
    for (let k = 0; k < 6; k++) bkt.norm.push(fnx, fny, fnz);
    bkt.uv.push(u0, v0, u1, v1, u2, v2, u0, v0, u2, v2, u3, v3);
  };

  // Top face (+Y): crisp world-planar or road-aligned metric UV
  if (worldPlanar) {
    emitQuad(
      t01, t11, t10, t00, 0, 1, 0,
      t01[0] * inv, t01[2] * inv,
      t11[0] * inv, t11[2] * inv,
      t10[0] * inv, t10[2] * inv,
      t00[0] * inv, t00[2] * inv,
    );
  } else {
    const uL = len * inv;
    const vW = thick * inv;
    emitQuad(t01, t11, t10, t00, 0, 1, 0, 0, vW, uL, vW, uL, 0, 0, 0);
  }

  // 4 vertical skirts (so curbs & raised slabs have true 3D thickness)
  const vH = (yTop - yBot) * inv;
  const uL = len * inv;
  const uT = thick * inv;
  emitQuad(b01, b11, t11, t01,  nx, 0,  nz, 0, 0, uL, 0, uL, vH, 0, vH);
  emitQuad(b10, b00, t00, t10, -nx, 0, -nz, 0, 0, uL, 0, uL, vH, 0, vH);
  emitQuad(b11, b10, t10, t11,  ux, 0,  uz, 0, 0, uT, 0, uT, vH, 0, vH);
  emitQuad(b00, b01, t01, t00, -ux, 0, -uz, 0, 0, uT, 0, uT, vH, 0, vH);
}

function buildStaticBucketMesh(bkt, mat, name, { castShadow = false, receiveShadow = true } = {}) {
  if (!bkt.pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(bkt.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(bkt.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bkt.uv, 2));
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  m.userData.noBuildingFade = true;
  return m;
}

// ========================
// 2. 2D 几何辅助
// ========================
function signedArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return s * 0.5;
}

function ptInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

function distPtSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function distPtPolyEdges(px, pz, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const d = distPtSeg(px, pz, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function polyBBox(poly, pad = 0) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

// ========================
// 3. 主构建入口
// ========================
export function buildCampusStreetscapeKit({
  parent,
  prefix,
  boundaryPts,
  enclaves = [],
  gates = [],
  planRoads = [],
  planWaterBodies = [],
  planWaterways = [],
  campusBuildings = [],
  sportsAreas = [],
  arcadeEdgeIdxs = null,
  wallOpenings = [],
  outsideContext = null,
  mapBounds = null,
  streetscapeSpec = null,
  season = 'spring',
  addCollider = null,
}) {
  if (!Array.isArray(boundaryPts) || boundaryPts.length < 3) return null;
  const spec = streetscapeSpec || {};
  const guardStyle = spec.guardStyle || 'white_arch'; // 'white_arch' | 'gold_arch' | 'green_panel'
  const walkWidth = Math.max(2.8, Math.min(4.8, Number(spec.sidewalkWidth) || 3.6));
  const roadUpgradeDist = Number(spec.roadUpgradeDist) || 74;
  const maxBusShelters = Number.isFinite(spec.maxBusShelters) ? spec.maxBusShelters : 6;
  const maxCars = Number.isFinite(spec.maxCars) ? spec.maxCars : 42;
  const treeSpacing = Math.max(12, Math.min(22, Number(spec.treeSpacing) || 14.2));
  const treeSpeciesPool = Array.isArray(spec.streetTreeSpecies) && spec.streetTreeSpecies.length
    ? spec.streetTreeSpecies
    : ['sycamore', 'huai', 'ginkgo'];
  const enableTrees = spec.enableTrees !== false;
  const enableBikes = spec.enableBikes !== false;
  const enableCars = spec.enableCars !== false;
  const skipBoundaryZones = Array.isArray(spec.skipBoundaryZones) ? spec.skipBoundaryZones : [];

  const group = new THREE.Group();
  group.name = `${prefix}_OuterStreetscape`;
  group.userData.noBuildingFade = true;

  // 材质（全部哑光防闪，主铺装/路缘/标线/绿篱 100% 复用校内单例）
  const matTactile = new THREE.MeshStandardMaterial({ color: 0xdcc048, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.0 });
  const matWhiteRail = new THREE.MeshStandardMaterial({ color: 0xf1f4f7, roughness: 0.54, metalness: 0.08, envMapIntensity: 0.0 });
  const matGoldRail = new THREE.MeshStandardMaterial({ color: 0xcab072, roughness: 0.50, metalness: 0.20, envMapIntensity: 0.0 });
  const matGreenPanel = new THREE.MeshStandardMaterial({ color: 0x35744a, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.0 });
  const matCharcoal = new THREE.MeshStandardMaterial({ color: 0x313842, roughness: 0.64, metalness: 0.22, envMapIntensity: 0.0 });
  const matLampHead = new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: new THREE.Color(0xffe4a0), emissiveIntensity: 0.30, roughness: 0.45, envMapIntensity: 0.0 });
  const matBridgeStone = new THREE.MeshStandardMaterial({ color: 0xd9d4c9, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.0 });
  const matStoneBall = new THREE.MeshStandardMaterial({ color: 0xc8c4bc, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.0 });
  const matGantryBlue = new THREE.MeshStandardMaterial({ color: 0x265c9c, roughness: 0.76, metalness: 0.04, envMapIntensity: 0.0 });
  const matBollardYellow = new THREE.MeshStandardMaterial({ color: 0xf0be26, roughness: 0.66, metalness: 0.04, envMapIntensity: 0.0 });
  const matShelterPanel = new THREE.MeshStandardMaterial({ color: 0x5d778d, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.0 });
  const matShelterLight = new THREE.MeshStandardMaterial({ color: 0xe3ebf2, emissive: new THREE.Color(0xd2dde8), emissiveIntensity: 0.18, roughness: 0.75, envMapIntensity: 0.0 });
  const matCedarWood = new THREE.MeshStandardMaterial({ color: 0x8f5f3c, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.0 });
  const matParasolCream = new THREE.MeshStandardMaterial({ color: 0xf1e8d6, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.0 });
  const matParasolTerra = new THREE.MeshStandardMaterial({ color: 0xa94538, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.0 });
  matShelterPanel.userData = { _isWindowGlass: true, _disposableCampusMat: true };
  [
    matTactile, matWhiteRail, matGoldRail, matGreenPanel, matCharcoal,
    matLampHead, matBridgeStone, matStoneBall, matGantryBlue, matBollardYellow, matShelterLight,
    matCedarWood, matParasolCream, matParasolTerra,
  ].forEach((m) => {
    m.userData = { ...(m.userData || {}), _disposableCampusMat: true };
  });

  // 世界米制静态合批桶（铺砖、花岗岩满铺前坪、3D 花岗岩路缘石、路侧修剪绿篱）
  const walkStaticBkt = createStaticBucket();
  const farWalkStaticBkt = createStaticBucket();
  const graniteStaticBkt = createStaticBucket();
  const medianStaticBkt = createStaticBucket();
  const curbStaticBkt = createStaticBucket();
  const hedgeStaticBkt = createStaticBucket();

  // InstancedMesh 批处理桶（道路标线、护栏、灯杆、公交站亭、交通龙门架、跨河桥栏）
  const buckets = {
    tactile: [],
    asphalt: [],
    whiteMark: [],
    yellowMark: [],
    crossingPad: [],
    whiteRail: [],
    goldRail: [],
    greenPanel: [],
    steel: [],
    charcoal: [],
    lampHead: [],
    bridgeStone: [],
    shelterPanel: [],
    shelterLight: [],
    gantryBlue: [],
    cedarWood: [],
  };
  const dm = new THREE.Object3D();
  const push = (k, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
    buckets[k].push([x, y, z, sx, sy, sz, rx, ry, rz]);
  };
  const pushDir = (k, cx, cy, cz, len, h, thick, ux, uz) => {
    push(k, cx, cy, cz, len, h, thick, 0, -Math.atan2(uz, ux), 0);
  };

  // 与校园 100% 同源的 CozyTrees 水彩行道树规格列表
  const streetTreeSpecs = [];
  const singleLampSpecs = [];
  const arcadePlanterSpecs = [];
  const cafeTableSpecs = [];
  const apronHedgeSites = [];
  const soilList = [];
  const ballList = [];
  const bollardList = []; // 黑黄反光阻车柱（大运村外围同款）
  const bikes = [];
  const bikePal = [0xf4be1a, 0x24b8a6, 0x248ce0, 0xf4be1a, 0x24b8a6];
  let carCount = 0;
  let busShelterCount = 0;
  let gantryCount = 0;

  // 边界与水体查询
  const allCampPolys = [boundaryPts, ...(enclaves || []).filter((e) => e?.polyPts?.length >= 3).map((e) => e.polyPts)];
  const campAreaSign = signedArea(boundaryPts) >= 0 ? 1 : -1;
  const outWaters = (outsideContext?.waters || []).filter((w) => Array.isArray(w?.p) && w.p.length >= 3).map((w) => ({ pts: w.p, bb: polyBBox(w.p, 2) }));
  const outWaterways = (outsideContext?.waterways || []).filter((w) => Array.isArray(w?.p) && w.p.length >= 2);
  const inWaters = (planWaterBodies || [])
    .filter((wb) => Array.isArray(wb?.shorePts) && wb.shorePts.length >= 3)
    .map((wb) => ({
      pts: wb.shorePts,
      islands: (wb.islands || []).filter((isl) => Array.isArray(isl) && isl.length >= 3),
      bb: polyBBox(wb.shorePts, 2),
    }));
  const inWaterways = (planWaterways || [])
    .filter((ww) => Array.isArray(ww?.pts) && ww.pts.length >= 2)
    .map((ww) => ({ p: ww.pts, w: Number(ww.width || ww.w) || 6.0 }));
  const outBldgs = (outsideContext?._keptBuildings || outsideContext?.buildings || [])
    .filter((b) => Array.isArray(b?.p) && b.p.length >= 3)
    .map((b) => ({ pts: b.p, bb: polyBBox(b.p, 2) }));
  const inBldgs = (campusBuildings || [])
    .filter((b) => Array.isArray(b?.polyPts) && b.polyPts.length >= 3 && !b.isGate && !/门|拱|牌坊|门楼|连廊|天桥/.test(b.name || ''))
    .map((b) => ({ pts: b.polyPts, bb: polyBBox(b.polyPts, 2) }));
  const sportPolys = [];
  for (const sp of (sportsAreas || [])) {
    if (!sp) continue;
    if (Array.isArray(sp.polyPts) && sp.polyPts.length >= 3) {
      sportPolys.push({ pts: sp.polyPts, bb: polyBBox(sp.polyPts, 2) });
    } else if (Number.isFinite(sp.cx) && Number.isFinite(sp.cz)) {
      const w = Number(sp.outerW || sp.padW || sp.w) || 90;
      const d = Number(sp.outerD || sp.padD || sp.d) || 160;
      const rot = Number(sp.rotY) || 0;
      const uxS = Math.cos(rot), uzS = -Math.sin(rot);
      const nxS = -uzS, nzS = uxS;
      const hx = w * 0.5 + 0.5, hz = d * 0.5 + 0.5;
      const pts = [
        [sp.cx - uxS * hx - nxS * hz, sp.cz - uzS * hx - nzS * hz],
        [sp.cx + uxS * hx - nxS * hz, sp.cz + uzS * hx - nzS * hz],
        [sp.cx + uxS * hx + nxS * hz, sp.cz + uzS * hx + nzS * hz],
        [sp.cx - uxS * hx + nxS * hz, sp.cz - uzS * hx + nzS * hz],
      ];
      sportPolys.push({ pts, bb: polyBBox(pts, 2) });
    }
  }

  const inBounds = (x, z, pad = 2) => {
    if (!mapBounds) return true;
    return x >= mapBounds.minX + pad && x <= mapBounds.maxX - pad && z >= mapBounds.minZ + pad && z <= mapBounds.maxZ - pad;
  };
  const isInCampus = (x, z) => allCampPolys.some((p) => ptInPoly(x, z, p));
  const isInWater = (x, z, pad = 0.5) => {
    const edgePad = pad >= 0.9 ? pad : 0;
    for (const w of outWaters) {
      if (x < w.bb.minX - pad || x > w.bb.maxX + pad || z < w.bb.minZ - pad || z > w.bb.maxZ + pad) continue;
      if (ptInPoly(x, z, w.pts) || (edgePad > 0 && distPtPolyEdges(x, z, w.pts) <= edgePad)) return true;
    }
    for (const w of inWaters) {
      if (x < w.bb.minX - pad || x > w.bb.maxX + pad || z < w.bb.minZ - pad || z > w.bb.maxZ + pad) continue;
      const inShore = ptInPoly(x, z, w.pts);
      if (inShore) {
        if (!w.islands.some((isl) => ptInPoly(x, z, isl))) return true;
      } else if (edgePad > 0 && distPtPolyEdges(x, z, w.pts) <= edgePad) {
        return true;
      }
    }
    for (const ww of outWaterways) {
      const hw = (ww.w || 6) * 0.5 + pad;
      for (let i = 0; i < ww.p.length - 1; i++) {
        if (distPtSeg(x, z, ww.p[i][0], ww.p[i][1], ww.p[i + 1][0], ww.p[i + 1][1]) <= hw) return true;
      }
    }
    for (const ww of inWaterways) {
      const hw = (ww.w || 6) * 0.5 + pad;
      for (let i = 0; i < ww.p.length - 1; i++) {
        if (distPtSeg(x, z, ww.p[i][0], ww.p[i][1], ww.p[i + 1][0], ww.p[i + 1][1]) <= hw) return true;
      }
    }
    return false;
  };
  const isInOutBldg = (x, z, pad = 0.8) => {
    for (const b of outBldgs) {
      if (x < b.bb.minX - pad || x > b.bb.maxX + pad || z < b.bb.minZ - pad || z > b.bb.maxZ + pad) continue;
      if (ptInPoly(x, z, b.pts) || (pad > 0.05 && distPtPolyEdges(x, z, b.pts) <= pad)) return true;
    }
    return false;
  };
  const isInCampusBldg = (x, z, pad = 0.5) => {
    for (const b of inBldgs) {
      if (x < b.bb.minX - pad || x > b.bb.maxX + pad || z < b.bb.minZ - pad || z > b.bb.maxZ + pad) continue;
      if (ptInPoly(x, z, b.pts) || (pad > 0.05 && distPtPolyEdges(x, z, b.pts) <= pad)) return true;
    }
    return false;
  };
  const isInSports = (x, z, pad = 0.5) => {
    for (const sp of sportPolys) {
      if (x < sp.bb.minX - pad || x > sp.bb.maxX + pad || z < sp.bb.minZ - pad || z > sp.bb.maxZ + pad) continue;
      if (ptInPoly(x, z, sp.pts) || (pad > 0.05 && distPtPolyEdges(x, z, sp.pts) <= pad)) return true;
    }
    return false;
  };
  const nearOpening = (x, z, extra = 2.0) => {
    for (const op of wallOpenings) {
      if (Math.hypot(x - op.x, z - op.z) <= (op.halfGap || 11) + extra) return true;
    }
    for (const g of gates) {
      if (Math.hypot(x - g.x, z - g.z) <= (g.halfGap || 11) + extra) return true;
    }
    return false;
  };

  // ========================
  // A. 收集净化后的紧邻校园市政道路段（共享 campus-base-world 拓扑净化结果）
  // ========================
  const rawRoads = (outsideContext?._cleanedRoads || outsideContext?.roads || []).filter((r) => Array.isArray(r?.p) && r.p.length >= 2);
  const planRoadSegs = [];
  for (const pr of (planRoads || [])) {
    const pts = pr?.pts || pr?.p || pr?.points;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(4.0, (Number(pr.w || pr.width) || 8.5) * 0.5);
    for (let i = 0; i < pts.length - 1; i++) {
      planRoadSegs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], hw]);
    }
  }
  const nearPlanRoad = (x, z, pad = 6.2) => {
    for (const s of planRoadSegs) {
      if (distPtSeg(x, z, s[0], s[1], s[2], s[3]) <= s[4] + pad) return true;
    }
    return false;
  };
  const allOuterSegs = [];
  const segs = [];
  for (const r of rawRoads) {
    const w = Math.max(4.5, Math.min(28, Number(r.w) || 9.0));
    const pts = r.p;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1.5) continue;
      const segIdx = allOuterSegs.length;
      allOuterSegs.push([a[0], a[1], b[0], b[1], w * 0.5]);
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      const dEdge = Math.min(
        distPtPolyEdges(mx, mz, boundaryPts),
        distPtPolyEdges(a[0], a[1], boundaryPts),
        distPtPolyEdges(b[0], b[1], boundaryPts),
      );
      if (dEdge > roadUpgradeDist) continue;
      if (isInCampus(mx, mz)) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      segs.push({
        segIdx, a, b, mx, mz, len, w, ux, uz, nx: -uz, nz: ux, dEdge,
        hasMedianPair: false,
        medianSide: 0, // +1 or -1 when paired with a median
      });
    }
  }
  const nearOuterRoad = (x, z, pad = 2.4, skipSegIdx = -1) => {
    for (let i = 0; i < allOuterSegs.length; i++) {
      if (i === skipSegIdx) continue;
      const s = allOuterSegs[i];
      if (distPtSeg(x, z, s[0], s[1], s[2], s[3]) <= s[4] + pad) return true;
    }
    return false;
  };

  // 交叉口检测（两条不同方向路段靠近）
  const isIntersection = (px, pz, myUx, myUz, tol = 10.5) => {
    for (const s of segs) {
      const dot = Math.abs(s.ux * myUx + s.uz * myUz);
      if (dot > 0.85) continue;
      if (distPtSeg(px, pz, s.a[0], s.a[1], s.b[0], s.b[1]) <= s.w * 0.5 + tol) return true;
    }
    return false;
  };

  // 已放对象碰撞避免表
  const placedObjects = [];
  const canPlace = (x, z, minR) => {
    for (const o of placedObjects) {
      if (Math.hypot(x - o[0], z - o[1]) < minR + o[2]) return false;
    }
    return true;
  };
  const markPlaced = (x, z, r) => placedObjects.push([x, z, r]);

  // 辅助：连续护栏发射器（自动过滤不足 5 节的孤立碎段，彻底消灭路口/校门残桩）
  const emitGuardrailRun = (slots, railStep, baseY, ux, uz) => {
    if (!slots.length) return;
    let start = 0;
    const flush = (i0, i1) => {
      if (i1 - i0 < 5) return;
      for (let k = i0; k < i1; k++) {
        const [rx, rz] = slots[k];
        if (guardStyle === 'green_panel') {
          pushDir('greenPanel', rx, baseY + 0.88, rz, railStep - 0.08, 0.055, 0.055, ux, uz);
          pushDir('greenPanel', rx, baseY + 0.34, rz, railStep - 0.08, 0.055, 0.055, ux, uz);
          pushDir('greenPanel', rx, baseY + 0.60, rz, 0.06, 0.68, 0.06, ux, uz);
          for (const sub of [-0.85, 0, 0.85]) {
            pushDir('greenPanel', rx + ux * sub, baseY + 0.60, rz + uz * sub, 0.03, 0.52, 0.03, ux, uz);
          }
        } else {
          const rk = guardStyle === 'gold_arch' ? 'goldRail' : 'whiteRail';
          pushDir(rk, rx, baseY + 0.96, rz, railStep - 0.08, 0.06, 0.06, ux, uz);
          pushDir(rk, rx, baseY + 0.74, rz, railStep - 0.08, 0.04, 0.04, ux, uz);
          pushDir(rk, rx, baseY + 0.16, rz, railStep - 0.08, 0.06, 0.06, ux, uz);
          pushDir('charcoal', rx - ux * (railStep * 0.48), baseY + 0.07, rz - uz * (railStep * 0.48), 0.24, 0.14, 0.30, ux, uz);
          pushDir(rk, rx - ux * (railStep * 0.48), baseY + 0.50, rz - uz * (railStep * 0.48), 0.08, 1.00, 0.08, ux, uz);
          for (const sub of [-0.85, -0.42, 0, 0.42, 0.85]) {
            pushDir(rk, rx + ux * sub, baseY + 0.56, rz + uz * sub, 0.03, 0.80, 0.03, ux, uz);
          }
        }
      }
    };
    for (let i = 1; i <= slots.length; i++) {
      const gap = i < slots.length
        ? Math.hypot(slots[i][0] - slots[i - 1][0], slots[i][1] - slots[i - 1][1])
        : Infinity;
      if (gap > railStep * 1.35) {
        flush(start, i);
        start = i;
      }
    }
  };

  // 辅助：校内同源 hibuaa 标准斑马线 (3.40×0.52 @ 1.20m) + 停止线（自动区分单幅双向与双幅单向！）+ 直行箭头 + 过街导流垫石
  const pushCrosswalk = (cx, cz, ux, uz, roadW, y = Y_OUT_MARK, isOneWay = false, medianSide = 0) => {
    const nx = -uz, nz = ux;
    const usableW = Math.max(3.6, roadW - 1.56);
    const count = Math.max(4, Math.floor(usableW / 1.20) + 1);
    const span = (count - 1) * 1.20;
    for (let i = 0; i < count; i++) {
      const off = -span * 0.5 + i * 1.20;
      pushDir('whiteMark', cx + nx * off, y, cz + nz * off, 3.40, 0.014, 0.52, ux, uz);
    }
    if (isOneWay) {
      // 右侧通行：中分带在左侧时车流沿 +u；在右侧时车流沿 -u（左手法向 n=(-uz,ux) 为 +u 的右侧！）
      // 在 XZ 平面（+X 东, +Z 南）中，沿 (+ux,+uz) 前进时，左侧是 (+uz,-ux) = -n，右侧是 (-uz,+ux) = +n。
      // 因此 medianSide = -1（中分带在 -n 左侧）→ 车流方向 flowDir = +1；medianSide = +1 → flowDir = -1
      const flowDir = medianSide <= 0 ? 1 : -1;
      if (roadW >= 7.2) {
        const lanes = roadW >= 10.5 ? [-roadW * 0.25, roadW * 0.25] : [0];
        for (const lOff of lanes) {
          const ax = cx - ux * flowDir * 7.4 + nx * lOff;
          const az = cz - uz * flowDir * 7.4 + nz * lOff;
          if (isInWater(ax, az, 1.0) || isIntersection(ax, az, ux, uz, 4.2) || nearPlanRoad(ax, az, 2.0)) continue;
          pushDir('whiteMark', ax, y, az, 3.00, 0.014, 0.24, ux, uz);
          pushDir('whiteMark', ax + ux * flowDir * 1.65, y, az + uz * flowDir * 1.65, 0.68, 0.014, 0.72, ux, uz);
          pushDir('whiteMark', ax + ux * flowDir * 2.15, y, az + uz * flowDir * 2.15, 0.52, 0.014, 0.38, ux, uz);
        }
      }
    } else {
      // 单幅双向：右侧通行（全站统一取消斑马线旁半幅白色停止线）
      if (roadW >= 9.0) {
        for (const dir of [-1, 1]) {
          const ax = cx - ux * dir * 7.4 + nx * dir * (roadW * 0.24);
          const az = cz - uz * dir * 7.4 + nz * dir * (roadW * 0.24);
          if (isInWater(ax, az, 1.0) || isIntersection(ax, az, ux, uz, 4.2) || nearPlanRoad(ax, az, 2.0)) continue;
          pushDir('whiteMark', ax, y, az, 3.00, 0.014, 0.24, ux, uz);
          pushDir('whiteMark', ax + ux * dir * 1.65, y, az + uz * dir * 1.65, 0.68, 0.014, 0.72, ux, uz);
          pushDir('whiteMark', ax + ux * dir * 2.15, y, az + uz * dir * 2.15, 0.52, 0.014, 0.38, ux, uz);
        }
      }
    }
    // 两侧人行道端过街导流垫石（XYL_CROSSING_PAD_MAT，与校内 1:1 一致，底面落地防悬浮）
    for (const s of [-1, 1]) {
      const px = cx + nx * s * (roadW * 0.5 + 1.15);
      const pz = cz + nz * s * (roadW * 0.5 + 1.15);
      if (!isInWater(px, pz, 0.8) && !isInCampus(px, pz) && !isInOutBldg(px, pz, 0.4) && !nearOuterRoad(px, pz, 0.25)) {
        pushDir('crossingPad', px, Y_OUT_APRON + 0.028, pz, 3.40, 0.056, 1.45, ux, uz);
      }
    }
  };

  // 辅助：双臂 Y 型主路灯
  const addDoubleArmLamp = (x, z, ux, uz, baseY = Y_OUT_BASE, h = 9.0) => {
    const nx = -uz, nz = ux;
    const ry = -Math.atan2(uz, ux);
    push('charcoal', x, baseY + 0.24, z, 0.36, 0.48, 0.36, 0, ry, 0);
    push('steel', x, baseY + h * 0.5, z, 0.16, h, 0.16, 0, ry, 0);
    for (const sgn of [-1, 1]) {
      pushDir('steel', x + nx * sgn * 0.92, baseY + h + 0.28, z + nz * sgn * 0.92, 0.10, 0.10, 1.95, ux, uz);
      pushDir('lampHead', x + nx * sgn * 1.78, baseY + h + 0.42, z + nz * sgn * 1.78, 0.24, 0.10, 0.50, ux, uz);
    }
  };

  // 辅助：单臂细银人行道路灯
  const addSingleArmLamp = (x, z, outX, outZ, baseY = Y_OUT_BASE, h = 6.2) => {
    const ry = -Math.atan2(outZ, outX);
    push('charcoal', x, baseY + 0.18, z, 0.28, 0.36, 0.28, 0, ry, 0);
    push('steel', x, baseY + h * 0.5, z, 0.12, h, 0.12, 0, ry, 0);
    pushDir('steel', x + outX * 0.62, baseY + h + 0.12, z + outZ * 0.62, 1.32, 0.08, 0.08, outX, outZ);
    pushDir('lampHead', x + outX * 1.22, baseY + h + 0.18, z + outZ * 1.22, 0.44, 0.09, 0.22, outX, outZ);
  };

  // 辅助：大运村同款单悬臂市政蓝牌龙门架（100% 纯几何无字蓝板 + 白色细边框，零文字/零标识）
  const addTrafficGantry = (px, pz, ux, uz, intoRoadX, intoRoadZ, baseY = Y_OUT_BASE) => {
    const mastH = 6.9;
    const armLen = 5.6;
    const ry = -Math.atan2(uz, ux);
    // 底座法兰与立柱
    push('charcoal', px, baseY + 0.26, pz, 0.56, 0.52, 0.56, 0, ry, 0);
    push('steel', px, baseY + mastH * 0.5, pz, 0.24, mastH, 0.24, 0, ry, 0);
    // 双弦水平悬臂桁架
    const ax = px + intoRoadX * (armLen * 0.5), az = pz + intoRoadZ * (armLen * 0.5);
    pushDir('steel', ax, baseY + mastH - 0.35, az, armLen, 0.13, 0.13, intoRoadX, intoRoadZ);
    pushDir('steel', ax, baseY + mastH - 1.15, az, armLen, 0.11, 0.11, intoRoadX, intoRoadZ);
    for (const f of [0.22, 0.52, 0.84]) {
      pushDir('steel', px + intoRoadX * (armLen * f), baseY + mastH - 0.75, pz + intoRoadZ * (armLen * f), 0.09, 0.82, 0.09, intoRoadX, intoRoadZ);
    }
    // 100% 纯几何无字蓝底白框高架导示板（横向面向来车方向 ux/uz）
    const sx = px + intoRoadX * (armLen * 0.64), sz = pz + intoRoadZ * (armLen * 0.64);
    const sy = baseY + mastH - 0.72;
    const boardW = 3.25, boardH = 1.68;
    // 白色背板边框
    pushDir('whiteRail', sx, sy, sz, 0.07, boardH + 0.14, boardW + 0.14, ux, uz);
    // 纯净蓝底面（前后双面凸出 22mm 防共面，无任何文字与符号）
    pushDir('gantryBlue', sx + ux * 0.048, sy, sz + uz * 0.048, 0.024, boardH, boardW, ux, uz);
    pushDir('gantryBlue', sx - ux * 0.048, sy, sz - uz * 0.048, 0.024, boardH, boardW, ux, uz);
    gantryCount++;
    markPlaced(px, pz, 4.5);
  };

  // 辅助：无字合规深灰玻璃公交站亭
  const addBusShelter = (cx, cz, ux, uz, outX, outZ, baseY = Y_OUT_BASE, len = 12.6) => {
    const depth = 1.90, h = 2.68;
    const backOff = -depth * 0.38;
    const bx = cx + outX * backOff, bz = cz + outZ * backOff;
    pushDir('charcoal', cx, baseY + h, cz, len, 0.15, depth, ux, uz);
    pushDir('steel', cx, baseY + h + 0.08, cz, len + 0.12, 0.04, depth + 0.10, ux, uz);
    const nBays = 3;
    const bay = len / nBays;
    for (let i = 0; i <= nBays; i++) {
      const s = -len * 0.5 + i * bay;
      pushDir('charcoal', bx + ux * s, baseY + h * 0.5, bz + uz * s, 0.12, h, 0.12, ux, uz);
    }
    for (let i = 0; i < nBays; i++) {
      const s = -len * 0.5 + (i + 0.5) * bay;
      const sx = bx + ux * s, sz = bz + uz * s;
      pushDir('shelterPanel', sx, baseY + 1.30, sz, bay - 0.85, 1.50, 0.08, ux, uz);
      pushDir('shelterLight', sx + outX * 0.06, baseY + 1.30, sz + outZ * 0.06, bay - 1.10, 1.20, 0.04, ux, uz);
      pushDir('steel', sx + outX * 0.38, baseY + 0.46, sz + outZ * 0.38, 1.85, 0.06, 0.32, ux, uz);
      for (const ls of [-0.74, 0.74]) {
        pushDir('charcoal', sx + ux * ls + outX * 0.38, baseY + 0.23, sz + uz * ls + outZ * 0.38, 0.06, 0.44, 0.26, ux, uz);
      }
    }
    const ts = len * 0.5 + 0.88;
    pushDir('charcoal', bx + ux * ts, baseY + 1.28, bz + uz * ts, 0.52, 2.54, 0.14, ux, uz);
    pushDir('shelterLight', bx + ux * ts + outX * 0.09, baseY + 1.66, bz + uz * ts + outZ * 0.09, 0.40, 1.18, 0.03, ux, uz);
    for (const [s0, s1] of [[-len * 0.46, -1.5], [1.5, len * 0.46]]) {
      const gx = cx + outX * (depth * 0.52) + ux * ((s0 + s1) * 0.5);
      const gz = cz + outZ * (depth * 0.52) + uz * ((s0 + s1) * 0.5);
      pushDir('steel', gx, baseY + 0.84, gz, s1 - s0, 0.045, 0.045, ux, uz);
      pushDir('steel', gx, baseY + 0.42, gz, s1 - s0, 0.035, 0.035, ux, uz);
      for (let gs = s0; gs <= s1 + 0.01; gs += 1.5) {
        pushDir('steel', cx + outX * (depth * 0.52) + ux * gs, baseY + 0.44, cz + outZ * (depth * 0.52) + uz * gs, 0.05, 0.88, 0.05, ux, uz);
      }
    }
    busShelterCount++;
    markPlaced(cx, cz, len * 0.5 + 2.0);
  };

  // ========================
  // A2. 双向分幅主干道中央硬质隔离带 + 3D 花岗岩缘石 + 连续护栏 + 双臂 Y 型主路灯
  // ========================
  const medSlabsPlaced = [];
  const medRailsPlaced = [];
  const hasNearPt = (arr, x, z, r) => arr.some((p) => (p[0] - x) ** 2 + (p[1] - z) ** 2 < r * r);
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i];
    if (a.w < 6.0 || a.len < 16.0) continue;
    for (let j = i + 1; j < segs.length; j++) {
      const b = segs[j];
      if (b.w < 6.0 || b.len < 16.0) continue;
      const dot = a.ux * b.ux + a.uz * b.uz;
      if (Math.abs(dot) < 0.94) continue;
      const latB = (b.mx - a.mx) * a.nx + (b.mz - a.mz) * a.nz;
      const absLat = Math.abs(latB);
      const edgeGap = absLat - a.w * 0.5 - b.w * 0.5;
      if (edgeGap < 1.2 || edgeGap > 7.8) continue;
      const tB0 = (b.a[0] - a.a[0]) * a.ux + (b.a[1] - a.a[1]) * a.uz;
      const tB1 = (b.b[0] - a.a[0]) * a.ux + (b.b[1] - a.a[1]) * a.uz;
      const o0 = Math.max(0, Math.min(tB0, tB1));
      const o1 = Math.min(a.len, Math.max(tB0, tB1));
      const oLen = o1 - o0;
      if (oLen < 18.0) continue;

      const sgn = latB >= 0 ? 1 : -1;
      const medOff = sgn * (a.w * 0.5 + edgeGap * 0.5);
      const midChkX = a.a[0] + a.ux * ((o0 + o1) * 0.5) + a.nx * medOff;
      const midChkZ = a.a[1] + a.uz * ((o0 + o1) * 0.5) + a.nz * medOff;
      let hasMiddleRoad = false;
      for (let k = 0; k < segs.length; k++) {
        if (k === i || k === j) continue;
        const c = segs[k];
        if (distPtSeg(midChkX, midChkZ, c.a[0], c.a[1], c.b[0], c.b[1]) < c.w * 0.5 + 1.4) {
          hasMiddleRoad = true;
          break;
        }
      }
      if (hasMiddleRoad) continue;

      a.hasMedianPair = true;
      a.medianSide = sgn;
      b.hasMedianPair = true;
      const bLatA = (a.mx - b.mx) * b.nx + (a.mz - b.mz) * b.nz;
      b.medianSide = bLatA >= 0 ? 1 : -1;

      const step = 4.0;
      const nS = Math.max(1, Math.ceil(oLen / step));
      const subLen = oLen / nS;
      let runStart = -1;
      const flushMedianSlab = (d0, d1) => {
        const mLen = d1 - d0;
        if (mLen < 16.0) return;
        const dmMid = (d0 + d1) * 0.5;
        const mcx = a.a[0] + a.ux * dmMid + a.nx * medOff;
        const mcz = a.a[1] + a.uz * dmMid + a.nz * medOff;
        if (hasNearPt(medSlabsPlaced, mcx, mcz, 8.0)) return;
        medSlabsPlaced.push([mcx, mcz]);
        pushAlignedBox(medianStaticBkt, mcx, Y_OUT_ASPHALT, Y_OUT_MEDIAN, mcz, mLen, edgeGap + 0.12, a.ux, a.uz, 3.2, true);
        for (const cs of [-1, 1]) {
          pushAlignedBox(
            curbStaticBkt,
            mcx + a.nx * cs * (edgeGap * 0.5 + 0.08),
            Y_OUT_ASPHALT, Y_OUT_CURB,
            mcz + a.nz * cs * (edgeGap * 0.5 + 0.08),
            mLen, 0.26, a.ux, a.uz, 1.0, false,
          );
        }
        for (let ld = d0 + 12.0; ld < d1 - 8.0; ld += 34.0) {
          const lx = a.a[0] + a.ux * ld + a.nx * medOff;
          const lz = a.a[1] + a.uz * ld + a.nz * medOff;
          if (!canPlace(lx, lz, 8.0)) continue;
          addDoubleArmLamp(lx, lz, a.ux, a.uz, Y_OUT_MEDIAN, 9.2);
          markPlaced(lx, lz, 4.0);
        }
      };

      for (let k = 0; k < nS; k++) {
        const dMid = o0 + (k + 0.5) * subLen;
        const px = a.a[0] + a.ux * dMid + a.nx * medOff;
        const pz = a.a[1] + a.uz * dMid + a.nz * medOff;
        const blocked = !inBounds(px, pz, 2) || isInWater(px, pz, 1.5) || isInCampus(px, pz)
          || nearOuterRoad(px, pz, 0.25) || nearPlanRoad(px, pz, 0.35)
          || nearOpening(px, pz, 16.0) || isIntersection(px, pz, a.ux, a.uz, 9.0) || hasNearPt(medSlabsPlaced, px, pz, 4.5);
        if (!blocked && runStart < 0) runStart = o0 + k * subLen;
        else if (blocked && runStart >= 0) {
          flushMedianSlab(runStart, o0 + k * subLen);
          runStart = -1;
        }
      }
      if (runStart >= 0) flushMedianSlab(runStart, o1);
      if (edgeGap >= 2.2) {
        const medStep = 2.6;
        const nMedR = Math.max(1, Math.floor(oLen / medStep));
        const slots26 = [];
        for (let rk = 0; rk < nMedR; rk++) {
          const dmR = o0 + (rk + 0.5) * medStep;
          const rx0 = a.a[0] + a.ux * dmR + a.nx * medOff;
          const rz0 = a.a[1] + a.uz * dmR + a.nz * medOff;
          const blocked = !inBounds(rx0, rz0, 2) || isInWater(rx0, rz0, 1.5) || isInCampus(rx0, rz0)
            || nearOpening(rx0, rz0, 16.0) || isIntersection(rx0, rz0, a.ux, a.uz, 9.0) || hasNearPt(medRailsPlaced, rx0, rz0, 2.4);
          if (!blocked) {
            slots26.push([rx0, rz0]);
            medRailsPlaced.push([rx0, rz0]);
          }
        }
        emitGuardrailRun(slots26, medStep, Y_OUT_MEDIAN, a.ux, a.uz);
      }
    }
  }

  // ========================
  // B. 贴墙校内同源工字砖人行道 + 满铺花岗岩广场前坪（宽至 26m，彻底消灭裸灰空隙！）+ 绿篱槽 + 树池 CozyTrees + 路灯 + 单车
  // ========================
  const treeCountTarget = 165;
  let treePlaced = 0;

  // 查询外法向点到最近外侧平行沥青路边缘的距离（支持宽至 26m 的校门前坪与退界商业街广场！）
  const distToRoadEdge = (px, pz, ox, oz, ux, uz) => {
    let bestGap = Infinity;
    for (const s of segs) {
      if (Math.abs(ux * s.ux + uz * s.uz) < 0.50) continue;
      const d = distPtSeg(px, pz, s.a[0], s.a[1], s.b[0], s.b[1]);
      if (d > 38) continue;
      const proj = ((px - s.a[0]) * s.ux + (pz - s.a[1]) * s.uz);
      const t = Math.max(0, Math.min(s.len, proj));
      const cpx = s.a[0] + s.ux * t, cpz = s.a[1] + s.uz * t;
      const vx = cpx - px, vz = cpz - pz;
      if (vx * ox + vz * oz < -0.5) continue;
      const gap = d - s.w * 0.5;
      if (gap < bestGap) bestGap = gap;
    }
    return bestGap;
  };

  for (let i = 0; i < boundaryPts.length; i++) {
    const a = boundaryPts[i];
    const b = boundaryPts[(i + 1) % boundaryPts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 3.0) continue;
    const ux = dx / len, uz = dz / len;
    let ox = campAreaSign > 0 ? uz : -uz;
    let oz = campAreaSign > 0 ? -ux : ux;
    const mx0 = (a[0] + b[0]) * 0.5, mz0 = (a[1] + b[1]) * 0.5;
    if (ptInPoly(mx0 + ox * 2.5, mz0 + oz * 2.5, boundaryPts) && !ptInPoly(mx0 - ox * 2.5, mz0 - oz * 2.5, boundaryPts)) {
      ox = -ox; oz = -oz;
    }

    const nSegs = Math.max(1, Math.ceil(len / 8.0));
    const subLen = len / nSegs;
    let runStart = -1;
    const flushWalkRun = (d0, d1) => {
      const rLen = d1 - d0;
      if (rLen < 2.2) return;
      const mid = (d0 + d1) * 0.5;
      const wx = a[0] + ux * mid + ox * (walkWidth * 0.5 + 0.18);
      const wz = a[1] + uz * mid + oz * (walkWidth * 0.5 + 0.18);
      // 校内同源 2.4m 路缘对齐工字砖人行道（彻底告别拉伸模糊！）
      pushAlignedBox(walkStaticBkt, wx, Y_OUT_ASPHALT, Y_OUT_WALK, wz, rLen, walkWidth, ux, uz, 2.4, false);

      // 淡黄盲道条（贴围墙侧 +1.15m）
      if (rLen >= 4.5) {
        const tx = a[0] + ux * mid + ox * 1.15;
        const tz = a[1] + uz * mid + oz * 1.15;
        pushDir('tactile', tx, Y_OUT_TACTILE - 0.010, tz, rLen - 0.8, 0.020, 0.36, ux, uz);
      }

      // 满铺花岗岩广场前坪（XYL_PLAZA_GRANITE_MAT，3.2m 世界米制 UV，无缝衔接围墙/商业街至外围道路路缘，最宽支持 26m！）
      const apStep = 5.5;
      const apSamples = [];
      for (let ad = d0; ad < d1; ad += apStep) {
        const ad1 = Math.min(d1, ad + apStep);
        const am = (ad + ad1) * 0.5;
        const edgeX = a[0] + ux * am + ox * (walkWidth + 0.18);
        const edgeZ = a[1] + uz * am + oz * (walkWidth + 0.18);
        const rawGap = distToRoadEdge(edgeX, edgeZ, ox, oz, ux, uz);
        let fillW = -1;
        if (rawGap > 0.25 && rawGap <= 26.0) {
          // 沿外法向采样确保不压水体、校外建筑或任何横穿/临近车行道（绝不遮盖真实沥青路！）
          let safeW = rawGap;
          for (const frac of [0.20, 0.40, 0.60, 0.80, 0.94]) {
            const cxT = edgeX + ox * (rawGap * frac);
            const czT = edgeZ + oz * (rawGap * frac);
            if (!inBounds(cxT, czT, 2) || isInWater(cxT, czT, 0.7) || isInOutBldg(cxT, czT, 0.4) || isInCampus(cxT, czT) || nearOuterRoad(cxT, czT, 0.15) || nearPlanRoad(cxT, czT, 0.15)) {
              safeW = Math.min(safeW, rawGap * Math.max(0, frac - 0.18));
              break;
            }
          }
          if (safeW > 0.30) fillW = safeW;
        }
        apSamples.push({ ad, ad1, gap: fillW, reachesRoad: fillW > 0 && Math.abs(fillW - rawGap) < 0.5 });
      }

      let apStart = -1, apGapMin = Infinity;
      const flushApronGroup = (g0, g1) => {
        const s0 = apSamples[g0].ad, s1 = apSamples[g1 - 1].ad1;
        const aLen = s1 - s0;
        // 严格取整组最小安全净距（杜绝斜交道路段用均值向外多探压盖黑色沥青车行道！）
        const safeGap = Math.max(0, apGapMin - 0.14);
        const am = (s0 + s1) * 0.5;
        const edgeX = a[0] + ux * am + ox * (walkWidth + 0.18);
        const edgeZ = a[1] + uz * am + oz * (walkWidth + 0.18);
        if (aLen >= 5.0 && safeGap > 0.30) {
          // 世界平面 UV 满铺浅暖灰火烧面花岗岩板（与大运村及校内广场 100% 同源）
          pushAlignedBox(
            graniteStaticBkt,
            edgeX + ox * (safeGap * 0.5),
            Y_OUT_ASPHALT, Y_OUT_APRON,
            edgeZ + oz * (safeGap * 0.5),
            aLen, safeGap + 0.04, ux, uz, 3.2, true,
          );
          // 外缘 3D 抬高花岗岩路缘石
          pushAlignedBox(
            curbStaticBkt,
            edgeX + ox * (safeGap - 0.12),
            Y_OUT_ASPHALT, Y_OUT_CURB,
            edgeZ + oz * (safeGap - 0.12),
            aLen, 0.26, ux, uz, 1.0, false,
          );
          // 宽幅临街前坪（gap >= 4.4m）靠近路缘加设一条整洁花岗岩绿篱槽（仅在校园临街侧，营造大运村清新街景绿化带）
          if (safeGap >= 4.4 && aLen >= 12.0) {
            const hOff = safeGap - 1.05;
            const hx = edgeX + ox * hOff, hz = edgeZ + oz * hOff;
            const hLen = Math.max(4.0, aLen - 3.6);
            const hEnd0X = hx - ux * (hLen * 0.48), hEnd0Z = hz - uz * (hLen * 0.48);
            const hEnd1X = hx + ux * (hLen * 0.48), hEnd1Z = hz + uz * (hLen * 0.48);
            if (!nearOpening(hx, hz, 12.0) && !nearOuterRoad(hx, hz, 0.6) && !isInWater(hx, hz, 1.5) && !isInWater(hEnd0X, hEnd0Z, 1.4) && !isInWater(hEnd1X, hEnd1Z, 1.4) && !isInOutBldg(hx, hz, 0.6) && canPlace(hx, hz, 2.0)) {
              pushAlignedBox(curbStaticBkt, hx, Y_OUT_APRON, Y_OUT_CURB + 0.04, hz, hLen + 0.32, 0.86, ux, uz, 1.0, false);
              pushAlignedBox(hedgeStaticBkt, hx, Y_OUT_CURB, Y_OUT_CURB + 0.68, hz, hLen, 0.64, ux, uz, 1.4, false);
              apronHedgeSites.push({ x: hx, z: hz, ux, uz, nx: ox, nz: oz, halfL: hLen * 0.5 + 0.4, halfW: 0.75 });
            }
          }
        } else {
          pushAlignedBox(curbStaticBkt, edgeX + ox * 0.13, Y_OUT_ASPHALT, Y_OUT_CURB, edgeZ + oz * 0.13, aLen, 0.26, ux, uz, 1.0, false);
        }
      };

      for (let si = 0; si <= apSamples.length; si++) {
        const cur = si < apSamples.length ? apSamples[si] : null;
        const prev = si > 0 ? apSamples[si - 1] : null;
        const sameGroup = cur && prev && cur.gap > 0 && prev.gap > 0 && Math.abs(cur.gap - prev.gap) <= 1.4;
        if (si === 0) {
          if (cur && cur.gap > 0) { apStart = 0; apGapMin = cur.gap; }
          else if (cur) {
            const am = (cur.ad + cur.ad1) * 0.5;
            const ex = a[0] + ux * am + ox * (walkWidth + 0.31), ez = a[1] + uz * am + oz * (walkWidth + 0.31);
            pushAlignedBox(curbStaticBkt, ex, Y_OUT_ASPHALT, Y_OUT_CURB, ez, cur.ad1 - cur.ad, 0.26, ux, uz, 1.0, false);
          }
        } else if (sameGroup) {
          if (cur.gap < apGapMin) apGapMin = cur.gap;
        } else {
          if (apStart >= 0) { flushApronGroup(apStart, si); apStart = -1; apGapMin = Infinity; }
          if (cur && cur.gap > 0) { apStart = si; apGapMin = cur.gap; }
          else if (cur) {
            const am = (cur.ad + cur.ad1) * 0.5;
            const ex = a[0] + ux * am + ox * (walkWidth + 0.31), ez = a[1] + uz * am + oz * (walkWidth + 0.31);
            pushAlignedBox(curbStaticBkt, ex, Y_OUT_ASPHALT, Y_OUT_CURB, ez, cur.ad1 - cur.ad, 0.26, ux, uz, 1.0, false);
          }
        }
      }

      // 贴墙人行道细银单臂路灯（每 26m 一座，延后至公交站亭布设完毕后退让发射，杜绝灯杆穿站亭顶棚！）
      for (let d = d0 + 6.0; d < d1 - 5.0; d += 26.0) {
        const lx = a[0] + ux * d + ox * (walkWidth - 0.22);
        const lz = a[1] + uz * d + oz * (walkWidth - 0.22);
        if (!canPlace(lx, lz, 2.2) || isInCampusBldg(lx, lz, 0.8) || isInOutBldg(lx, lz, 0.8) || isInWater(lx, lz, 1.0) || nearOuterRoad(lx, lz, 0.5) || isInSports(lx, lz, 0.8)) continue;
        singleLampSpecs.push({ x: lx, z: lz, ox, oz });
        markPlaced(lx, lz, 2.0);
      }

      // 贴墙方框花岗岩树池 + 校内 100% 同源 `createCozyTreeGroup` 水彩行道树（现已拆除阻挡树冠的 0.84m 二层挑板，商业街按中国高校真实街景保留克制间距行道树与高密度共享单车，不再凭空堆放欧美露天遮阳伞桌！）
      const isArcadeEdge = !!(arcadeEdgeIdxs && arcadeEdgeIdxs.has(i));
      if (isArcadeEdge && spec.arcadePlanters === true && rLen >= 12.0 && arcadePlanterSpecs.length < 120) {
        for (let d = d0 + 8.5; d < d1 - 7.5; d += 22.0) {
          if (arcadePlanterSpecs.length >= 120) break;
          const px = a[0] + ux * d + ox * (walkWidth - 0.56);
          const pz = a[1] + uz * d + oz * (walkWidth - 0.56);
          if (!canPlace(px, pz, 2.4) || nearOpening(px, pz, 6.5) || isInWater(px, pz, 1.2) || isInCampusBldg(px, pz, 0.8) || isInOutBldg(px, pz, 0.8) || nearOuterRoad(px, pz, 0.8) || nearPlanRoad(px, pz, 2.5)) continue;
          arcadePlanterSpecs.push({ x: px, z: pz, ux, uz, baseY: Y_OUT_WALK });
          markPlaced(px, pz, 1.8);
        }
      }
      if (enableTrees && treePlaced < treeCountTarget) {
        const effTreeSpacing = isArcadeEdge ? Math.max(18.0, treeSpacing * 1.25) : treeSpacing;
        for (let d = d0 + 7.2; d < d1 - 6.2; d += effTreeSpacing) {
          if (treePlaced >= treeCountTarget) break;
          const tx = a[0] + ux * d + ox * (walkWidth - 0.88);
          const tz = a[1] + uz * d + oz * (walkWidth - 0.88);
          if (!canPlace(tx, tz, 5.0) || nearOpening(tx, tz, 9.2) || isInWater(tx, tz, 1.5) || isInCampusBldg(tx, tz, 1.2) || isInOutBldg(tx, tz, 1.0) || isInSports(tx, tz, 1.0) || nearOuterRoad(tx, tz, 1.35) || nearPlanRoad(tx, tz, 6.8)) continue;
          const seed = Math.abs(Math.round(tx * 1.7 + tz * 2.3));
          const sp = treeSpeciesPool[seed % treeSpeciesPool.length];
          const sc = isArcadeEdge ? (0.82 + ((seed % 5) * 0.025)) : (0.88 + ((seed % 7) * 0.032));
          streetTreeSpecs.push({
            species: sp,
            x: tx,
            z: tz,
            base: Y_OUT_WALK + 0.02,
            height: +(9.4 * sc).toFixed(2),
            crownR: +(3.35 * sc).toFixed(2),
          });
          // 方框花岗岩树池（1.42m 标准池，与校内一致）
          const ps = 1.42, bw = 0.14;
          pushAlignedBox(curbStaticBkt, tx + ox * (ps * 0.5), Y_OUT_WALK, Y_OUT_CURB + 0.01, tz + oz * (ps * 0.5), ps + bw, bw, ux, uz, 1.0, false);
          pushAlignedBox(curbStaticBkt, tx - ox * (ps * 0.5), Y_OUT_WALK, Y_OUT_CURB + 0.01, tz - oz * (ps * 0.5), ps + bw, bw, ux, uz, 1.0, false);
          pushAlignedBox(curbStaticBkt, tx + ux * (ps * 0.5), Y_OUT_WALK, Y_OUT_CURB + 0.01, tz + uz * (ps * 0.5), bw, ps - bw, ux, uz, 1.0, false);
          pushAlignedBox(curbStaticBkt, tx - ux * (ps * 0.5), Y_OUT_WALK, Y_OUT_CURB + 0.01, tz - uz * (ps * 0.5), bw, ps - bw, ux, uz, 1.0, false);
          soilList.push([tx, Y_OUT_WALK + 0.024, tz, ps - bw, 0.036, ps - bw, -Math.atan2(uz, ux)]);
          treePlaced++;
          markPlaced(tx, tz, 4.4);
        }
      }

      // 沿墙/商业街非机动车白线停放框（外缘设施带 60° 鱼骨斜停：距路缘 >=1.00m 严禁探出车行道，且严避内侧 1.15m 盲道！）
      if (enableBikes && walkWidth >= 2.8 && rLen >= 16.0 && bikes.length < 420) {
        const bikeStep = isArcadeEdge ? 24.0 : 68.0;
        const bayLat = Math.max(1.88, walkWidth - 1.00);
        // 车尾靠外侧树池/路缘 (+o)，车头统一 60° 鱼骨斜向内侧步行道 (-o) 与行进侧 (+u)
        const bayYaw = Math.atan2(-ox * 0.866 + ux * 0.5, -oz * 0.866 + uz * 0.5);
        for (let startD = d0 + Math.min(rLen * 0.18, 9.0); startD < d1 - 7.5; startD += bikeStep) {
          if (bikes.length >= 420) break;
          const isScooterRow = ((i + Math.round(startD)) % 4 === 1);
          const pitch = isScooterRow ? 1.04 : 0.86;
          const nB = Math.min(isScooterRow ? 5 : 7, Math.floor((d1 - startD - 2.0) / pitch));
          if (nB < 3) continue;
          const rowLen = (nB - 1) * pitch + 1.10;
          const bayMidD = startD + (nB - 1) * 0.5 * pitch;
          const bmx = a[0] + ux * bayMidD + ox * bayLat;
          const bmz = a[1] + uz * bayMidD + oz * bayLat;
          if (!canPlace(bmx, bmz, Math.max(2.6, rowLen * 0.5)) || nearOpening(bmx, bmz, 10.5) || nearOuterRoad(bmx, bmz, 0.55) || isInWater(bmx, bmz, 1.0)) continue;
          const bayItems = [];
          for (let bi = 0; bi < nB; bi++) {
            const bd = startD + bi * pitch;
            const bx = a[0] + ux * bd + ox * bayLat;
            const bz = a[1] + uz * bd + oz * bayLat;
            if (!canPlace(bx, bz, 0.65) || nearOuterRoad(bx, bz, 0.45)) continue;
            bayItems.push({
              x: bx, y: Y_OUT_WALK + 0.008, z: bz,
              yaw: bayYaw + ((bi % 3) - 1) * 0.025,
              color: bikePal[(bi + i + Math.round(startD)) % bikePal.length],
              isScooter: isScooterRow,
            });
          }
          if (bayItems.length >= 3) {
            for (const item of bayItems) bikes.push(item);
            // 绘制标准白色非机动车停放区矩形白框（抬高至 Y_OUT_WALK + 0.012 非共面防闪，0 额外 DrawCall）
            const hL = rowLen * 0.5, hD = 0.68, yMark = Y_OUT_WALK + 0.012;
            pushDir('whiteMark', bmx + ox * hD, yMark, bmz + oz * hD, rowLen, 0.012, 0.10, ux, uz);
            pushDir('whiteMark', bmx - ox * hD, yMark, bmz - oz * hD, rowLen, 0.012, 0.10, ux, uz);
            pushDir('whiteMark', bmx - ux * hL, yMark, bmz - uz * hL, 0.10, 0.012, hD * 2, ux, uz);
            pushDir('whiteMark', bmx + ux * hL, yMark, bmz + uz * hL, 0.10, 0.012, hD * 2, ux, uz);
            markPlaced(bmx, bmz, Math.max(3.6, hL + 1.2));
          }
        }
      }
    };

    // 检测起点/终点是否为凹转角（相邻外法向相向交错），对凹角内退防人行道与路缘石 X 交叉！
    const prevPt = boundaryPts[(i - 1 + boundaryPts.length) % boundaryPts.length];
    const nextPt = boundaryPts[(i + 2) % boundaryPts.length];
    const calcOutNormal = (pa, pb) => {
      const l = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      if (l < 2.0) return null;
      const u1 = (pb[0] - pa[0]) / l, u2 = (pb[1] - pa[1]) / l;
      let o1 = campAreaSign > 0 ? u2 : -u2, o2 = campAreaSign > 0 ? -u1 : u1;
      const m1 = (pa[0] + pb[0]) * 0.5, m2 = (pa[1] + pb[1]) * 0.5;
      if (ptInPoly(m1 + o1 * 2.5, m2 + o2 * 2.5, boundaryPts) && !ptInPoly(m1 - o1 * 2.5, m2 - o2 * 2.5, boundaryPts)) { o1 = -o1; o2 = -o2; }
      return { ox: o1, oz: o2, ux: u1, uz: u2 };
    };
    const prevInfo = calcOutNormal(prevPt, a);
    const nextInfo = calcOutNormal(b, nextPt);
    const trimStart = (prevInfo && (prevInfo.ux * ox + prevInfo.uz * oz) < -0.18) ? Math.min(len * 0.25, walkWidth * 0.65) : 0;
    const trimEnd   = (nextInfo && (ux * nextInfo.ox + uz * nextInfo.oz) < -0.18) ? Math.min(len * 0.25, walkWidth * 0.65) : 0;

    for (let si = 0; si < nSegs; si++) {
      const dMid = (si + 0.5) * subLen;
      const edgeT = dMid / Math.max(1e-6, len);
      const inSkipBoundary = skipBoundaryZones.some((z) => z && z.edgeIdx === i && edgeT >= (z.t0 ?? 0) && edgeT <= (z.t1 ?? 1));
      const sx = a[0] + ux * dMid + ox * (walkWidth * 0.5 + 0.18);
      const sz = a[1] + uz * dMid + oz * (walkWidth * 0.5 + 0.18);
      const exOut = a[0] + ux * dMid + ox * (walkWidth + 0.25);
      const ezOut = a[1] + uz * dMid + oz * (walkWidth + 0.25);
      const blocked = inSkipBoundary || dMid < trimStart || dMid > (len - trimEnd)
        || !inBounds(sx, sz, 4) || !inBounds(exOut, ezOut, 3)
        || nearOpening(sx, sz, 2.5)
        || isInWater(sx, sz, 0.9) || isInWater(exOut, ezOut, 0.9)
        || isInOutBldg(sx, sz, 0.35) || isInOutBldg(exOut, ezOut, 0.35)
        || isInCampusBldg(sx, sz, 0.35) || isInCampusBldg(exOut, ezOut, 0.35)
        || isInSports(sx, sz, 0.45) || isInSports(exOut, ezOut, 0.45)
        || isInCampus(sx, sz)
        || nearOuterRoad(sx, sz, 0.25) || nearOuterRoad(exOut, ezOut, 0.20);
      if (!blocked && runStart < 0) runStart = Math.max(trimStart, si * subLen);
      else if (blocked && runStart >= 0) {
        flushWalkRun(runStart, Math.min(len - trimEnd, si * subLen));
        runStart = -1;
      }
    }
    if (runStart >= 0) flushWalkRun(runStart, len - trimEnd);

    // 凸转角自动补齐花岗岩折角贴片（四角均严格避让水体/道路/建筑/运动场），闭合相邻贴墙人行道拐角缺口
    if (prevInfo) {
      const pox = prevInfo.ox, poz = prevInfo.oz;
      const dotOut = ox * pox + oz * poz;
      const isConvexCorner = (prevInfo.ux * ox + prevInfo.uz * oz) > 0.15;
      if (isConvexCorner && dotOut < 0.85 && dotOut > -0.75) {
        const cxC = a[0] + (ox + pox) * (walkWidth * 0.5 + 0.14);
        const czC = a[1] + (oz + poz) * (walkWidth * 0.5 + 0.14);
        const hC = (walkWidth + 0.4) * 0.5;
        const cornerPts = [
          [cxC, czC],
          [cxC + ux * hC + ox * hC, czC + uz * hC + oz * hC],
          [cxC - ux * hC + ox * hC, czC - uz * hC + oz * hC],
          [cxC + ux * hC - ox * hC, czC + uz * hC - oz * hC],
          [cxC - ux * hC - ox * hC, czC - uz * hC - oz * hC],
        ];
        const cornerOk = !nearOpening(cxC, czC, 3.0) && cornerPts.every(([qx, qz]) => (
          inBounds(qx, qz, 3) && !isInCampus(qx, qz) && !isInWater(qx, qz, 1.0)
          && !isInOutBldg(qx, qz, 0.35) && !isInCampusBldg(qx, qz, 0.35)
          && !isInSports(qx, qz, 0.45) && !nearOuterRoad(qx, qz, 0.3)
        ));
        if (cornerOk) {
          pushAlignedBox(graniteStaticBkt, cxC, Y_OUT_ASPHALT, Y_OUT_APRON, czC, walkWidth + 0.4, walkWidth + 0.4, ux, uz, 3.2, true);
        }
      }
    }
  }

  // 校门外翼花岗岩前坪补强 + 花岗岩阻车石球 + 大运村同款黑黄反光阻车柱
  for (const g of gates) {
    if (!Number.isFinite(g.x) || !Number.isFinite(g.z)) continue;
    let bestD = Infinity, ox = 0, oz = 1, ux = 1, uz = 0;
    for (let i = 0; i < boundaryPts.length; i++) {
      const a = boundaryPts[i], b = boundaryPts[(i + 1) % boundaryPts.length];
      const d = distPtSeg(g.x, g.z, a[0], a[1], b[0], b[1]);
      if (d < bestD) {
        bestD = d;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        ux = (b[0] - a[0]) / l; uz = (b[1] - a[1]) / l;
        ox = campAreaSign > 0 ? uz : -uz;
        oz = campAreaSign > 0 ? -ux : ux;
        if (ptInPoly(g.x + ox * 4, g.z + oz * 4, boundaryPts)) { ox = -ox; oz = -oz; }
      }
    }
    if (bestD > 26) continue;
    const hw = Math.max(5.5, (g.halfGap || 11) - 1.5);
    // 校门外侧花岗岩礼仪前坪（逐条带严格避让穿过校门的车行道，绝不拿石板遮盖真实沥青路，且仅当门前确有道路衔接时铺设！）
    const roadGap = distToRoadEdge(g.x + ox * 1.2, g.z + oz * 1.2, ox, oz, ux, uz);
    let pavedNeg = false, pavedPos = false;
    if (bestD <= 10.0 && roadGap > 1.2 && roadGap <= 24.0) {
      const maxPadD = Math.min(roadGap - 0.15, 18.0);
      const halfSpan = Math.min(14.5, hw + 4.5);
      const stripStep = 2.0;
      const strips = [];
      for (let s = -halfSpan; s < halfSpan - 0.1; s += stripStep) {
        const s1 = Math.min(halfSpan, s + stripStep);
        const sm = (s + s1) * 0.5;
        let ok = true;
        for (const frac of [0.15, 0.45, 0.75, 0.92]) {
          const qx = g.x + ux * sm + ox * (1.0 + maxPadD * frac);
          const qz = g.z + uz * sm + oz * (1.0 + maxPadD * frac);
          if (!inBounds(qx, qz, 3) || isInWater(qx, qz, 0.9) || isInOutBldg(qx, qz, 0.5) || isInCampusBldg(qx, qz, 0.4) || isInSports(qx, qz, 0.5) || isInCampus(qx, qz) || nearOuterRoad(qx, qz, 0.25) || nearPlanRoad(qx, qz, 0.25)) {
            ok = false;
            break;
          }
        }
        strips.push({ s, s1, ok });
      }
      let r0 = -1;
      for (let si = 0; si <= strips.length; si++) {
        const cur = si < strips.length && strips[si].ok;
        if (cur && r0 < 0) r0 = si;
        else if (!cur && r0 >= 0) {
          const sa = strips[r0].s, sb = strips[si - 1].s1;
          if (sb - sa >= 1.8) {
            const sm = (sa + sb) * 0.5;
            const px = g.x + ux * sm + ox * (1.0 + maxPadD * 0.5);
            const pz = g.z + uz * sm + oz * (1.0 + maxPadD * 0.5);
            pushAlignedBox(graniteStaticBkt, px, Y_OUT_ASPHALT, Y_OUT_APRON, pz, sb - sa, maxPadD, ux, uz, 3.2, true);
            if (sa < 0) pavedNeg = true;
            if (sb > 0) pavedPos = true;
          }
          r0 = -1;
        }
      }
    }
    // 门前两侧花岗岩阻车石球 + 黑黄反光阻车柱（仅在对应翼侧确已铺设花岗岩前坪处布设，严禁孤立浮于校外空灰地、贴外楼或入水！）
    if (bestD <= 8.5 && roadGap > 1.2 && roadGap <= 24.0) {
      for (const sgn of [-1, 1]) {
        if ((sgn < 0 && !pavedNeg) || (sgn > 0 && !pavedPos)) continue;
        for (let k = 0; k < 2; k++) {
          const bx = g.x + ux * sgn * (hw + k * 1.45) + ox * 2.2;
          const bz = g.z + uz * sgn * (hw + k * 1.45) + oz * 2.2;
          if (isInWater(bx, bz, 1.6) || isInCampus(bx, bz) || isInOutBldg(bx, bz, 0.9) || isInCampusBldg(bx, bz, 0.6) || isInSports(bx, bz, 0.6) || !inBounds(bx, bz, 2) || nearOuterRoad(bx, bz, 0.5) || nearPlanRoad(bx, bz, 0.5)) continue;
          ballList.push([bx, bz]);
        }
        if (roadGap > 3.0 && roadGap <= 20.0) {
          for (let k = 0; k < 3; k++) {
            const rx = g.x + ux * sgn * (hw + 0.6 + k * 1.75) + ox * (roadGap + 0.55);
            const rz = g.z + uz * sgn * (hw + 0.6 + k * 1.75) + oz * (roadGap + 0.55);
            if (isInWater(rx, rz, 1.6) || !inBounds(rx, rz, 2) || isInCampus(rx, rz) || isInOutBldg(rx, rz, 0.8) || isInCampusBldg(rx, rz, 0.6) || isInSports(rx, rz, 0.6) || nearOuterRoad(rx, rz, 0.35) || nearPlanRoad(rx, rz, 0.5)) continue;
            bollardList.push([rx, rz]);
          }
        }
      }
    }
  }

  // ========================
  // C. 紧邻外围市政主路升级（先算校门平行干道斑马线 -> 再铺双侧路缘/对侧人行道 -> 按斑马线与路口精准断开的一级标线 -> 泊位/龙门架/护栏/站亭/车辆）
  // ========================
  const placedCrosswalks = [];
  const nearCrosswalk = (x, z, pad = 4.2) => {
    for (let i = 0; i < placedCrosswalks.length; i++) {
      const c = placedCrosswalks[i];
      if (Math.hypot(x - c.x, z - c.z) <= pad) return true;
    }
    return false;
  };
  // 检测点 (x,z) 是否落入同向更宽（或等宽先序）平行重叠 OSM 辅路/主道幅内，彻底消灭武理珞狮路等主辅重叠路段的多重叠线与乱箭！
  const isCoveredByParallelRoad = (x, z, selfSeg, extraPad = 0.75) => {
    for (let i = 0; i < segs.length; i++) {
      const s2 = segs[i];
      if (s2.segIdx === selfSeg.segIdx) continue;
      if (Math.abs(selfSeg.ux * s2.ux + selfSeg.uz * s2.uz) < 0.85) continue;
      const d = distPtSeg(x, z, s2.a[0], s2.a[1], s2.b[0], s2.b[1]);
      if (d < s2.w * 0.5 + extraPad) {
        if (s2.w > selfSeg.w + 0.35 || (Math.abs(s2.w - selfSeg.w) <= 0.35 && s2.segIdx < selfSeg.segIdx)) return true;
      }
    }
    return false;
  };

  // Pre-pass C0: 仅在平行环校外围主干道、避开交叉口核心区与垂直引道的位置落位校门斑马线（严控 >= 28m 去重防同段双斑马线！）
  for (const s of segs) {
    const hw = s.w * 0.5;
    if (s.w < 6.4 || s.len < 10.0) continue;
    for (const g of gates) {
      const dg = distPtSeg(g.x, g.z, s.a[0], s.a[1], s.b[0], s.b[1]);
      if (dg > hw + 22.0) continue;
      let bBest = Infinity, wUx = 1, wUz = 0;
      for (let bi = 0; bi < boundaryPts.length; bi++) {
        const pa = boundaryPts[bi], pb = boundaryPts[(bi + 1) % boundaryPts.length];
        const db = distPtSeg(g.x, g.z, pa[0], pa[1], pb[0], pb[1]);
        if (db < bBest) {
          bBest = db;
          const bl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
          wUx = (pb[0] - pa[0]) / bl; wUz = (pb[1] - pa[1]) / bl;
        }
      }
      if (bBest <= 26.0 && Math.abs(s.ux * wUx + s.uz * wUz) < 0.55) continue;
      const t = Math.max(0.08, Math.min(0.92, ((g.x - s.a[0]) * s.ux + (g.z - s.a[1]) * s.uz) / s.len));
      const zx = s.a[0] + s.ux * (t * s.len), zz = s.a[1] + s.uz * (t * s.len);
      if (distPtPolyEdges(zx, zz, boundaryPts) < 4.5 || nearPlanRoad(zx, zz, 3.2)) continue;
      if (isInWater(zx, zz, 2.0) || isIntersection(zx, zz, s.ux, s.uz, 5.2) || isCoveredByParallelRoad(zx, zz, s, 0.9)) continue;
      if (nearCrosswalk(zx, zz, 28.0) || !canPlace(zx, zz, 8.0)) continue;
      pushCrosswalk(zx, zz, s.ux, s.uz, s.w, Y_OUT_MARK - 0.006, s.hasMedianPair, s.medianSide);
      placedCrosswalks.push({ x: zx, z: zz });
      markPlaced(zx, zz, 8.0);
    }
  }

  // 辅助：按 1.5m 步长发射干净连续的实标线（自动在斑马线、交叉口、重叠平行辅路、校门引道 T 字口与水体处精准断开！）
  const emitCleanLineRuns = (s, latOff, lineW, bucketKey, dStart, dEnd, isEdgeLine = false) => {
    const step = 1.5;
    const nS = Math.max(1, Math.ceil((dEnd - dStart) / step));
    const sub = (dEnd - dStart) / nS;
    let r0 = -1;
    const flush = (i0, i1) => {
      const a0 = dStart + i0 * sub, a1 = dStart + i1 * sub;
      const rLen = a1 - a0;
      if (rLen < 2.0) return;
      const mid = (a0 + a1) * 0.5;
      pushDir(
        bucketKey,
        s.a[0] + s.ux * mid + s.nx * latOff,
        Y_OUT_MARK - 0.006,
        s.a[1] + s.uz * mid + s.nz * latOff,
        rLen, 0.012, lineW, s.ux, s.uz,
      );
    };
    for (let i = 0; i < nS; i++) {
      const dm = dStart + (i + 0.5) * sub;
      const lx = s.a[0] + s.ux * dm + s.nx * latOff;
      const lz = s.a[1] + s.uz * dm + s.nz * latOff;
      const blocked = isInWater(lx, lz, 0.9)
        || nearCrosswalk(lx, lz, 4.4)
        || isIntersection(lx, lz, s.ux, s.uz, 3.2)
        || nearPlanRoad(lx, lz, 2.0)
        || isCoveredByParallelRoad(lx, lz, s, 0.75)
        || (isEdgeLine && nearOuterRoad(lx, lz, 0.55, s.segIdx));
      if (!blocked && r0 < 0) r0 = i;
      else if (blocked && r0 >= 0) { flush(r0, i); r0 = -1; }
    }
    if (r0 >= 0) flush(r0, nS);
  };

  const shelterCandidates = [];
  const gantryCandidates = [];
  for (const s of segs) {
    const hw = s.w * 0.5;
    // 跨河桥段检测
    const steps = Math.max(4, Math.ceil(s.len / 4.0));
    let bridgeStart = -1;
    const flushBridge = (t0, t1) => {
      const bLen = (t1 - t0) * s.len;
      if (bLen < 4.0) return;
      const tm = (t0 + t1) * 0.5;
      const bcx = s.a[0] + (s.b[0] - s.a[0]) * tm;
      const bcz = s.a[1] + (s.b[1] - s.a[1]) * tm;
      pushDir('asphalt', bcx, Y_OUT_BRIDGE - 0.06, bcz, bLen + 2.4, 0.14, s.w + 0.6, s.ux, s.uz);
      for (const side of [-1, 1]) {
        const rx = bcx + s.nx * side * (hw + 0.25);
        const rz = bcz + s.nz * side * (hw + 0.25);
        pushDir('bridgeStone', rx, Y_OUT_BRIDGE + 0.16, rz, bLen + 2.6, 0.30, 0.32, s.ux, s.uz);
        pushDir('bridgeStone', rx, Y_OUT_BRIDGE + 0.78, rz, bLen + 2.6, 0.14, 0.30, s.ux, s.uz);
        pushDir('bridgeStone', rx, Y_OUT_BRIDGE + 0.48, rz, bLen + 2.2, 0.40, 0.14, s.ux, s.uz);
        const nP = Math.max(3, Math.round(bLen / 3.2) + 1);
        for (let pi = 0; pi < nP; pi++) {
          const td = -bLen * 0.5 + (pi / (nP - 1)) * bLen;
          pushDir('bridgeStone', rx + s.ux * td, Y_OUT_BRIDGE + 0.52, rz + s.uz * td, 0.34, 1.04, 0.34, s.ux, s.uz);
        }
      }
    };

    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const px = s.a[0] + (s.b[0] - s.a[0]) * t;
      const pz = s.a[1] + (s.b[1] - s.a[1]) * t;
      const wet = isInWater(px, pz, 0.4);
      if (wet && bridgeStart < 0) bridgeStart = t;
      else if ((!wet || k === steps) && bridgeStart >= 0) {
        flushBridge(bridgeStart, wet ? 1.0 : t);
        bridgeStart = -1;
      }
    }

    // C1) 紧邻环校市政道路双侧 3D 抬高花岗岩路缘石 + 对侧 3.0m 工字砖人行道（与校内 buildStandardRoadsV3 完全一致！）
    if (s.dEdge <= 54.0 && s.w >= 5.5 && s.len >= 8.0) {
      const cStep = 4.0;
      const nC = Math.max(1, Math.ceil(s.len / cStep));
      const cSub = s.len / nC;
      for (const side of [-1, 1]) {
        // 跳过双幅分幅路的中央隔离带内侧（已由 A2 铺设双侧缘石）
        if (s.hasMedianPair && side === s.medianSide) continue;
        let curbRun0 = -1;
        let swRun0 = -1;
        const flushRoadSide = (d0, d1, emitWalk) => {
          const rLen = d1 - d0;
          if (rLen < 3.6) return;
          const dmMid = (d0 + d1) * 0.5;
          const cx0 = s.a[0] + s.ux * dmMid;
          const cz0 = s.a[1] + s.uz * dmMid;
          if (!emitWalk) {
            pushAlignedBox(
              curbStaticBkt,
              cx0 + s.nx * side * (hw + 0.13),
              Y_OUT_ASPHALT, Y_OUT_CURB,
              cz0 + s.nz * side * (hw + 0.13),
              rLen, 0.26, s.ux, s.uz, 1.0, false,
            );
          } else {
            const farW = 2.95;
            pushAlignedBox(
              farWalkStaticBkt,
              cx0 + s.nx * side * (hw + 0.26 + farW * 0.5),
              Y_OUT_ASPHALT, Y_OUT_FAR_WALK,
              cz0 + s.nz * side * (hw + 0.26 + farW * 0.5),
              rLen, farW, s.ux, s.uz, 2.4, false,
            );
          }
        };
        for (let ci = 0; ci < nC; ci++) {
          const dmMid = (ci + 0.5) * cSub;
          const cpx = s.a[0] + s.ux * dmMid + s.nx * side * (hw + 0.14);
          const cpz = s.a[1] + s.uz * dmMid + s.nz * side * (hw + 0.14);
          const cpx0 = s.a[0] + s.ux * (ci * cSub) + s.nx * side * (hw + 0.14);
          const cpz0 = s.a[1] + s.uz * (ci * cSub) + s.nz * side * (hw + 0.14);
          const cpx1 = s.a[0] + s.ux * ((ci + 1) * cSub) + s.nx * side * (hw + 0.14);
          const cpz1 = s.a[1] + s.uz * ((ci + 1) * cSub) + s.nz * side * (hw + 0.14);
          const curbOk = inBounds(cpx, cpz, 2.5)
            && !isInCampus(cpx, cpz)
            && !isInWater(cpx, cpz, 0.8)
            && !isInOutBldg(cpx, cpz, 0.3)
            && !nearOuterRoad(cpx, cpz, 0.35, s.segIdx)
            && !nearOuterRoad(cpx0, cpz0, 0.20, s.segIdx)
            && !nearOuterRoad(cpx1, cpz1, 0.20, s.segIdx)
            && !nearPlanRoad(cpx, cpz, 0.35)
            && !nearPlanRoad(cpx0, cpz0, 0.20)
            && !nearPlanRoad(cpx1, cpz1, 0.20)
            && !nearOpening(cpx, cpz, 1.8)
            && !isIntersection(cpx, cpz, s.ux, s.uz, 3.2);
          if (curbOk && curbRun0 < 0) curbRun0 = ci * cSub;
          else if (!curbOk && curbRun0 >= 0) {
            flushRoadSide(curbRun0, ci * cSub, false);
            curbRun0 = -1;
          }

          // 对侧（或距校园墙 > walkWidth + 2.2m 处）工字砖人行道：确保与贴墙人行道零重叠
          const swx = s.a[0] + s.ux * dmMid + s.nx * side * (hw + 1.75);
          const swz = s.a[1] + s.uz * dmMid + s.nz * side * (hw + 1.75);
          const dWallSw = distPtPolyEdges(swx, swz, boundaryPts);
          const swOk = curbOk
            && dWallSw > walkWidth + 2.2
            && inBounds(swx, swz, 3.5)
            && !isInCampus(swx, swz)
            && !isInWater(swx, swz, 1.2)
            && !isInOutBldg(swx, swz, 0.5)
            && !nearOuterRoad(swx, swz, 1.2, s.segIdx)
            && !isIntersection(swx, swz, s.ux, s.uz, 4.2);
          if (swOk && swRun0 < 0) swRun0 = ci * cSub;
          else if (!swOk && swRun0 >= 0) {
            flushRoadSide(swRun0, ci * cSub, true);
            swRun0 = -1;
          }
        }
        if (curbRun0 >= 0) flushRoadSide(curbRun0, s.len, false);
        if (swRun0 >= 0) flushRoadSide(swRun0, s.len, true);
      }
    }

    // C2) 校内同源一级市政标线（实边线/双黄线/虚线全部在斑马线、交叉口、校门引道 T 字口精准断开，零穿斑马线与穿路口！）
    if (s.w >= 6.4 && s.len >= 12.0) {
      const isMain = s.w >= 9.4;
      const margin = 4.5;
      let dStart = margin, dEnd = s.len - margin;
      if (distPtPolyEdges(s.a[0], s.a[1], boundaryPts) < 5.0) dStart = Math.max(dStart, 6.0);
      if (distPtPolyEdges(s.b[0], s.b[1], boundaryPts) < 5.0) dEnd = Math.min(dEnd, s.len - 6.0);
      if (dEnd - dStart > 4.0) {
        if (isMain) {
          for (const es of [-1, 1]) {
            emitCleanLineRuns(s, es * (hw - 0.55), 0.16, 'whiteMark', dStart, dEnd, true);
          }
          if (!s.hasMedianPair) {
            for (const ys of [-0.15, 0.15]) {
              emitCleanLineRuns(s, ys, 0.14, 'yellowMark', dStart, dEnd, false);
            }
          }
          const laneOff = s.hasMedianPair ? 0 : hw * 0.48;
          for (let d = dStart + 1.8; d < dEnd - 2.0; d += 7.0) {
            const lx = s.a[0] + s.ux * d, lz = s.a[1] + s.uz * d;
            if (isInWater(lx, lz, 1.0) || isIntersection(lx, lz, s.ux, s.uz, 5.2) || nearCrosswalk(lx, lz, 5.4) || nearPlanRoad(lx, lz, 2.2) || isCoveredByParallelRoad(lx, lz, s, 0.75)) continue;
            if (s.hasMedianPair) {
              pushDir('whiteMark', lx, Y_OUT_MARK - 0.006, lz, 3.4, 0.012, 0.16, s.ux, s.uz);
            } else {
              if (!isCoveredByParallelRoad(lx + s.nx * laneOff, lz + s.nz * laneOff, s, 0.75)) {
                pushDir('whiteMark', lx + s.nx * laneOff, Y_OUT_MARK - 0.006, lz + s.nz * laneOff, 3.4, 0.012, 0.16, s.ux, s.uz);
              }
              if (!isCoveredByParallelRoad(lx - s.nx * laneOff, lz - s.nz * laneOff, s, 0.75)) {
                pushDir('whiteMark', lx - s.nx * laneOff, Y_OUT_MARK - 0.006, lz - s.nz * laneOff, 3.4, 0.012, 0.16, s.ux, s.uz);
              }
            }
          }
        } else {
          for (const es of [-1, 1]) {
            emitCleanLineRuns(s, es * (hw - 0.45), 0.14, 'whiteMark', dStart, dEnd, true);
          }
          for (let d = dStart + 1.5; d < dEnd - 1.5; d += 7.0) {
            const lx = s.a[0] + s.ux * d, lz = s.a[1] + s.uz * d;
            if (isInWater(lx, lz, 1.0) || isIntersection(lx, lz, s.ux, s.uz, 4.5) || nearCrosswalk(lx, lz, 5.2) || nearPlanRoad(lx, lz, 2.2) || isCoveredByParallelRoad(lx, lz, s, 0.75)) continue;
            pushDir('yellowMark', lx, Y_OUT_MARK - 0.006, lz, 3.4, 0.012, 0.15, s.ux, s.uz);
          }
        }
      }
    }

    // C4) 单幅主干道中央护栏（过滤 < 5 节孤立残段）+ 双臂 Y 型主路灯
    if (s.w >= 9.6 && s.len >= 22.0 && !s.hasMedianPair) {
      const railStep = 2.6;
      const nR = Math.max(1, Math.floor((s.len - 10) / railStep));
      const slots = [];
      for (let ri = 0; ri < nR; ri++) {
        const dMid = 5.0 + (ri + 0.5) * railStep;
        const rx = s.a[0] + s.ux * dMid;
        const rz = s.a[1] + s.uz * dMid;
        if (isInWater(rx, rz, 2.0) || nearOpening(rx, rz, 18.0) || isIntersection(rx, rz, s.ux, s.uz, 10.0)) continue;
        slots.push([rx, rz]);
      }
      emitGuardrailRun(slots, railStep, Y_OUT_BASE, s.ux, s.uz);

      for (let d = 14.0; d < s.len - 12.0; d += 34.0) {
        const lx = s.a[0] + s.ux * d, lz = s.a[1] + s.uz * d;
        if (isInWater(lx, lz, 2.0) || nearOpening(lx, lz, 14.0) || isIntersection(lx, lz, s.ux, s.uz, 8.0) || !canPlace(lx, lz, 8.0)) continue;
        addDoubleArmLamp(lx, lz, s.ux, s.uz, Y_OUT_BASE, 9.2);
        markPlaced(lx, lz, 4.0);
      }
    }

    // 公交站亭与单悬臂蓝牌龙门架候选
    if (s.w >= 6.8 && s.len >= 22.0 && s.dEdge <= 65.0) {
      shelterCandidates.push(s);
    }
    if (s.w >= 9.4 && s.len >= 34.0 && s.dEdge <= 48.0) {
      gantryCandidates.push(s);
    }

    // C5) 路侧平行停车泊位框 + 宽干道规范行驶车辆（严格遵守中国右侧通行与分幅单向车道方向！）
    if (enableCars && carCount < maxCars && s.w >= 8.2 && s.len >= 32.0) {
      const carColors = [0xf2f4f7, 0x313945, 0x707e8c, 0xd8dee6, 0x2f5580, 0x8e3a36, 0x456b5e];
      const kinds = ['sedan', 'suv', 'sedan', 'mini'];
      // 1) 较宽道路路缘内侧绘制规范白色平行停车泊位并紧贴路缘顺向停放（留足双向会车净宽）
      const parkCap = s.w >= 8.2 && s.len >= 34.0 && s.dEdge <= 52.0;
      let parkedSide = 0;
      if (parkCap) {
        const pPos = [s.mx + s.nx * (hw + 2.0), s.mz + s.nz * (hw + 2.0)];
        const pNeg = [s.mx - s.nx * (hw + 2.0), s.mz - s.nz * (hw + 2.0)];
        const campSide = distPtPolyEdges(pPos[0], pPos[1], boundaryPts) <= distPtPolyEdges(pNeg[0], pNeg[1], boundaryPts) ? 1 : -1;
        if (!(s.hasMedianPair && campSide === s.medianSide)) {
          parkedSide = campSide;
          const bayLat = campSide * (hw - 1.15);
          // 中国靠右通行：分幅单向路沿 -medianSide 行驶，普通双向路沿 campSide 顺向停靠
          const parkDir = s.hasMedianPair ? -s.medianSide : campSide;
          for (let d = 14.0; d < s.len - 16.0 && d < 46.0; d += 6.0) {
            const bx = s.a[0] + s.ux * d + s.nx * bayLat;
            const bz = s.a[1] + s.uz * d + s.nz * bayLat;
            if (isInWater(bx, bz, 2.0) || nearOpening(bx, bz, 12.0) || isIntersection(bx, bz, s.ux, s.uz, 10.0)) continue;
            // 白线停车框（外侧纵线 + 两端横线）
            pushDir('whiteMark', bx - s.nx * campSide * 1.05, Y_OUT_MARK - 0.006, bz - s.nz * campSide * 1.05, 5.5, 0.012, 0.11, s.ux, s.uz);
            pushDir('whiteMark', bx - s.ux * 2.75, Y_OUT_MARK - 0.006, bz - s.uz * 2.75, 0.11, 0.012, 2.1, s.ux, s.uz);
            pushDir('whiteMark', bx + s.ux * 2.75, Y_OUT_MARK - 0.006, bz + s.uz * 2.75, 0.11, 0.012, 2.1, s.ux, s.uz);
            if (carCount < maxCars && (Math.round(d) % 12 === 2)) {
              const car = createCampusCar(carColors[carCount % carColors.length], kinds[carCount % kinds.length]);
              car.position.set(bx, Y_OUT_ASPHALT, bz);
              car.rotation.y = Math.atan2(s.ux * parkDir, s.uz * parkDir);
              group.add(car);
              carCount++;
            }
          }
        }
      }

      // 2) 仅在宽城市主干道（>=9.6m 或分幅双向大道）行车道中线位置布设顺向车流，严禁在窄路中堵路或逆行！
      if (s.w >= 9.6 || s.hasMedianPair) {
        for (let d = 14.0; d < s.len - 14.0 && carCount < maxCars; d += 32.0) {
          const side = s.hasMedianPair
            ? ((carCount % 2 === 0) ? -s.medianSide : s.medianSide * 0.35)
            : ((carCount % 2 === 0) ? 1 : -1);
          const travelDir = s.hasMedianPair ? -s.medianSide : (side >= 0 ? 1 : -1);
          // 严避与同侧路侧停车泊位重叠
          if (parkedSide !== 0 && Math.sign(side) === parkedSide && d >= 10.0 && d <= 50.0) continue;
          const laneD = s.hasMedianPair ? hw * 0.26 : hw * 0.34;
          const cx = s.a[0] + s.ux * d + s.nx * side * laneD;
          const cz = s.a[1] + s.uz * d + s.nz * side * laneD;
          if (isInWater(cx, cz, 2.0) || nearOpening(cx, cz, 9.0) || isIntersection(cx, cz, s.ux, s.uz, 8.0)) continue;
          const car = createCampusCar(carColors[carCount % carColors.length], kinds[carCount % kinds.length]);
          car.position.set(cx, Y_OUT_ASPHALT, cz);
          car.rotation.y = Math.atan2(s.ux * travelDir, s.uz * travelDir);
          group.add(car);
          carCount++;
        }
      }
    }
  }

  // 布设最多 maxBusShelters 座无字合规深灰玻璃公交站亭
  const gateDistOf = (x, z) => {
    let best = Infinity;
    for (const g of gates) {
      if (!Number.isFinite(g.x) || !Number.isFinite(g.z)) continue;
      const d = Math.hypot(x - g.x, z - g.z);
      if (d < best) best = d;
    }
    return best;
  };
  // 收集校界显著拐角点，严禁公交站亭跨弯角凸出车行道！
  const sharpCorners = [];
  for (let i = 0; i < boundaryPts.length; i++) {
    const p0 = boundaryPts[(i - 1 + boundaryPts.length) % boundaryPts.length];
    const p1 = boundaryPts[i];
    const p2 = boundaryPts[(i + 1) % boundaryPts.length];
    const l1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    if (l1 < 2 || l2 < 2) continue;
    const dot = ((p1[0] - p0[0]) * (p2[0] - p1[0]) + (p1[1] - p0[1]) * (p2[1] - p1[1])) / (l1 * l2);
    if (dot < 0.86) sharpCorners.push(p1);
  }
  const nearSharpCorner = (x, z, pad = 10.5) => {
    for (let i = 0; i < sharpCorners.length; i++) {
      if (Math.hypot(x - sharpCorners[i][0], z - sharpCorners[i][1]) < pad) return true;
    }
    return false;
  };
  const inAnyApronHedge = (x, z, pad = 0.8) => {
    for (let i = 0; i < apronHedgeSites.length; i++) {
      const h = apronHedgeSites[i];
      const dx = x - h.x, dz = z - h.z;
      if (Math.abs(dx * h.ux + dz * h.uz) <= h.halfL + pad && Math.abs(dx * h.nx + dz * h.nz) <= h.halfW + pad) return true;
    }
    return false;
  };
  const shelterSpots = [];
  const isFootprintClear = (cx, cz, ux, uz, nx, nz, selfSeg) => {
    if (nearSharpCorner(cx, cz, 10.5)) return false;
    for (const dt of [-6.8, -3.4, 0, 3.4, 6.8]) {
      for (const dn of [-1.5, 0, 1.5]) {
        const px = cx + ux * dt + nx * dn;
        const pz = cz + uz * dt + nz * dn;
        if (!inBounds(px, pz, 5) || isInCampus(px, pz) || isInWater(px, pz, 2.2) || isInOutBldg(px, pz, 0.8) || isInCampusBldg(px, pz, 0.6) || isInSports(px, pz, 0.6) || inAnyApronHedge(px, pz, 0.8)) return false;
        if (nearOuterRoad(px, pz, 0.45, selfSeg.segIdx) || nearPlanRoad(px, pz, 0.8)) return false;
        // 确保站亭不侵入自身车行道沥青幅面
        if (distPtSeg(px, pz, selfSeg.a[0], selfSeg.a[1], selfSeg.b[0], selfSeg.b[1]) < selfSeg.w * 0.5 + 0.15) return false;
        for (const s2 of segs) {
          if (s2 === selfSeg) continue;
          const d2 = distPtSeg(px, pz, s2.a[0], s2.a[1], s2.b[0], s2.b[1]);
          if (d2 <= s2.w * 0.5 + 3.0) return false;
        }
      }
    }
    return true;
  };
  for (const s of shelterCandidates) {
    const hw = s.w * 0.5;
    const pPos = [s.mx + s.nx * (hw + 2.0), s.mz + s.nz * (hw + 2.0)];
    const pNeg = [s.mx - s.nx * (hw + 2.0), s.mz - s.nz * (hw + 2.0)];
    const sgn = distPtPolyEdges(pPos[0], pPos[1], boundaryPts) <= distPtPolyEdges(pNeg[0], pNeg[1], boundaryPts) ? 1 : -1;
    const ts = s.len >= 65 ? [0.22, 0.5, 0.78] : (s.len >= 38 ? [0.3, 0.7] : [0.5]);
    for (const t of ts) {
      const px = s.a[0] + (s.b[0] - s.a[0]) * t;
      const pz = s.a[1] + (s.b[1] - s.a[1]) * t;
      const sx = px + s.nx * sgn * (hw + 1.45);
      const sz = pz + s.nz * sgn * (hw + 1.45);
      if (nearOpening(sx, sz, 13.0) || isIntersection(sx, sz, s.ux, s.uz, 9.0)) continue;
      if (!isFootprintClear(sx, sz, s.ux, s.uz, s.nx, s.nz, s)) continue;
      const gd = gateDistOf(sx, sz);
      const dWall = distPtPolyEdges(sx, sz, boundaryPts);
      const score = (gd <= 85 ? gd * 0.4 : 40 + gd * 0.2) + dWall * 0.9;
      shelterSpots.push({ sx, sz, s, sgn, score });
    }
  }
  shelterSpots.sort((a, b) => a.score - b.score);
  const shelterSites = [];
  for (const sp of shelterSpots) {
    if (busShelterCount >= maxBusShelters) break;
    if (shelterSites.some((o) => Math.hypot(sp.sx - o.sx, sp.sz - o.sz) < 95.0)) continue;
    addBusShelter(sp.sx, sp.sz, sp.s.ux, sp.s.uz, -sp.s.nx * sp.sgn, -sp.s.nz * sp.sgn, Y_OUT_BASE, 12.6);
    shelterSites.push({ sx: sp.sx, sz: sp.sz, ux: sp.s.ux, uz: sp.s.uz, nx: sp.s.nx, nz: sp.s.nz });
  }

  // 布设最多 3 座大运村同款单悬臂无字蓝牌交通龙门架（优先落在主干道距各大校门 26–90m 处）
  const gantrySpots = [];
  for (const s of gantryCandidates) {
    const hw = s.w * 0.5;
    const pPos = [s.mx + s.nx * (hw + 1.5), s.mz + s.nz * (hw + 1.5)];
    const pNeg = [s.mx - s.nx * (hw + 1.5), s.mz - s.nz * (hw + 1.5)];
    const sgn = distPtPolyEdges(pPos[0], pPos[1], boundaryPts) <= distPtPolyEdges(pNeg[0], pNeg[1], boundaryPts) ? 1 : -1;
    if (s.hasMedianPair && sgn === s.medianSide) continue;
    for (const t of [0.32, 0.68]) {
      const px = s.a[0] + (s.b[0] - s.a[0]) * t + s.nx * sgn * (hw + 1.10);
      const pz = s.a[1] + (s.b[1] - s.a[1]) * t + s.nz * sgn * (hw + 1.10);
      if (!inBounds(px, pz, 8) || isInCampus(px, pz) || isInWater(px, pz, 2.0) || isInOutBldg(px, pz, 1.5)) continue;
      if (nearOpening(px, pz, 16.0) || isIntersection(px, pz, s.ux, s.uz, 12.0)) continue;
      if (!canPlace(px, pz, 8.0)) continue;
      const gd = gateDistOf(px, pz);
      gantrySpots.push({ px, pz, s, sgn, score: gd });
    }
  }
  gantrySpots.sort((a, b) => a.score - b.score);
  const placedGantries = [];
  for (const gp of gantrySpots) {
    if (gantryCount >= 3) break;
    if (placedGantries.some((o) => Math.hypot(gp.px - o[0], gp.pz - o[1]) < 130.0)) continue;
    addTrafficGantry(gp.px, gp.pz, gp.s.ux, gp.s.uz, -gp.s.nx * gp.sgn, -gp.s.nz * gp.sgn, Y_OUT_BASE);
    placedGantries.push([gp.px, gp.pz]);
  }

  // 自动退让落入公交站亭净空内的行道树、单车与细银单臂路灯（彻底消灭路灯杆穿公交站亭顶棚！）
  const inAnyShelter = (x, z, extraL = 0, extraN = 0) => {
    for (const sh of shelterSites) {
      const dx = x - sh.sx, dz = z - sh.sz;
      const lt = Math.abs(dx * sh.ux + dz * sh.uz);
      const ln = Math.abs(dx * sh.nx + dz * sh.nz);
      if (lt <= 7.6 + extraL && ln <= 2.4 + extraN) return true;
    }
    return false;
  };
  for (const lm of singleLampSpecs) {
    if (shelterSites.length && inAnyShelter(lm.x, lm.z, 1.0, 0.9)) continue;
    addSingleArmLamp(lm.x, lm.z, lm.ox, lm.oz, Y_OUT_BASE, 6.2);
  }
  // 商业街临街原木花箱（避让公交站亭，顶部修剪冬青走 hedgeStaticBkt 共享 CAMPUS_HEDGE_MAT receiveShadow=false 硬锁）
  for (const pl of arcadePlanterSpecs) {
    if (shelterSites.length && inAnyShelter(pl.x, pl.z, 1.2, 1.0)) continue;
    pushDir('charcoal',  pl.x, pl.baseY + 0.05, pl.z, 1.44, 0.10, 0.52, pl.ux, pl.uz);
    pushDir('cedarWood', pl.x, pl.baseY + 0.30, pl.z, 1.38, 0.42, 0.48, pl.ux, pl.uz);
    pushDir('charcoal',  pl.x, pl.baseY + 0.52, pl.z, 1.46, 0.05, 0.54, pl.ux, pl.uz);
    pushAlignedBox(hedgeStaticBkt, pl.x, pl.baseY + 0.50, pl.baseY + 0.90, pl.z, 1.26, 0.40, pl.ux, pl.uz, 1.2, false);
  }
  const activeCafeTables = cafeTableSpecs.filter((ct) => !(shelterSites.length && inAnyShelter(ct.x, ct.z, 1.6, 1.4)));
  if (shelterSites.length) {
    for (let i = streetTreeSpecs.length - 1; i >= 0; i--) {
      if (inAnyShelter(streetTreeSpecs[i].x, streetTreeSpecs[i].z)) streetTreeSpecs.splice(i, 1);
    }
    for (let i = soilList.length - 1; i >= 0; i--) {
      if (inAnyShelter(soilList[i][0], soilList[i][2])) soilList.splice(i, 1);
    }
    for (let i = bikes.length - 1; i >= 0; i--) {
      if (inAnyShelter(bikes[i].x, bikes[i].z)) bikes.splice(i, 1);
    }
  }

  // ========================
  // D. 统一提交世界米制静态铺装 + InstancedMesh + 校园同源 CozyTrees
  // ========================
  const graniteCurbMat = getSharedGraniteCurbMat();
  const staticLayers = [
    [graniteStaticBkt, XYL_PLAZA_GRANITE_MAT, `${prefix}_Outer_GraniteForecourts`, false, true],
    [farWalkStaticBkt, XYL_SIDEWALK_PAVER_MAT, `${prefix}_Outer_FarSidewalks`, false, true],
    [walkStaticBkt, XYL_SIDEWALK_PAVER_MAT, `${prefix}_Outer_BrickSidewalks`, false, true],
    [medianStaticBkt, XYL_PLAZA_GRANITE_MAT, `${prefix}_Outer_CentralMedians`, false, true],
    [curbStaticBkt, graniteCurbMat, `${prefix}_Outer_GraniteCurbs`, false, true],
    [hedgeStaticBkt, CAMPUS_HEDGE_MAT, `${prefix}_Outer_StreetHedges`, true, false], // receiveShadow=false 硬锁
  ];
  for (const [bkt, mat, nm, cast, recv] of staticLayers) {
    const mesh = buildStaticBucketMesh(bkt, mat, nm, { castShadow: cast, receiveShadow: recv });
    if (mesh) group.add(mesh);
  }

  const uBox = new THREE.BoxGeometry(1, 1, 1);
  const matTable = {
    tactile: [matTactile, false, true],
    asphalt: [CAMPUS_ASPHALT_MAT, false, true],
    whiteMark: [XYL_ROAD_MARKING_WHITE_MAT, false, false],
    yellowMark: [XYL_ROAD_MARKING_YELLOW_MAT, false, false],
    crossingPad: [XYL_CROSSING_PAD_MAT, false, true],
    whiteRail: [matWhiteRail, false, true],
    goldRail: [matGoldRail, false, true],
    greenPanel: [matGreenPanel, false, true],
    steel: [CAMPUS_STEEL_MAT, false, true],
    charcoal: [matCharcoal, true, true],
    lampHead: [matLampHead, false, false],
    bridgeStone: [matBridgeStone, true, true],
    shelterPanel: [matShelterPanel, false, true],
    shelterLight: [matShelterLight, false, false],
    gantryBlue: [matGantryBlue, false, true],
    cedarWood: [matCedarWood, true, true],
  };

  for (const [k, arr] of Object.entries(buckets)) {
    if (!arr.length) continue;
    const [mat, cast, recv] = matTable[k];
    const im = new THREE.InstancedMesh(uBox, mat, arr.length);
    im.name = `${prefix}_Street_${k}`;
    im.castShadow = cast;
    im.receiveShadow = recv;
    im.userData.noBuildingFade = true;
    for (let i = 0; i < arr.length; i++) {
      const [x, y, z, sx, sy, sz, rx, ry, rz] = arr[i];
      dm.position.set(x, y, z);
      dm.rotation.set(rx, ry, rz);
      dm.scale.set(sx, sy, sz);
      dm.updateMatrix();
      im.setMatrixAt(i, dm.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  }

  // 树池土芯
  if (soilList.length) {
    const im = new THREE.InstancedMesh(uBox, CAMPUS_SOIL_MAT, soilList.length);
    im.name = `${prefix}_Street_TreeSoil`;
    im.receiveShadow = true;
    im.userData.noBuildingFade = true;
    for (let i = 0; i < soilList.length; i++) {
      const [x, y, z, sx, sy, sz, ry] = soilList[i];
      dm.position.set(x, y, z);
      dm.rotation.set(0, ry, 0);
      dm.scale.set(sx, sy, sz);
      dm.updateMatrix();
      im.setMatrixAt(i, dm.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  }

  // 校内 100% 同源水彩雕塑行道树（CozyTrees）
  if (streetTreeSpecs.length) {
    const cozyStreet = createCozyTreeGroup(streetTreeSpecs, {
      season,
      name: `${prefix}_Street_CozyTrees`,
    });
    cozyStreet.group.userData.noBuildingFade = true;
    group.add(cozyStreet.group);
  }

  // 校门外翼花岗岩阻车石球
  if (ballList.length) {
    const spGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const colGeo = new THREE.CylinderGeometry(0.16, 0.21, 0.14, 10);
    const imSp = new THREE.InstancedMesh(spGeo, matStoneBall, ballList.length);
    const imCol = new THREE.InstancedMesh(colGeo, CAMPUS_CURB_GRAY_MAT, ballList.length);
    imSp.name = `${prefix}_Street_BollardSpheres`;
    imCol.name = `${prefix}_Street_BollardBases`;
    imSp.castShadow = true;
    imSp.userData.noBuildingFade = true;
    imCol.userData.noBuildingFade = true;
    for (let i = 0; i < ballList.length; i++) {
      const [bx, bz] = ballList[i];
      dm.position.set(bx, Y_OUT_BASE + 0.34, bz);
      dm.rotation.set(0, 0, 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      imSp.setMatrixAt(i, dm.matrix);
      dm.position.set(bx, Y_OUT_BASE + 0.01, bz);
      dm.updateMatrix();
      imCol.setMatrixAt(i, dm.matrix);
    }
    imSp.instanceMatrix.needsUpdate = true;
    imCol.instanceMatrix.needsUpdate = true;
    group.add(imSp, imCol);
  }

  // 大运村同款黑黄反光阻车柱（双环黄带，柱脚微沉确保花岗岩前坪/人行道均稳固落地）
  if (bollardList.length) {
    const postGeo = new THREE.CylinderGeometry(0.065, 0.072, 0.92, 10);
    const bandGeo = new THREE.CylinderGeometry(0.070, 0.070, 0.11, 10);
    const imPost = new THREE.InstancedMesh(postGeo, matCharcoal, bollardList.length);
    const imBand = new THREE.InstancedMesh(bandGeo, matBollardYellow, bollardList.length * 2);
    imPost.name = `${prefix}_Street_SafetyBollards`;
    imBand.name = `${prefix}_Street_SafetyBollardBands`;
    imPost.castShadow = true;
    imPost.userData.noBuildingFade = true;
    imBand.userData.noBuildingFade = true;
    for (let i = 0; i < bollardList.length; i++) {
      const [bx, bz] = bollardList[i];
      dm.position.set(bx, Y_OUT_BASE + 0.38, bz);
      dm.rotation.set(0, 0, 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      imPost.setMatrixAt(i, dm.matrix);
      dm.position.set(bx, Y_OUT_BASE + 0.66, bz);
      dm.updateMatrix();
      imBand.setMatrixAt(i * 2, dm.matrix);
      dm.position.set(bx, Y_OUT_BASE + 0.46, bz);
      dm.updateMatrix();
      imBand.setMatrixAt(i * 2 + 1, dm.matrix);
    }
    imPost.instanceMatrix.needsUpdate = true;
    imBand.instanceMatrix.needsUpdate = true;
    group.add(imPost, imBand);
  }

  // 商业街宽前坪精致户外小圆桌 + 双凳 + 双色水彩帆布遮阳伞（InstancedMesh 合批，零 DrawCall 膨胀）
  if (activeCafeTables.length) {
    const tTopGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.05, 12);
    const tLegGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.72, 8);
    const tBaseGeo = new THREE.CylinderGeometry(0.26, 0.28, 0.04, 10);
    const stoolGeo = new THREE.CylinderGeometry(0.18, 0.16, 0.46, 10);
    const poleGeo = new THREE.CylinderGeometry(0.028, 0.032, 2.26, 8);
    const canopyGeo = new THREE.ConeGeometry(1.18, 0.42, 8);
    const nT = activeCafeTables.length;
    const imTop = new THREE.InstancedMesh(tTopGeo, matCedarWood, nT);
    const imLeg = new THREE.InstancedMesh(tLegGeo, matCharcoal, nT);
    const imBase = new THREE.InstancedMesh(tBaseGeo, matCharcoal, nT);
    const imStool = new THREE.InstancedMesh(stoolGeo, matCedarWood, nT * 2);
    const imPole = new THREE.InstancedMesh(poleGeo, matCharcoal, nT);
    const creamList = activeCafeTables.filter((t) => t.warm);
    const terraList = activeCafeTables.filter((t) => !t.warm);
    [imTop, imLeg, imBase, imStool, imPole].forEach((m) => {
      m.castShadow = true; m.receiveShadow = true; m.userData.noBuildingFade = true;
    });
    imTop.name = `${prefix}_Street_CafeTableTops`;
    imLeg.name = `${prefix}_Street_CafeTableLegs`;
    imBase.name = `${prefix}_Street_CafeTableBases`;
    imStool.name = `${prefix}_Street_CafeStools`;
    imPole.name = `${prefix}_Street_CafeParasolPoles`;
    for (let i = 0; i < nT; i++) {
      const ct = activeCafeTables[i];
      dm.rotation.set(0, 0, 0); dm.scale.set(1, 1, 1);
      dm.position.set(ct.x, ct.baseY + 0.74, ct.z); dm.updateMatrix(); imTop.setMatrixAt(i, dm.matrix);
      dm.position.set(ct.x, ct.baseY + 0.37, ct.z); dm.updateMatrix(); imLeg.setMatrixAt(i, dm.matrix);
      dm.position.set(ct.x, ct.baseY + 0.02, ct.z); dm.updateMatrix(); imBase.setMatrixAt(i, dm.matrix);
      dm.position.set(ct.x, ct.baseY + 1.13, ct.z); dm.updateMatrix(); imPole.setMatrixAt(i, dm.matrix);
      for (let si = 0; si < 2; si++) {
        const sgn = si === 0 ? -1 : 1;
        dm.position.set(ct.x + ct.ux * sgn * 0.72, ct.baseY + 0.23, ct.z + ct.uz * sgn * 0.72);
        dm.updateMatrix();
        imStool.setMatrixAt(i * 2 + si, dm.matrix);
      }
    }
    [imTop, imLeg, imBase, imStool, imPole].forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    group.add(imTop, imLeg, imBase, imStool, imPole);
    const addCanopies = (list, mat, nm) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(canopyGeo, mat, list.length);
      im.name = nm; im.castShadow = true; im.receiveShadow = true; im.userData.noBuildingFade = true;
      for (let i = 0; i < list.length; i++) {
        dm.position.set(list[i].x, list[i].baseY + 2.34, list[i].z);
        dm.rotation.set(0, (i * 0.4), 0); dm.scale.set(1, 1, 1); dm.updateMatrix();
        im.setMatrixAt(i, dm.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
    };
    addCanopies(creamList, matParasolCream, `${prefix}_Street_CafeParasolsCream`);
    addCanopies(terraList, matParasolTerra, `${prefix}_Street_CafeParasolsTerra`);
  }

  // 共享单车整齐停放带
  if (bikes.length) {
    addCampusBikesBatch(group, bikes, { name: `${prefix}_Street_SharedBikes` });
  }

  parent.add(group);
  return { group, treePlaced, busShelterCount, carCount, bikeCount: bikes.length, gantryCount };
}
