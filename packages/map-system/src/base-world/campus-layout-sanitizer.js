/**
 * 校园底盘通用几何防重合与自愈引擎（_shared/campus-layout-sanitizer.js v1.0）
 *
 * 零 Three.js 依赖（纯 2D XZ 平面计算几何），供 campus-base-world.js 运行时调用与离线普查验证共用：
 *   1. sanitizeCampusRoadsAgainstBuildings：
 *      - 自动拦截/裁切深穿实心建筑内部（非中庭孔洞、非穿行校门/连廊）的 OSM 车行道；
 *      - 仅轻擦楼角的连续道路沿外法向柔顺微推避让，不断主干路；
 *   2. sanitizeCampusSportsLayout：
 *      - 自动对齐 courtSpecs 的 padW/padD 与 w/d 字段并按比例重算标线尺寸；
 *      - 清除落入实心建筑/压占主干道的室内或越界球场/原始多边形；
 *      - 对擦边建筑的田径场执行小幅避让/微缩；对 100% 罩住露天田径场的伪实心体育场外壳做识别抑除；
 *      - 双阶段球场互叠解算（平行阵列等比收窄留 ≥0.45m 净缝 + 残余叠压冲突图贪心去重），清零球场互叠。
 */

const COURT_PROFILES = {
  basketball: { defW: 20.0, defD: 32.0, minW: 13.0, minD: 23.6, defCW: 15.0, defCL: 28.0, padMarginW: 1.5, padMarginD: 2.2 },
  tennis:     { defW: 16.5, defD: 30.0, minW: 11.6, minD: 22.4, defCW: 10.97, defCL: 23.77, padMarginW: 2.0, padMarginD: 2.8 },
  volleyball: { defW: 15.0, defD: 25.0, minW: 10.2, minD: 18.2, defCW: 9.0,  defCL: 18.0, padMarginW: 1.8, padMarginD: 2.2 },
  football:   { defW: 28.0, defD: 46.0, minW: 17.0, minD: 26.0, defCW: 24.0, defCL: 40.0, padMarginW: 3.0, padMarginD: 4.4 },
};

const GATE_OR_BRIDGE_RE = /门|拱|牌坊|门楼|天桥|连廊|过街|门洞|门厅|大门/;
const STADIUM_WRAPPER_NAME_RE = /体育场|田径场|操场|运动场|体育中心|思群广场/;

function round1(v) { return Math.round(v * 10) / 10; }
function floor2Step(v) { return Math.floor(v * 5 + 1e-6) / 5; } // 0.2m downward quantization (never grows back into overlap)

function polyBBox(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0], z = pts[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) * 0.5, cz: (minZ + maxZ) * 0.5 };
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(a) * 0.5;
}

function bboxOverlap(a, b, pad = 0) {
  return !(a.maxX + pad < b.minX || b.maxX + pad < a.minX || a.maxZ + pad < b.minZ || b.maxZ + pad < a.minZ);
}

function ptInPoly(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], zi = pts[i][1];
    const xj = pts[j][0], zj = pts[j][1];
    if (((zi > pz) !== (zj > pz)) && (px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function ptInPolyWithHoles(px, pz, pts, holes) {
  if (!ptInPoly(px, pz, pts)) return false;
  if (holes && holes.length) {
    for (let i = 0; i < holes.length; i++) {
      if (holes[i]?.length >= 3 && ptInPoly(px, pz, holes[i])) return false;
    }
  }
  return true;
}

function distPtSegInfo(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = lenSq > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / lenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + dx * t, qz = az + dz * t;
  const ex = px - qx, ez = pz - qz;
  return { d2: ex * ex + ez * ez, qx, qz };
}

function nearestPolyEdgeInfo(px, pz, pts, holes) {
  let bestD2 = Infinity, bestQx = px, bestQz = pz;
  const checkRing = (ring) => {
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const info = distPtSegInfo(px, pz, a[0], a[1], b[0], b[1]);
      if (info.d2 < bestD2) {
        bestD2 = info.d2;
        bestQx = info.qx;
        bestQz = info.qz;
      }
    }
  };
  checkRing(pts);
  if (holes && holes.length) {
    for (let i = 0; i < holes.length; i++) {
      if (holes[i]?.length >= 3) checkRing(holes[i]);
    }
  }
  return { dist: Math.sqrt(bestD2), qx: bestQx, qz: bestQz };
}

function obbPts(cx, cz, w, d, rotY = 0) {
  const hw = w * 0.5, hd = d * 0.5;
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
}

function capsulePts(cx, cz, outerW, outerD, outerR, rotY = 0) {
  const r = Math.min(outerW * 0.5, outerR || outerW * 0.5);
  const hs = Math.max(0, outerD * 0.5 - r);
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const local = [];
  for (let i = 0; i <= 8; i++) {
    const a = -Math.PI + (i / 8) * Math.PI;
    local.push([Math.cos(a) * r, -hs + Math.sin(a) * r]);
  }
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    local.push([Math.cos(a) * r, hs + Math.sin(a) * r]);
  }
  return local.map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
}

function ptInCapsule(px, pz, st, pad = 0) {
  const hw = (st.outerW || 94) * 0.5, hd = (st.outerD || 173) * 0.5;
  const cornerR = Math.min(hw, st.outerR || hw * 0.92);
  const c = Math.cos(st.rotY || 0), s = Math.sin(st.rotY || 0);
  const dx = px - st.cx, dz = pz - st.cz;
  const lx = Math.abs(dx * c - dz * s);
  const lz = Math.abs(dx * s + dz * c);
  if (lx > hw + pad || lz > hd + pad) return false;
  const straightHalf = Math.max(0, hd - cornerR);
  const innerW = Math.max(0, hw - cornerR);
  if (lz <= straightHalf || lx <= innerW) return true;
  const cxC = lx - innerW, czC = lz - straightHalf;
  return cxC * cxC + czC * czC <= (cornerR + pad) * (cornerR + pad);
}

function approxOverlapAreaPoly(ptsA, bbA, ptsB, bbB, holesB = null, step = 1.6) {
  if (!bboxOverlap(bbA, bbB, 0)) return 0;
  const x0 = Math.max(bbA.minX, bbB.minX), x1 = Math.min(bbA.maxX, bbB.maxX);
  const z0 = Math.max(bbA.minZ, bbB.minZ), z1 = Math.min(bbA.maxZ, bbB.maxZ);
  if (x1 <= x0 || z1 <= z0) return 0;
  const s = Math.max(0.8, Math.min(step, (x1 - x0) / 4, (z1 - z0) / 4));
  let hits = 0;
  for (let x = x0 + s * 0.5; x < x1; x += s) {
    for (let z = z0 + s * 0.5; z < z1; z += s) {
      if (ptInPoly(x, z, ptsA) && ptInPolyWithHoles(x, z, ptsB, holesB)) hits++;
    }
  }
  return hits * s * s;
}

function obbSATOverlap(ptsA, ptsB) {
  const polys = [ptsA, ptsB];
  for (let p = 0; p < 2; p++) {
    const poly = polys[p];
    for (let i = 0; i < 2; i++) {
      const ax = poly[i + 1][0] - poly[i][0];
      const az = poly[i + 1][1] - poly[i][1];
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (let k = 0; k < 4; k++) {
        const va = ptsA[k][0] * ax + ptsA[k][1] * az;
        if (va < minA) minA = va;
        if (va > maxA) maxA = va;
        const vb = ptsB[k][0] * ax + ptsB[k][1] * az;
        if (vb < minB) minB = vb;
        if (vb > maxB) maxB = vb;
      }
      if (maxA <= minB + 1e-4 || maxB <= minA + 1e-4) return false;
    }
  }
  return true;
}

function polylineLen(pts) {
  let L = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  }
  return L;
}

function resamplePolyline(pts, step = 1.0) {
  const out = [];
  if (!pts || pts.length < 2) return out;
  out.push([pts[0][0], pts[0][1]]);
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1];
    const bx = pts[i + 1][0], bz = pts[i + 1][1];
    const seg = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(seg / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  return out;
}

function simplifyDP(pts, eps = 0.25) {
  if (pts.length <= 2) return pts;
  let maxD = 0, idx = 0;
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.sqrt(distPtSegInfo(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]).d2);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const left = simplifyDP(pts.slice(0, idx + 1), eps);
    const right = simplifyDP(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

function buildRoadSegList(roads) {
  const segs = [];
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    const pts = r?.pts;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(2.2, (Number(r.width) || 6.5) * 0.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.2) continue;
      segs.push({
        ax: a[0], az: a[1], bx: b[0], bz: b[1], len, hw,
        minX: Math.min(a[0], b[0]) - hw, maxX: Math.max(a[0], b[0]) + hw,
        minZ: Math.min(a[1], b[1]) - hw, maxZ: Math.max(a[1], b[1]) + hw,
      });
    }
  }
  return segs;
}

function computeRoadPenetrationInPoly(pts, bb, roadSegs) {
  let centerLen = 0;
  let asphaltHits = 0;
  let nearestRx = 0, nearestRz = 0, nearestDistSq = Infinity;
  const cx = bb.cx, cz = bb.cz;

  for (let i = 0; i < roadSegs.length; i++) {
    const s = roadSegs[i];
    if (s.maxX < bb.minX || s.minX > bb.maxX || s.maxZ < bb.minZ || s.minZ > bb.maxZ) continue;
    const n = Math.max(2, Math.ceil(s.len / 1.5));
    const ds = s.len / n;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = s.ax + (s.bx - s.ax) * t;
      const z = s.az + (s.bz - s.az) * t;
      if (x >= bb.minX && x <= bb.maxX && z >= bb.minZ && z <= bb.maxZ && ptInPoly(x, z, pts)) {
        centerLen += ds;
        const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
        if (d2 < nearestDistSq) { nearestDistSq = d2; nearestRx = x; nearestRz = z; }
      }
    }
  }
  // Also check asphalt edge coverage when centerline runs right next to the court
  if (centerLen < 2.0) {
    const x0 = bb.minX, x1 = bb.maxX, z0 = bb.minZ, z1 = bb.maxZ;
    const cand = [];
    for (let i = 0; i < roadSegs.length; i++) {
      const s = roadSegs[i];
      if (!(s.maxX < x0 || s.minX > x1 || s.maxZ < z0 || s.minZ > z1)) cand.push(s);
    }
    if (cand.length > 0) {
      let total = 0;
      const step = 2.0;
      for (let x = x0 + 1.0; x < x1; x += step) {
        for (let z = z0 + 1.0; z < z1; z += step) {
          if (!ptInPoly(x, z, pts)) continue;
          total++;
          for (let ci = 0; ci < cand.length; ci++) {
            const s = cand[ci];
            if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
            const info = distPtSegInfo(x, z, s.ax, s.az, s.bx, s.bz);
            if (info.d2 <= (s.hw - 0.35) * (s.hw - 0.35)) {
              asphaltHits++;
              const d2 = (info.qx - cx) * (info.qx - cx) + (info.qz - cz) * (info.qz - cz);
              if (d2 < nearestDistSq) { nearestDistSq = d2; nearestRx = info.qx; nearestRz = info.qz; }
              break;
            }
          }
        }
      }
      return {
        centerLen,
        asphaltFrac: total > 0 ? asphaltHits / total : 0,
        nearestRx, nearestRz, hasHit: nearestDistSq < Infinity,
      };
    }
  }
  return { centerLen, asphaltFrac: 0, nearestRx, nearestRz, hasHit: nearestDistSq < Infinity };
}

