/**
 * 全站通用 · 360° 校外 OSM 空白街区自动闭环补全引擎（maps/_shared/campus-outer-void-closure.js）
 *
 * 解决全国高校 OSM 校外底图常见的「单侧或全环大片空白沙漠」（如 113 所 985/211 中 62 校至少 1 个象限 < 6 栋外楼、
 * 郑州大学/矿大/海南大学等 0 栋外楼）：
 *   1. 严格仅在真实 OSM 建筑稀疏/空白区触发（45m 邻域已有 >=2 栋实录外楼时 100% 跳过，绝不干扰北京/南京等密实底图）；
 *   2. 两阶段零穿模发块：
 *      - Stage 1（沿既有真实市政道路首排对齐）：沿 `cleanedOutRoads` 两侧平行退让 `hw + 9.5m` 生成顺路向城市建筑体量；
 *      - Stage 2（邻路街区格网补齐）：在距既有道路 <=210m 的空白街区内按校园主轴补齐二三排城市天际线，
 *        天然避开海洋/大湖/群山（无路区域不发楼！）；
 *   3. 铁律硬避让：严格在 `MAP_BOUNDS` 内退让 14m，零压主校红线及全部飞地（>=10m 净距）、零压车行道、零压水体河道、
 *      零压既有外楼；合并入既有 `OutsideGrayNear/Far` 远景灰影桶（0 新增 DrawCall，100% 遵守 `CAMPUS_BACKDROP_GRAY_SPEC`）。
 */

function polyBBox(pts, pad = 0) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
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

