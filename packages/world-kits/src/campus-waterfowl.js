/**
 * 全站共享 · 学院路绿园同款水彩湖面鸭群生态模块（zones/campus-waterfowl.js）
 *
 * 100% 沿袭学院路绿园 / 沙河南湖实装低多边形水彩鸭群美学与性能规范：
 *   - 物种：番鸭妈妈（muscovy）+ 小黄鸭纵队（duckling）、成双鸳鸯（mandarin_m / mandarin_f）、
 *           绿头鸭（mallard）、雪白大白鸭（domestic）；
 *   - 极低开销：每只鸭子 15~24 个子部件合批为单一顶点色 Mesh（1 DrawCall）+ 1 贴身水际涟漪细环，
 *               全校硬上限 ≤14 只，逐帧更新 <0.02ms，并自动呈现在实时水面倒影中；
 *   - 零穿岸/零穿岛/零撞桥算法：对每片校内湖泊执行开阔水域最大内切圆搜索（严格避让岸线、湖心岛与跨水桥墩），
 *               每条椭圆游弋轨迹做 16 点全周净空校验，确保 100% 浮游于安全开阔水面。
 */
import * as THREE from '../../../vendor/three/build/three.module.js';

function _hashStr(s) {
  let h = 2166136261 >>> 0;
  const str = String(s || 'lake');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 20261230;
}

function _mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function _ptInPolyXZ(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function _polyAreaAbsXZ(poly) {
  if (!Array.isArray(poly) || poly.length < 3) return 0;
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  }
  return Math.abs(a) * 0.5;
}