/**
 * 1) 车行道 vs 实心建筑冲突自愈
 *    - 尊重建筑中庭孔洞 (b.holes) 与穿行校门/连廊 (walkthroughGateIds / 短跨越校门)；
 *    - 浅擦边 (maxDepth < 1.7m 且非死端入楼) 沿建筑外法向微推避让，保持路网连续；
 *    - 深穿实心楼体 (maxDepth >= 1.7m 或端点埋入楼内) 精准裁切掉楼内埋线段并在楼外 1.1m 净距收口，丢弃孤立短残桩。
 */
export function sanitizeCampusRoadsAgainstBuildings(roads, buildings, {
  walkthroughGateIds = null,
  excludedIds = null,
  suppressedBldgIds = null,
} = {}) {
  if (!Array.isArray(roads) || !roads.length || !Array.isArray(buildings) || !buildings.length) {
    return { roads: roads || [], stats: { clippedRoads: 0, nudgedRoads: 0, droppedRoads: 0 } };
  }
  const wgSet = walkthroughGateIds instanceof Set ? walkthroughGateIds : new Set(walkthroughGateIds || []);
  const exSet = excludedIds instanceof Set ? excludedIds : new Set(excludedIds || []);
  const spSet = suppressedBldgIds instanceof Set ? suppressedBldgIds : new Set(suppressedBldgIds || []);

  const solidBldgs = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !Array.isArray(b.polyPts) || b.polyPts.length < 3) continue;
    if (exSet.has(b.id) || (b.origId && exSet.has(b.origId))) continue;
    if (spSet.has(b.id) || (b.origId && spSet.has(b.origId))) continue;
    if (wgSet.has(b.id) || (b.origId && wgSet.has(b.origId)) || b.isGate) continue;
    const bb = polyBBox(b.polyPts);
    const area = Number.isFinite(b.area) && b.area > 0 ? b.area : polyArea(b.polyPts);
    solidBldgs.push({
      b,
      pts: b.polyPts,
      holes: b.holes || null,
      bb,
      area,
      isGateLike: GATE_OR_BRIDGE_RE.test(b.name || '') || area < 260,
    });
  }
  if (!solidBldgs.length) {
    return { roads, stats: { clippedRoads: 0, nudgedRoads: 0, droppedRoads: 0 } };
  }

  const ptInAnySolid = (x, z, skipIdx = -1) => {
    for (let i = 0; i < solidBldgs.length; i++) {
      if (i === skipIdx) continue;
      const sb = solidBldgs[i];
      if (x < sb.bb.minX || x > sb.bb.maxX || z < sb.bb.minZ || z > sb.bb.maxZ) continue;
      if (ptInPolyWithHoles(x, z, sb.pts, sb.holes)) return i;
    }
    return -1;
  };

  const outRoads = [];
  let clippedRoads = 0, nudgedRoads = 0, droppedRoads = 0;

  // Build quick other-road endpoint reference for keeping valid short exterior connectors
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    if (!Array.isArray(r?.pts) || r.pts.length < 2) continue;
    const rbb = polyBBox(r.pts);
    const cand = [];
    for (let bi = 0; bi < solidBldgs.length; bi++) {
      if (bboxOverlap(rbb, solidBldgs[bi].bb, 0.5)) cand.push(bi);
    }
    if (!cand.length) {
      outRoads.push(r);
      continue;
    }

    // Fast pre-check at 1.2m spacing
    const dense = resamplePolyline(r.pts, 1.0);
    const hitBldgIdx = new Int32Array(dense.length).fill(-1);
    let anyHit = false;
    for (let k = 0; k < dense.length; k++) {
      const x = dense[k][0], z = dense[k][1];
      for (let ci = 0; ci < cand.length; ci++) {
        const bi = cand[ci];
        const sb = solidBldgs[bi];
        if (x < sb.bb.minX || x > sb.bb.maxX || z < sb.bb.minZ || z > sb.bb.maxZ) continue;
        if (ptInPolyWithHoles(x, z, sb.pts, sb.holes)) {
          hitBldgIdx[k] = bi;
          anyHit = true;
          break;
        }
      }
    }
    if (!anyHit) {
      outRoads.push(r);
      continue;
    }

    // Identify contiguous inside-building runs
    const cutMask = new Uint8Array(dense.length);
    const nudgedPts = dense.map((p) => [p[0], p[1]]);
    let didClip = false, didNudge = false;

    let k = 0;
    while (k < dense.length) {
      if (hitBldgIdx[k] < 0) { k++; continue; }
      const bi = hitBldgIdx[k];
      const start = k;
      while (k < dense.length && hitBldgIdx[k] >= 0) k++;
      const end = k - 1;
      const runLen = (end - start) * 1.0;
      const sb = solidBldgs[bi];
      const touchesStart = start <= 1;
      const touchesEnd = end >= dense.length - 2;

      // Preserve short crossings through explicit gates/skybridges or tiny gatehouses when road continues outside both sides
      if (sb.isGateLike && !touchesStart && !touchesEnd && runLen <= 20.0 && start >= 12 && (dense.length - 1 - end) >= 12) {
        continue;
      }

      // Compute max penetration depth inside building
      let maxDepth = 0;
      for (let m = start; m <= end; m++) {
        const mBi = hitBldgIdx[m];
        const info = nearestPolyEdgeInfo(dense[m][0], dense[m][1], solidBldgs[mBi].pts, solidBldgs[mBi].holes);
        if (info.dist > maxDepth) maxDepth = info.dist;
      }

      // Case 1: Shallow edge graze on a continuous road -> push outward cleanly instead of breaking road!
      if (!touchesStart && !touchesEnd && maxDepth < 1.75 && runLen <= 32.0) {
        let canNudgeAll = true;
        const proposed = [];
        const padMargin = 1.65;
        for (let m = start; m <= end; m++) {
          const mBi = hitBldgIdx[m];
          const msb = solidBldgs[mBi];
          const px = dense[m][0], pz = dense[m][1];
          const info = nearestPolyEdgeInfo(px, pz, msb.pts, msb.holes);
          let vx = info.qx - px, vz = info.qz - pz;
          const vl = Math.hypot(vx, vz);
          if (vl < 1e-4) {
            vx = px - msb.bb.cx;
            vz = pz - msb.bb.cz;
          }
          const vlen = Math.hypot(vx, vz) || 1;
          const nx = info.qx + (vx / vlen) * padMargin;
          const nz = info.qz + (vz / vlen) * padMargin;
          if (ptInAnySolid(nx, nz) >= 0) {
            canNudgeAll = false;
            break;
          }
          proposed.push([m, nx, nz]);
        }
        if (canNudgeAll && proposed.length) {
          for (const [m, nx, nz] of proposed) {
            nudgedPts[m] = [nx, nz];
          }
          // Smooth 3 transition samples on both sides to avoid kinks
          for (const side of [-1, 1]) {
            const anchor = side < 0 ? start : end;
            const ddx = nudgedPts[anchor][0] - dense[anchor][0];
            const ddz = nudgedPts[anchor][1] - dense[anchor][1];
            for (let step = 1; step <= 3; step++) {
              const idx = anchor + side * step;
              if (idx <= 0 || idx >= dense.length - 1 || hitBldgIdx[idx] >= 0) break;
              const w = 1 - step / 4;
              const tx = dense[idx][0] + ddx * w, tz = dense[idx][1] + ddz * w;
              if (ptInAnySolid(tx, tz) < 0) nudgedPts[idx] = [tx, tz];
            }
          }
          didNudge = true;
          continue;
        }
      }

      // Case 2: Deep penetration or dead-end buried inside building -> clip out with 1.0m exterior wall setback!
      const setbackSamples = 1; // ~1.0m clearance outside wall
      const cutA = Math.max(0, start - setbackSamples);
      const cutB = Math.min(dense.length - 1, end + setbackSamples);
      for (let m = cutA; m <= cutB; m++) cutMask[m] = 1;
      didClip = true;
    }

    if (!didClip && !didNudge) {
      outRoads.push(r);
      continue;
    }
    if (!didClip && didNudge) {
      const simp = simplifyDP(nudgedPts, 0.18).map(([x, z]) => [round1(x), round1(z)]);
      let stillHits = false;
      const checkDense = resamplePolyline(simp, 1.5);
      for (let m = 0; m < checkDense.length; m++) {
        const px = checkDense[m][0], pz = checkDense[m][1];
        for (let ci = 0; ci < cand.length; ci++) {
          const sb = solidBldgs[cand[ci]];
          if (px >= sb.bb.minX && px <= sb.bb.maxX && pz >= sb.bb.minZ && pz <= sb.bb.maxZ && ptInPolyWithHoles(px, pz, sb.pts, sb.holes)) {
            stillHits = true; break;
          }
        }
        if (stillHits) break;
      }
      if (!stillHits) {
        nudgedRoads++;
        outRoads.push({ ...r, pts: simp });
        continue;
      }
      // Fall back to clipping any remaining inside runs on dense
      for (let m = 0; m < dense.length; m++) {
        if (hitBldgIdx[m] >= 0) {
          const a = Math.max(0, m - 1), b = Math.min(dense.length - 1, m + 1);
          for (let q = a; q <= b; q++) cutMask[q] = 1;
        }
      }
      didClip = true;
      didNudge = false;
    }

    // Extract surviving exterior segments (keep nudgedPts for any shallow-graze run that wasn't clipped!)
    const srcPts = didNudge ? nudgedPts : dense;
    const pieces = [];
    let cur = [];
    for (let m = 0; m < srcPts.length; m++) {
      if (!cutMask[m]) {
        cur.push(srcPts[m]);
      } else if (cur.length >= 2) {
        pieces.push(cur);
        cur = [];
      } else {
        cur = [];
      }
    }
    if (cur.length >= 2) pieces.push(cur);

    const kept = [];
    for (let pi = 0; pi < pieces.length; pi++) {
      // Keep tight simplification so chord never re-enters a concave building wall
      const p = simplifyDP(pieces[pi], 0.14);
      if (p.length < 2) continue;
      const len = polylineLen(p);
      // Drop short stubs clipped against a building wall (< 7.5m)
      if (len < 7.5) continue;
      kept.push(p.map(([x, z]) => [round1(x), round1(z)]));
    }

    if (!kept.length) {
      droppedRoads++;
    } else {
      clippedRoads++;
      for (let ki = 0; ki < kept.length; ki++) {
        outRoads.push({
          ...r,
          id: kept.length === 1 ? r.id : `${r.id}_bc${ki}`,
          pts: kept[ki],
        });
      }
    }
  }

  return { roads: outRoads, stats: { clippedRoads, nudgedRoads, droppedRoads } };
}