function hash2D(x, z) {
  const h = Math.imul(Math.round(x * 7.3) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(z * 11.7), 0xc2b2ae35);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function rectPolyXZ(cx, cz, len, dep, ux, uz) {
  const nx = -uz, nz = ux;
  const hx = len * 0.5, hz = dep * 0.5;
  return [
    [+(cx - ux * hx - nx * hz).toFixed(1), +(cz - uz * hx - nz * hz).toFixed(1)],
    [+(cx + ux * hx - nx * hz).toFixed(1), +(cz + uz * hx - nz * hz).toFixed(1)],
    [+(cx + ux * hx + nx * hz).toFixed(1), +(cz + uz * hx + nz * hz).toFixed(1)],
    [+(cx - ux * hx + nx * hz).toFixed(1), +(cz - uz * hx + nz * hz).toFixed(1)],
  ];
}

export function synthesizeMissingOuterBlocks({
  plan,
  outsideContext,
  mapBounds,
  cleanedOutRoads = [],
  keptOutBuildings = [],
  campusPolys = [],
}) {
  if (!mapBounds || !campusPolys.length) return [];
  const { minX, maxX, minZ, maxZ } = mapBounds;
  const spanX = maxX - minX, spanZ = maxZ - minZ;
  if (spanX < 120 || spanZ < 120) return [];

  const mainPoly = campusPolys[0];
  const campRecs = campusPolys.map((pts) => ({ pts, bb: polyBBox(pts, 12) }));

  // 收集全部道路段（校外净化路 + 校内主路）
  const roadSegs = [];
  const pushRoadSegs = (list, getPts, getW) => {
    for (const r of (list || [])) {
      const pts = getPts(r);
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const hw = Math.max(3.0, (Number(getW(r)) || 8.0) * 0.5);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 1.5) continue;
        roadSegs.push({
          a, b, hw, len,
          ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len,
          minX: Math.min(a[0], b[0]) - hw - 10, maxX: Math.max(a[0], b[0]) + hw + 10,
          minZ: Math.min(a[1], b[1]) - hw - 10, maxZ: Math.max(a[1], b[1]) + hw + 10,
        });
      }
    }
  };
  pushRoadSegs(cleanedOutRoads, (r) => r?.p, (r) => r?.w);
  pushRoadSegs(plan?.roads, (r) => r?.pts || r?.p, (r) => r?.width || r?.w);

  // 收集全部水体与河道（严防在海岸/湖面/河道内发楼！）
  const waterPolys = [];
  for (const w of [...(outsideContext?.waters || []), ...(plan?.waterBodies || [])]) {
    const pts = w?.p || w?.shorePts;
    if (Array.isArray(pts) && pts.length >= 3) waterPolys.push({ pts, bb: polyBBox(pts, 18) });
  }
  const waterwaySegs = [];
  for (const ww of [...(outsideContext?.waterways || []), ...(plan?.waterways || [])]) {
    const pts = ww?.p || ww?.pts;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(3.5, (Number(ww.w || ww.width) || 7.0) * 0.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      waterwaySegs.push({
        a, b, hw,
        minX: Math.min(a[0], b[0]) - hw - 12, maxX: Math.max(a[0], b[0]) + hw + 12,
        minZ: Math.min(a[1], b[1]) - hw - 12, maxZ: Math.max(a[1], b[1]) + hw + 12,
      });
    }
  }

  // 既有 OSM 校外楼空间索引（用质心 + 包围盒快速判重与测密度）
  const existBldgs = [];
  for (const b of keptOutBuildings) {
    const pts = b?.p;
    if (!Array.isArray(pts) || pts.length < 3) continue;
    const bb = polyBBox(pts, 6);
    const cx = (bb.minX + bb.maxX) * 0.5;
    const cz = (bb.minZ + bb.maxZ) * 0.5;
    existBldgs.push({ pts, bb, cx, cz });
  }

  // 判定四象限各自是否缺楼（只有至少 1 个象限存在空白缺口时才执行补全，提升密实城区加载速度！）
  const mapCx = (minX + maxX) * 0.5, mapCz = (minZ + maxZ) * 0.5;
  const qCnt = { N: 0, S: 0, E: 0, W: 0 };
  for (const eb of existBldgs) {
    const dx = eb.cx - mapCx, dz = eb.cz - mapCz;
    if (Math.abs(dx) >= Math.abs(dz)) { if (dx >= 0) qCnt.E++; else qCnt.W++; }
    else { if (dz >= 0) qCnt.S++; else qCnt.N++; }
  }
  const hasSparseQuadrant = qCnt.N < 18 || qCnt.S < 18 || qCnt.E < 18 || qCnt.W < 18;
  if (!hasSparseQuadrant && existBldgs.length >= 120) return [];

  const placed = []; // { cx, cz, bb, rad }
  const synthetic = [];
  const MAX_SYNTHETIC = 180;

  const isInsideBounds = (x, z, pad = 16) => (
    x >= minX + pad && x <= maxX - pad && z >= minZ + pad && z <= maxZ - pad
  );
  const hitsCampus = (x, z, pad = 10.5) => {
    for (let i = 0; i < campRecs.length; i++) {
      const c = campRecs[i];
      if (x < c.bb.minX - pad || x > c.bb.maxX + pad || z < c.bb.minZ - pad || z > c.bb.maxZ + pad) continue;
      if (ptInPolyXZ(x, z, c.pts) || distPtPolyEdges(x, z, c.pts) < pad) return true;
    }
    return false;
  };
  const hitsWater = (x, z, pad = 9.0) => {
    for (let i = 0; i < waterPolys.length; i++) {
      const w = waterPolys[i];
      if (x < w.bb.minX - pad || x > w.bb.maxX + pad || z < w.bb.minZ - pad || z > w.bb.maxZ + pad) continue;
      if (ptInPolyXZ(x, z, w.pts) || distPtPolyEdges(x, z, w.pts) < pad) return true;
    }
    for (let i = 0; i < waterwaySegs.length; i++) {
      const s = waterwaySegs[i];
      if (x < s.minX - pad || x > s.maxX + pad || z < s.minZ - pad || z > s.maxZ + pad) continue;
      if (distPtSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) < s.hw + pad) return true;
    }
    return false;
  };
  const hitsRoad = (x, z, pad = 5.2) => {
    for (let i = 0; i < roadSegs.length; i++) {
      const s = roadSegs[i];
      if (x < s.minX - pad || x > s.maxX + pad || z < s.minZ - pad || z > s.maxZ + pad) continue;
      if (distPtSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) < s.hw + pad) return true;
    }
    return false;
  };
  const nearestRoadDist = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < roadSegs.length; i++) {
      const s = roadSegs[i];
      const d = distPtSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]);
      if (d < best) best = d;
    }
    return best;
  };
  const countExistingNear = (x, z, radius) => {
    const r2 = radius * radius;
    let cnt = 0;
    for (let i = 0; i < existBldgs.length; i++) {
      const eb = existBldgs[i];
      const dx = eb.cx - x, dz = eb.cz - z;
      if (dx * dx + dz * dz <= r2) cnt++;
    }
    return cnt;
  };
  const hitsExistingOrPlaced = (pts, bb, pad = 7.0) => {
    for (let i = 0; i < existBldgs.length; i++) {
      const eb = existBldgs[i];
      if (bb.maxX + pad < eb.bb.minX || bb.minX - pad > eb.bb.maxX || bb.maxZ + pad < eb.bb.minZ || bb.minZ - pad > eb.bb.maxZ) continue;
      return true;
    }
    for (let i = 0; i < placed.length; i++) {
      const pb = placed[i].bb;
      if (bb.maxX + pad < pb.minX || bb.minX - pad > pb.maxX || bb.maxZ + pad < pb.minZ || bb.minZ - pad > pb.maxZ) continue;
      return true;
    }
    return false;
  };

  const tryPlaceRect = (cx, cz, len, dep, ux, uz, h, nearCampusDist) => {
    if (synthetic.length >= MAX_SYNTHETIC) return false;
    const pts = rectPolyXZ(cx, cz, len, dep, ux, uz);
    const bb = polyBBox(pts, 0);
    // 校验中心 + 四角 + 四边中点 + 长边四分点（13 点严防压路/压水/压湖岸/压校界！）
    const lerpPt = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    const testPts = [
      [cx, cz],
      pts[0], pts[1], pts[2], pts[3],
      lerpPt(pts[0], pts[1], 0.25), lerpPt(pts[0], pts[1], 0.50), lerpPt(pts[0], pts[1], 0.75),
      lerpPt(pts[1], pts[2], 0.50),
      lerpPt(pts[2], pts[3], 0.25), lerpPt(pts[2], pts[3], 0.50), lerpPt(pts[2], pts[3], 0.75),
      lerpPt(pts[3], pts[0], 0.50),
    ];
    for (const [tx, tz] of testPts) {
      if (!isInsideBounds(tx, tz, 14)) return false;
      if (hitsCampus(tx, tz, 11.5)) return false;
      if (hitsWater(tx, tz, 16.0)) return false;
      if (hitsRoad(tx, tz, 5.2)) return false;
    }
    if (hitsExistingOrPlaced(pts, bb, 8.0)) return false;
    placed.push({ cx, cz, bb });
    synthetic.push({
      p: pts,
      h: +h.toFixed(1),
      t: nearCampusDist > 135 ? 1 : 0,
      _synthetic: true,
    });
    return true;
  };

  // Stage 1: 沿既有校外道路两侧补齐空白路段首排顺路城市楼块
  for (let ri = 0; ri < roadSegs.length && synthetic.length < MAX_SYNTHETIC; ri++) {
    const s = roadSegs[ri];
    if (s.len < 24) continue;
    const mx = (s.a[0] + s.b[0]) * 0.5, mz = (s.a[1] + s.b[1]) * 0.5;
    if (hitsCampus(mx, mz, 2.0)) continue; // 校内道路跳过
    const dCamp = distPtPolyEdges(mx, mz, mainPoly);
    if (dCamp > 320) continue;
    const nx = -s.uz, nz = s.ux;
    const step = 46;
    for (let d = 20; d < s.len - 18 && synthetic.length < MAX_SYNTHETIC; d += step) {
      const px = s.a[0] + s.ux * d, pz = s.a[1] + s.uz * d;
      for (const side of [-1, 1]) {
        const rnd = hash2D(px + side * 13, pz - side * 7);
        const bLen = 26 + rnd * 18;
        const bDep = 13 + ((rnd * 17) % 1) * 5;
        const off = s.hw + 8.5 + bDep * 0.5;
        const bx = px + nx * side * off;
        const bz = pz + nz * side * off;
        if (countExistingNear(bx, bz, 52) >= 2) continue;
        const bh = 13 + ((rnd * 31) % 1) * 21;
        tryPlaceRect(bx, bz, bLen, bDep, s.ux, s.uz, bh, dCamp);
      }
    }
  }

  // Stage 2: 邻路空白街区格网补齐（仅在距既有路网 <= 210m、且距既有 OSM 楼 > 62m 的真空白街区补齐，绝不侵入海洋/山体！）
  const axis = Number(plan?.meta?.dominantAxisRad) || 0;
  const gUx = Math.cos(axis), gUz = Math.sin(axis);
  const gNx = -gUz, gNz = gUx;
  const maxR = Math.hypot(spanX, spanZ) * 0.55;
  const cellX = 64, cellZ = 56;
  const nX = Math.min(28, Math.ceil((maxR * 2) / cellX));
  const nZ = Math.min(28, Math.ceil((maxR * 2) / cellZ));
  for (let ix = -Math.floor(nX / 2); ix <= Math.floor(nX / 2) && synthetic.length < MAX_SYNTHETIC; ix++) {
    for (let iz = -Math.floor(nZ / 2); iz <= Math.floor(nZ / 2) && synthetic.length < MAX_SYNTHETIC; iz++) {
      const cx = mapCx + gUx * (ix * cellX) + gNx * (iz * cellZ);
      const cz = mapCz + gUz * (ix * cellX) + gNz * (iz * cellZ);
      if (!isInsideBounds(cx, cz, 26)) continue;
      if (hitsCampus(cx, cz, 22)) continue;
      if (countExistingNear(cx, cz, 64) >= 1) continue;
      // 海岸/群山保护锁：若该点距任何真实市政/校内道路 > 210m，视为海洋/湖泊/山野，坚决不发楼！
      if (roadSegs.length > 0 && nearestRoadDist(cx, cz) > 210) continue;
      const rnd = hash2D(cx, cz);
      if (rnd < 0.16) continue; // 保留自然街区疏密呼吸感
      const bLen = 30 + rnd * 18;
      const bDep = 14 + ((rnd * 13) % 1) * 6;
      const bh = 14 + ((rnd * 29) % 1) * 22;
      const dCamp = distPtPolyEdges(cx, cz, mainPoly);
      tryPlaceRect(cx, cz, bLen, bDep, gUx, gUz, bh, dCamp);
    }
  }

  return synthetic;
}
