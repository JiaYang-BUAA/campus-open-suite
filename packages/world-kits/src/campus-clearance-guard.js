/**
 * 全站通用「道路/步径/建筑」几何净空编译守卫（campus-clearance-guard.js · v1.0）
 *
 * 把「靠散文文档提醒 AI 别盖路、别让步道伸进车道 2m」直接下沉为编译器物理硬约束：
 *   1. createRoadClearanceIndex(roads)           ：25m 空间分桶索引，毫秒级查询任意点到最近车行道沥青缘/人行道外缘的有符号距离；
 *   2. clipPolylineToRoadEdge(pts, opts)         ：12 步二分精确求交（<1mm 误差），自动把伸入车行道/越过人行道外沿的园路/步道端头齐口截平，
 *                                                   并剔除完全淹没在沥青车道内的残段（从根源消灭 3D_WALK_INTRUDES_ASPHALT）；
 *   3. retreatBoxOutsideRoad(box, opts)          ：对任意建筑/门廊/雨棚/台阶 OBB 检查与全校车行道的侵入深度，
 *                                                   自动给出最小法向退让偏移 (dx, dz)（从根源消灭 3D_BLDG_OVERLAPS_ROAD）；
 *   4. isPropClearOfRoad(x, z, radiusM, opts)    ：长椅/灯杆/乔木/单车/花坛快速净空校验。
 */

function _clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function _defaultSidewalkW(road) {
  if (typeof road?.sidewalkW === 'number') return Math.max(0, road.sidewalkW);
  if (road?.leftSidewalk === false && road?.rightSidewalk === false) return 0;
  const w = Number(road?.width || road?.w || 6.5);
  if (w >= 9.0) return 2.6;
  if (w >= 6.0) return 2.0;
  return 1.4;
}

/**
 * 构建全校车行道走廊空间索引（同时支持 runtime Three.js 场景编译与 Node.js 离线工具）
 * @param {Array<{pts?: Array<[number,number]>, p?: Array<[number,number]>, width?: number, w?: number, sidewalkW?: number, curbW?: number}>} roads
 * @param {{ cellSize?: number, defaultCurbW?: number }} [opts]
 */