function deriveCourtLines(kind, padW, padD, orig = null) {
  const prof = COURT_PROFILES[kind] || COURT_PROFILES.basketball;
  const w = Math.max(prof.minW, floor2Step(padW));
  const d = Math.max(prof.minD, floor2Step(padD));
  if (kind === 'football') {
    const pitchW = floor2Step(Math.max(13.5, Math.min(Number.isFinite(orig?.pitchW) ? orig.pitchW : (w - prof.padMarginW), w - 2.4)));
    const pitchL = floor2Step(Math.max(21.0, Math.min(Number.isFinite(orig?.pitchL) ? orig.pitchL : (d - prof.padMarginD), d - 3.6)));
    return { padW: w, padD: d, pitchW, pitchL };
  }
  const maxCW = Math.max(prof.minW - prof.padMarginW, w - prof.padMarginW);
  const maxCL = Math.max(prof.minD - prof.padMarginD, d - prof.padMarginD);
  const rawCW = Number.isFinite(orig?.courtW) ? orig.courtW : prof.defCW;
  const rawCL = Number.isFinite(orig?.courtL) ? orig.courtL : prof.defCL;
  const sc = Math.min(1.0, maxCW / Math.max(1, rawCW), maxCL / Math.max(1, rawCL));
  const courtW = floor2Step(Math.min(maxCW, rawCW * sc));
  const courtL = floor2Step(Math.min(maxCL, rawCL * sc));
  return { padW: w, padD: d, courtW, courtL };
}

/**
 * 1b) 清除误穿田径场内部的 OSM 道路（典型如 OSM 把 400m 操场跑道误标成 highway=service/living_street）
 */
export function sanitizeCampusRoadsAgainstStadiums(roads, stadiumSpecs) {
  if (!Array.isArray(roads) || !roads.length || !Array.isArray(stadiumSpecs) || !stadiumSpecs.length) {
    return { roads: roads || [], stats: { clippedStadiumRoads: 0, droppedStadiumRoads: 0 } };
  }
  const stRecs = stadiumSpecs.map((st) => {
    const ow = st.outerW || 94, od = st.outerD || 173, or = st.outerR || ow * 0.48;
    const pts = capsulePts(st.cx, st.cz, ow, od, or, st.rotY || 0);
    return { st, pts, bb: polyBBox(pts) };
  });

  const outRoads = [];
  let clippedStadiumRoads = 0, droppedStadiumRoads = 0;

  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    if (!Array.isArray(r?.pts) || r.pts.length < 2) continue;
    const rbb = polyBBox(r.pts);
    const cand = [];
    for (let si = 0; si < stRecs.length; si++) {
      if (bboxOverlap(rbb, stRecs[si].bb, 0.5)) cand.push(stRecs[si]);
    }
    if (!cand.length) { outRoads.push(r); continue; }

    const dense = resamplePolyline(r.pts, 1.0);
    const inMask = new Uint8Array(dense.length);
    let inCount = 0;
    for (let k = 0; k < dense.length; k++) {
      const px = dense[k][0], pz = dense[k][1];
      for (let ci = 0; ci < cand.length; ci++) {
        if (ptInCapsule(px, pz, cand[ci].st, -0.4)) {
          inMask[k] = 1;
          inCount++;
          break;
        }
      }
    }
    // 只有明显穿入田径场（>=6m 或 名字本身标为跑道/操场）才裁切，不误伤外侧擦边路
    const isTrackNamed = /跑道|操场|田径/.test(r.name || '');
    if (inCount < 6 && !(isTrackNamed && inCount >= 3)) {
      outRoads.push(r);
      continue;
    }

    // 标为操场跑道或 >=60% 位于田径场内部：整条废弃
    if (isTrackNamed || inCount / Math.max(1, dense.length) >= 0.60) {
      droppedStadiumRoads++;
      continue;
    }

    // 裁掉田径场内部段落，保留场外有效路段
    const cutMask = new Uint8Array(dense.length);
    for (let k = 0; k < dense.length; k++) {
      if (inMask[k]) {
        const a = Math.max(0, k - 1), b = Math.min(dense.length - 1, k + 1);
        for (let q = a; q <= b; q++) cutMask[q] = 1;
      }
    }
    const pieces = [];
    let cur = [];
    for (let k = 0; k < dense.length; k++) {
      if (!cutMask[k]) cur.push(dense[k]);
      else { if (cur.length >= 2) pieces.push(cur); cur = []; }
    }
    if (cur.length >= 2) pieces.push(cur);

    const kept = [];
    for (const p of pieces) {
      const sp = simplifyDP(p, 0.25);
      if (sp.length >= 2 && polylineLen(sp) >= 8.0) {
        kept.push(sp.map(([x, z]) => [round1(x), round1(z)]));
      }
    }
    if (!kept.length) {
      droppedStadiumRoads++;
    } else {
      clippedStadiumRoads++;
      for (let ki = 0; ki < kept.length; ki++) {
        outRoads.push({ ...r, id: kept.length === 1 ? r.id : `${r.id}_sc${ki}`, pts: kept[ki] });
      }
    }
  }
  return { roads: outRoads, stats: { clippedStadiumRoads, droppedStadiumRoads } };
}

/**
 * 2) 运动场馆与球场全量防重合自愈
 *    - 同步处理 stadiumSpecs、courtSpecs 与未升级 raw sportsFields；
 *    - 返回可直接供 campus-base-world.js 渲染与树/绿地/人行道避让使用的纯净布局。
 */
