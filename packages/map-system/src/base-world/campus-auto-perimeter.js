/**
 * 全站通用 · 零配置高校第一遍完整外围自动生成器（maps/_shared/campus-auto-perimeter.js）
 *
 * 为尚未手写专属 `*-perimeter-data.js` 的 748 所高校（双一流非 211 + 全国本科高校）在 `campus-base-world.js` 内
 * 自动合成与 113 所 985/211 同源的第一遍完整 360° 外围规格（`perimeterSpec`），接入完整 `buildCampusPerimeterKit`
 * + `buildCampusStreetscapeKit`（区域真实围墙/透空栏杆/滨水通透绿篱/临街便民商铺/次级校门/世界米制工字砖人行道/
 * 3D 花岗岩路缘/沥青标线/行道树/单车与车流）：
 *   1. 按真实经纬度（`plan.meta.originWGS84`）分六大地理建筑风貌区（华北/东北/华东/华南/西南/西北华中）配色与树种；
 *   2. 按校园红线各边真实空间关系自动分段：
 *      - 临水/滨江边自动设为 `open_hedge_bollards`（敞开通透望水，绝不拿实墙堵河湖！）；
 *      - 紧邻窄市政街巷的 1–2 段生活边设为平齐无字 `sichuan_snack_strip`（严格 `withAwnings: false`，绝无欧美条纹雨棚！）；
 *      - 主干道沿街设为区域特色 `stone_iron_fence + withHedge: true`；
 *      - 背街安静边界设为 `residential_wall_edge`；
 *   3. 自动识别跨校界车行道口（避开既有 `plan.gates`）生成 1–4 座合标次级校门（带碰撞校验与净空避让）。
 */

function distPtSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function ptInPolyXZ(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

function segIntersectXZ(a, b, c, d) {
  const rX = b[0] - a[0], rZ = b[1] - a[1];
  const sX = d[0] - c[0], sZ = d[1] - c[1];
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpX = c[0] - a[0], qpZ = c[1] - a[1];
  const t = (qpX * sZ - qpZ * sX) / denom;
  const u = (qpX * rZ - qpZ * rX) / denom;
  if (t >= 0.02 && t <= 0.98 && u >= 0 && u <= 1) return [a[0] + t * rX, a[1] + t * rZ];
  return null;
}

function pickRegionalProfile(plan, mapId) {
  const lat = Number(plan?.meta?.originWGS84?.lat) || 32.0;
  const lon = Number(plan?.meta?.originWGS84?.lon) || 115.0;
  let h = 0;
  for (let i = 0; i < (mapId || '').length; i++) h = (Math.imul(h, 31) + mapId.charCodeAt(i)) >>> 0;
  const alt = h & 1;

  if (lat >= 40.5 && lon >= 119.5) {
    // 东北红砖花岗岩学府风
    return {
      fence: { style: 'stone_iron_fence', plinthHex: 0x86888c, pierHex: alt ? 0x9c4d42 : 0xb8aca0, capHex: 0xdedad2, ironHex: 0x242930, wallH: 2.20, plinthH: 0.68, pierSpacing: 4.2, withHedge: true, hedgeOffset: -0.58 },
      resWall: { style: 'residential_wall_edge', wallHex: 0xcfc8be, plinthHex: 0x7c7a76, pierHex: 0xa86458, capHex: 0xe0dcd4, wallH: 2.45, plinthH: 0.56, pierSpacing: 5.5 },
      shopWallHex: 0xcabca8,
      fasciaColors: [0xa6342c, 0x2a4e7c, 0xe8e4dc, 0x363b42, 0xc88a2c],
      guardStyle: 'white_arch',
      trees: ['poplar', 'ginkgo', 'huai'],
      gateAccent: 0x8c3a32,
      gatePier: 0xd8d3ca,
    };
  }
  if (lat >= 35.8 && lon >= 111.5 && lon < 120.5) {
    // 京津冀 / 华北灰砖花岗岩风
    return {
      fence: { style: 'stone_iron_fence', plinthHex: 0x8e9094, pierHex: alt ? 0xc2bab0 : 0x8a5248, capHex: 0xe2dfd8, ironHex: 0x242830, wallH: 2.20, plinthH: 0.72, pierSpacing: 4.2, withHedge: true, hedgeOffset: -0.58 },
      resWall: { style: 'residential_wall_edge', wallHex: 0xd4cfc6, plinthHex: 0x808286, pierHex: 0xc0bbb2, capHex: 0xe4e0d8, wallH: 2.45, plinthH: 0.58, pierSpacing: 5.6 },
      shopWallHex: 0xd2cbc0,
      fasciaColors: [0x2a4d7a, 0x9e322c, 0xe6e2da, 0x2c5c44, 0x343940],
      guardStyle: alt ? 'white_arch' : 'gold_arch',
      trees: ['huai', 'ginkgo', 'sycamore'],
      gateAccent: 0x7a342e,
      gatePier: 0xdcd7ce,
    };
  }
  if (lat < 26.5 && lon >= 106.5) {
    // 华南 / 岭南浅暖白与陶红风
    return {
      fence: { style: 'stone_iron_fence', plinthHex: 0x9c9890, pierHex: alt ? 0xe0dad0 : 0xb26856, capHex: 0xeeeae2, ironHex: 0x233c32, wallH: 2.15, plinthH: 0.62, pierSpacing: 4.2, withHedge: true, hedgeOffset: -0.56 },
      resWall: { style: 'residential_wall_edge', wallHex: 0xe2ddd4, plinthHex: 0x8d8982, pierHex: 0xd4cec4, capHex: 0xeeebe4, wallH: 2.40, plinthH: 0.52, pierSpacing: 5.4 },
      shopWallHex: 0xdcd2c2,
      fasciaColors: [0x24624a, 0xc2442c, 0xedeae2, 0x2b5686, 0xd8a82c],
      guardStyle: 'white_arch',
      trees: ['camphor', 'sycamore', 'huai'],
      gateAccent: 0x9a4638,
      gatePier: 0xe6e2da,
    };
  }
  if (lat < 33.0 && lon < 109.0) {
    // 西南 / 川渝红褐与青灰砖风
    return {
      fence: { style: 'stone_iron_fence', plinthHex: 0x9c968c, pierHex: alt ? 0x7e4e44 : 0x626872, capHex: 0xdad5cc, ironHex: 0x242830, wallH: 2.20, plinthH: 0.58, pierSpacing: 4.4, withHedge: true, hedgeOffset: -0.58 },
      resWall: { style: 'residential_wall_edge', wallHex: 0xd0cbc2, plinthHex: 0x7a7872, pierHex: 0xbcb6ac, capHex: 0xe0ddd5, wallH: 2.50, plinthH: 0.56, pierSpacing: 5.6 },
      shopWallHex: 0xcab6a0,
      fasciaColors: [0xc84628, 0x32363e, 0xdcb42c, 0xe6e2da, 0x2c567e],
      guardStyle: 'green_panel',
      trees: ['ginkgo', 'camphor', 'sycamore'],
      gateAccent: 0x863830,
      gatePier: 0xd8d4cc,
    };
  }
  if (lat >= 27.0 && lat < 35.8 && lon >= 116.5) {
    // 华东 / 长三角红砖或浅石雅致风
    return {
      fence: { style: 'stone_iron_fence', plinthHex: 0x8e9094, pierHex: alt ? 0x9c4a3e : 0xdad5cb, capHex: 0xe6e2da, ironHex: 0x232830, wallH: 2.20, plinthH: 0.70, pierSpacing: 4.1, withHedge: true, hedgeOffset: -0.58 },
      resWall: { style: 'residential_wall_edge', wallHex: 0xdad6ce, plinthHex: 0x85878b, pierHex: 0xc8c4bc, capHex: 0xe8e4dc, wallH: 2.40, plinthH: 0.54, pierSpacing: 5.4 },
      shopWallHex: 0xd0c8bc,
      fasciaColors: [0x265482, 0x942c28, 0xeae7e0, 0x2b5c42, 0x30353c],
      guardStyle: 'green_panel',
      trees: ['sycamore', 'camphor', 'ginkgo'],
      gateAccent: 0x8a3d34,
      gatePier: 0xe0dcd4,
    };
  }
  // 华中 / 西北经典暖石灰栏风
  return {
    fence: { style: 'stone_iron_fence', plinthHex: 0x969086, pierHex: alt ? 0xc2b29e : 0x8c5c4c, capHex: 0xe0dad0, ironHex: 0x262b32, wallH: 2.20, plinthH: 0.66, pierSpacing: 4.2, withHedge: true, hedgeOffset: -0.58 },
    resWall: { style: 'residential_wall_edge', wallHex: 0xd4cdc2, plinthHex: 0x827d75, pierHex: 0xc2bab0, capHex: 0xe2ddd4, wallH: 2.45, plinthH: 0.56, pierSpacing: 5.5 },
    shopWallHex: 0xcfc2b0,
    fasciaColors: [0xb43c2a, 0x2c5280, 0xe8e4dc, 0x2c6044, 0xd29c2c],
    guardStyle: 'white_arch',
    trees: ['sycamore', 'huai', 'ginkgo'],
    gateAccent: 0x843c32,
    gatePier: 0xdad4ca,
  };
}

export function synthesizePass1PerimeterSpec({ plan, outsideContext, config }) {
  const poly = plan?.campusBoundary;
  if (!Array.isArray(poly) || poly.length < 3) return null;
  const mapId = config?.MAP_ID || '';
  if (mapId === 'starter-template') return null;

  const prof = pickRegionalProfile(plan, mapId);
  const outRoads = outsideContext?.roads || [];
  const outBldgs = outsideContext?.buildings || [];
  const planRoads = plan?.roads || [];
  const existingGates = plan?.gates || [];

  // 收集水系用于识别滨水敞开边界
  const waterPolys = [...(outsideContext?.waters || []), ...(plan?.waterBodies || [])]
    .map((w) => w?.p || w?.shorePts)
    .filter((pts) => Array.isArray(pts) && pts.length >= 3);
  const waterLines = [...(outsideContext?.waterways || []), ...(plan?.waterways || [])]
    .map((w) => ({ pts: w?.p || w?.pts, hw: Math.max(3.5, (Number(w?.w || w?.width) || 6.0) * 0.5) }))
    .filter((w) => Array.isArray(w.pts) && w.pts.length >= 2);

  const nearWater = (x, z, pad = 20) => {
    for (const wp of waterPolys) {
      if (ptInPolyXZ(x, z, wp)) return true;
      for (let i = 0; i < wp.length; i++) {
        const a = wp[i], b = wp[(i + 1) % wp.length];
        if (distPtSeg(x, z, a[0], a[1], b[0], b[1]) <= pad) return true;
      }
    }
    for (const wl of waterLines) {
      for (let i = 0; i < wl.pts.length - 1; i++) {
        if (distPtSeg(x, z, wl.pts[i][0], wl.pts[i][1], wl.pts[i + 1][0], wl.pts[i + 1][1]) <= wl.hw + pad) return true;
      }
    }
    return false;
  };

  const outRoadEdgeClearance = (px, pz) => {
    let best = Infinity;
    for (const r of outRoads) {
      const pts = r?.p;
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const hw = (Number(r.w) || 8.0) * 0.5;
      for (let k = 0; k < pts.length - 1; k++) {
        const d = distPtSeg(px, pz, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]) - hw;
        if (d < best) best = d;
      }
    }
    return best;
  };

  const inRoadEdgeClearance = (px, pz) => {
    let best = Infinity;
    for (const r of planRoads) {
      const pts = r?.pts || r?.p;
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const hw = (Number(r.width || r.w) || 6.0) * 0.5;
      for (let k = 0; k < pts.length - 1; k++) {
        const d = distPtSeg(px, pz, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]) - hw;
        if (d < best) best = d;
      }
    }
    return best;
  };

  const ptInsideAnyOutBldg = (px, pz) => {
    for (const ob of outBldgs) {
      const pts = ob?.p;
      if (!Array.isArray(pts) || pts.length < 3) continue;
      if (ptInPolyXZ(px, pz, pts)) return true;
    }
    return false;
  };

  // 查找距某条边最近的平行校外道路
  const findParallelOutRoad = (mx, mz, ux, uz, ox, oz) => {
    let best = null;
    for (const r of outRoads) {
      const pts = r?.p;
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const rw = Number(r.w) || 8.0;
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 6) continue;
        const rux = (b[0] - a[0]) / l, ruz = (b[1] - a[1]) / l;
        if (Math.abs(ux * rux + uz * ruz) < 0.65) continue;
        const d = distPtSeg(mx, mz, a[0], a[1], b[0], b[1]);
        if (d > 42) continue;
        // 确保道路位于边界外侧
        const rmX = (a[0] + b[0]) * 0.5 - mx, rmZ = (a[1] + b[1]) * 0.5 - mz;
        if (rmX * ox + rmZ * oz < -4) continue;
        if (!best || d < best.d) best = { d, w: rw };
      }
    }
    return best;
  };

  // 在任意长度的临街红线边上，逐 6m 采样校验外侧/内侧路缘与水系净空，裁出最干净的一段安全商街区间 [t0, t1]
  const findSafeArcadeSlice = (a, b, ux, uz, ox, oz, len, depth) => {
    const step = 6.0;
    const n = Math.max(4, Math.ceil(len / step));
    const ix = -ox, iz = -oz;
    const ok = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      const px = a[0] + (b[0] - a[0]) * f;
      const pz = a[1] + (b[1] - a[1]) * f;
      // 避开既有主校门前后 24m
      if (existingGates.some((g) => Math.hypot((g.x || 0) - px, (g.z || 0) - pz) < 24)) continue;
      // 避开水系 12m
      if (nearWater(px, pz, 12)) continue;
      // 外墙立面距校外沥青路缘必须留足人行道净空 (>= 2.8m) 且距城市道路不能过远 (<= 24m)
      const outCl = outRoadEdgeClearance(px + ox * 0.8, pz + oz * 0.8);
      if (outCl < 2.8 || outCl > 24.0) continue;
      // 内退进深严禁压盖校内车行道 (>= 1.8m)
      const inMidX = px + ix * (depth * 0.55), inMidZ = pz + iz * (depth * 0.55);
      const inBackX = px + ix * (depth * 0.95), inBackZ = pz + iz * (depth * 0.95);
      if (inRoadEdgeClearance(inMidX, inMidZ) < 1.8 || inRoadEdgeClearance(inBackX, inBackZ) < 1.5) continue;
      if (outRoadEdgeClearance(inMidX, inMidZ) < 2.2) continue;
      ok[k] = 1;
    }
    // 找最长连续安全子段（至少 26m），长边自动裁成 75–135m 合理学府生活街段（两端留通透围栏过渡）
    let bestS = -1, bestE = -1;
    let curS = -1;
    for (let k = 0; k <= n; k++) {
      if (k < n && ok[k]) {
        if (curS < 0) curS = k;
      } else if (curS >= 0) {
        if (k - curS > bestE - bestS) { bestS = curS; bestE = k; }
        curS = -1;
      }
    }
    if (bestS < 0) return null;
    const runLen = ((bestE - bestS) / n) * len;
    if (runLen < 26.0) return null;
    let t0 = Math.max(0.06, bestS / n + 0.5 / n);
    let t1 = Math.min(0.94, bestE / n - 0.5 / n);
    if ((t1 - t0) * len < 24.0) return null;
    const maxStripLen = 128.0;
    if ((t1 - t0) * len > maxStripLen) {
      const mid = (t0 + t1) * 0.5;
      const halfT = (maxStripLen * 0.5) / len;
      t0 = Math.max(t0, mid - halfT);
      t1 = Math.min(t1, mid + halfT);
    }
    return { t0: +t0.toFixed(4), t1: +t1.toFixed(4) };
  };

  const wallSegments = [];
  let commercialEdgesUsed = 0;

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 6.0) continue;
    const ux = dx / len, uz = dz / len;
    let ox = -uz, oz = ux;
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    if (ptInPolyXZ(mx + ox * 3, mz + oz * 3, poly) && !ptInPolyXZ(mx - ox * 3, mz - oz * 3, poly)) {
      ox = -ox; oz = -oz;
    }

    // 1) 滨水通透边
    if (nearWater(mx + ox * 10, mz + oz * 10, 18)) {
      wallSegments.push({ edgeIdx: i, t0: 0, t1: 1, style: 'open_hedge_bollards', plinthHex: 0x8e9094, capHex: 0xd6d2ca });
      continue;
    }

    const nearRoad = findParallelOutRoad(mx, mz, ux, uz, ox, oz);

    // 2) 在紧贴城市生活街巷的 1–3 条临街边布置平齐无字生活商街（逐 6m 端点到端点净空硬校验，0 压路、0 欧美雨棚！）
    const arcadeDepth = 4.6;
    if (
      commercialEdgesUsed < 3
      && nearRoad
      && nearRoad.w <= 15.5
      && len >= 42
    ) {
      const slice = findSafeArcadeSlice(a, b, ux, uz, ox, oz, len, arcadeDepth);
      if (slice) {
        commercialEdgesUsed++;
        wallSegments.push({
          edgeIdx: i,
          t0: slice.t0,
          t1: slice.t1,
          style: 'snack_street_arcade',
          shopArchetype: 'sichuan_snack_strip',
          wallHex: prof.shopWallHex,
          plinthHex: 0x6e6860,
          capHex: 0xe4dfd6,
          ironHex: 0x2b3038,
          wallH: 7.2,
          depth: arcadeDepth,
          pierSpacing: 4.3,
          fasciaColors: prof.fasciaColors,
          withAwnings: false,
          oppositeShops: false,
        });
        if (slice.t0 > 0.01) wallSegments.push({ edgeIdx: i, t0: 0, t1: slice.t0, ...prof.fence });
        if (slice.t1 < 0.99) wallSegments.push({ edgeIdx: i, t0: slice.t1, t1: 1, ...prof.fence });
        continue;
      }
    }

    // 3) 临主干道设为区域特色石基铁艺围栏+绿篱；背街安静段设为规整抹灰院墙
    if (nearRoad) {
      wallSegments.push({ edgeIdx: i, t0: 0, t1: 1, ...prof.fence });
    } else {
      wallSegments.push({ edgeIdx: i, t0: 0, t1: 1, ...prof.resWall });
    }
  }

  // 自动识别跨红线车行道口生成 1–4 座合标次级校门（严格校验校内法向、外侧必通真市政路、严避校外实楼与既有校门 >= 65m）
  const secondaryGates = [];
  for (let i = 0; i < poly.length && secondaryGates.length < 4; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 18) continue;
    const ux = dx / len, uz = dz / len;
    const nx = -uz, nz = ux;
    for (const r of planRoads) {
      const pts = r?.pts || r?.p;
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const rw = Number(r.width || r.w) || 7.0;
      if (rw < 4.5) continue;
      let found = null;
      for (let k = 0; k < pts.length - 1; k++) {
        const hit = segIntersectXZ(a, b, pts[k], pts[k + 1]);
        if (hit) { found = hit; break; }
      }
      if (!found) continue;
      const [gx, gz] = found;
      if (nearWater(gx, gz, 12)) continue;
      if (outRoads.length > 0 && outRoadEdgeClearance(gx, gz) > 24.0) continue;
      if (ptInsideAnyOutBldg(gx, gz)) continue;
      if (existingGates.some((eg) => Math.hypot(eg.x - gx, eg.z - gz) < 65)) continue;
      if (secondaryGates.some((sg) => Math.hypot(sg.x - gx, sg.z - gz) < 85)) continue;
      const rotY = Math.atan2(-uz, ux);
      // 精确测定哪一侧法向指向校内，杜绝门房外探占人行道/马路
      const posIn = ptInPolyXZ(gx + nx * 3.5, gz + nz * 3.5, poly);
      const negIn = ptInPolyXZ(gx - nx * 3.5, gz - nz * 3.5, poly);
      const inwardSign = (!posIn && negIn) ? -1 : 1;
      secondaryGates.push({
        name: `次级出入口${secondaryGates.length + 1}`,
        x: +gx.toFixed(1),
        z: +gz.toFixed(1),
        rotY: +rotY.toFixed(4),
        inwardSign,
        style: secondaryGates.length % 2 === 0 ? 'canopy_gate' : 'modern_stone_portal',
        clearHalfW: +Math.max(5.4, Math.min(7.8, rw * 0.62 + 1.6)).toFixed(1),
        pierH: 4.8,
        pierW: 1.4,
        pierD: 1.45,
        pierHex: prof.gatePier,
        baseHex: 0x7c7b78,
        capHex: 0xe8e4dc,
        beamHex: 0x5c626a,
        accentHex: prof.gateAccent,
        hasSidePortals: false,
        guardhouse: true,
        guardSide: secondaryGates.length % 2 === 0 ? 1 : -1,
      });
      break;
    }
  }

  return {
    _autoSynthesized: true,
    defaultWall: prof.fence,
    wallSegments,
    secondaryGates,
    streetscape: {
      sidewalkStyle: 'warm_gray',
      sidewalkWidth: 3.4,
      guardStyle: prof.guardStyle,
      roadUpgradeDist: 64,
      maxBusShelters: 6,
      maxCars: 32,
      treeSpacing: 15.5,
      streetTreeSpecies: prof.trees,
      enableTrees: true,
      enableBikes: true,
      enableCars: true,
    },
  };
}