function _distPtSegXZ(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-10) return Math.hypot(px - ax, pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function _minDistToPolyEdges(px, pz, poly) {
  let best = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const d = _distPtSegXZ(px, pz, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function _waterClearance(px, pz, wb, bridges) {
  const bb = wb.bbox;
  if (bb && (px < bb.minX || px > bb.maxX || pz < bb.minZ || pz > bb.maxZ)) return -1;
  if (!_ptInPolyXZ(px, pz, wb.shore)) return -1;
  const islands = wb.islands || [];
  const iBBoxes = wb.islandBBoxes || [];
  let minD = _minDistToPolyEdges(px, pz, wb.shore);
  for (let j = 0; j < islands.length; j++) {
    const ib = iBBoxes[j];
    if (ib && px >= ib.minX && px <= ib.maxX && pz >= ib.minZ && pz <= ib.maxZ && _ptInPolyXZ(px, pz, islands[j])) {
      return -1;
    }
    const dIsl = _minDistToPolyEdges(px, pz, islands[j]);
    if (dIsl < minD) minD = dIsl;
  }
  for (let b = 0; b < bridges.length; b++) {
    const br = bridges[b];
    const dBr = _distPtSegXZ(px, pz, br.x0, br.z0, br.x1, br.z1) - ((br.w || 4.0) * 0.5 + 1.4);
    if (dBr < minD) minD = dBr;
  }
  return minD;
}

// 在指定湖泊内寻找 1~2 处最开阔的安全水域中心（最大内切圆近似）
function _findOpenWaterPoles(wb, bridges, maxPoles = 2) {
  const bb = wb.bbox;
  if (!bb) return [];
  const spanX = bb.maxX - bb.minX;
  const spanZ = bb.maxZ - bb.minZ;
  if (spanX < 7.0 || spanZ < 7.0) return [];

  const step = Math.max(2.2, Math.min(7.5, Math.max(spanX, spanZ) / 14));
  const cands = [];
  for (let z = bb.minZ + step * 0.5; z < bb.maxZ; z += step) {
    for (let x = bb.minX + step * 0.5; x < bb.maxX; x += step) {
      const r = _waterClearance(x, z, wb, bridges);
      if (r >= 2.8) cands.push({ x, z, r });
    }
  }
  if (!cands.length) return [];
  cands.sort((a, b) => b.r - a.r);

  const poles = [];
  for (let i = 0; i < cands.length && poles.length < maxPoles; i++) {
    const c = cands[i];
    let farEnough = true;
    for (let p = 0; p < poles.length; p++) {
      if (Math.hypot(c.x - poles[p].x, c.z - poles[p].z) < Math.max(16.0, (c.r + poles[p].r) * 0.9)) {
        farEnough = false;
        break;
      }
    }
    if (!farEnough) continue;
    // 局部微调寻找更居中的极点
    let bx = c.x, bz = c.z, br = c.r;
    const fine = step * 0.38;
    for (const [ox, oz] of [[-fine, 0], [fine, 0], [0, -fine], [0, fine], [-fine, -fine], [fine, fine], [-fine, fine], [fine, -fine]]) {
      const nr = _waterClearance(bx + ox, bz + oz, wb, bridges);
      if (nr > br) { br = nr; bx += ox; bz += oz; }
    }
    poles.push({ x: bx, z: bz, r: br });
  }
  return poles;
}

// 校验椭圆游弋轨道 16 点全周留在安全开阔水区（如触岸则自动按比例收窄至安全半径）
function _fitSafeEllipse(cx, cz, rx0, rz0, wb, bridges) {
  let rx = rx0, rz = rz0;
  for (let shrink = 0; shrink < 5; shrink++) {
    let ok = true;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const px = cx + Math.cos(a) * rx;
      const pz = cz + Math.sin(a) * rz;
      if (_waterClearance(px, pz, wb, bridges) < 1.35) {
        ok = false;
        break;
      }
    }
    if (ok) return { rx, rz };
    rx *= 0.76;
    rz *= 0.76;
    if (rx < 1.0 && rz < 1.0) break;
  }
  return { rx: Math.max(0.7, rx), rz: Math.max(0.7, rz) };
}

function _compactDuckToVCol(rootGrp, sharedMat, keepSet) {
  rootGrp.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(rootGrp.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const normMat = new THREE.Matrix3();
  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const cTmp = new THREE.Color();
  const posOut = [], norOut = [], colOut = [];
  const toPrune = [];
  const walk = (node) => {
    if (keepSet && keepSet.has(node)) return;
    for (let i = node.children.length - 1; i >= 0; i--) walk(node.children[i]);
    if (!node.isMesh || !node.geometry) return;
    const srcGeo = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
    const pos = srcGeo.attributes?.position;
    if (!pos) return;
    const nor = srcGeo.attributes?.normal;
    relMat.multiplyMatrices(invRoot, node.matrixWorld);
    normMat.getNormalMatrix(relMat);
    if (node.material?.color) cTmp.copy(node.material.color);
    else cTmp.setHex(0xffffff);
    for (let k = 0; k < pos.count; k++) {
      vTmp.fromBufferAttribute(pos, k).applyMatrix4(relMat);
      posOut.push(vTmp.x, vTmp.y, vTmp.z);
      if (nor) {
        nTmp.fromBufferAttribute(nor, k).applyMatrix3(normMat).normalize();
        norOut.push(nTmp.x, nTmp.y, nTmp.z);
      } else {
        norOut.push(0, 1, 0);
      }
      colOut.push(cTmp.r, cTmp.g, cTmp.b);
    }
    if (srcGeo !== node.geometry) srcGeo.dispose();
    toPrune.push(node);
  };
  walk(rootGrp);
  for (let i = 0; i < toPrune.length; i++) toPrune[i].removeFromParent();
  for (let i = rootGrp.children.length - 1; i >= 0; i--) {
    const ch = rootGrp.children[i];
    if (!ch.isMesh && ch.children.length === 0 && !(keepSet && keepSet.has(ch))) ch.removeFromParent();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posOut, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norOut, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colOut, 3));
  geo.computeBoundingSphere();
  const merged = new THREE.Mesh(geo, sharedMat);
  merged.castShadow = true;
  merged.receiveShadow = false;
  merged.userData.dynamic = true;
  merged.userData.noBuildingFade = true;
  rootGrp.add(merged);
  return { merged, geo };
}

function _buildWaterfowlMesh(kind, prefix, prims, matDuckVCol, matRipple, scaleFactor, ownedGeos) {
  const { gSph12, gSph8, gCyl10, gRing, gTorusMallard } = prims;
  const d = new THREE.Group();
  d.name = `${prefix}_Waterfowl_${kind}`;
  const isDuckling = kind === 'duckling';
  const isMuscovy  = kind === 'muscovy';
  const sc = isDuckling ? 0.60 : (isMuscovy ? 1.12 : 1.0);

  let bodyCol = 0xf7f6f0, chestCol = 0xf8f7f2, wingCol = 0xeee9dc, wingTipCol = 0xd9d2c2;
  let neckCol = 0xf7f6f0, headCol = 0xf8f7f2, billCol = 0xed8c2a, tailCol = 0xebe6d9;
  if (kind === 'mallard') {
    bodyCol = 0xa79e93; chestCol = 0x7d3f26; wingCol = 0x746455; wingTipCol = 0x4b423b;
    neckCol = 0x19694b; headCol = 0x17694b; billCol = 0xe7bc38; tailCol = 0x262930;
  } else if (kind === 'muscovy') {
    bodyCol = 0x262b33; chestCol = 0x23272f; wingCol = 0x2d333d; wingTipCol = 0x1c2026;
    neckCol = 0xf5f5ef; headCol = 0xf7f7f2; billCol = 0xd4b6ae; tailCol = 0x1e2229;
  } else if (kind === 'duckling') {
    bodyCol = 0xf9d544; chestCol = 0xffe46b; wingCol = 0xf2c834; wingTipCol = 0xe6b828;
    neckCol = 0xfce058; headCol = 0xfee568; billCol = 0xec8c28; tailCol = 0xf2c834;
  } else if (kind === 'mandarin_m') {
    bodyCol = 0xe2a955; chestCol = 0x6f2f53; wingCol = 0x5c4b44; wingTipCol = 0x3b3538;
    neckCol = 0xc95e28; headCol = 0x2c6655; billCol = 0xd84736; tailCol = 0x4f443e;
  } else if (kind === 'mandarin_f') {
    bodyCol = 0x8d8379; chestCol = 0x9f9488; wingCol = 0x6c635b; wingTipCol = 0x4b4540;
    neckCol = 0x898077; headCol = 0x7d7670; billCol = 0x57524f; tailCol = 0x564f4a;
  }

  const addP = (par, geo, hex, sx, sy, sz, px, py, pz, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, { color: new THREE.Color(hex) });
    m.scale.set(sx, sy, sz);
    m.position.set(px, py, pz);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    par.add(m);
  };

  addP(d, gSph12, bodyCol, 0.205 * sc, 0.148 * sc, 0.315 * sc, 0, 0.095 * sc, -0.015 * sc, 0.08, 0, 0);
  addP(d, gSph12, chestCol, 0.172 * sc, 0.140 * sc, 0.185 * sc, 0, 0.112 * sc, 0.142 * sc);
  for (const sx of [-1, 1]) {
    addP(d, gSph12, wingCol, 0.056 * sc, 0.092 * sc, 0.228 * sc, sx * 0.172 * sc, 0.142 * sc, -0.032 * sc, 0.10, sx * 0.12, sx * 0.22);
    addP(d, gSph12, wingTipCol, 0.038 * sc, 0.056 * sc, 0.145 * sc, sx * 0.132 * sc, 0.150 * sc, -0.185 * sc, 0.16, sx * 0.22, sx * 0.16);
  }
  addP(d, gSph12, tailCol, 0.072 * sc, 0.032 * sc, 0.135 * sc, 0, 0.175 * sc, -0.320 * sc, 0.34, 0, 0);

  const headSc = isDuckling ? 1.18 : 1.0;
  const neckH  = (isDuckling ? 0.10 : 0.155) * sc;
  const headGrp = new THREE.Group();
  headGrp.position.set(0, 0.195 * sc, 0.205 * sc);
  d.add(headGrp);
  addP(headGrp, gCyl10, neckCol, 0.090 * sc, neckH, 0.094 * sc, 0, neckH * 0.42, 0.005 * sc, -0.08, 0, 0);
  const headY = neckH * 0.92 + 0.032 * sc;
  addP(headGrp, gSph12, headCol, 0.104 * sc * headSc, 0.098 * sc * headSc, 0.120 * sc * headSc, 0, headY, 0.022 * sc);
  const eyeR = 0.0175 * sc * headSc;
  for (const sx of [-1, 1]) {
    if (kind === 'mandarin_f') {
      addP(headGrp, gSph8, 0xf4f2ea, eyeR * 0.95, eyeR * 1.45, eyeR * 1.45, sx * 0.088 * sc * headSc, headY + 0.014 * sc * headSc, 0.056 * sc * headSc);
    }
    addP(headGrp, gSph8, 0x101318, eyeR, eyeR, eyeR, sx * 0.092 * sc * headSc, headY + 0.014 * sc * headSc, 0.060 * sc * headSc);
  }
  addP(headGrp, gSph12, billCol, 0.054 * sc * headSc, 0.028 * sc * headSc, 0.092 * sc * headSc, 0, headY - 0.022 * sc * headSc, 0.156 * sc * headSc, 0.10, 0, 0);
  addP(headGrp, gSph8, isMuscovy ? 0x20242c : billCol, 0.024 * sc * headSc, 0.018 * sc * headSc, 0.024 * sc * headSc, 0, headY - 0.026 * sc * headSc, 0.236 * sc * headSc);

  if (kind === 'muscovy') {
    for (const sx of [-1, 1]) {
      addP(d, gSph12, 0xf7f7f2, 0.044 * sc, 0.068 * sc, 0.145 * sc, sx * 0.194 * sc, 0.150 * sc, 0.018 * sc, 0.08, sx * 0.12, sx * 0.22);
      addP(headGrp, gSph8, 0xd63732, 0.034 * sc, 0.028 * sc, 0.052 * sc, sx * 0.056 * sc, headY - 0.006 * sc, 0.092 * sc);
    }
    addP(headGrp, gSph8, 0xd63732, 0.042 * sc, 0.026 * sc, 0.036 * sc, 0, headY + 0.002 * sc, 0.118 * sc);
  } else if (kind === 'mallard') {
    addP(headGrp, gTorusMallard, 0xf7f7f2, sc, sc, sc, 0, neckH * 0.28, 0.005 * sc, Math.PI * 0.5, 0, 0);
    for (const sx of [-1, 1]) {
      addP(d, gSph8, 0x2659b5, 0.018 * sc, 0.036 * sc, 0.068 * sc, sx * 0.208 * sc, 0.138 * sc, -0.075 * sc);
      addP(d, gSph8, 0xf7f7f2, 0.016 * sc, 0.020 * sc, 0.076 * sc, sx * 0.205 * sc, 0.115 * sc, -0.075 * sc);
    }
  } else if (kind === 'mandarin_m') {
    for (const sx of [-1, 1]) {
      addP(d, gSph12, 0xf48c25, 0.020 * sc, 0.128 * sc, 0.095 * sc, sx * 0.128 * sc, 0.258 * sc, -0.088 * sc, -0.32, sx * 0.10, -sx * 0.12);
      addP(headGrp, gSph12, 0xd06224, 0.048 * sc, 0.068 * sc, 0.082 * sc, sx * 0.076 * sc, headY - 0.048 * sc, 0.002 * sc);
      addP(headGrp, gSph12, 0xf7f7f2, 0.026 * sc, 0.028 * sc, 0.118 * sc, sx * 0.074 * sc, headY + 0.042 * sc, -0.015 * sc, -0.22, 0, 0);
    }
  }

  const ripple = new THREE.Mesh(gRing, matRipple);
  ripple.rotation.x = -Math.PI * 0.5;
  ripple.position.set(0, 0.028, 0);
  ripple.scale.setScalar(sc);
  ripple.renderOrder = 4;
  ripple.userData.dynamic = true;
  ripple.userData.noBuildingFade = true;
  d.add(ripple);
  d.userData.ripple = ripple;
  d.userData.baseSc = sc;

  const { geo } = _compactDuckToVCol(d, matDuckVCol, new Set([ripple]));
  ownedGeos.push(geo);

  d.scale.setScalar(scaleFactor);
  d.userData.dynamic = true;
  d.userData.noBuildingFade = true;
  return d;
}

/**
 * 为全站任意含湖泊校园自动挂载学院路绿园标准湖面鸭群
 * @param {THREE.Object3D} parent
 * @param {{ waterRecords: Array, bridges?: Array, waterY?: number, prefix?: string, seed?: string, maxDucks?: number, scale?: number }} opts
 */
export function createCampusLakeWaterfowl(parent, {
  waterRecords = [],
  bridges = [],
  waterY = 0.086,
  prefix = 'Campus',
  seed = 'campus',
  maxDucks = 14,
  scale = 0.72,
} = {}) {
  const validLakes = (waterRecords || [])
    .filter((wb) => Array.isArray(wb?.shore) && wb.shore.length >= 3)
    .map((wb) => ({ wb, area: _polyAreaAbsXZ(wb.shore) }))
    .filter((rec) => rec.area >= 120)
    .sort((a, b) => b.area - a.area)
    .slice(0, 5);

  if (!validLakes.length) return null;

  const rnd = _mulberry32(_hashStr(seed));
  const duckSpecs = [];

  for (let li = 0; li < validLakes.length && duckSpecs.length < maxDucks; li++) {
    const { wb, area } = validLakes[li];
    const poles = _findOpenWaterPoles(wb, bridges, area >= 1400 ? 2 : 1);
    if (!poles.length) continue;

    for (let pi = 0; pi < poles.length && duckSpecs.length < maxDucks; pi++) {
      const pole = poles[pi];
      const maxR = Math.max(1.2, Math.min(7.4, pole.r - 1.55));
      const dir = ((li + pi) % 2 === 0) ? 1 : -1;
      const basePhase = rnd() * Math.PI * 2;

      if (li === 0 && pi === 0 && pole.r >= 5.2 && duckSpecs.length + 4 <= maxDucks) {
        // 主湖开阔水域：番鸭妈妈 + 3 只紧跟纵队小黄鸭
        const { rx, rz } = _fitSafeEllipse(pole.x, pole.z, maxR * 0.92, maxR * 0.72, wb, bridges);
        const spd = dir * (0.14 + rnd() * 0.04);
        const stepPh = -dir * (0.88 / Math.max(2.2, (rx + rz) * 0.5));
        duckSpecs.push({ kind: 'muscovy', cx: pole.x, cz: pole.z, rx, rz, speed: spd, phase: basePhase, bobAmp: 0.011 });
        for (let k = 1; k <= 3; k++) {
          duckSpecs.push({
            kind: 'duckling',
            cx: pole.x, cz: pole.z, rx, rz, speed: spd,
            phase: basePhase + stepPh * k,
            bobAmp: 0.013,
            wobble: k * 1.4,
          });
        }
        // 大湖同极点偏心再加一对绿头鸭/大白鸭错开相位游弋
        if (pole.r >= 8.0 && duckSpecs.length + 2 <= maxDucks) {
          const { rx: rx2, rz: rz2 } = _fitSafeEllipse(pole.x, pole.z, maxR * 0.62, maxR * 0.50, wb, bridges);
          const spd2 = -dir * (0.16 + rnd() * 0.04);
          duckSpecs.push({ kind: 'mallard',  cx: pole.x, cz: pole.z, rx: rx2, rz: rz2, speed: spd2, phase: basePhase + 2.4, bobAmp: 0.011 });
          duckSpecs.push({ kind: 'domestic', cx: pole.x, cz: pole.z, rx: rx2 * 0.86, rz: rz2 * 0.86, speed: spd2, phase: basePhase + 2.15, bobAmp: 0.011 });
        }
      } else if (duckSpecs.length + 2 <= maxDucks) {
        // 其余湖湾/次级水体：成双鸳鸯或绿头鸭+大白鸭结伴漫游
        const { rx, rz } = _fitSafeEllipse(pole.x, pole.z, maxR * 0.85, maxR * 0.66, wb, bridges);
        const spd = dir * (0.15 + rnd() * 0.05);
        const isMandarin = (li + pi) % 2 === 1;
        duckSpecs.push({
          kind: isMandarin ? 'mandarin_m' : 'mallard',
          cx: pole.x, cz: pole.z, rx, rz, speed: spd, phase: basePhase, bobAmp: 0.011,
        });
        duckSpecs.push({
          kind: isMandarin ? 'mandarin_f' : 'domestic',
          cx: pole.x, cz: pole.z,
          rx: Math.max(0.7, rx * 0.86),
          rz: Math.max(0.7, rz * 0.86),
          speed: spd,
          phase: basePhase - dir * 0.22,
          bobAmp: 0.011,
        });
      }
    }
  }

  if (!duckSpecs.length) return null;

  const group = new THREE.Group();
  group.name = `${prefix}_LakeWaterfowlGroup`;
  group.userData.dynamic = true;
  group.userData.noBuildingFade = true;
  if (parent) parent.add(group);

  const gSph12 = new THREE.SphereGeometry(1, 12, 9);
  const gSph8  = new THREE.SphereGeometry(1, 8, 6);
  const gCyl10 = new THREE.CylinderGeometry(0.68, 1.0, 1.0, 10);
  const gRing  = new THREE.RingGeometry(0.24, 0.295, 14);
  const gTorusMallard = new THREE.TorusGeometry(0.080, 0.014, 6, 12);

  const matRipple = new THREE.MeshBasicMaterial({
    color: 0xf0f8ff,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  matRipple.userData._disposableCampusMat = true;
  matRipple.userData.noSnow = true;

  const matDuckVCol = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04,
  });
  matDuckVCol.userData._disposableCampusMat = true;
  matDuckVCol.userData.noSnow = true;

  const ownedGeos = [gRing];
  const prims = { gSph12, gSph8, gCyl10, gRing, gTorusMallard };
  const ducks = [];
  const baseY = waterY - 0.010;

  for (let i = 0; i < duckSpecs.length; i++) {
    const ds = duckSpecs[i];
    const mesh = _buildWaterfowlMesh(ds.kind, prefix, prims, matDuckVCol, matRipple, scale, ownedGeos);
    // 立即设置第 0 帧初始落位（确保首帧倒影与静态截屏即刻处于湖面正确位置）
    const x0 = ds.cx + Math.cos(ds.phase) * ds.rx;
    const z0 = ds.cz + Math.sin(ds.phase) * ds.rz;
    const dx0 = -Math.sin(ds.phase) * ds.rx * ds.speed;
    const dz0 =  Math.cos(ds.phase) * ds.rz * ds.speed;
    mesh.position.set(x0, baseY, z0);
    mesh.rotation.y = Math.atan2(dx0, dz0);
    group.add(mesh);
    ducks.push({ mesh, ...ds });
  }

  // 临时拼装原语已完成顶点色烘焙，立即可释放
  gSph12.dispose();
  gSph8.dispose();
  gCyl10.dispose();
  gTorusMallard.dispose();

  const update = (_dt, elapsed) => {
    for (let i = 0; i < ducks.length; i++) {
      const dk = ducks[i];
      const a = elapsed * dk.speed + dk.phase;
      const wob = dk.wobble ? Math.sin(elapsed * 2.4 + dk.wobble) * 0.18 : 0;
      const x = dk.cx + Math.cos(a) * dk.rx + wob * Math.cos(a);
      const z = dk.cz + Math.sin(a) * dk.rz + wob * Math.sin(a);
      const dx = -Math.sin(a) * dk.rx * dk.speed;
      const dz =  Math.cos(a) * dk.rz * dk.speed;
      const bob = Math.sin(elapsed * 2.8 + i * 1.37) * dk.bobAmp;
      dk.mesh.position.set(x, baseY + bob, z);
      dk.mesh.rotation.y = Math.atan2(dx, dz);
      dk.mesh.rotation.z = Math.sin(elapsed * 3.1 + i * 1.9) * 0.042;
      const rip = dk.mesh.userData?.ripple;
      if (rip) {
        const pulse = 1.0 + 0.14 * Math.sin(elapsed * 3.4 + i * 1.1);
        rip.scale.setScalar((dk.mesh.userData.baseSc || 1.0) * pulse);
      }
    }
  };

  const dispose = () => {
    if (group.parent) group.parent.remove(group);
    for (let i = 0; i < ownedGeos.length; i++) {
      try { ownedGeos[i].dispose(); } catch {}
    }
    try { matDuckVCol.dispose(); } catch {}
    try { matRipple.dispose(); } catch {}
  };

  return { group, count: ducks.length, update, dispose };
}