export function sanitizeCampusSportsLayout(plan, buildings, roads, { excludedIds = null } = {}) {
  const exSet = excludedIds instanceof Set ? excludedIds : new Set(excludedIds || []);
  const upgradedSet = new Set(plan?.upgradedSportsIds || []);
  const roadSegs = buildRoadSegList(roads || []);

  const allBldgs = [];
  for (let i = 0; i < (buildings || []).length; i++) {
    const b = buildings[i];
    if (!b || !Array.isArray(b.polyPts) || b.polyPts.length < 3) continue;
    if (exSet.has(b.id) || (b.origId && exSet.has(b.origId))) continue;
    const bb = polyBBox(b.polyPts);
    const area = Number.isFinite(b.area) && b.area > 0 ? b.area : polyArea(b.polyPts);
    allBldgs.push({ b, pts: b.polyPts, holes: b.holes || null, bb, area });
  }

  // Step 2.0: 识别 100% 实心罩住露天田径场的 OSM building=stadium 伪外壳（无孔洞、>=4000m2、sports 类或体育场名）
  const suppressedStadiumBldgIds = new Set();
  const rawStadiums = Array.isArray(plan?.stadiumSpecs) ? plan.stadiumSpecs : [];
  for (let i = 0; i < rawStadiums.length; i++) {
    const st = rawStadiums[i];
    const outerW = st.outerW || 94, outerD = st.outerD || 173, outerR = st.outerR || outerW * 0.48;
    const stPoly = capsulePts(st.cx, st.cz, outerW, outerD, outerR, st.rotY || 0);
    const stBB = polyBBox(stPoly);
    const stArea = polyArea(stPoly);
    for (let bi = 0; bi < allBldgs.length; bi++) {
      const rec = allBldgs[bi];
      if (rec.holes?.length || rec.area < 4000) continue;
      if (rec.b.category !== 'sports' && !STADIUM_WRAPPER_NAME_RE.test(rec.b.name || '')) continue;
      if (!bboxOverlap(stBB, rec.bb)) continue;
      const ov = approxOverlapAreaPoly(stPoly, stBB, rec.pts, rec.bb, null, 2.5);
      if (ov / Math.max(1, stArea) >= 0.65) {
        suppressedStadiumBldgIds.add(rec.b.id);
      }
    }
  }

  const solidBldgs = allBldgs.filter((r) => !suppressedStadiumBldgIds.has(r.b.id));

  const calcPolyBldgOverlap = (pts, bb, step = 1.6) => {
    let totalOv = 0, rx = 0, rz = 0;
    for (let bi = 0; bi < solidBldgs.length; bi++) {
      const rec = solidBldgs[bi];
      if (!bboxOverlap(bb, rec.bb)) continue;
      const ov = approxOverlapAreaPoly(pts, bb, rec.pts, rec.bb, rec.holes, step);
      if (ov > 0) {
        totalOv += ov;
        rx += (bb.cx - rec.bb.cx) * ov;
        rz += (bb.cz - rec.bb.cz) * ov;
      }
    }
    return { ov: totalOv, rx, rz };
  };

  // Step 2.1: 田径场去重 + 建筑擦边微移/微缩自愈
  const keptStadiums = [];
  let stadiumsAdjusted = 0, stadiumsDropped = 0;
  for (let i = 0; i < rawStadiums.length; i++) {
    const st0 = rawStadiums[i];
    const ow0 = st0.outerW || 94, od0 = st0.outerD || 173, or0 = st0.outerR || ow0 * 0.48;
    const poly0 = capsulePts(st0.cx, st0.cz, ow0, od0, or0, st0.rotY || 0);
    const bb0 = polyBBox(poly0);
    const area0 = polyArea(poly0);

    // 去重重叠田径场
    let dupSt = false;
    for (let ki = 0; ki < keptStadiums.length; ki++) {
      const ks = keptStadiums[ki];
      const ov = approxOverlapAreaPoly(poly0, bb0, ks._pts, ks._bb, null, 2.5);
      if (ov >= Math.min(area0, ks._area) * 0.15) { dupSt = true; break; }
    }
    if (dupSt) { stadiumsDropped++; continue; }

    const bInfo0 = calcPolyBldgOverlap(poly0, bb0, 2.0);
    if (bInfo0.ov < 25) {
      keptStadiums.push({ ...st0, _pts: poly0, _bb: bb0, _area: area0 });
      continue;
    }

    // 尝试沿推离重叠建筑的方向小幅微移（<=12m）与等比微缩（0.84~1.00）
    const rLen = Math.hypot(bInfo0.rx, bInfo0.rz) || 1;
    const baseUx = bInfo0.rx / rLen, baseUz = bInfo0.rz / rLen;
    const baseAng = Math.atan2(baseUz, baseUx);
    const road0 = computeRoadPenetrationInPoly(poly0, bb0, roadSegs);

    let best = { st: st0, pts: poly0, bb: bb0, area: area0, ov: bInfo0.ov, score: bInfo0.ov * 10 };
    const angOffsets = [0, 0.5, -0.5, 1.05, -1.05, 1.6, -1.6];
    const shifts = [0, 3, 6, 9, 12, 16];
    const scales = [1.0, 0.96, 0.92, 0.88, 0.84, 0.80];

    for (const sc of scales) {
      for (const sh of shifts) {
        const dirs = sh === 0 ? [0] : angOffsets;
        for (const da of dirs) {
          const ang = baseAng + da;
          const ncx = round1(st0.cx + Math.cos(ang) * sh);
          const ncz = round1(st0.cz + Math.sin(ang) * sh);
          const now = round1(ow0 * sc);
          const nod = round1(od0 * sc);
          const nor = round1(Math.min(now * 0.48, or0 * sc));
          const nPoly = capsulePts(ncx, ncz, now, nod, nor, st0.rotY || 0);
          const nBB = polyBBox(nPoly);
          const nB = calcPolyBldgOverlap(nPoly, nBB, 2.2);
          if (nB.ov >= best.ov && nB.ov >= 25) continue;
          const nRoad = computeRoadPenetrationInPoly(nPoly, nBB, roadSegs);
          const roadPenalty = Math.max(0, nRoad.centerLen - road0.centerLen) * 25;
          const score = nB.ov * 10 + roadPenalty + sh * 3.5 + (1 - sc) * 260;
          if (score < best.score) {
            const tw0 = st0.trackW || (od0 >= 150 ? 9.8 : 6.4);
            const nTw = round1(Math.max(5.8, tw0 * Math.max(0.86, sc)));
            const pw0 = st0.pitchW || Math.max(20, ow0 - tw0 * 2 - 12);
            const pl0 = st0.pitchL || Math.max(30, od0 - tw0 * 2 - 42);
            best = {
              st: {
                ...st0,
                cx: ncx, cz: ncz,
                outerW: now, outerD: nod, outerR: nor,
                trackW: nTw,
                pitchW: round1(Math.max(18, Math.min(now - nTw * 2 - 8, pw0 * sc))),
                pitchL: round1(Math.max(26, Math.min(nod - nTw * 2 - 28, pl0 * sc))),
              },
              pts: nPoly, bb: nBB, area: polyArea(nPoly), ov: nB.ov, score,
            };
          }
        }
      }
    }

    // 极端情形：仍深埋实心非体育场建筑 >= 25% 面积或 >= 800m2 严重穿楼则放弃该伪田径场
    if (best.ov >= best.area * 0.25 || best.ov >= 800) {
      stadiumsDropped++;
      continue;
    }
    if (best.st !== st0) stadiumsAdjusted++;
    keptStadiums.push({ ...best.st, _pts: best.pts, _bb: best.bb, _area: best.area });
  }

  // Step 2.2: 球场尺寸规范化 + 建筑/体育场/道路硬避让 + 互叠自愈
  const rawCourts = Array.isArray(plan?.courtSpecs) ? plan.courtSpecs : [];
  let courtsShrunk = 0, courtsNudged = 0, courtsDroppedEnv = 0, courtsDroppedOverlap = 0;

  const envCleanCourts = [];
  const checkCourtAgainstEnv = (cx, cz, padW, padD, rotY) => {
    const pts = obbPts(cx, cz, padW, padD, rotY);
    const bb = polyBBox(pts);
    const area = padW * padD;
    let centerInBldg = false;
    for (let bi = 0; bi < solidBldgs.length; bi++) {
      const rec = solidBldgs[bi];
      if (cx >= rec.bb.minX && cx <= rec.bb.maxX && cz >= rec.bb.minZ && cz <= rec.bb.maxZ && ptInPolyWithHoles(cx, cz, rec.pts, rec.holes)) {
        centerInBldg = true;
        break;
      }
    }
    const bInfo = calcPolyBldgOverlap(pts, bb, 1.5);
    let stOv = 0, stRx = 0, stRz = 0;
    for (let si = 0; si < keptStadiums.length; si++) {
      const ks = keptStadiums[si];
      if (!bboxOverlap(bb, ks._bb)) continue;
      const ov = approxOverlapAreaPoly(pts, bb, ks._pts, ks._bb, null, 1.6);
      if (ov > 0) {
        stOv += ov;
        stRx += (cx - ks.cx) * ov;
        stRz += (cz - ks.cz) * ov;
      }
    }
    const rInfo = computeRoadPenetrationInPoly(pts, bb, roadSegs);
    const roadBad = rInfo.centerLen >= 3.0 || rInfo.asphaltFrac >= 0.16;
    return { pts, bb, area, centerInBldg, bInfo, stOv, stRx, stRz, rInfo, roadBad };
  };

  for (let i = 0; i < rawCourts.length; i++) {
    const cr = rawCourts[i];
    if (!cr || !Number.isFinite(cr.cx) || !Number.isFinite(cr.cz)) continue;
    const kind = COURT_PROFILES[cr.kind] ? cr.kind : 'basketball';
    const prof = COURT_PROFILES[kind];
    const rotY = Number.isFinite(cr.rotY) ? cr.rotY : 0;
    // 关键修复：同时支持 padW/padD 与上游生成器写入的 w/d 字段！
    const initW = Number.isFinite(cr.padW) ? cr.padW : (Number.isFinite(cr.w) ? cr.w : prof.defW);
    const initD = Number.isFinite(cr.padD) ? cr.padD : (Number.isFinite(cr.d) ? cr.d : prof.defD);
    let padW = Math.max(prof.minW, initW);
    let padD = Math.max(prof.minD, initD);
    let cx = cr.cx, cz = cr.cz;

    const e0 = checkCourtAgainstEnv(cx, cz, padW, padD, rotY);
    const envOk0 = !e0.centerInBldg && e0.bInfo.ov < 10 && e0.stOv < 12 && !e0.roadBad;
    if (envOk0) {
      envCleanCourts.push({ cr, kind, cx, cz, rotY, padW, padD, idx: i });
      continue;
    }

    // 室内/楼顶/深埋球场（中心在楼内或压楼>=22%且非仅微擦边）：直接剔除
    if (e0.centerInBldg || e0.bInfo.ov >= e0.area * 0.24 || e0.stOv >= e0.area * 0.35) {
      courtsDroppedEnv++;
      continue;
    }

    // 轻度擦边（建筑/体育场/道路）：尝试小幅微移（<=4.5m）与微缩到安全区间
    let pushX = 0, pushZ = 0;
    if (e0.bInfo.ov >= 10) { pushX += e0.bInfo.rx; pushZ += e0.bInfo.rz; }
    if (e0.stOv >= 12) { pushX += e0.stRx; pushZ += e0.stRz; }
    if (e0.roadBad && e0.rInfo.hasHit) { pushX += (cx - e0.rInfo.nearestRx) * 50; pushZ += (cz - e0.rInfo.nearestRz) * 50; }
    const pLen = Math.hypot(pushX, pushZ) || 1;
    const baseAng = Math.atan2(pushZ / pLen, pushX / pLen);

    let solved = null;
    const tryScales = [1.0, 0.92, 0.85];
    const tryShifts = [0, 1.8, 3.4, 4.8];
    const tryAngs = [0, 0.6, -0.6];
    outerTry:
    for (const sc of tryScales) {
      const tw = Math.max(prof.minW, padW * sc);
      const td = Math.max(prof.minD, padD * sc);
      for (const sh of tryShifts) {
        const angs = sh === 0 ? [0] : tryAngs;
        for (const da of angs) {
          const tcx = round1(cx + Math.cos(baseAng + da) * sh);
          const tcz = round1(cz + Math.sin(baseAng + da) * sh);
          const ev = checkCourtAgainstEnv(tcx, tcz, tw, td, rotY);
          if (!ev.centerInBldg && ev.bInfo.ov < 8 && ev.stOv < 10 && !ev.roadBad) {
            solved = { cx: tcx, cz: tcz, padW: tw, padD: td, moved: sh > 0, shrunk: sc < 1 };
            break outerTry;
          }
        }
      }
    }
    if (!solved) {
      courtsDroppedEnv++;
      continue;
    }
    if (solved.moved) courtsNudged++;
    if (solved.shrunk) courtsShrunk++;
    envCleanCourts.push({ cr, kind, cx: solved.cx, cz: solved.cz, rotY, padW: solved.padW, padD: solved.padD, idx: i });
  }

  // Step 2.2b: 球场 × 球场互叠解算 —— Pass 1（平行/正交阵列等比收窄留 0.45m 净距）
  const COURT_GAP = 0.45;
  for (let iter = 0; iter < 3; iter++) {
    let changed = false;
    const boxes = envCleanCourts.map((c) => {
      const pts = obbPts(c.cx, c.cz, c.padW, c.padD, c.rotY);
      return { pts, bb: polyBBox(pts) };
    });
    for (let i = 0; i < envCleanCourts.length; i++) {
      const A = envCleanCourts[i];
      const profA = COURT_PROFILES[A.kind];
      const cosA = Math.cos(A.rotY), sinA = Math.sin(A.rotY);
      for (let j = i + 1; j < envCleanCourts.length; j++) {
        if (!bboxOverlap(boxes[i].bb, boxes[j].bb, COURT_GAP)) continue;
        const B = envCleanCourts[j];
        const profB = COURT_PROFILES[B.kind];
        const dRot = B.rotY - A.rotY;
        const sdr = Math.abs(Math.sin(dRot));
        const cdr = Math.abs(Math.cos(dRot));
        const isParallel = sdr < 0.24;
        const isPerp = cdr < 0.24;
        if (!isParallel && !isPerp) continue;

        const dx = B.cx - A.cx, dz = B.cz - A.cz;
        // Local coords in A's frame (inverse of Three.js rotY: x' = x*cos + z*sin, z' = -x*sin + z*cos)
        const lx = Math.abs(dx * cosA - dz * sinA);
        const lz = Math.abs(dx * sinA + dz * cosA);
        const bExtX = isParallel ? B.padW : B.padD;
        const bExtZ = isParallel ? B.padD : B.padW;
        const reqX = (A.padW + bExtX) * 0.5 + COURT_GAP;
        const reqZ = (A.padD + bExtZ) * 0.5 + COURT_GAP;
        const penX = reqX - lx;
        const penZ = reqZ - lz;
        if (penX <= 0.02 || penZ <= 0.02) continue;

        // Pick the axis with smaller relative penetration (side-by-side vs end-to-end)
        const fracX = penX / Math.max(1, A.padW + bExtX);
        const fracZ = penZ / Math.max(1, A.padD + bExtZ);

        const tryShrinkAxis = (axis) => {
          const dist = axis === 'x' ? lx : lz;
          const availSum = Math.max(0, 2 * (dist - COURT_GAP));
          const aCur = axis === 'x' ? A.padW : A.padD;
          const aMin = axis === 'x' ? profA.minW : profA.minD;
          const bUsesW = axis === 'x' ? isParallel : !isParallel;
          const bCur = bUsesW ? B.padW : B.padD;
          const bMin = bUsesW ? profB.minW : profB.minD;
          if (availSum < aMin + bMin) return false;
          const ratio = availSum / Math.max(1, aCur + bCur);
          let aNew = Math.max(aMin, Math.min(aCur, aCur * ratio));
          let bNew = Math.max(bMin, Math.min(bCur, availSum - aNew));
          if (aNew + bNew > availSum + 0.02) {
            aNew = Math.max(aMin, availSum - bNew);
          }
          if (aNew + bNew > availSum + 0.05) return false;
          if (axis === 'x') A.padW = aNew; else A.padD = aNew;
          if (bUsesW) B.padW = bNew; else B.padD = bNew;
          changed = true;
          courtsShrunk++;
          return true;
        };

        if (fracX <= fracZ) {
          if (!tryShrinkAxis('x')) tryShrinkAxis('z');
        } else {
          if (!tryShrinkAxis('z')) tryShrinkAxis('x');
        }
      }
    }
    if (!changed) break;
  }

  // Step 2.2c: Pass 2 —— 冲突图贪心去重（彻底清除无法通过缩窄解开的叠压/斜交重复球场）
  const nC = envCleanCourts.length;
  const cGeom = envCleanCourts.map((c) => {
    const pts = obbPts(c.cx, c.cz, c.padW, c.padD, c.rotY);
    return { pts, bb: polyBBox(pts), area: c.padW * c.padD };
  });
  const adj = Array.from({ length: nC }, () => new Set());
  for (let i = 0; i < nC; i++) {
    for (let j = i + 1; j < nC; j++) {
      if (!bboxOverlap(cGeom[i].bb, cGeom[j].bb)) continue;
      if (!obbSATOverlap(cGeom[i].pts, cGeom[j].pts)) continue;
      const ov = approxOverlapAreaPoly(cGeom[i].pts, cGeom[i].bb, cGeom[j].pts, cGeom[j].bb, null, 1.4);
      if (ov >= 6.0) {
        adj[i].add(j);
        adj[j].add(i);
      }
    }
  }
  const droppedCourt = new Uint8Array(nC);
  while (true) {
    let worst = -1, worstDeg = 0;
    for (let i = 0; i < nC; i++) {
      if (droppedCourt[i]) continue;
      let deg = 0;
      for (const nb of adj[i]) if (!droppedCourt[nb]) deg++;
      if (deg > worstDeg || (deg > 0 && deg === worstDeg && (worst < 0 || cGeom[i].area < cGeom[worst].area || (cGeom[i].area === cGeom[worst].area && i > worst)))) {
        worstDeg = deg;
        worst = i;
      }
    }
    if (worst < 0 || worstDeg === 0) break;
    droppedCourt[worst] = 1;
    courtsDroppedOverlap++;
  }

  const finalCourts = [];
  const finalCourtGeom = [];
  for (let i = 0; i < nC; i++) {
    if (droppedCourt[i]) continue;
    const item = envCleanCourts[i];
    const dims = deriveCourtLines(item.kind, item.padW, item.padD, item.cr);
    const out = {
      ...item.cr,
      kind: item.kind,
      cx: item.cx,
      cz: item.cz,
      rotY: item.rotY,
      ...dims,
    };
    finalCourts.push(out);
    const pts = obbPts(out.cx, out.cz, out.padW, out.padD, out.rotY);
    finalCourtGeom.push({ pts, bb: polyBBox(pts) });
  }

  // Step 2.3: 未升级原始 OSM sportsFields 防穿楼/防压路/防叠压自愈
  const finalRawSports = [];
  const keptRawGeom = [];
  let rawSportsDropped = 0;
  const rawFields = Array.isArray(plan?.sportsFields) ? plan.sportsFields : [];
  for (let i = 0; i < rawFields.length; i++) {
    const sp = rawFields[i];
    if (!sp || (sp.id && upgradedSet.has(sp.id)) || !Array.isArray(sp.polyPts) || sp.polyPts.length < 3) continue;
    const bb = polyBBox(sp.polyPts);
    const area = Math.max(1, polyArea(sp.polyPts));

    // 1) 压建筑
    const bInfo = calcPolyBldgOverlap(sp.polyPts, bb, 2.0);
    if (bInfo.ov >= area * 0.12 || bInfo.ov >= 24) { rawSportsDropped++; continue; }

    // 2) 与已升级 3D 体育场/球场重合
    let hitUpgraded = false;
    for (let si = 0; si < keptStadiums.length; si++) {
      const ks = keptStadiums[si];
      if (!bboxOverlap(bb, ks._bb)) continue;
      const ov = approxOverlapAreaPoly(sp.polyPts, bb, ks._pts, ks._bb, null, 2.0);
      if (ov >= 18 || ov >= Math.min(area, ks._area) * 0.10) {
        hitUpgraded = true; break;
      }
    }
    if (!hitUpgraded) {
      for (let ci = 0; ci < finalCourtGeom.length; ci++) {
        const cg = finalCourtGeom[ci];
        if (!bboxOverlap(bb, cg.bb)) continue;
        const ov = approxOverlapAreaPoly(sp.polyPts, bb, cg.pts, cg.bb, null, 1.6);
        if (ov >= 16 || ov >= Math.min(area, 250) * 0.10) {
          hitUpgraded = true; break;
        }
      }
    }
    if (hitUpgraded) { rawSportsDropped++; continue; }

    // 3) 车行道横穿
    const rInfo = computeRoadPenetrationInPoly(sp.polyPts, bb, roadSegs);
    if (rInfo.centerLen >= 7.0) { rawSportsDropped++; continue; }

    // 4) 同层未升级原始多边形去重（保留 raw track + 内套 raw pitch 叠层）
    let dupRaw = false;
    for (let ki = 0; ki < keptRawGeom.length; ki++) {
      const kg = keptRawGeom[ki];
      if ((sp.kind === 'track') !== (kg.kind === 'track')) continue;
      if (!bboxOverlap(bb, kg.bb)) continue;
      const ov = approxOverlapAreaPoly(sp.polyPts, bb, kg.pts, kg.bb, null, 1.8);
      if (ov >= 18 || ov >= Math.min(area, kg.area) * 0.12) { dupRaw = true; break; }
    }
    if (dupRaw) { rawSportsDropped++; continue; }

    finalRawSports.push(sp);
    keptRawGeom.push({ kind: sp.kind, pts: sp.polyPts, bb, area });
  }

  const finalStadiums = keptStadiums.map(({ _pts, _bb, _area, ...rest }) => rest);

  return {
    stadiumSpecs: finalStadiums,
    courtSpecs: finalCourts,
    rawSportsFields: finalRawSports,
    suppressedStadiumBldgIds,
    stats: {
      stadiumsIn: rawStadiums.length,
      stadiumsOut: finalStadiums.length,
      stadiumsAdjusted,
      stadiumsDropped,
      courtsIn: rawCourts.length,
      courtsOut: finalCourts.length,
      courtsShrunk,
      courtsNudged,
      courtsDroppedEnv,
      courtsDroppedOverlap,
      rawSportsDropped,
      suppressedStadiumBldgs: suppressedStadiumBldgIds.size,
    },
  };
}