export function createRoadClearanceIndex(roads, { cellSize = 25, defaultCurbW = 0.22 } = {}) {
  const segs = [];
  const grid = new Map();

  for (let rIdx = 0; rIdx < (roads || []).length; rIdx++) {
    const r = roads[rIdx];
    const pts = r?.pts || r?.p;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(1.5, (Number(r.width || r.w) || 6.5) * 0.5);
    const curbW = typeof r.curbW === 'number' ? Math.max(0, r.curbW) : defaultCurbW;
    const swW = _defaultSidewalkW(r);
    const totalHW = hw + curbW + swW;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;
      const seg = {
        id: segs.length,
        roadId: r.id || `road_${rIdx}`,
        ax: a[0], az: a[1], bx: b[0], bz: b[1],
        ux: dx / len, uz: dz / len,
        nx: -dz / len, nz: dx / len,
        len, hw, curbW, swW, totalHW,
        minX: Math.min(a[0], b[0]) - totalHW - 4,
        maxX: Math.max(a[0], b[0]) + totalHW + 4,
        minZ: Math.min(a[1], b[1]) - totalHW - 4,
        maxZ: Math.max(a[1], b[1]) + totalHW + 4,
      };
      segs.push(seg);
      const gx0 = Math.floor(seg.minX / cellSize), gx1 = Math.floor(seg.maxX / cellSize);
      const gz0 = Math.floor(seg.minZ / cellSize), gz1 = Math.floor(seg.maxZ / cellSize);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = `${gx},${gz}`;
          let arr = grid.get(k);
          if (!arr) { arr = []; grid.set(k, arr); }
          arr.push(seg);
        }
      }
    }
  }

  /**
   * 查询点 (x, z) 到最近车行道的有符号距离（负值 = 已侵入！）
   */
  function query(x, z, searchPadM = 2.0) {
    const gx0 = Math.floor((x - searchPadM) / cellSize);
    const gx1 = Math.floor((x + searchPadM) / cellSize);
    const gz0 = Math.floor((z - searchPadM) / cellSize);
    const gz1 = Math.floor((z + searchPadM) / cellSize);
    let best = null;
    let bestDistToAsphalt = Infinity;
    const seen = new Set();

    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const arr = grid.get(`${gx},${gz}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          if (seen.has(s.id)) continue;
          seen.add(s.id);
          if (x < s.minX - searchPadM || x > s.maxX + searchPadM || z < s.minZ - searchPadM || z > s.maxZ + searchPadM) continue;
          const t = _clamp01(((x - s.ax) * s.ux + (z - s.az) * s.uz) / s.len);
          const px = s.ax + s.ux * (t * s.len);
          const pz = s.az + s.uz * (t * s.len);
          const vx = x - px, vz = z - pz;
          const distToCenter = Math.hypot(vx, vz);
          const distToAsphalt = distToCenter - s.hw;
          if (distToAsphalt < bestDistToAsphalt) {
            bestDistToAsphalt = distToAsphalt;
            const outLen = distToCenter > 1e-5 ? distToCenter : 1;
            const ox = distToCenter > 1e-5 ? vx / outLen : s.nx;
            const oz = distToCenter > 1e-5 ? vz / outLen : s.nz;
            best = {
              seg: s,
              t,
              nearestPt: [px, pz],
              outNormal: [ox, oz],
              distToCenter,
              distToAsphalt,
              distToCurb: distToCenter - (s.hw + s.curbW),
              distToSidewalk: distToCenter - s.totalHW,
            };
          }
        }
      }
    }
    return best;
  }

  /**
   * 精确将步径折线裁剪至车行道/人行道外缘（12 步二分 <1mm 精度，杜绝步道伸入机动车道 2m！）
   * @param {Array<[number,number]>} pts
   * @param {{ stopAt?: 'asphalt'|'curb'|'sidewalk', flushMarginM?: number, minKeepLenM?: number }} [opts]
   * @returns {Array<Array<[number,number]>>} 裁剪后的合法折线片段数组（通常 0 或 1 条，跨路时拆为多条）
   */
  function clipPolylineToRoadEdge(pts, {
    stopAt = 'curb',
    flushMarginM = 0.02,
    minKeepLenM = 0.8,
  } = {}) {
    if (!Array.isArray(pts) || pts.length < 2) return [];
    if (!segs.length) return [pts];

    const signedClearance = (x, z) => {
      const q = query(x, z, 4.0);
      if (!q) return Infinity;
      if (stopAt === 'asphalt') return q.distToAsphalt - flushMarginM;
      if (stopAt === 'sidewalk') return q.distToSidewalk - flushMarginM;
      return q.distToCurb - flushMarginM;
    };

    const bisectBoundary = (ax, az, bx, bz, aOut) => {
      let lo = 0, hi = 1;
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) * 0.5;
        const out = signedClearance(ax + (bx - ax) * mid, az + (bz - az) * mid) >= 0;
        if (out === aOut) lo = mid;
        else hi = mid;
      }
      const t = aOut ? lo : hi;
      return [ax + (bx - ax) * t, az + (bz - az) * t];
    };

    const pieces = [];
    let cur = [];
    const flushCur = () => {
      if (cur.length >= 2) {
        let len = 0;
        for (let i = 0; i < cur.length - 1; i++) len += Math.hypot(cur[i + 1][0] - cur[i][0], cur[i + 1][1] - cur[i][1]);
        if (len >= minKeepLenM) pieces.push(cur);
      }
      cur = [];
    };

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.05) continue;
      // 沿长段按 <=2.0m 加密探针，避免整段两端都在路外却横穿中间车行道！
      const subSteps = Math.max(1, Math.ceil(segLen / 2.0));
      for (let s = 0; s < subSteps; s++) {
        const t0 = s / subSteps, t1 = (s + 1) / subSteps;
        const x0 = a[0] + (b[0] - a[0]) * t0, z0 = a[1] + (b[1] - a[1]) * t0;
        const x1 = a[0] + (b[0] - a[0]) * t1, z1 = a[1] + (b[1] - a[1]) * t1;
        const out0 = signedClearance(x0, z0) >= 0;
        const out1 = signedClearance(x1, z1) >= 0;

        if (out0 && out1) {
          if (!cur.length) cur.push([x0, z0]);
          cur.push([x1, z1]);
        } else if (out0 && !out1) {
          const hit = bisectBoundary(x0, z0, x1, z1, true);
          if (!cur.length) cur.push([x0, z0]);
          if (Math.hypot(hit[0] - cur[cur.length - 1][0], hit[1] - cur[cur.length - 1][1]) > 0.02) cur.push(hit);
          flushCur();
        } else if (!out0 && out1) {
          const hit = bisectBoundary(x0, z0, x1, z1, false);
          cur = [hit, [x1, z1]];
        } else {
          flushCur();
        }
      }
    }
    flushCur();
    return pieces;
  }

  /**
   * 检查定向建筑/门廊/雨棚/台阶矩形外框是否侵入车行道或人行道，并给出最小法向退让向量 (dx, dz)
   * @param {{ cx: number, cz: number, w: number, d: number, yaw?: number }} box
   * @param {{ padM?: number, includeSidewalk?: boolean, stepM?: number }} [opts]
   */
  function retreatBoxOutsideRoad(box, {
    padM = 0.6,
    includeSidewalk = true,
    stepM = 1.5,
  } = {}) {
    if (!segs.length || !box) return { ok: true, intrudedM: 0, dx: 0, dz: 0, cx: box?.cx || 0, cz: box?.cz || 0, hitRoadId: null };
    const hw = Math.max(0.2, (box.w || 2) * 0.5);
    const hd = Math.max(0.2, (box.d || 2) * 0.5);
    const yaw = Number(box.yaw || 0);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const toW = (lx, lz) => [box.cx + lx * c + lz * s, box.cz - lx * s + lz * c];

    // 沿四条边 + 中心采样（精准捕获角点/边中点压路）
    const samples = [[box.cx, box.cz]];
    const nx = Math.max(2, Math.ceil((hw * 2) / stepM));
    const nz = Math.max(2, Math.ceil((hd * 2) / stepM));
    for (let i = 0; i <= nx; i++) {
      const lx = -hw + (hw * 2) * (i / nx);
      samples.push(toW(lx, -hd), toW(lx, hd));
    }
    for (let j = 1; j < nz; j++) {
      const lz = -hd + (hd * 2) * (j / nz);
      samples.push(toW(-hw, lz), toW(hw, lz));
    }

    let worstPen = 0;
    let pushX = 0, pushZ = 0;
    let hitRoadId = null;
    for (let i = 0; i < samples.length; i++) {
      const [wx, wz] = samples[i];
      const q = query(wx, wz, padM + 3.0);
      if (!q) continue;
      const clr = (includeSidewalk ? q.distToSidewalk : q.distToCurb) - padM;
      if (clr < 0) {
        const pen = -clr;
        if (pen > worstPen) {
          worstPen = pen;
          // 优先朝建筑中心所在侧退让，防止把整栋楼推到路对面
          const cRelX = box.cx - q.nearestPt[0], cRelZ = box.cz - q.nearestPt[1];
          const dot = cRelX * q.outNormal[0] + cRelZ * q.outNormal[1];
          const sign = dot >= 0 ? 1 : -1;
          pushX = q.outNormal[0] * sign * (pen + 0.08);
          pushZ = q.outNormal[1] * sign * (pen + 0.08);
          hitRoadId = q.seg.roadId;
        }
      }
    }
    if (worstPen <= 0) {
      return { ok: true, intrudedM: 0, dx: 0, dz: 0, cx: box.cx, cz: box.cz, hitRoadId: null };
    }
    return {
      ok: false,
      intrudedM: +worstPen.toFixed(3),
      dx: +pushX.toFixed(3),
      dz: +pushZ.toFixed(3),
      cx: +(box.cx + pushX).toFixed(3),
      cz: +(box.cz + pushZ).toFixed(3),
      hitRoadId,
    };
  }

  /**
   * 快速校验单点街具/树干/灯杆/单车是否避开车行道沥青与道牙
   */
  function isPropClearOfRoad(x, z, radiusM = 0.6, { includeSidewalk = false } = {}) {
    if (!segs.length) return true;
    const q = query(x, z, radiusM + 2.0);
    if (!q) return true;
    const clr = includeSidewalk ? q.distToSidewalk : q.distToCurb;
    return clr >= radiusM;
  }

  return {
    segCount: segs.length,
    query,
    clipPolylineToRoadEdge,
    retreatBoxOutsideRoad,
    isPropClearOfRoad,
  };
}