// ========================================================================
// 3) 街坊绿地 CAD 尺规自愈与残破碎块清理（sanitizeAndRegularizeCampusLawns）
//    根治卫星 1m 像素分割残留的：
//      ① 楼影/树冠咬口（凹陷波浪坑）→ 零碰撞前提下自动拉直补齐；
//      ② 1m 像素阶梯与扇贝边 → 碰撞安全 DP 直线化 + 局域主轴正交锁边；
//      ③ 大块草坪伸出的细长残尾/触须 → 窄颈掐断（pinch-off）；
//      ④ 漂浮在硬质铺装里的细碎/锯齿/变形态绿斑 → 规整化或精准剔除。
// ========================================================================

function polySignedArea(pts) {
  let s = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

function ensureCCW(pts) {
  return polySignedArea(pts) < 0 ? pts.slice().reverse() : pts.slice();
}

function segsIntersectStrict(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
  const d1 = ccw(a, b, c), d2 = ccw(a, b, d);
  const d3 = ccw(c, d, a), d4 = ccw(c, d, b);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
         ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

function polyHasSelfIntersection(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segsIntersectStrict(a, b, pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

function computeConvexHullWithIdx(pts) {
  const n = pts.length;
  if (n <= 3) return pts.map((p, idx) => ({ p, idx }));
  const indexed = pts.map((p, idx) => ({ p, idx })).sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]);
  const cross = (o, a, b) => (a.p[0] - o.p[0]) * (b.p[1] - o.p[1]) - (a.p[1] - o.p[1]) * (b.p[0] - o.p[0]);
  const lo = [], hi = [];
  for (let i = 0; i < indexed.length; i++) {
    const it = indexed[i];
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], it) <= 0) lo.pop();
    lo.push(it);
  }
  for (let i = indexed.length - 1; i >= 0; i--) {
    const it = indexed[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], it) <= 0) hi.pop();
    hi.push(it);
  }
  lo.pop();
  hi.pop();
  return lo.concat(hi);
}

function computeMinOBBInfo(pts) {
  const hull = computeConvexHullWithIdx(pts).map((h) => h.p);
  if (hull.length < 3) return { area: 0, w: 0, d: 0, ang: 0, corners: pts };
  let best = { area: Infinity, w: 0, d: 0, ang: 0, corners: pts };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(-ang), s = Math.sin(-ang);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < hull.length; k++) {
      const rx = hull[k][0] * c - hull[k][1] * s;
      const rz = hull[k][0] * s + hull[k][1] * c;
      if (rx < x0) x0 = rx; if (rx > x1) x1 = rx;
      if (rz < z0) z0 = rz; if (rz > z1) z1 = rz;
    }
    const rw = x1 - x0, rd = z1 - z0, area = rw * rd;
    if (area < best.area) {
      const ci = Math.cos(ang), si = Math.sin(ang);
      const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([u, v]) => [round1(u * ci - v * si), round1(u * si + v * ci)]);
      best = { area, w: Math.min(rw, rd), d: Math.max(rw, rd), ang, corners };
    }
  }
  return best;
}

function lineIntersectSimple(a1, a2, b1, b2) {
  const dax = a2[0] - a1[0], daz = a2[1] - a1[1];
  const dbx = b2[0] - b1[0], dbz = b2[1] - b1[1];
  const denom = dax * dbz - daz * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1[0] - a1[0]) * dbz - (b1[1] - a1[1]) * dbx) / denom;
  return [a1[0] + dax * t, a1[1] + daz * t];
}

function estimateLocalDominantAxis(pts, fallbackRad = 0) {
  const bins = new Float64Array(90); // 1 deg bins over [0, 90)
  let totalLong = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 4.5) continue;
    let ang = Math.atan2(dz, dx) % (Math.PI * 0.5);
    if (ang < 0) ang += Math.PI * 0.5;
    const deg = Math.floor((ang * 180) / Math.PI) % 90;
    bins[deg] += len;
    totalLong += len;
  }
  if (totalLong < 12) return fallbackRad;
  let bestBin = 0, bestScore = 0;
  for (let b = 0; b < 90; b++) {
    let sc = 0;
    for (let o = -4; o <= 4; o++) sc += bins[(b + o + 90) % 90];
    if (sc > bestScore) { bestScore = sc; bestBin = b; }
  }
  if (bestScore / totalLong < 0.36) return fallbackRad;
  // Weighted circular mean around bestBin
  let sx = 0, sy = 0;
  for (let o = -6; o <= 6; o++) {
    const idx = (bestBin + o + 90) % 90;
    const w = bins[idx];
    const rad4 = (idx * Math.PI * 4) / 180;
    sx += Math.cos(rad4) * w;
    sy += Math.sin(rad4) * w;
  }
  let meanRad = Math.atan2(sy, sx) * 0.25;
  if (meanRad < 0) meanRad += Math.PI * 0.5;
  return meanRad;
}

function dedupClosePts(pts, minDist = 0.25) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= minDist) {
      out.push([round1(p[0]), round1(p[1])]);
    }
  }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < minDist) {
    out.pop();
  }
  return out;
}

export function sanitizeAndRegularizeCampusLawns(lawnItems, {
  buildings = [],
  roads = [],
  paths = [],
  stadiumSpecs = [],
  courtSpecs = [],
  rawSportsFields = [],
  waterBodies = [],
  waterways = [],
  campusPolys = [],
  boundaryEdges = [],
  dominantAxisRad = 0,
} = {}) {
  if (!Array.isArray(lawnItems) || !lawnItems.length) {
    return { lawns: [], stats: { inCount: 0, outCount: 0, healedBites: 0, pinchedTails: 0, rectUpgraded: 0, droppedScraps: 0, vertsBefore: 0, vertsAfter: 0 } };
  }

  // Build spatial obstacle index (24m grid) for ultra-fast collision-safe CAD regularization
  const CELL = 24;
  const bldgRecs = [];
  const bldgGrid = new Map();
  const addToGrid = (map, bb, pad, idx) => {
    const x0 = Math.floor((bb.minX - pad) / CELL), x1 = Math.floor((bb.maxX + pad) / CELL);
    const z0 = Math.floor((bb.minZ - pad) / CELL), z1 = Math.floor((bb.maxZ + pad) / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx},${gz}`;
        let a = map.get(k);
        if (!a) { a = []; map.set(k, a); }
        a.push(idx);
      }
    }
  };

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!Array.isArray(b?.polyPts) || b.polyPts.length < 3) continue;
    const bb = polyBBox(b.polyPts);
    const idx = bldgRecs.length;
    bldgRecs.push({ pts: b.polyPts, holes: b.holes || null, bb });
    addToGrid(bldgGrid, bb, 2.0, idx);
  }

  const lineSegs = [];
  const lineGrid = new Map();
  const pushLines = (arr, getHalfW) => {
    for (let i = 0; i < arr.length; i++) {
      const ln = arr[i];
      const pts = ln?.pts;
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const hw = getHalfW(ln);
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const bb = { minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]), minZ: Math.min(a[1], b[1]), maxZ: Math.max(a[1], b[1]) };
        const idx = lineSegs.length;
        lineSegs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], hw, hw2: hw * hw, bb });
        addToGrid(lineGrid, bb, hw + 0.5, idx);
      }
    }
  };
  pushLines(roads, (r) => Math.max(2.6, (Number(r.width) || 6.5) * 0.5) + 1.8);
  pushLines(paths, (p) => Math.max(1.1, Number(p.halfW) || 1.3) + 0.65);
  pushLines(waterways, (w) => Math.max(2.0, (Number(w.width) || 6.0) * 0.5) + 1.2);

  const waterRecs = [];
  for (let i = 0; i < waterBodies.length; i++) {
    const wb = waterBodies[i];
    const shore = wb?.shore || wb?.shorePts;
    if (!Array.isArray(shore) || shore.length < 3) continue;
    waterRecs.push({ shore, islands: wb.islands || null, bb: polyBBox(shore) });
  }

  const sportsRecs = [];
  for (let i = 0; i < stadiumSpecs.length; i++) {
    const st = stadiumSpecs[i];
    const ow = st.outerW || 94, od = st.outerD || 173, or = st.outerR || ow * 0.48;
    const pts = capsulePts(st.cx, st.cz, ow, od, or, st.rotY || 0);
    sportsRecs.push({ kind: 'poly', pts, bb: polyBBox(pts) });
  }
  for (let i = 0; i < courtSpecs.length; i++) {
    const cr = courtSpecs[i];
    const pts = obbPts(cr.cx, cr.cz, cr.padW || cr.w || 20, cr.padD || cr.d || 32, cr.rotY || 0);
    sportsRecs.push({ kind: 'poly', pts, bb: polyBBox(pts) });
  }
  for (let i = 0; i < rawSportsFields.length; i++) {
    const sp = rawSportsFields[i];
    if (Array.isArray(sp?.polyPts) && sp.polyPts.length >= 3) {
      sportsRecs.push({ kind: 'poly', pts: sp.polyPts, bb: polyBBox(sp.polyPts) });
    }
  }

  const validCampusPolys = (campusPolys || []).filter((p) => Array.isArray(p) && p.length >= 3).map((p) => ({ pts: p, bb: polyBBox(p) }));

  // Build quick road-boundary / building-apron anchor check for identifying unanchored floating crumbs
  const anchorSegs = [];
  const anchorGrid = new Map();
  for (let i = 0; i < boundaryEdges.length; i++) {
    const pts = boundaryEdges[i]?.pts;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const bb = { minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]), minZ: Math.min(a[1], b[1]), maxZ: Math.max(a[1], b[1]) };
      const idx = anchorSegs.length;
      anchorSegs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1] });
      addToGrid(anchorGrid, bb, 3.5, idx);
    }
  }

  const isNearLakeShore = (pts, bb, pad = 5.5) => {
    if (!waterRecs.length) return false;
    const candW = [];
    for (let i = 0; i < waterRecs.length; i++) {
      if (bboxOverlap(bb, waterRecs[i].bb, pad)) candW.push(waterRecs[i]);
    }
    if (!candW.length) return false;
    // Only treat as a natural lakeshore if >= 18% of vertices actually lie within pad of a lake shore
    const pad2 = pad * pad;
    let nearCount = 0;
    for (let i = 0; i < pts.length; i++) {
      const px = pts[i][0], pz = pts[i][1];
      let hit = false;
      for (let wi = 0; wi < candW.length && !hit; wi++) {
        const sh = candW[wi].shore;
        for (let k = 0, n = sh.length; k < n; k++) {
          const a = sh[k], b = sh[(k + 1) % n];
          if (distPtSegInfo(px, pz, a[0], a[1], b[0], b[1]).d2 <= pad2) { hit = true; break; }
        }
      }
      if (hit) nearCount++;
    }
    return nearCount / Math.max(1, pts.length) >= 0.18;
  };

  const isObstaclePoint = (x, z, bldgPad = 1.65) => {
    // 1) Campus boundary check (stay >= 1.0m inside campus)
    if (validCampusPolys.length > 0) {
      let inAny = false;
      for (let i = 0; i < validCampusPolys.length; i++) {
        const cp = validCampusPolys[i];
        if (x < cp.bb.minX || x > cp.bb.maxX || z < cp.bb.minZ || z > cp.bb.maxZ) continue;
        if (ptInPoly(x, z, cp.pts)) { inAny = true; break; }
      }
      if (!inAny) return true;
    }

    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    // 2) Solid buildings + apron
    const bArr = bldgGrid.get(key);
    if (bArr) {
      const bp2 = bldgPad * bldgPad;
      for (let i = 0; i < bArr.length; i++) {
        const rec = bldgRecs[bArr[i]];
        if (x < rec.bb.minX - bldgPad || x > rec.bb.maxX + bldgPad || z < rec.bb.minZ - bldgPad || z > rec.bb.maxZ + bldgPad) continue;
        if (ptInPolyWithHoles(x, z, rec.pts, rec.holes)) return true;
        if (bldgPad > 0.05) {
          const pts = rec.pts;
          for (let k = 0, n = pts.length; k < n; k++) {
            const a = pts[k], b = pts[(k + 1) % n];
            if (distPtSegInfo(x, z, a[0], a[1], b[0], b[1]).d2 <= bp2) return true;
          }
        }
      }
    }

    // 3) Roads / Paths / Waterways
    const lArr = lineGrid.get(key);
    if (lArr) {
      for (let i = 0; i < lArr.length; i++) {
        const s = lineSegs[lArr[i]];
        if (x < s.bb.minX - s.hw || x > s.bb.maxX + s.hw || z < s.bb.minZ - s.hw || z > s.bb.maxZ + s.hw) continue;
        if (distPtSegInfo(x, z, s.ax, s.az, s.bx, s.bz).d2 <= s.hw2) return true;
      }
    }

    // 4) Water bodies
    for (let i = 0; i < waterRecs.length; i++) {
      const w = waterRecs[i];
      if (x < w.bb.minX - 1.2 || x > w.bb.maxX + 1.2 || z < w.bb.minZ - 1.2 || z > w.bb.maxZ + 1.2) continue;
      if (ptInPolyWithHoles(x, z, w.shore, w.islands)) return true;
    }

    // 5) Sports facilities
    for (let i = 0; i < sportsRecs.length; i++) {
      const sp = sportsRecs[i];
      if (x < sp.bb.minX - 1.0 || x > sp.bb.maxX + 1.0 || z < sp.bb.minZ - 1.0 || z > sp.bb.maxZ + 1.0) continue;
      if (ptInPoly(x, z, sp.pts)) return true;
    }

    return false;
  };

  const isRegionObstacleFree = (polyPts, stepEdge = 1.6, stepGrid = 2.2) => {
    if (!polyPts || polyPts.length < 3) return false;
    const bb = polyBBox(polyPts);
    // Check chord / perimeter edges
    for (let i = 0, n = polyPts.length; i < n; i++) {
      const a = polyPts[i], b = polyPts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const kN = Math.max(1, Math.ceil(len / stepEdge));
      for (let k = 1; k < kN; k++) {
        const t = k / kN;
        if (isObstaclePoint(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
      }
    }
    // Check interior grid
    const s = Math.max(1.2, Math.min(stepGrid, (bb.maxX - bb.minX) / 2.5 || stepGrid, (bb.maxZ - bb.minZ) / 2.5 || stepGrid));
    for (let x = bb.minX + s * 0.5; x < bb.maxX; x += s) {
      for (let z = bb.minZ + s * 0.5; z < bb.maxZ; z += s) {
        if (ptInPoly(x, z, polyPts) && isObstaclePoint(x, z)) return false;
      }
    }
    return true;
  };

  const isSegmentObstacleFree = (a, b, step = 1.5) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(2, Math.ceil(len / step));
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (isObstaclePoint(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
    }
    return true;
  };

  // Helper: Stage 1 — Bridge concave shadow-bite pockets safely
  let healedBites = 0, pinchedTails = 0, rectUpgraded = 0, droppedScraps = 0;
  let vertsBefore = 0, vertsAfter = 0;

  const healConcaveShadowBites = (ptsIn, nearWaterFlag) => {
    let cur = ensureCCW(ptsIn);
    const maxChord = nearWaterFlag ? 16.0 : 42.0;
    const maxDepth = nearWaterFlag ? 4.5 : 16.0;
    for (let pass = 0; pass < 4; pass++) {
      const n = cur.length;
      if (n < 5) break;
      const hull = computeConvexHullWithIdx(cur);
      if (hull.length >= n) break;
      // Find all convex-hull pockets along CCW order
      // First orient hull indices in ascending cyclic order along cur
      const hullIdxs = hull.map((h) => h.idx);
      let bridged = false;
      const skipMask = new Uint8Array(n);
      for (let hi = 0; hi < hullIdxs.length; hi++) {
        const i0 = hullIdxs[hi];
        const i1 = hullIdxs[(hi + 1) % hullIdxs.length];
        const span = (i1 - i0 + n) % n;
        if (span <= 1 || span >= n - 2) continue;
        // Walk pocket [i0 .. i1]
        const chordLen = Math.hypot(cur[i1][0] - cur[i0][0], cur[i1][1] - cur[i0][1]);
        if (chordLen < 1.2 || chordLen > maxChord) continue;
        const pocketPts = [];
        let maxD = 0;
        for (let k = 0; k <= span; k++) {
          const p = cur[(i0 + k) % n];
          pocketPts.push(p);
          if (k > 0 && k < span) {
            const d = Math.sqrt(distPtSegInfo(p[0], p[1], cur[i0][0], cur[i0][1], cur[i1][0], cur[i1][1]).d2);
            if (d > maxD) maxD = d;
          }
        }
        if (maxD < 0.8 || maxD > maxDepth) continue;
        if (!isRegionObstacleFree(pocketPts, 1.5, 2.0)) continue;
        for (let k = 1; k < span; k++) skipMask[(i0 + k) % n] = 1;
        bridged = true;
        healedBites++;
      }
      if (bridged) {
        const next = [];
        for (let i = 0; i < n; i++) if (!skipMask[i]) next.push(cur[i]);
        if (next.length >= 3 && !polyHasSelfIntersection(next)) {
          cur = next;
          continue;
        }
      }
      // Also check local sub-pockets (span 2..10) that lie inside a bigger blocked hull bay
      let subBridged = false;
      for (let i = 0; i < cur.length; i++) {
        const m = cur.length;
        if (m < 5) break;
        let bestSpan = 0;
        for (let span = Math.min(10, m - 3); span >= 2; span--) {
          const j = (i + span) % m;
          const a = cur[i], b = cur[j];
          const chordLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (chordLen < 2.0 || chordLen > (nearWaterFlag ? 12.0 : 28.0)) continue;
          // Ensure all interior vertices lie strictly to the RIGHT (concave side of CCW chord a->b) or within 0.3m
          const pocket = [a];
          let allConcave = true, maxD = 0, pathLen = 0;
          const dx = b[0] - a[0], dz = b[1] - a[1];
          for (let k = 1; k < span; k++) {
            const p = cur[(i + k) % m];
            const prev = cur[(i + k - 1) % m];
            pathLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
            // Signed cross: for CCW ring, exterior bay is on the LEFT (cross > 0) or interior dent is on the LEFT?
            // Wait: in XZ (+X right, +Z down), signedAreaXZ > 0 means a->b->c has (bx-ax)(cz-az)-(bz-az)(cx-ax) > 0 for LEFT turn (interior).
            // So a concave inward dent pushes vertices into the interior (cross > 0)!
            const cr = dx * (p[1] - a[1]) - dz * (p[0] - a[0]);
            const signedDist = cr / Math.max(1e-6, chordLen);
            if (signedDist < -0.35) { allConcave = false; break; }
            if (signedDist > maxD) maxD = signedDist;
            pocket.push(p);
          }
          if (!allConcave || maxD < 1.0 || maxD > (nearWaterFlag ? 4.0 : 12.0)) continue;
          pathLen += Math.hypot(b[0] - cur[(i + span - 1) % m][0], b[1] - cur[(i + span - 1) % m][1]);
          if (pathLen < chordLen * 1.08) continue;
          pocket.push(b);
          if (!isRegionObstacleFree(pocket, 1.5, 2.0)) continue;
          bestSpan = span;
          break;
        }
        if (bestSpan >= 2) {
          const next = [];
          const drop = new Uint8Array(m);
          for (let k = 1; k < bestSpan; k++) drop[(i + k) % m] = 1;
          for (let t = 0; t < m; t++) if (!drop[t]) next.push(cur[t]);
          if (next.length >= 3 && !polyHasSelfIntersection(next)) {
            cur = next;
            subBridged = true;
            healedBites++;
            break;
          }
        }
      }
      if (!subBridged) break;
    }
    return cur;
  };

  // Helper: Stage 2 — Pinch off thin protruding ragged fingers/tails on larger lawns
  const pinchThinTails = (ptsIn) => {
    let cur = ensureCCW(ptsIn);
    for (let pass = 0; pass < 4; pass++) {
      const n = cur.length;
      if (n < 7) break;
      const totArea = polyArea(cur);
      if (totArea < 350) break;
      let pinched = false;
      outerPinch:
      for (let i = 0; i < n; i++) {
        for (let span = 3; span <= Math.min(18, n - 4); span++) {
          const j = (i + span) % n;
          const a = cur[i], b = cur[j];
          const neck = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (neck > 5.8 || neck < 0.2) continue;
          const lobe = [];
          let lobePerim = neck;
          for (let k = 0; k <= span; k++) {
            const p = cur[(i + k) % n];
            lobe.push(p);
            if (k > 0) lobePerim += Math.hypot(p[0] - lobe[k - 1][0], p[1] - lobe[k - 1][1]);
          }
          // Must be an outward-protruding lobe (same winding sign as parent CCW) with small area & elongated tail shape
          const sArea = polySignedArea(lobe);
          if (sArea <= 8 || sArea >= Math.min(260, totArea * 0.24)) continue;
          if (lobePerim < neck * 4.2) continue;
          if (!isSegmentObstacleFree(a, b, 1.5)) continue;
          const drop = new Uint8Array(n);
          for (let k = 1; k < span; k++) drop[(i + k) % n] = 1;
          const next = [];
          for (let t = 0; t < n; t++) if (!drop[t]) next.push(cur[t]);
          if (next.length >= 3 && !polyHasSelfIntersection(next) && polyArea(next) >= totArea * 0.72) {
            cur = next;
            pinched = true;
            pinchedTails++;
            break outerPinch;
          }
        }
      }
      if (!pinched) break;
    }
    return cur;
  };

  // Helper: Stage 3 — Collision-safe CAD Douglas-Peucker simplification (removes wavy 1m-pixel scallops)
  const simplifyCollisionSafe = (ptsIn, tol = 1.45) => {
    let cur = ptsIn.slice();
    for (let pass = 0; pass < 4; pass++) {
      const n = cur.length;
      if (n <= 4) break;
      let removed = 0;
      const next = [];
      let i = 0;
      while (i < n) {
        const p0 = next.length > 0 ? next[next.length - 1] : cur[(i - 1 + n) % n];
        const p1 = cur[i];
        const p2 = cur[(i + 1) % n];
        const d = Math.sqrt(distPtSegInfo(p1[0], p1[1], p0[0], p0[1], p2[0], p2[1]).d2);
        const chordLen = Math.hypot(p2[0] - p0[0], p2[1] - p0[1]);
        if (n - removed > 4 && d <= tol && chordLen <= 45.0 && isSegmentObstacleFree(p0, p2, 1.5)) {
          // Verify triangle p0-p1-p2 doesn't swallow any obstacle
          if (d < 0.45 || isRegionObstacleFree([p0, p1, p2], 1.5, 2.0)) {
            removed++;
            i++;
            continue;
          }
        }
        next.push(p1);
        i++;
      }
      if (removed === 0 || next.length < 3 || polyHasSelfIntersection(next)) break;
      cur = next;
    }
    return cur;
  };

  // Helper: Stage 4 — Local dominant-axis CAD edge lock (locks near-axis edges cleanly to 0° / 90°)
  const orthogonalizeLocalCAD = (ptsIn, fallbackAxis) => {
    const n = ptsIn.length;
    if (n < 4) return ptsIn;
    const axisRad = estimateLocalDominantAxis(ptsIn, fallbackAxis);
    const origArea = polyArea(ptsIn);
    const c = Math.cos(-axisRad), s = Math.sin(-axisRad);
    const ci = Math.cos(axisRad), si = Math.sin(axisRad);
    const rotPts = ptsIn.map(([x, z]) => [x * c - z * s, x * s + z * c]);

    const lines = [];
    let anySnapped = false;
    for (let i = 0; i < n; i++) {
      const a = rotPts[i], b = rotPts[(i + 1) % n];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      if (len >= 3.0 && Math.abs(dz) / len <= 0.225) { // <= 13 deg
        const mz = (a[1] + b[1]) * 0.5;
        lines.push([[a[0], mz], [b[0], mz]]);
        anySnapped = true;
      } else if (len >= 3.0 && Math.abs(dx) / len <= 0.225) {
        const mx = (a[0] + b[0]) * 0.5;
        lines.push([[mx, a[1]], [mx, b[1]]]);
        anySnapped = true;
      } else {
        lines.push([a, b]);
      }
    }
    if (!anySnapped) return ptsIn;

    const rebuiltRot = [];
    for (let i = 0; i < n; i++) {
      const prevL = lines[(i - 1 + n) % n];
      const curL = lines[i];
      const inter = lineIntersectSimple(prevL[0], prevL[1], curL[0], curL[1]);
      if (inter && Math.hypot(inter[0] - rotPts[i][0], inter[1] - rotPts[i][1]) <= 3.6) {
        rebuiltRot.push(inter);
      } else {
        rebuiltRot.push(rotPts[i]);
      }
    }
    const world = dedupClosePts(rebuiltRot.map(([u, v]) => [u * ci - v * si, u * si + v * ci]), 0.35);
    if (world.length < 3 || polyHasSelfIntersection(world)) return ptsIn;
    const newArea = polyArea(world);
    if (newArea < origArea * 0.78 || newArea > origArea * 1.24) return ptsIn;
    // Verify orthogonalized edges stay clear of solid buildings/roads
    for (let i = 0; i < world.length; i++) {
      const a = world[i], b = world[(i + 1) % world.length];
      if (!isSegmentObstacleFree(a, b, 2.0)) return ptsIn;
    }
    return world;
  };

  // Helper: Check what fraction of perimeter sits cleanly anchored near a road boundary or building apron
  const calcAnchoredFraction = (pts) => {
    let totalL = 0, anchoredL = 0;
    for (let i = 0, n = pts.length; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      totalL += len;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      const key = `${Math.floor(mx / CELL)},${Math.floor(mz / CELL)}`;
      let hit = false;
      const aArr = anchorGrid.get(key);
      if (aArr) {
        for (let k = 0; k < aArr.length; k++) {
          const s = anchorSegs[aArr[k]];
          if (distPtSegInfo(mx, mz, s.ax, s.az, s.bx, s.bz).d2 <= 3.2 * 3.2) { hit = true; break; }
        }
      }
      if (!hit) {
        const bArr = bldgGrid.get(key);
        if (bArr) {
          for (let k = 0; k < bArr.length && !hit; k++) {
            const rec = bldgRecs[bArr[k]];
            if (mx < rec.bb.minX - 4.0 || mx > rec.bb.maxX + 4.0 || mz < rec.bb.minZ - 4.0 || mz > rec.bb.maxZ + 4.0) continue;
            for (let ei = 0; ei < rec.pts.length; ei++) {
              const p0 = rec.pts[ei], p1 = rec.pts[(ei + 1) % rec.pts.length];
              if (distPtSegInfo(mx, mz, p0[0], p0[1], p1[0], p1[1]).d2 <= 3.6 * 3.6) { hit = true; break; }
            }
          }
        }
      }
      if (hit) anchoredL += len;
    }
    return totalL > 0 ? anchoredL / totalL : 0;
  };

  const outLawns = [];
  for (let li = 0; li < lawnItems.length; li++) {
    const item = lawnItems[li];
    const rawOuter = item?.o || item;
    if (!Array.isArray(rawOuter) || rawOuter.length < 3) continue;
    vertsBefore += rawOuter.length;

    const bb0 = polyBBox(rawOuter);
    const nearWaterFlag = isNearLakeShore(rawOuter, bb0, 5.5);

    // 1) 补齐阴影咬口（凹陷波浪坑拉直）
    let pts = healConcaveShadowBites(rawOuter, nearWaterFlag);
    // 2) 掐断大草坪伸出的细碎残尾
    pts = pinchThinTails(pts);
    // 3) 碰撞安全 CAD 直线简化（去 1m 像素锯齿与扇贝波浪边）
    pts = simplifyCollisionSafe(pts, nearWaterFlag ? 0.65 : 1.55);
    // 3b) 简化后二次补齐暴露出的更大阶梯咬口
    if (!nearWaterFlag && pts.length >= 5) {
      pts = healConcaveShadowBites(pts, false);
      pts = simplifyCollisionSafe(pts, 1.35);
    }
    // 4) 局域主轴 CAD 正交锁边
    pts = orthogonalizeLocalCAD(pts, dominantAxisRad);
    pts = dedupClosePts(pts, 0.30);
    if (pts.length < 3) { droppedScraps++; continue; }

    // 5) 评估规整度：中小型半残块尝试升级为清晰 CAD 矩形（支持 0 / 0.7 / 1.4m 微内缩避障）；无法修复的浮岛碎渣直接清理
    const area = polyArea(pts);
    const obb = computeMinOBBInfo(pts);
    const hull = computeConvexHullWithIdx(pts).map((h) => h.p);
    const hullArea = Math.max(1, polyArea(hull));
    const solidity = area / hullArea;
    const rectFill = area / Math.max(1, obb.area);

    // 升级近矩形中小型草坪为利落 4 角 CAD 矩形（彻底消灭 10-25 顶点的土豆块！）
    if (!nearWaterFlag && !(item?.h?.length) && area >= 140 && area <= 780 && obb.w >= 6.8 && rectFill >= 0.64 && pts.length > 5) {
      const c0 = obb.corners;
      const cxO = (c0[0][0] + c0[1][0] + c0[2][0] + c0[3][0]) * 0.25;
      const czO = (c0[0][1] + c0[1][1] + c0[2][1] + c0[3][1]) * 0.25;
      const halfMin = Math.min(obb.w, obb.d) * 0.5;
      for (const inset of [0.0, 0.7, 1.4]) {
        if (halfMin - inset < 3.0) break;
        const scale = inset === 0 ? 1.0 : Math.max(0.75, (halfMin - inset) / halfMin);
        const candRect = c0.map(([px, pz]) => [round1(cxO + (px - cxO) * scale), round1(czO + (pz - czO) * scale)]);
        if (isRegionObstacleFree(candRect, 1.5, 2.0)) {
          pts = candRect;
          rectUpgraded++;
          break;
        }
      }
    }

    const finalArea = polyArea(pts);
    const finalObb = computeMinOBBInfo(pts);
    const finalHull = computeConvexHullWithIdx(pts).map((h) => h.p);
    const finalSol = finalArea / Math.max(1, polyArea(finalHull));
    const finalRect = finalArea / Math.max(1, finalObb.area);
    let finalShortEdges = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 3.5) finalShortEdges++;
    }

    // 残破碎渣精准剔除门禁（保住规整矩形花坛、大公园与真实滨湖绿带，剔除锯齿浮岛与啃噬残条！）
    let drop = false;
    if (finalArea < 80) {
      drop = true;
    } else if (finalArea < 190) {
      // 小绿块仅保留极其规整的 CAD 矩形
      if (!(finalRect >= 0.80 && finalSol >= 0.93 && pts.length <= 8 && finalObb.w >= 6.4)) drop = true;
    } else if (finalObb.w < 6.6 && finalArea < 640) {
      // 细长残条仅保留极规整直道中分带/条形绿带
      if (!(finalRect >= 0.82 && finalSol >= 0.93 && pts.length <= 10)) drop = true;
    } else if (!nearWaterFlag && finalArea < 980) {
      // 中小型块：仍是低紧致锯齿变形虫 或 无路/楼依托的硬质广场浮空绿团 → 清理
      if (finalArea < 580 && (finalSol < 0.80 || finalRect < 0.58)) {
        drop = true;
      } else if (finalArea < 580 && pts.length >= 11 && finalShortEdges / pts.length >= 0.42 && finalRect < 0.80) {
        drop = true;
      } else if (finalRect < 0.78) {
        const anch = calcAnchoredFraction(pts);
        if ((finalArea < 680 && anch < 0.26) || (finalSol < 0.72 && anch < 0.34)) drop = true;
      }
    }

    if (drop) {
      droppedScraps++;
      continue;
    }

    // 同步对有效内孔（建筑中庭等）做轻度直线简化
    let cleanHoles = null;
    if (Array.isArray(item?.h) && item.h.length) {
      cleanHoles = [];
      for (const hr of item.h) {
        if (!Array.isArray(hr) || hr.length < 3) continue;
        const sh = dedupClosePts(simplifyCollisionSafe(hr, 0.8), 0.3);
        if (sh.length >= 3 && polyArea(sh) >= 40) cleanHoles.push(sh);
      }
      if (!cleanHoles.length) cleanHoles = null;
    }

    vertsAfter += pts.length;
    outLawns.push(cleanHoles ? { o: pts, h: cleanHoles } : { o: pts });
  }

  return {
    lawns: outLawns,
    stats: {
      inCount: lawnItems.length,
      outCount: outLawns.length,
      healedBites,
      pinchedTails,
      rectUpgraded,
      droppedScraps,
      vertsBefore,
      vertsAfter,
    },
  };
}
