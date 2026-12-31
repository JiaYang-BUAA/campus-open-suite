/**
 * 全站通用高校 · 街景实证外围围墙 / 铁艺栏杆 / 次级校门合批构建器（maps/_shared/campus-perimeter-kit.js）
 *
 * 设计原则：
 *   1. 100% 合批静态 BufferGeometry（每校整个 3–6km 校界围墙 + 铁艺栏杆 + 绿篱仅占 3–4 个 DrawCall，60 FPS 流畅）；
 *   2. 支持按东/南/西/北四面或局部矩形框（zoneBoxes）分样式配置真实围墙形制：
 *        - 'stone_iron_fence'   : 砖石矮基座 + 压顶石条 + 定期方柱墩与柱帽 + 深色铁艺上下横梁与竖杆（可选顶部圆环/绿篱）
 *        - 'brick_pier_wall'    : 实心砖/粉刷墙 + 勒脚基座 + 周期方柱墩与柱帽 + 坡面/平顶压顶（可选顶部传统镂空花格窗带）
 *        - 'white_pillar_wall'  : 浅暖白/米白墙段 + 对比色深灰方柱墩 + 青灰双坡瓦压顶
 *        - 'open_hedge_bollards': 敞开式修剪绿篱（CAMPUS_HEDGE_MAT, receiveShadow=false）+ 路缘石 + 等距石/钢阻车柱
 *   3. 严格避让全部校门与跨界道路/步径/水系开口（wallOpenings），次级校门仅在两侧门柱与值班亭设碰撞盒，绝不侵占车行道；
 *   4. 严格遵守全站合规与防闪红线：无商业标识、无路牌/宣传栏文字、无监控/消防/配电构件、零屋顶设备、哑光防闪材质。
 */
import * as THREE from '../../../../vendor/three/build/three.module.js';
import { CAMPUS_HEDGE_MAT, createXylDataTexture } from '../../../world-kits/src/campus-materials.js';
import { addCampusBikesBatch } from '../../../world-kits/src/campus-bikes.js';

let _sharedPerimeterMasonryTex = null;
/**
 * 大运村/学院路同源纯 CPU 256×256 干挂石材与砖缝肌理 DataTexture（零 bare CanvasTexture，与 vertexColors 乘算保持各校实拍原色！）
 */
export function getSharedPerimeterMasonryTex() {
  if (_sharedPerimeterMasonryTex) return _sharedPerimeterMasonryTex;
  _sharedPerimeterMasonryTex = createXylDataTexture(256, 256, (data, W, H) => {
    const rowH = 32; // 每层干挂石材/砌块 32px（2.4m 模数下 ~0.30m）
    const colW = 64; // 错缝块宽 64px（~0.60m）
    for (let y = 0; y < H; y++) {
      const row = (y / rowH) | 0;
      const ly = y - row * rowH;
      const stagger = (row & 1) ? (colW >> 1) : 0;
      for (let x = 0; x < W; x++) {
        const sx = (x + stagger) % W;
        const col = (sx / colW) | 0;
        const lx = sx - col * colW;
        // 块间极轻微色调起伏（不抢色、低频零摩尔纹）
        const cellH = (((row * 73 + col * 197) ^ (row * 19)) & 15) - 7;
        const fine = ((((x >> 1) * 31 + (y >> 1) * 57) ^ ((x >> 1) * 13)) & 7) - 3;
        let v = 246 + Math.round(cellH * 0.65) + Math.round(fine * 0.45);
        // 柔和低对比石缝 + 极轻上沿高光
        if (ly === 0 || lx === 0) v -= 22;
        else if (ly === 1 || lx === 1) v -= 8;
        else if (ly === 2) v += 4;
        v = Math.max(198, Math.min(255, v));
        const idx = (y * W + x) * 4;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = Math.max(194, v - 2);
        data[idx + 3] = 255;
      }
    }
  });
  return _sharedPerimeterMasonryTex;
}

function hexToLinRGB(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function shadeRGB(rgb, mul) {
  return [
    Math.min(1, rgb[0] * mul),
    Math.min(1, rgb[1] * mul),
    Math.min(1, rgb[2] * mul),
  ];
}

function pushOrientedBox(bkt, cx, cy, cz, lenX, hY, thickZ, ux, uz, rgb, tileM = 2.4) {
  // Local axes: X along (ux, 0, uz), Y along (0, 1, 0), Z along (-uz, 0, ux)
  const hx = lenX * 0.5, hy = hY * 0.5, hz = thickZ * 0.5;
  const nx = -uz, nz = ux;
  const inv = 1.0 / Math.max(0.1, tileM);
  const pt = (lx, ly, lz) => [
    cx + ux * lx + nx * lz,
    cy + ly,
    cz + uz * lx + nz * lz,
  ];
  const emitQuad = (p0, p1, p2, p3, fnx, fny, fnz, fMul = 1.0, uSpan = 1, vSpan = 1) => {
    const col = fMul === 1.0 ? rgb : shadeRGB(rgb, fMul);
    bkt.pos.push(
      p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2],
      p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2],
    );
    for (let k = 0; k < 6; k++) {
      bkt.norm.push(fnx, fny, fnz);
      bkt.col.push(col[0], col[1], col[2]);
    }
    if (bkt.uv) {
      bkt.uv.push(0, 0, uSpan, 0, uSpan, vSpan, 0, 0, uSpan, vSpan, 0, vSpan);
    }
  };
  const v000 = pt(-hx, -hy, -hz), v100 = pt(hx, -hy, -hz), v110 = pt(hx, hy, -hz), v010 = pt(-hx, hy, -hz);
  const v001 = pt(-hx, -hy, hz),  v101 = pt(hx, -hy, hz),  v111 = pt(hx, hy, hz),  v011 = pt(-hx, hy, hz);
  const uX = lenX * inv, uY = hY * inv, uZ = thickZ * inv;
  // +Z face (normal = +n)
  emitQuad(v001, v101, v111, v011, nx, 0, nz, 1.00, uX, uY);
  // -Z face (normal = -n)
  emitQuad(v100, v000, v010, v110, -nx, 0, -nz, 0.94, uX, uY);
  // +Y top face
  emitQuad(v011, v111, v110, v010, 0, 1, 0, 1.06, uX, uZ);
  // +X end face
  emitQuad(v101, v100, v110, v111, ux, 0, uz, 0.96, uZ, uY);
  // -X end face
  emitQuad(v000, v001, v011, v010, -ux, 0, -uz, 0.96, uZ, uY);
}

function makeVColGeo(bkt) {
  if (!bkt.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(bkt.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(bkt.norm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(bkt.col, 3));
  if (bkt.uv && bkt.uv.length) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(bkt.uv, 2));
  }
  g.computeBoundingSphere();
  return g;
}

/**
 * 2D 精确斜接（Miter）交点求解：在共享角点 v 处求两侧偏移线 (P-v)·nPrev = offPrev 与 (P-v)·nCurr = offCurr 的唯一交点。
 * 保证任意夹角（60°–140°，凸角与凹角）的商业连廊主楼身、屋顶女儿墙、底台基与二层挑檐 0.00m 连续齐平转弯，零突兀山墙与错台！
 */
function offsetCornerPt(v, nPrev, offPrev, nCurr, offCurr, maxMult = 2.1) {
  if (!nPrev && !nCurr) return [v[0], v[1]];
  if (!nPrev) return [v[0] + nCurr[0] * offCurr, v[1] + nCurr[1] * offCurr];
  if (!nCurr) return [v[0] + nPrev[0] * offPrev, v[1] + nPrev[1] * offPrev];
  const det = nPrev[0] * nCurr[1] - nPrev[1] * nCurr[0];
  if (Math.abs(det) < 0.14) {
    const ax = nPrev[0] + nCurr[0], az = nPrev[1] + nCurr[1];
    const al = Math.hypot(ax, az) || 1;
    const avgO = (offPrev + offCurr) * 0.5;
    return [v[0] + (ax / al) * avgO, v[1] + (az / al) * avgO];
  }
  let dx = (offPrev * nCurr[1] - nPrev[1] * offCurr) / det;
  let dz = (nPrev[0] * offCurr - offPrev * nCurr[0]) / det;
  const maxD = Math.max(Math.abs(offPrev), Math.abs(offCurr), 0.1) * maxMult;
  const dl = Math.hypot(dx, dz);
  if (dl > maxD && dl > 1e-6) {
    dx *= maxD / dl;
    dz *= maxD / dl;
  }
  return [v[0] + dx, v[1] + dz];
}

/**
 * 发射严格外法向、带世界米制 UV 的斜接四边形棱柱（p0->p1 为临街外沿，q1->q0 为内侧背缘）。
 * 支持 skipStartCap / skipEndCap 跳过连续转角内部共享竖面，彻底消除 coplanarV！
 */
function pushMiteredQuadPrism(bkt, p0, p1, q1, q0, yBot, yTop, rgb, tileM = 2.4, skipStartCap = false, skipEndCap = false) {
  if (yTop <= yBot) return;
  const h = yTop - yBot;
  const inv = 1.0 / Math.max(0.1, tileM);
  // 判定绕序：在 Three.js XZ 平面 (+X 右, +Z 朝前, +Y 向上) 中，sum(x_i*z_{i+1} - x_{i+1}*z_i) < 0 为顶面朝 +Y 的逆时针绕序
  const ringRaw = [
    { pt: p0, skip: false },
    { pt: p1, skip: skipEndCap },
    { pt: q1, skip: false },
    { pt: q0, skip: skipStartCap },
  ];
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const a = ringRaw[i].pt, b = ringRaw[(i + 1) % 4].pt;
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(area2) < 0.04) return;
  // 若绕序为顺时针（area2 > 0），反转顶点并保留每条边对应的 skip 标记
  let pts, edgeSkip;
  if (area2 < 0) {
    pts = [p0, p1, q1, q0];
    edgeSkip = [false, skipEndCap, false, skipStartCap];
  } else {
    pts = [p0, q0, q1, p1];
    edgeSkip = [skipStartCap, false, skipEndCap, false];
  }

  const emitQuad = (a, b, c, d, fnx, fny, fnz, fMul, u0, v0, u1, v1, u2, v2, u3, v3) => {
    const col = fMul === 1.0 ? rgb : shadeRGB(rgb, fMul);
    bkt.pos.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2],
    );
    for (let k = 0; k < 6; k++) {
      bkt.norm.push(fnx, fny, fnz);
      bkt.col.push(col[0], col[1], col[2]);
    }
    if (bkt.uv) {
      bkt.uv.push(u0, v0, u1, v1, u2, v2, u0, v0, u2, v2, u3, v3);
    }
  };

  // Top face (+Y) with seamless world-planar metric UV
  const t0 = [pts[0][0], yTop, pts[0][1]];
  const t1 = [pts[1][0], yTop, pts[1][1]];
  const t2 = [pts[2][0], yTop, pts[2][1]];
  const t3 = [pts[3][0], yTop, pts[3][1]];
  emitQuad(
    t0, t1, t2, t3, 0, 1, 0, 1.06,
    pts[0][0] * inv, pts[0][1] * inv,
    pts[1][0] * inv, pts[1][1] * inv,
    pts[2][0] * inv, pts[2][1] * inv,
    pts[3][0] * inv, pts[3][1] * inv,
  );

  // 4 vertical side faces (outward normal = (-ez, 0, +ex) for CCW top winding)
  const vH = h * inv;
  for (let i = 0; i < 4; i++) {
    if (edgeSkip[i]) continue;
    const u = pts[i], v = pts[(i + 1) % 4];
    const ex = v[0] - u[0], ez = v[1] - u[1];
    const el = Math.hypot(ex, ez);
    if (el < 0.02) continue;
    const fnx = -ez / el, fnz = ex / el;
    const fMul = (i === 0 || i === 2) ? (fnx * 0.3 + fnz * 0.7 >= 0 ? 1.00 : 0.94) : 0.96;
    const uL = el * inv;
    emitQuad(
      [u[0], yBot, u[1]], [v[0], yBot, v[1]], [v[0], yTop, v[1]], [u[0], yTop, u[1]],
      fnx, 0, fnz, fMul,
      0, 0, uL, 0, uL, vH, 0, vH,
    );
  }
}

/**
 * 发射 3D 斜坡双色条纹商业遮阳雨棚（顶面分条交替暖白/彩条 + 两侧三角侧挡板 + 前沿垂帘 + 细铁艺斜撑杆）
 * 在 45° 鸟瞰与贴街人视下均为最具辨识度的真实高校商业街/小吃街建筑语汇（100% 纯几何无字合规）。
 */
function pushSlopedAwning(trimBkt, metalBkt, cx, cz, spanW, projD, yWallTop, yFrontDrop, valanceH, ux, uz, outX, outZ, rgbA, rgbB, frameRGB) {
  if (spanW < 1.2 || projD < 0.45) return;
  const hw = spanW * 0.5;
  const backOff = 0.06;
  const frontOff = backOff + projD;
  const emitQ = (bkt, a, b, c, d, fnx, fny, fnz, rgb, fMul = 1.0) => {
    const col = fMul === 1.0 ? rgb : shadeRGB(rgb, fMul);
    bkt.pos.push(
      a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
      a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2],
    );
    for (let k = 0; k < 6; k++) {
      bkt.norm.push(fnx, fny, fnz);
      bkt.col.push(col[0], col[1], col[2]);
    }
  };
  const emitTri = (bkt, a, b, c, fnx, fny, fnz, rgb, fMul = 1.0) => {
    const col = fMul === 1.0 ? rgb : shadeRGB(rgb, fMul);
    bkt.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) {
      bkt.norm.push(fnx, fny, fnz);
      bkt.col.push(col[0], col[1], col[2]);
    }
  };
  const pt = (s, y, o) => [cx + ux * s + outX * o, y, cz + uz * s + outZ * o];
  const dy = yWallTop - yFrontDrop;
  const sl = Math.hypot(projD, dy) || 1;
  // 斜面向上外法向（+Y 向上，+out 朝街），并赋予 0.055m 真实 3D 顶棚厚度彻底消灭双面共面自阴影变黑！
  const snx = (dy / sl) * outX, sny = projD / sl, snz = (dy / sl) * outZ;
  const thick = 0.055;
  const ptB = (s, y, o) => [cx + ux * s + outX * o - snx * thick, y - sny * thick, cz + uz * s + outZ * o - snz * thick];
  // 几何验证绕序（直接用叉积对齐目标法向，永不翻转或背面剔除！）
  const emitOrientedQ = (bkt, a, b, c, d, fnx, fny, fnz, rgb, fMul = 1.0) => {
    const ux1 = b[0] - a[0], uy1 = b[1] - a[1], uz1 = b[2] - a[2];
    const vx1 = c[0] - a[0], vy1 = c[1] - a[1], vz1 = c[2] - a[2];
    const gx = uy1 * vz1 - uz1 * vy1, gy = uz1 * vx1 - ux1 * vz1, gz = ux1 * vy1 - uy1 * vx1;
    if (gx * fnx + gy * fny + gz * fnz >= 0) emitQ(bkt, a, b, c, d, fnx, fny, fnz, rgb, fMul);
    else emitQ(bkt, a, d, c, b, fnx, fny, fnz, rgb, fMul);
  };

  // 顶面条纹（每条宽约 0.44m，奇数条数保证两端对称）
  let nStripes = Math.max(5, Math.min(15, Math.round(spanW / 0.44)));
  if (nStripes % 2 === 0) nStripes += 1;
  const sw = spanW / nStripes;
  for (let i = 0; i < nStripes; i++) {
    const s0 = -hw + i * sw, s1 = s0 + sw;
    const rgb = (i % 2 === 0) ? rgbA : rgbB;
    const b0 = pt(s0, yWallTop, backOff), b1 = pt(s1, yWallTop, backOff);
    const f1 = pt(s1, yFrontDrop, frontOff), f0 = pt(s0, yFrontDrop, frontOff);
    emitOrientedQ(trimBkt, b0, f0, f1, b1, snx, sny, snz, rgb, 1.06);
    const bb0 = ptB(s0, yWallTop, backOff), bb1 = ptB(s1, yWallTop, backOff);
    const bf1 = ptB(s1, yFrontDrop, frontOff), bf0 = ptB(s0, yFrontDrop, frontOff);
    emitOrientedQ(trimBkt, bb0, bb1, bf1, bf0, -snx, -sny, -snz, rgb, 0.78);
    // 前沿垂直遮阳垂帘（带 0.03m 厚度防共面自影）
    const v0 = pt(s0, yFrontDrop - valanceH, frontOff), v1 = pt(s1, yFrontDrop - valanceH, frontOff);
    const vb0 = pt(s0, yFrontDrop - valanceH, frontOff - 0.03), vb1 = pt(s1, yFrontDrop - valanceH, frontOff - 0.03);
    const fb0 = pt(s0, yFrontDrop, frontOff - 0.03), fb1 = pt(s1, yFrontDrop, frontOff - 0.03);
    emitOrientedQ(trimBkt, v0, v1, f1, f0, outX, 0, outZ, rgb, 0.98);
    emitOrientedQ(trimBkt, vb1, vb0, fb0, fb1, -outX, 0, -outZ, rgb, 0.74);
  }
  // 两侧三角封闭端盖（外侧与内侧分错 0.035m 防自阴影）
  for (const side of [-1, 1]) {
    const s = side * hw;
    const sIn = s - side * 0.035;
    const topB = pt(s, yWallTop, backOff), botB = pt(s, yFrontDrop, backOff), frt = pt(s, yFrontDrop, frontOff);
    const topI = pt(sIn, yWallTop, backOff), botI = pt(sIn, yFrontDrop, backOff), frtI = pt(sIn, yFrontDrop, frontOff);
    const nX = ux * side, nZ = uz * side;
    const emitOrientedTri = (a, b, c, fnx, fnz, fMul) => {
      const gx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      const gz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (gx * fnx + gz * fnz >= 0) emitTri(trimBkt, a, b, c, fnx, 0, fnz, rgbA, fMul);
      else emitTri(trimBkt, a, c, b, fnx, 0, fnz, rgbA, fMul);
    };
    emitOrientedTri(topB, botB, frt, nX, nZ, 0.94);
    emitOrientedTri(topI, frtI, botI, -nX, -nZ, 0.76);
    // 两侧细暗金属侧臂支撑杆
    const armMidO = backOff + projD * 0.48;
    const armY = yFrontDrop - 0.06;
    pushOrientedBox(metalBkt, cx + ux * (s - side * 0.08) + outX * armMidO, armY, cz + uz * (s - side * 0.08) + outZ * armMidO, 0.055, 0.055, projD * 0.92, ux, uz, frameRGB);
  }
  // 前缘细金属压条与后墙压槽
  pushOrientedBox(metalBkt, cx + outX * (frontOff + 0.015), yFrontDrop + 0.01, cz + outZ * (frontOff + 0.015), spanW + 0.04, 0.05, 0.04, ux, uz, frameRGB);
  pushOrientedBox(metalBkt, cx + outX * (backOff + 0.02), yWallTop + 0.02, cz + outZ * (backOff + 0.02), spanW + 0.06, 0.07, 0.06, ux, uz, frameRGB);
}

/**
 * 真实中国高校沿街商业街 1F 精雕立面发射器 v3.0（实拍全景驱动，默认零欧美条纹雨棚！）
 * 支持 4 种真实中国大学街景实拍形制（shopArchetype）：
 *   1. 'modern_stone_colonnade'（现代干挂石材柱廊商街，如川大磨子桥）：
 *        通高粗石柱墩分隔大开间 + 柱间内嵌平齐门头灯箱板 + 通高深框玻璃橱窗 + 2F 满格大幕墙窗，零雨棚、零法式栏杆；
 *   2. 'loft_curtain_shops'（现代暗灰双层幕墙底商，如复旦政民路）：
 *        深灰/混凝土立面框架 + 2F 通长多格玻璃幕墙 + 外凸平齐高门头灯箱带（实拍配色）+ 落地深框商铺门窗，零雨棚；
 *   3. 'sichuan_snack_strip'（经典高校小吃/便民排档底商，如川大红瓦寺/共和路、国定路对侧，默认形制）：
 *        密排多彩平齐门头灯箱带 + 浅挑混凝土雨檐 + 暖光底商门窗 + 朴实 2F 住宅窗，默认零条纹雨棚；
 *   4. 'striped_awning_cafe'（仅当实拍图明确存在布艺条纹雨棚时显式开启）。
 * 所有配色支持直接由实拍全景逐段指定（fasciaColors），100% 零文字、零Logo、零屋顶设备。
 */
const SHOP_FASCIA_THEMES = [
  { sign: 0x9e322a, frame: 0x262b32, awning: 0x9e322a, trim: 0xede7dc, interior: 0xead8b8, clad: 0xd6cfc4 }, // 0 砖红餐饮
  { sign: 0x262a30, frame: 0x1b1e23, awning: 0x353b44, trim: 0xd8c28c, interior: 0xecdcb8, clad: 0x343942 }, // 1 炭黑现代店
  { sign: 0xe6e3dc, frame: 0x2c323a, awning: 0x6b4a34, trim: 0x3a4048, interior: 0xeee0c2, clad: 0xdcd8d0 }, // 2 米白简洁门头
  { sign: 0x275a8a, frame: 0x1e3044, awning: 0x275a8a, trim: 0xebf0f5, interior: 0xe2e6e6, clad: 0xc9d0d8 }, // 3 蓝底便民/服务
  { sign: 0xc4482a, frame: 0x33241f, awning: 0xc4482a, trim: 0xf2e8d8, interior: 0xf0dab2, clad: 0xdccbb8 }, // 4 橙红小吃/烧烤
  { sign: 0x2c6648, frame: 0x1f3328, awning: 0x2c6648, trim: 0xedf0ea, interior: 0xe8ddc2, clad: 0xcfd4cc }, // 5 深绿超市/便利
  { sign: 0xd4a62c, frame: 0x382e1e, awning: 0xd4a62c, trim: 0xf6f0df, interior: 0xf2e0b6, clad: 0xded4be }, // 6 亮黄果蔬/快餐
  { sign: 0xcfcfcb, frame: 0x2b3036, awning: 0x5c626a, trim: 0x4a5058, interior: 0xe8dec8, clad: 0xc6c8ca }, // 7 银灰现代门头
];
const AWNING_CREAM_RGB = hexToLinRGB(0xf5efe2);
const GLOW_STRIP_RGB   = hexToLinRGB(0xf8ecd2);
const COUNTER_WOOD_RGB = hexToLinRGB(0x7c573c);
const DOOR_HANDLE_RGB  = hexToLinRGB(0xd6d2c8);

function emitCommercialGroundFloorRow({
  masonryBkt,
  trimBkt,
  metalBkt,
  shopWarmBkt,
  a,
  ux,
  uz,
  outX,
  outZ,
  mStart,
  usableLen,
  yBot,
  bayTarget = 4.2,
  seedBase = 0,
  baseRGB,
  trimRGB,
  frameRGB,
  wallFrontOff = 0.0,
  archetype = 'sichuan_snack_strip',
  fasciaColors = null,
  withAwnings = false,
  allowBlade = false,
  compact = false,
  canProjectAwning = null,
}) {
  const isColonnade = archetype === 'modern_stone_colonnade';
  const isLoft      = archetype === 'loft_curtain_shops';
  const useAwnings  = withAwnings === true || archetype === 'striped_awning_cafe';
  const effBayW = isColonnade ? Math.max(4.4, Math.min(6.0, bayTarget || 5.2)) : Math.max(3.4, Math.min(5.2, bayTarget || 4.2));
  const nBays = Math.max(1, Math.round(usableLen / effBayW));
  const sbLen = usableLen / nBays;

  // 柱廊型按柱距单开间对齐（少数并两跨大店）；排档/幕墙型自然划分 1 间与 2 间商铺
  const units = [];
  let bi = 0;
  let uIdx = 0;
  while (bi < nBays) {
    const h = Math.abs((seedBase * 31 + bi * 17 + uIdx * 13) % 100);
    const take2 = isColonnade
      ? ((bi + 2 <= nBays) && (h < 22))
      : ((bi + 2 <= nBays) && (h < 38));
    units.push({ b0: bi, b1: bi + (take2 ? 2 : 1), uIdx });
    bi += take2 ? 2 : 1;
    uIdx++;
  }

  const wf = wallFrontOff;
  const fTop = isColonnade ? 4.18 : (compact ? 3.78 : 3.92);
  let prevThemeIdx = -1;
  const customList = Array.isArray(fasciaColors) && fasciaColors.length > 0 ? fasciaColors : null;

  for (let ui = 0; ui < units.length; ui++) {
    const u = units[ui];
    const spanBays = u.b1 - u.b0;
    const d0 = mStart + u.b0 * sbLen;
    const d1 = mStart + u.b1 * sbLen;
    const uLen = d1 - d0;
    const dMid = (d0 + d1) * 0.5;
    const uxMid = a[0] + ux * dMid, uzMid = a[1] + uz * dMid;
    const hShop = Math.abs((seedBase * 19 + ui * 53 + u.b0 * 29 + ui * ui * 7) % 997);

    let signHex, sFrameHex, awningHex, accentHex, interiorHex, cladHex;
    if (customList) {
      signHex = customList[ui % customList.length];
      const lum = (((signHex >> 16) & 255) * 0.299 + ((signHex >> 8) & 255) * 0.587 + (signHex & 255) * 0.114) / 255;
      sFrameHex = lum > 0.65 ? 0x2c323a : 0x1e2228;
      awningHex = signHex;
      accentHex = lum > 0.72 ? (ui % 2 === 0 ? 0x2464a4 : 0xb8382c) : (lum > 0.45 ? 0x2c323a : 0xeae5db);
      // 真实白昼临街橱窗玻璃呈深青灰微反光质感（非白粉塑料板），上沿保留暖色室内灯带
      interiorHex = isColonnade ? 0x45525e : (isLoft ? 0x495663 : 0x505d68);
      cladHex = isColonnade ? 0x464a50 : (isLoft ? 0x3b4048 : 0xc8c1b6);
    } else {
      const wantParity = (ui + (seedBase & 1)) & 1;
      let tIdx = ((hShop % 4) * 2) + wantParity;
      if (tIdx === prevThemeIdx) tIdx = (tIdx + 2) % SHOP_FASCIA_THEMES.length;
      prevThemeIdx = tIdx;
      const theme = SHOP_FASCIA_THEMES[tIdx];
      signHex = theme.sign; sFrameHex = theme.frame; awningHex = theme.awning;
      accentHex = theme.trim; interiorHex = 0x4c5864; cladHex = theme.clad;
    }

    const signRGB     = hexToLinRGB(signHex);
    const sFrameRGB   = hexToLinRGB(sFrameHex);
    const awningRGB   = hexToLinRGB(awningHex);
    const accentRGB   = hexToLinRGB(accentHex);
    const interiorRGB = hexToLinRGB(interiorHex);
    const cladRGB     = hexToLinRGB(cladHex);

    // 1) 商铺间实体石材壁柱（柱廊型用更宽厚重石柱墩，与二层竖柱上下贯通！）
    const pilW = isColonnade ? 0.66 : (isLoft ? 0.44 : 0.36);
    const pilD = isColonnade ? 0.44 : 0.24;
    if (ui > 0 || isColonnade) {
      const px = a[0] + ux * d0, pz = a[1] + uz * d0;
      const pH = isColonnade ? 4.30 : 3.92;
      pushOrientedBox(masonryBkt, px + outX * (wf + pilD * 0.5), yBot + pH * 0.5, pz + outZ * (wf + pilD * 0.5), pilW, pH, pilD, ux, uz, baseRGB, 1.8);
      pushOrientedBox(masonryBkt, px + outX * (wf + pilD * 0.5 + 0.03), yBot + 0.24, pz + outZ * (wf + pilD * 0.5 + 0.03), pilW + 0.06, 0.48, pilD + 0.06, ux, uz, shadeRGB(baseRGB, 0.84), 1.6);
      if (allowBlade && !compact && !isColonnade && (hShop % 9 === 2)) {
        const blOff = wf + 0.44;
        pushOrientedBox(metalBkt, px + outX * (wf + 0.24), yBot + 3.42, pz + outZ * (wf + 0.24), 0.05, 0.05, 0.28, ux, uz, sFrameRGB);
        pushOrientedBox(metalBkt, px + outX * blOff, yBot + 3.36, pz + outZ * blOff, 0.11, 0.68, 0.42, ux, uz, sFrameRGB);
        pushOrientedBox(trimBkt, px + outX * blOff, yBot + 3.36, pz + outZ * blOff, 0.135, 0.56, 0.32, ux, uz, signRGB);
      }
    }
    if (isColonnade && ui === units.length - 1) {
      const pxE = a[0] + ux * d1, pzE = a[1] + uz * d1;
      pushOrientedBox(masonryBkt, pxE + outX * (wf + pilD * 0.5), yBot + 2.15, pzE + outZ * (wf + pilD * 0.5), pilW, 4.30, pilD, ux, uz, baseRGB, 1.8);
    }

    // 2) 1F 门窗背板边框
    const innerSpan = Math.max(1.5, uLen - pilW - 0.06);
    pushOrientedBox(trimBkt, uxMid + outX * (wf + 0.035), yBot + 1.52, uzMid + outZ * (wf + 0.035), innerSpan + 0.08, 2.94, 0.07, ux, uz, cladRGB);

    // 3) 门头招牌带（实拍核心差异点！）
    //    - 柱廊型（川大磨子桥）：内嵌于粗石柱墩之间的齐平精致灯箱板（外探 +0.18m，嵌在石柱深度内，严谨现代！）
    //    - 幕墙型（复旦政民路）：饱满平齐外凸灯箱盒（y=2.92..3.92, +0.28m）+ 干净上下压边几何装饰条
    //    - 排档型（红瓦寺/共和路/国定路对侧）：密排饱满多彩平门头（0.94..1.04m, +0.28m）+ 顶部浅灰混凝土压檐
    const fascH = isColonnade ? 0.96 : (isLoft ? 0.96 : (compact ? 0.94 : (0.92 + (hShop % 3) * 0.06)));
    const fascProj = isColonnade ? 0.18 : (compact ? 0.24 : 0.28);
    const fascW = isColonnade ? Math.max(1.4, innerSpan - 0.06) : Math.max(1.5, uLen - (isLoft ? 0.22 : 0.12));
    const fascY = yBot + fTop - fascH * 0.5;

    pushOrientedBox(metalBkt, uxMid + outX * (wf + fascProj * 0.45), fascY, uzMid + outZ * (wf + fascProj * 0.45), fascW + 0.05, fascH + 0.05, fascProj * 0.90, ux, uz, sFrameRGB);
    pushOrientedBox(trimBkt, uxMid + outX * (wf + fascProj * 0.62), fascY, uzMid + outZ * (wf + fascProj * 0.62), fascW - 0.03, fascH - 0.04, fascProj * 0.78, ux, uz, signRGB);
    // 门头顶部/底部双色几何压边色带（纯几何无字，还原便利店/街铺双色门头层次！）
    pushOrientedBox(trimBkt, uxMid + outX * (wf + fascProj + 0.018), fascY + fascH * 0.5 - 0.07, uzMid + outZ * (wf + fascProj + 0.018), fascW - 0.04, 0.09, 0.032, ux, uz, accentRGB);
    pushOrientedBox(trimBkt, uxMid + outX * (wf + fascProj + 0.016), fascY - fascH * 0.5 + 0.055, uzMid + outZ * (wf + fascProj + 0.016), fascW - 0.06, 0.055, 0.030, ux, uz, accentRGB);
    pushOrientedBox(shopWarmBkt, uxMid + outX * (wf + fascProj * 0.76), fascY - fascH * 0.5 - 0.025, uzMid + outZ * (wf + fascProj * 0.76), fascW - 0.18, 0.04, 0.10, ux, uz, GLOW_STRIP_RGB);
    // 排档型顶部加一薄层混凝土防雨滴水挑檐（+0.36m）
    if (!isColonnade && !isLoft && !compact) {
      pushOrientedBox(masonryBkt, uxMid + outX * (wf + 0.18), yBot + fTop + 0.07, uzMid + outZ * (wf + 0.18), uLen + 0.04, 0.12, 0.36, ux, uz, trimRGB, 2.2);
    }

    // 4) 1F 落地橱窗与店门（柱廊/幕墙为通高深框通透大玻璃门窗；排档保留 0.38m 矮裙脚+双开玻璃门）
    const winLeft = -innerSpan * 0.5 + 0.08;
    const winRight = innerSpan * 0.5 - 0.08;
    const winTot = winRight - winLeft;
    const doorW = Math.min(1.55, Math.max(1.10, winTot * (spanBays === 1 ? 0.34 : 0.24)));
    const doorOnRight = (ui % 2 === 0);
    const doorCenterS = doorOnRight ? (winRight - doorW * 0.5) : (winLeft + doorW * 0.5);
    const showStartS = doorOnRight ? winLeft : (winLeft + doorW + 0.12);
    const showEndS = doorOnRight ? (winRight - doorW - 0.12) : winRight;
    const showW = Math.max(0.8, showEndS - showStartS);
    const showCenterS = (showStartS + showEndS) * 0.5;
    const sillH = (isColonnade || isLoft) ? 0.22 : 0.42;
    const winTopY = isColonnade ? 3.12 : 2.86;
    const winH = Math.max(1.8, winTopY - sillH);
    const winMidY = sillH + winH * 0.5;

    const sx = uxMid + ux * showCenterS, sz = uzMid + uz * showCenterS;
    pushOrientedBox(masonryBkt, sx + outX * (wf + 0.08), yBot + sillH * 0.5, sz + outZ * (wf + 0.08), showW + 0.08, sillH, 0.14, ux, uz, shadeRGB(cladRGB, 0.78), 1.6);
    pushOrientedBox(metalBkt, sx + outX * (wf + 0.08), yBot + winMidY, sz + outZ * (wf + 0.08), showW + 0.08, winH + 0.06, 0.06, ux, uz, sFrameRGB);
    // 室内微光橱窗层次（柔和真实，不刺眼）
    pushOrientedBox(shopWarmBkt, sx + outX * (wf + 0.115), yBot + winTopY - 0.22, sz + outZ * (wf + 0.115), showW - 0.08, 0.36, 0.03, ux, uz, GLOW_STRIP_RGB);
    pushOrientedBox(shopWarmBkt, sx + outX * (wf + 0.115), yBot + sillH + (winH - 0.36) * 0.5 + 0.12, sz + outZ * (wf + 0.115), showW - 0.08, Math.max(0.6, winH - 0.58), 0.03, ux, uz, interiorRGB);
    pushOrientedBox(trimBkt,     sx + outX * (wf + 0.118), yBot + sillH + 0.22, sz + outZ * (wf + 0.118), showW - 0.12, 0.38, 0.03, ux, uz, COUNTER_WOOD_RGB);
    // 窗框上亮横梃与均匀竖梃
    pushOrientedBox(metalBkt, sx + outX * (wf + 0.145), yBot + winTopY - 0.52, sz + outZ * (wf + 0.145), showW - 0.04, 0.055, 0.04, ux, uz, sFrameRGB);
    const nMull = Math.max(1, Math.round(showW / 1.35) - 1);
    for (let mi = 1; mi <= nMull; mi++) {
      const ms = showStartS + (mi / (nMull + 1)) * showW;
      pushOrientedBox(metalBkt, uxMid + ux * ms + outX * (wf + 0.145), yBot + winMidY, uzMid + uz * ms + outZ * (wf + 0.145), 0.05, winH, 0.04, ux, uz, sFrameRGB);
    }

    // 4b) 深框玻璃店门 + 门楣亮窗 + 竖向金属拉手
    const dxP = uxMid + ux * doorCenterS, dzP = uzMid + uz * doorCenterS;
    pushOrientedBox(metalBkt, dxP + outX * (wf + 0.075), yBot + winTopY * 0.5, dzP + outZ * (wf + 0.075), doorW + 0.08, winTopY - 0.06, 0.08, ux, uz, sFrameRGB);
    pushOrientedBox(shopWarmBkt, dxP + outX * (wf + 0.110), yBot + winTopY * 0.52, dzP + outZ * (wf + 0.110), doorW - 0.12, winTopY - 0.28, 0.03, ux, uz, shadeRGB(interiorRGB, 0.90));
    pushOrientedBox(metalBkt, dxP + outX * (wf + 0.140), yBot + winTopY - 0.52, dzP + outZ * (wf + 0.140), doorW - 0.06, 0.055, 0.04, ux, uz, sFrameRGB);
    pushOrientedBox(metalBkt, dxP + outX * (wf + 0.140), yBot + 0.14, dzP + outZ * (wf + 0.140), doorW - 0.06, 0.22, 0.04, ux, uz, sFrameRGB);
    if (doorW >= 1.15) {
      pushOrientedBox(metalBkt, dxP + outX * (wf + 0.140), yBot + (winTopY - 0.52) * 0.5, dzP + outZ * (wf + 0.140), 0.042, winTopY - 0.62, 0.04, ux, uz, sFrameRGB);
      for (const hs of [-0.08, 0.08]) {
        pushOrientedBox(trimBkt, dxP + ux * hs + outX * (wf + 0.168), yBot + 1.10, dzP + uz * hs + outZ * (wf + 0.168), 0.03, 0.46, 0.04, ux, uz, DOOR_HANDLE_RGB);
      }
    } else {
      pushOrientedBox(trimBkt, dxP - ux * (doorW * 0.28) + outX * (wf + 0.168), yBot + 1.10, dzP - uz * (doorW * 0.28) + outZ * (wf + 0.168), 0.03, 0.46, 0.04, ux, uz, DOOR_HANDLE_RGB);
    }

    // 5) 3D 斜坡条纹雨棚：严格仅当实拍显式配置 withAwnings:true 或 archetype==='striped_awning_cafe' 时才发射！
    if (useAwnings && ((hShop % 8) < 5)) {
      const awProj = compact ? 1.00 : 1.18;
      const awSpan = Math.max(1.5, uLen - 0.36);
      const okProj = typeof canProjectAwning === 'function'
        ? canProjectAwning(uxMid, uzMid, awSpan, awProj, ux, uz, outX, outZ)
        : true;
      if (okProj) {
        const yAwTop = Math.min(fascY - fascH * 0.5 - 0.04, yBot + 2.84);
        const yAwBot = yAwTop - 0.44;
        pushSlopedAwning(
          trimBkt, metalBkt,
          uxMid + outX * wf, uzMid + outZ * wf,
          awSpan, awProj, yAwTop, yAwBot, 0.17,
          ux, uz, outX, outZ,
          awningRGB, AWNING_CREAM_RGB, sFrameRGB,
        );
      }
    }
  }
}

/**
 * 连续斜接转角商业街/小吃街连廊编译器 v2.0（含贴界既有楼宇 1F 商业自动改造！）：
 *   1. 独立商业连廊：将首尾相连段缝合为连续 2D 斜接 L 形/折线建筑，拆除遮挡门头的 0.84m 二层大板，改用门头上方利落腰线 + 2F 贴窗法式铁艺护栏 + 暖光底商橱窗 + 斜坡条纹遮阳雨棚 + 突出多彩无字门头；
 *   2. 贴界既有楼宇 1F 自动商业改造：当商业街段仅因校内已有贴界 OSM 建筑而被阻挡（如西交大兴庆南路、山大中心校区、广西南大门周边）时，自动沿实楼外墙面 0mm 贴合发射 1F 商业门头+遮阳雨棚+暖光橱窗，彻底消灭商业街断档空窗！
 */
function emitMiteredArcadeChains(rawQueue, masonryBkt, trimBkt, metalBkt, glassBkt, shopWarmBkt, colIdx) {
  const placedArcadeQuads = [];
  if (!rawQueue || !rawQueue.length) return placedArcadeQuads;
  const flatSegs = [];
  const flushRuns = [];

  // Step 1: 每段按 1.0m 单元分流：可放完整骑楼 -> flatSegs；仅被校内既有贴界建筑占据且临街净空良好 -> flushRuns（1F 贴墙底商改造！）
  for (const item of rawQueue) {
    const { x0, z0, x1, z1, yBot, st, poly } = item;
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 2.4) continue;
    const ux = dx / len, uz = dz / len;
    const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
    let outX = -uz, outZ = ux;
    if (poly && poly.length >= 3) {
      const pPos = ptInPolyXZ(mx + outX * 2.5, mz + outZ * 2.5, poly);
      const pNeg = ptInPolyXZ(mx - outX * 2.5, mz - outZ * 2.5, poly);
      if (pPos && !pNeg) { outX = -outX; outZ = -outZ; }
    }
    const shopH = Math.max(6.4, Math.min(11.5, Number(st.wallH) || 7.6));
    const reqDepth = Math.max(4.5, Math.min(7.5, Number(st.depth) || 5.8));
    const isExplicitFlush = st.style === 'flush_shopfront' || st.flushRetrofit === true;

    if (!colIdx && !isExplicitFlush) {
      flatSegs.push({ a: [x0, z0], b: [x1, z1], ux, uz, outX, outZ, len, depth: reqDepth, shopH, yBot, st });
      continue;
    }

    const nSub = Math.max(1, Math.ceil(len / 1.0));
    const subL = len / nSub;
    let curStart = -1, curDepth = 0;
    let fStart = -1, fFirstOff = 0, fLastOff = 0, fCnt = 0;

    const pushRun = (endIdx) => {
      if (curStart >= 0 && endIdx > curStart) {
        const s0 = curStart * subL, s1 = endIdx * subL;
        if (s1 - s0 >= 3.2) {
          flatSegs.push({
            a: [x0 + ux * s0, z0 + uz * s0],
            b: [x0 + ux * s1, z0 + uz * s1],
            ux, uz, outX, outZ, len: s1 - s0, depth: curDepth, shopH, yBot, st,
          });
        }
      }
      curStart = -1; curDepth = 0;
    };
    const pushFlush = (endIdx) => {
      if (fStart >= 0 && endIdx > fStart && fCnt > 0) {
        const s0 = fStart * subL, s1 = endIdx * subL;
        if (s1 - s0 >= 3.6) {
          // 沿首尾实测墙面法向偏置线性拟合斜墙，确保与非平行临街实楼 0mm 严缝贴合！
          const fa = [x0 + ux * s0 + outX * fFirstOff, z0 + uz * s0 + outZ * fFirstOff];
          const fb = [x0 + ux * s1 + outX * fLastOff,  z0 + uz * s1 + outZ * fLastOff];
          const fdx = fb[0] - fa[0], fdz = fb[1] - fa[1];
          const flen = Math.hypot(fdx, fdz);
          if (flen >= 3.6) {
            const fux = fdx / flen, fuz = fdz / flen;
            let foutX = -fuz, foutZ = fux;
            if (foutX * outX + foutZ * outZ < 0) { foutX = -foutX; foutZ = -foutZ; }
            flushRuns.push({
              a: fa, b: fb, ux: fux, uz: fuz, outX: foutX, outZ: foutZ, len: flen, yBot, st,
            });
          }
        }
      }
      fStart = -1; fFirstOff = 0; fLastOff = 0; fCnt = 0;
    };

    for (let si = 0; si < nSub; si++) {
      const sm = (si + 0.5) * subL;
      const rx = x0 + ux * sm, rz = z0 + uz * sm;
      let pickD = 0;
      const frontBlocked = colIdx ? colIdx.frontHitsOutBldg(rx, rz, Math.max(subL, 1.2), ux, uz, outX, outZ, 1.4) : false;
      if (!isExplicitFlush && !frontBlocked) {
        for (const candD of [reqDepth, 3.6]) {
          const cxT = rx - outX * (candD * 0.5);
          const czT = rz - outZ * (candD * 0.5);
          if (!colIdx || !colIdx.rectCollidesAny(cxT, czT, Math.max(subL, 1.2), candD, ux, uz)) { pickD = candD; break; }
        }
      }
      if (pickD > 0) {
        pushFlush(si);
        if (curStart < 0) { curStart = si; curDepth = pickD; }
        else if (Math.abs(pickD - curDepth) > 0.2) { pushRun(si); curStart = si; curDepth = pickD; }
      } else {
        pushRun(si);
        // 检测是否因校内贴界建筑存在（含向外探出红线至多 9.2m 但临街净空良好的实楼，如川大红瓦寺北口临街楼）而可升级为贴墙 1F 底商
        if (colIdx && !frontBlocked) {
          const badEnv = colIdx.ptInWater(rx, rz, 0.8) || colIdx.ptOnOutRoad(rx + outX * 0.6, rz + outZ * 0.6, 0.35) || colIdx.ptOnInRoad(rx, rz, 0.4);
          if (!badEnv) {
            let wallOff = null;
            if (colIdx.ptInAnyInBldg(rx, rz, 0.0)) {
              for (let d = 0.25; d <= 9.2; d += 0.25) {
                const px = rx + outX * d, pz = rz + outZ * d;
                if (colIdx.ptOnOutRoad(px, pz, 0.25) || colIdx.ptInAnyOutBldg(px, pz)) break;
                if (!colIdx.ptInAnyInBldg(px, pz, 0.0)) { wallOff = d; break; }
              }
            } else {
              for (let d = 0.25; d <= 5.2; d += 0.25) {
                const px = rx - outX * d, pz = rz - outZ * d;
                if (colIdx.ptInWater(px, pz, 0.4) || colIdx.ptOnInRoad(px, pz, 0.2)) break;
                if (colIdx.ptInAnyInBldg(px, pz, 0.0)) { wallOff = -(d - 0.20); break; }
              }
            }
            if (wallOff !== null) {
              const faceX = rx + outX * wallOff, faceZ = rz + outZ * wallOff;
              const clearStreet = !colIdx.ptOnOutRoad(faceX + outX * 0.8, faceZ + outZ * 0.8, 0.25) && !colIdx.ptInAnyOutBldg(faceX + outX * 0.9, faceZ + outZ * 0.9);
              if (clearStreet) {
                if (fStart >= 0 && Math.abs(wallOff - fLastOff) > 0.75) pushFlush(si);
                if (fStart < 0) { fStart = si; fFirstOff = wallOff; }
                fLastOff = wallOff; fCnt++;
                continue;
              }
            }
          }
        }
        pushFlush(si);
      }
    }
    pushRun(nSub);
    pushFlush(nSub);
  }

  const canProjectAwningAt = (cx, cz, spanW, projD, ux, uz, outX, outZ) => {
    if (!colIdx) return true;
    for (const s of [-spanW * 0.42, 0, spanW * 0.42]) {
      const qx = cx + ux * s + outX * (projD + 0.25);
      const qz = cz + uz * s + outZ * (projD + 0.25);
      if (colIdx.ptInAnyOutBldg(qx, qz) || colIdx.ptOnOutRoad(qx, qz, 0.15) || colIdx.ptInWater(qx, qz, 0.5)) return false;
    }
    return true;
  };

  // Step 2: 发射贴界既有楼宇 1F 精雕底商（0mm 贴紧实楼外墙面，零重叠/零悬空）
  for (const fr of flushRuns) {
    const st = fr.st;
    const baseRGB = hexToLinRGB(st.plinthHex ?? 0x6f6963);
    const trimRGB = hexToLinRGB(st.capHex ?? 0xede7dc);
    const frameRGB = hexToLinRGB(st.ironHex ?? 0x2c323b);
    const { a, b, ux, uz, outX, outZ, len, yBot } = fr;
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    // 贴墙 1F 底商石材背衬（向楼内咬合 0.35m、向外露面 0.18m，顶面收口腰线 +0.34m，底脚下探至地面防露缝）
    pushOrientedBox(masonryBkt, mx - outX * 0.08, yBot + 1.92, mz - outZ * 0.08, len, 4.32, 0.52, ux, uz, hexToLinRGB(st.wallHex ?? 0xd8d0c4), 2.2);
    pushOrientedBox(masonryBkt, mx + outX * 0.14, yBot + 4.10, mz + outZ * 0.14, len + 0.12, 0.18, 0.38, ux, uz, trimRGB, 2.2);
    pushOrientedBox(masonryBkt, mx + outX * 0.30, yBot - 0.06, mz + outZ * 0.30, len + 0.06, 0.44, 0.52, ux, uz, trimRGB, 2.0);

    const mPad = 0.28;
    const usableLen = len - mPad * 2;
    if (usableLen < 2.2) continue;
    const seedBase = Math.abs(Math.round((a[0] + b[0]) * 0.07 + (a[1] + b[1]) * 0.09));
    emitCommercialGroundFloorRow({
      masonryBkt, trimBkt, metalBkt, shopWarmBkt,
      a, ux, uz, outX, outZ,
      mStart: mPad, usableLen, yBot,
      bayTarget: Number(st.pierSpacing) || 4.2,
      seedBase, baseRGB, trimRGB, frameRGB,
      wallFrontOff: 0.18,
      archetype: st.shopArchetype || 'sichuan_snack_strip',
      fasciaColors: st.fasciaColors || null,
      withAwnings: st.withAwnings === true,
      allowBlade: st.allowBlade === true,
      compact: false,
      canProjectAwning: canProjectAwningAt,
    });
  }

  if (!flatSegs.length) return placedArcadeQuads;

  // Step 3: 将首尾相连的独立商业段缝合为连续转角链（含首尾闭环检查）
  const chains = [];
  for (const seg of flatSegs) {
    const lastChain = chains.length ? chains[chains.length - 1] : null;
    const prev = lastChain ? lastChain[lastChain.length - 1] : null;
    if (prev && Math.abs(prev.yBot - seg.yBot) < 0.05 && Math.hypot(prev.b[0] - seg.a[0], prev.b[1] - seg.a[1]) < 0.45) {
      lastChain.push(seg);
    } else {
      chains.push([seg]);
    }
  }
  if (chains.length >= 2) {
    const first = chains[0][0];
    const last = chains[chains.length - 1][chains[chains.length - 1].length - 1];
    if (Math.abs(last.yBot - first.yBot) < 0.05 && Math.hypot(last.b[0] - first.a[0], last.b[1] - first.a[1]) < 0.45) {
      chains[0] = [...chains.pop(), ...chains[0]];
    }
  }

  const upperGlassRGB = hexToLinRGB(0x526b80);

  // Step 4: 对每条连续商业链计算 2D 精确斜接顶点并统一发模
  for (const ch of chains) {
    const M = ch.length;
    const isClosed = M >= 3 && Math.hypot(ch[M - 1].b[0] - ch[0].a[0], ch[M - 1].b[1] - ch[0].a[1]) < 0.45;
    const avgH = +(ch.reduce((acc, s) => acc + s.shopH, 0) / M).toFixed(2);
    const yBot = ch[0].yBot;

    const V = [];
    for (let k = 0; k < M; k++) V.push(ch[k].a);
    V.push(ch[M - 1].b);

    const getPrev = (k) => (k > 0 ? ch[k - 1] : (isClosed ? ch[M - 1] : null));
    const getCurr = (k) => (k < M ? ch[k] : (isClosed ? ch[0] : null));
    const buildOffsetRing = (getOff) => {
      const pts = [];
      for (let k = 0; k <= M; k++) {
        const sp = getPrev(k), sc = getCurr(k);
        pts.push(offsetCornerPt(
          V[k],
          sp ? [sp.outX, sp.outZ] : null, sp ? getOff(sp) : 0,
          sc ? [sc.outX, sc.outZ] : null, sc ? getOff(sc) : 0,
        ));
      }
      return pts;
    };

    const bodyIn    = buildOffsetRing((s) => -s.depth);
    const paraOut   = buildOffsetRing(() => 0.12);
    const paraIn    = buildOffsetRing((s) => -s.depth - 0.08);
    const plinthO   = buildOffsetRing(() => 0.05);
    const plinthI   = buildOffsetRing((s) => -s.depth - 0.04);
    const stepOut   = buildOffsetRing(() => 0.48);
    // 关键精雕改进：拆除遮挡门头招牌的 0.84m 笨重挑板！改为门头上方（y=4.02..4.20）利落 +0.26m 建筑腰线檐口
    const corniceO  = buildOffsetRing(() => 0.26);

    const cornerKind = [];
    for (let k = 0; k <= M; k++) {
      const sp = getPrev(k), sc = getCurr(k);
      if (!sp || !sc) { cornerKind.push('open'); continue; }
      const dot = sp.ux * sc.outX + sp.uz * sc.outZ;
      if (dot > 0.15) cornerKind.push('convex');
      else if (dot < -0.15) cornerKind.push('concave');
      else cornerKind.push('straight');
    }

    for (let k = 0; k < M; k++) {
      const s = ch[k];
      const st = s.st;
      const upperRGB = hexToLinRGB(st.wallHex ?? 0xdcd4c6);
      const baseRGB = hexToLinRGB(st.plinthHex ?? 0x6f6963);
      const trimRGB = hexToLinRGB(st.capHex ?? 0xede7dc);
      const frameRGB = hexToLinRGB(st.ironHex ?? 0x2c323b);
      const skipS = k > 0 || isClosed;
      const skipE = k < M - 1 || isClosed;

      // 1) 主体干挂石材斜接楼身 + 阶梯女儿墙 + 落地基座与踏步（底面下探 -0.28m 严缝封底杜绝草地漏边！）+ 门头上方利落腰线
      const quadPts = [V[k], V[k + 1], bodyIn[k + 1], bodyIn[k]];
      placedArcadeQuads.push({ pts: quadPts, bb: polyBBoxXZ(quadPts) });
      pushMiteredQuadPrism(masonryBkt, V[k], V[k + 1], bodyIn[k + 1], bodyIn[k], yBot - 0.28, yBot + avgH, upperRGB, 2.2, skipS, skipE);
      pushMiteredQuadPrism(masonryBkt, paraOut[k], paraOut[k + 1], paraIn[k + 1], paraIn[k], yBot + avgH, yBot + avgH + 0.34, trimRGB, 2.4, skipS, skipE);
      pushMiteredQuadPrism(masonryBkt, plinthO[k], plinthO[k + 1], plinthI[k + 1], plinthI[k], yBot - 0.28, yBot + 0.38, baseRGB, 2.0, skipS, skipE);
      pushMiteredQuadPrism(masonryBkt, stepOut[k], stepOut[k + 1], V[k + 1], V[k], yBot - 0.28, yBot + 0.16, trimRGB, 2.0, skipS, skipE);
      pushMiteredQuadPrism(masonryBkt, corniceO[k], corniceO[k + 1], V[k + 1], V[k], yBot + 4.02, yBot + 4.20, trimRGB, 2.4, skipS, skipE);

      const mStart = cornerKind[k] === 'concave' ? 1.15 : (cornerKind[k] === 'convex' ? 0.36 : 0.16);
      const mEnd   = cornerKind[k + 1] === 'concave' ? 1.15 : (cornerKind[k + 1] === 'convex' ? 0.36 : 0.16);
      const usableLen = s.len - mStart - mEnd;
      if (usableLen < 1.8) continue;

      const bayW = Math.max(3.6, Math.min(5.0, Number(st.pierSpacing) || 4.2));
      const nBays = Math.max(1, Math.round(usableLen / bayW));
      const sbLen = usableLen / nBays;
      const seedBase = Math.abs(Math.round((s.a[0] + s.b[0]) * 0.07 + (s.a[1] + s.b[1]) * 0.09));
      const { ux, uz, outX, outZ } = s;

      // 2) 1F 实拍驱动多单元商业立面（严格按 shopArchetype + 实拍 fasciaColors 还原，默认零条纹雨棚！）
      const archKind = st.shopArchetype || 'sichuan_snack_strip';
      const isColonnade = archKind === 'modern_stone_colonnade';
      const isLoft      = archKind === 'loft_curtain_shops';
      emitCommercialGroundFloorRow({
        masonryBkt, trimBkt, metalBkt, shopWarmBkt,
        a: s.a, ux, uz, outX, outZ,
        mStart, usableLen, yBot,
        bayTarget: bayW,
        seedBase, baseRGB, trimRGB, frameRGB,
        wallFrontOff: 0.0,
        archetype: archKind,
        fasciaColors: st.fasciaColors || null,
        withAwnings: st.withAwnings === true,
        allowBlade: st.allowBlade === true,
        compact: false,
        canProjectAwning: canProjectAwningAt,
      });

      // 3) 二/三层实拍立面分流：
      //    - modern_stone_colonnade（川大磨子桥）：通高粗石柱墩贯通二层 + 4×2 大幅深框格栅窗（零假法式栏杆）
      //    - loft_curtain_shops（复旦政民路）：通长落地多格幕墙窗 + 竖向金属框（零假法式栏杆）
      //    - sichuan_snack_strip（传统高校街铺）：朴实中国城市二层窗 + 窗台线（零欧美法式栏杆）
      const effBay2 = isColonnade ? Math.max(4.4, Math.min(6.0, bayW)) : bayW;
      const nBays2 = Math.max(1, Math.round(usableLen / effBay2));
      const sbLen2 = usableLen / nBays2;
      for (let bi = 0; bi < nBays2; bi++) {
        const dMid = mStart + (bi + 0.5) * sbLen2;
        const bx = s.a[0] + ux * dMid, bz = s.a[1] + uz * dMid;
        if (isColonnade) {
          // 通高干挂石材主柱墩（与一层石柱 0mm 上下对齐！）
          const dP = mStart + bi * sbLen2;
          const px = s.a[0] + ux * dP, pz = s.a[1] + uz * dP;
          pushOrientedBox(masonryBkt, px + outX * 0.22, yBot + 4.20 + (avgH - 4.20) * 0.5, pz + outZ * 0.22, 0.66, Math.max(0.5, avgH - 4.20), 0.44, ux, uz, baseRGB, 1.8);
          if (bi === nBays2 - 1) {
            const dE = mStart + usableLen;
            pushOrientedBox(masonryBkt, s.a[0] + ux * dE + outX * 0.22, yBot + 4.20 + (avgH - 4.20) * 0.5, s.a[1] + uz * dE + outZ * 0.22, 0.66, Math.max(0.5, avgH - 4.20), 0.44, ux, uz, baseRGB, 1.8);
          }
          // 2F 大幅 4×2 深框玻璃窗（实拍川大磨子桥二层标志性通透大窗）
          const uw = Math.max(1.6, sbLen2 - 0.80);
          const wy = yBot + Math.min(avgH - 1.55, 5.95);
          const wh = Math.min(2.55, Math.max(1.5, avgH - 5.10));
          pushOrientedBox(metalBkt, bx + outX * 0.04, wy, bz + outZ * 0.04, uw + 0.12, wh + 0.12, 0.06, ux, uz, frameRGB);
          if (glassBkt) pushOrientedBox(glassBkt, bx + outX * 0.085, wy, bz + outZ * 0.085, uw, wh, 0.03, ux, uz, upperGlassRGB);
          pushOrientedBox(metalBkt, bx + outX * 0.12, wy + wh * 0.12, bz + outZ * 0.12, uw, 0.06, 0.035, ux, uz, frameRGB);
          for (const f of [-0.25, 0, 0.25]) {
            pushOrientedBox(metalBkt, bx + ux * (uw * f) + outX * 0.12, wy, bz + uz * (uw * f) + outZ * 0.12, 0.055, wh, 0.035, ux, uz, frameRGB);
          }
        } else if (isLoft) {
          // 复旦政民路实拍：细混凝土/金属分格立柱 + 满跨 2F 落地格栅大窗
          if (bi > 0) {
            const dP = mStart + bi * sbLen2;
            pushOrientedBox(masonryBkt, s.a[0] + ux * dP + outX * 0.10, yBot + 4.10 + (avgH - 4.10) * 0.5, s.a[1] + uz * dP + outZ * 0.10, 0.36, Math.max(0.5, avgH - 4.10), 0.20, ux, uz, baseRGB, 2.0);
          }
          const uw = Math.max(1.5, sbLen2 - 0.44);
          const wy = yBot + Math.min(avgH - 1.35, 5.55);
          const wh = Math.min(2.50, Math.max(1.5, avgH - 4.55));
          pushOrientedBox(metalBkt, bx + outX * 0.04, wy, bz + outZ * 0.04, uw + 0.10, wh + 0.10, 0.06, ux, uz, frameRGB);
          if (glassBkt) pushOrientedBox(glassBkt, bx + outX * 0.085, wy, bz + outZ * 0.085, uw, wh, 0.03, ux, uz, upperGlassRGB);
          pushOrientedBox(metalBkt, bx + outX * 0.12, wy + wh * 0.20, bz + outZ * 0.12, uw, 0.055, 0.035, ux, uz, frameRGB);
          for (const f of [-0.30, 0, 0.30]) {
            pushOrientedBox(metalBkt, bx + ux * (uw * f) + outX * 0.12, wy, bz + uz * (uw * f) + outZ * 0.12, 0.05, wh, 0.035, ux, uz, frameRGB);
          }
        } else {
          if (bi > 0 && bi % 2 === 0) {
            const dP = mStart + bi * sbLen2;
            const px = s.a[0] + ux * dP, pz = s.a[1] + uz * dP;
            pushOrientedBox(masonryBkt, px + outX * 0.06, yBot + 4.20 + (avgH - 4.20) * 0.5, pz + outZ * 0.06, 0.26, Math.max(0.5, avgH - 4.20), 0.12, ux, uz, trimRGB, 2.2);
          }
          const upperFloors = avgH >= 9.6 ? 2 : 1;
          for (let uf = 0; uf < upperFloors; uf++) {
            const wy = yBot + 5.50 + uf * 3.05;
            if (wy + 0.90 > yBot + avgH) break;
            const uw = Math.max(1.3, sbLen2 - 1.06);
            pushOrientedBox(metalBkt, bx + outX * 0.04, wy, bz + outZ * 0.04, uw + 0.12, 1.52, 0.05, ux, uz, frameRGB);
            if (glassBkt) pushOrientedBox(glassBkt, bx + outX * 0.085, wy, bz + outZ * 0.085, uw, 1.38, 0.03, ux, uz, upperGlassRGB);
            pushOrientedBox(metalBkt, bx + outX * 0.12, wy, bz + outZ * 0.12, 0.055, 1.40, 0.03, ux, uz, frameRGB);
            pushOrientedBox(masonryBkt, bx + outX * 0.10, wy - 0.82, bz + outZ * 0.10, uw + 0.26, 0.12, 0.18, ux, uz, trimRGB, 2.0);
            pushOrientedBox(masonryBkt, bx + outX * 0.09, wy + 0.82, bz + outZ * 0.09, uw + 0.20, 0.10, 0.16, ux, uz, trimRGB, 2.0);
          }
        }
      }
    }
  }
  return placedArcadeQuads;
}

/**
 * 经实证街对面首排商业街 1F 底商编译器：
 * 仅对 `perimeterSpec.oppositeCommercial` 或带 `oppositeShops: true` 的实证商业街道对侧首排校外楼宇，
 * 在其面向校园的 1F 首层（y=yOutside..+3.85m）敷设柔和协调的无字底商门头、斜坡条纹雨棚与暖光橱窗（二层以上保留纯净远景灰影，castShadow=false）。
 */
function emitOppositeCommercialFrontages(zones, outsideBuildings, oppMasonryBkt, oppTrimBkt, oppMetalBkt, oppWarmBkt, oppBikes, colIdx, boundaryPts, yOutside = -0.18) {
  if (!zones?.length) return 0;
  let dressedEdges = 0;
  const baseRGB = hexToLinRGB(0x7c828a);
  const trimRGB = hexToLinRGB(0xdfe3e8);
  const frameRGB = hexToLinRGB(0x323942);
  const win2RGB = hexToLinRGB(0x4f687c);
  const apronRGB = hexToLinRGB(0xcbc6bc);
  const curbRGB = hexToLinRGB(0xa6a39c);
  const bikePal = [0xf2c12e, 0x2692e6, 0x2cb67d, 0xf2c12e, 0x2692e6, 0x3b4450];

  const emitFrontApronAndBikes = (p0, ux, uz, fnx, fnz, len, wantApron, wantBikes, seedShift = 0) => {
    const roadYaw = Math.atan2(ux, uz);
    if (wantApron && len >= 6.0) {
      const nA = Math.max(1, Math.ceil(len / 8.0));
      const stepA = len / nA;
      for (let ai = 0; ai < nA; ai++) {
        const am = (ai + 0.5) * stepA;
        const ax = p0[0] + ux * am, az = p0[1] + uz * am;
        let safeW = 3.8;
        for (const d of [1.2, 2.4, 3.6]) {
          const qx = ax + fnx * d, qz = az + fnz * d;
          if ((boundaryPts && ptInPolyXZ(qx, qz, boundaryPts)) || (colIdx && (colIdx.ptOnOutRoad(qx, qz, 0.2) || colIdx.ptInWater(qx, qz, 0.6)))) {
            safeW = Math.max(0, d - 1.1);
            break;
          }
        }
        if (safeW >= 1.6) {
          pushOrientedBox(oppMasonryBkt, ax + fnx * (safeW * 0.5 + 0.10), -0.08, az + fnz * (safeW * 0.5 + 0.10), stepA + 0.08, 0.20, safeW, ux, uz, apronRGB, 2.8);
          pushOrientedBox(oppMasonryBkt, ax + fnx * (safeW + 0.06), -0.05, az + fnz * (safeW + 0.06), stepA + 0.08, 0.24, 0.24, ux, uz, curbRGB, 1.2);
        }
      }
    }
    if (wantBikes && Array.isArray(oppBikes) && len >= 10.0) {
      // 商铺门前非机动车 90° 垂直并排：车尾靠商铺退界、车头 (+Z) 统一朝外面向街道 (fnx, fnz)
      const frontOutYaw = Math.atan2(fnx, fnz);
      for (let d = 5.0; d < len - 6.0; d += 22.0) {
        const isScooterRow = ((seedShift + Math.round(d)) % 4 === 1);
        const pitch = isScooterRow ? 1.02 : 0.85;
        const nB = Math.min(isScooterRow ? 5 : 8, Math.floor((len - d - 2.0) / pitch));
        for (let bi = 0; bi < nB; bi++) {
          const bx = p0[0] + ux * (d + bi * pitch) + fnx * 2.55;
          const bz = p0[1] + uz * (d + bi * pitch) + fnz * 2.55;
          if (boundaryPts && ptInPolyXZ(bx, bz, boundaryPts)) continue;
          if (colIdx && (colIdx.ptOnOutRoad(bx, bz, 0.25) || colIdx.ptInWater(bx, bz, 0.6) || colIdx.ptInAnyOutBldg(bx, bz))) continue;
          oppBikes.push({
            x: bx, y: 0.025, z: bz,
            yaw: frontOutYaw + ((bi % 3) - 1) * 0.03,
            color: bikePal[(bi + seedShift) % bikePal.length],
            isScooter: isScooterRow,
          });
        }
      }
    }
  };

  // Pass 0: 实拍显式对侧独立 2 层商业连排（mode: 'street_strip'，用于 OSM 缺失临街 2F 底商裙房而仅录后排竖向住宅楼的真实街区，如川大红瓦寺对侧明黄家常菜沿街商铺！）
  for (let zi = 0; zi < zones.length; zi++) {
    const z = zones[zi];
    if (z.mode !== 'street_strip') continue;
    const dx = z.x1 - z.x0, dz = z.z1 - z.z0;
    const len = Math.hypot(dx, dz);
    if (len < 6.0) continue;
    const ux = dx / len, uz = dz / len;
    let fnx = Number.isFinite(z.outX) ? z.outX : -uz;
    let fnz = Number.isFinite(z.outZ) ? z.outZ : ux;
    const fnL = Math.hypot(fnx, fnz) || 1;
    fnx /= fnL; fnz /= fnL;
    const depth = Math.max(3.6, Math.min(7.5, Number(z.depth) || 5.2));
    const wallH = Math.max(4.4, Math.min(9.5, Number(z.wallH) || 7.2));
    const mx = (z.x0 + z.x1) * 0.5, mz = (z.z0 + z.z1) * 0.5;
    const stripWallRGB = hexToLinRGB(z.wallHex ?? 0xd6cfc2);
    const stripBaseRGB = hexToLinRGB(z.plinthHex ?? 0x6c6660);
    const stripTrimRGB = hexToLinRGB(z.capHex ?? 0xe8e4dc);
    // 建筑体量（严格从前端沿线向背街侧延展 depth，零占车行道！）
    pushOrientedBox(oppMasonryBkt, mx - fnx * (depth * 0.5), yOutside + wallH * 0.5, mz - fnz * (depth * 0.5), len, wallH, depth, ux, uz, stripWallRGB, 2.2);
    pushOrientedBox(oppMasonryBkt, mx - fnx * (depth * 0.5), yOutside + wallH + 0.16, mz - fnz * (depth * 0.5), len + 0.16, 0.32, depth + 0.16, ux, uz, stripTrimRGB, 2.2);
    pushOrientedBox(oppMasonryBkt, mx + fnx * 0.14, yOutside + 4.02, mz + fnz * 0.14, len + 0.18, 0.18, 0.32, ux, uz, stripTrimRGB, 2.2);
    const mPad = 0.40;
    const usableLen = len - mPad * 2;
    const bayW = Number(z.bayWidth) || 4.2;
    emitCommercialGroundFloorRow({
      masonryBkt: oppMasonryBkt, trimBkt: oppTrimBkt, metalBkt: oppMetalBkt, shopWarmBkt: oppWarmBkt,
      a: [z.x0, z.z0], ux, uz, outX: fnx, outZ: fnz,
      mStart: mPad, usableLen, yBot: yOutside,
      bayTarget: bayW, seedBase: zi * 7,
      baseRGB: stripBaseRGB, trimRGB: stripTrimRGB, frameRGB,
      wallFrontOff: 0.02,
      archetype: z.archetype || 'sichuan_snack_strip',
      fasciaColors: z.fasciaColors || null,
      withAwnings: z.withAwnings === true,
      allowBlade: false, compact: false,
    });
    // 2F 真实白框格栅窗（如川大红瓦寺明黄菜馆 2F 整排白框大窗！）
    if (wallH >= 6.4) {
      const nB2 = Math.max(1, Math.round(usableLen / bayW));
      const sb2 = usableLen / nB2;
      const winFrameRGB = hexToLinRGB(z.win2FrameHex ?? 0xebe8e0);
      for (let bi = 0; bi < nB2; bi++) {
        const dMid = mPad + (bi + 0.5) * sb2;
        const bx = z.x0 + ux * dMid, bz = z.z0 + uz * dMid;
        const uw = Math.max(1.5, sb2 - 0.72);
        const wy = yOutside + 5.60;
        pushOrientedBox(oppTrimBkt, bx + fnx * 0.05, wy, bz + fnz * 0.05, uw + 0.14, 1.82, 0.06, ux, uz, winFrameRGB);
        pushOrientedBox(oppTrimBkt, bx + fnx * 0.09, wy, bz + fnz * 0.09, uw, 1.66, 0.03, ux, uz, win2RGB);
        pushOrientedBox(oppTrimBkt, bx + fnx * 0.12, wy + 0.24, bz + fnz * 0.12, uw, 0.06, 0.035, ux, uz, winFrameRGB);
        for (const f of [-0.26, 0, 0.26]) {
          pushOrientedBox(oppTrimBkt, bx + ux * (uw * f) + fnx * 0.12, wy, bz + uz * (uw * f) + fnz * 0.12, 0.055, 1.66, 0.035, ux, uz, winFrameRGB);
        }
      }
    }
    emitFrontApronAndBikes([z.x0, z.z0], ux, uz, fnx, fnz, len, z.frontApron !== false, z.frontBikes !== false, zi);
    dressedEdges++;
  }

  if (!outsideBuildings?.length) return dressedEdges;
  const attachZones = zones.filter((z) => z.mode !== 'street_strip');
  if (!attachZones.length) return dressedEdges;

  for (const ob of outsideBuildings) {
    if (ob?._synthetic) continue;
    const p = ob?.p;
    if (!Array.isArray(p) || p.length < 3) continue;
    if ((Number(ob.h) || 16) < 4.2) continue;
    let area2 = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      area2 += a[0] * b[1] - b[0] * a[1];
    }
    const sign = area2 >= 0 ? 1 : -1;

    for (let i = 0; i < p.length; i++) {
      const p0 = p[i], p1 = p[(i + 1) % p.length];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      if (len < 6.8) continue;
      const ux = dx / len, uz = dz / len;
      let fnx = sign > 0 ? uz : -uz;
      let fnz = sign > 0 ? -ux : ux;
      const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
      if (ptInPolyXZ(mx + fnx * 0.6, mz + fnz * 0.6, p) && !ptInPolyXZ(mx - fnx * 0.6, mz - fnz * 0.6, p)) {
        fnx = -fnx; fnz = -fnz;
      }

      // 匹配最近实证商业街段：距离 <= maxDist 且外法向面向街道线
      let matchedZone = null;
      for (const z of attachZones) {
        const d = distPtSeg(mx, mz, z.x0, z.z0, z.x1, z.z1);
        if (d > (z.maxDist || 36.0) || d < 2.0) continue;
        const zdx = z.x1 - z.x0, zdz = z.z1 - z.z0;
        const zl2 = zdx * zdx + zdz * zdz || 1;
        const t = Math.max(0, Math.min(1, ((mx - z.x0) * zdx + (mz - z.z0) * zdz) / zl2));
        const tx = z.x0 + zdx * t - mx, tz = z.z0 + zdz * t - mz;
        const tl = Math.hypot(tx, tz) || 1;
        if ((fnx * tx + fnz * tz) / tl > 0.35) { matchedZone = z; break; }
      }
      if (!matchedZone) continue;

      // 校验前侧人行净空：不可撞入校园、水体、其他外楼或车行道主幅面
      let frontOk = true;
      for (const frac of [0.22, 0.50, 0.78]) {
        const qx = p0[0] + dx * frac + fnx * 0.95;
        const qz = p0[1] + dz * frac + fnz * 0.95;
        if (boundaryPts && ptInPolyXZ(qx, qz, boundaryPts)) { frontOk = false; break; }
        if (colIdx && (colIdx.ptInWater(qx, qz, 0.6) || colIdx.ptInAnyOutBldg(qx, qz) || colIdx.ptOnOutRoad(qx, qz, 0.15))) {
          frontOk = false; break;
        }
      }
      if (!frontOk) continue;

      const mPad = 0.55;
      const usableLen = len - mPad * 2;
      if (usableLen < 4.5) continue;

      // 1F/2F 底商裙座边框（+0.07m 防与灰模立面共面闪烁；支持现代柱廊 2F 石柱大窗及普通街铺 2F 水平窗带！）
      const isOppColonnade = matchedZone.archetype === 'modern_stone_colonnade';
      const want2F = (matchedZone.podiumFloors === 2 || isOppColonnade) && (Number(ob.h) || 16) >= 8.0;
      const oppWallHex = matchedZone.wallHex ?? (isOppColonnade ? 0x50545a : 0xd2d6dc);
      const oppBaseRGB = isOppColonnade ? hexToLinRGB(matchedZone.plinthHex ?? 0x45494f) : baseRGB;
      const oppTrimRGB = isOppColonnade ? hexToLinRGB(matchedZone.capHex ?? 0x9fa2a6) : trimRGB;
      const podH = want2F ? (isOppColonnade ? 8.30 : 7.60) : 3.98;
      pushOrientedBox(oppMasonryBkt, mx + fnx * 0.05, yOutside + podH * 0.5, mz + fnz * 0.05, usableLen + 0.24, podH, 0.14, ux, uz, hexToLinRGB(oppWallHex), 2.4);
      pushOrientedBox(oppMasonryBkt, mx + fnx * 0.15, yOutside + (isOppColonnade ? 4.24 : 3.98), mz + fnz * 0.15, usableLen + 0.36, 0.18, 0.30, ux, uz, oppTrimRGB, 2.4);
      if (want2F) {
        pushOrientedBox(oppMasonryBkt, mx + fnx * 0.18, yOutside + podH + 0.04, mz + fnz * 0.18, usableLen + 0.42, 0.22, 0.34, ux, uz, oppTrimRGB, 2.4);
      }

      const seedBase = Math.abs(Math.round((p0[0] + p1[0]) * 0.09 + (p0[1] + p1[1]) * 0.11));
      const oppBayW = isOppColonnade ? 5.2 : 4.4;
      emitCommercialGroundFloorRow({
        masonryBkt: oppMasonryBkt,
        trimBkt: oppTrimBkt,
        metalBkt: oppMetalBkt,
        shopWarmBkt: oppWarmBkt,
        a: p0, ux, uz, outX: fnx, outZ: fnz,
        mStart: mPad, usableLen, yBot: yOutside,
        bayTarget: oppBayW,
        seedBase, baseRGB: oppBaseRGB, trimRGB: oppTrimRGB, frameRGB,
        wallFrontOff: 0.10,
        archetype: matchedZone.archetype || 'sichuan_snack_strip',
        fasciaColors: matchedZone.fasciaColors || null,
        withAwnings: matchedZone.withAwnings === true,
        allowBlade: false,
        compact: !isOppColonnade,
        canProjectAwning: (cx, cz, spanW, projD, uX, uZ, oX, oZ) => {
          if (!colIdx) return true;
          for (const s of [-spanW * 0.4, 0, spanW * 0.4]) {
            const qx = cx + uX * s + oX * (projD + 0.25);
            const qz = cz + uZ * s + oZ * (projD + 0.25);
            if (colIdx.ptOnOutRoad(qx, qz, 0.05) || colIdx.ptInWater(qx, qz, 0.5) || colIdx.ptInAnyOutBldg(qx, qz)) return false;
          }
          return true;
        },
      });
      if (want2F) {
        const nB2 = Math.max(1, Math.round(usableLen / oppBayW));
        const sb2 = usableLen / nB2;
        for (let bi = 0; bi < nB2; bi++) {
          const dMid = mPad + (bi + 0.5) * sb2;
          const bx = p0[0] + ux * dMid, bz = p0[1] + uz * dMid;
          if (isOppColonnade) {
            const dP = mPad + bi * sb2;
            pushOrientedBox(oppMasonryBkt, p0[0] + ux * dP + fnx * 0.30, yOutside + 6.26, p0[1] + uz * dP + fnz * 0.30, 0.66, 4.02, 0.44, ux, uz, oppBaseRGB, 1.8);
            if (bi === nB2 - 1) {
              const dE = mPad + usableLen;
              pushOrientedBox(oppMasonryBkt, p0[0] + ux * dE + fnx * 0.30, yOutside + 6.26, p0[1] + uz * dE + fnz * 0.30, 0.66, 4.02, 0.44, ux, uz, oppBaseRGB, 1.8);
            }
            const uw = Math.max(1.6, sb2 - 0.80);
            pushOrientedBox(oppMetalBkt, bx + fnx * 0.14, yOutside + 6.12, bz + fnz * 0.14, uw + 0.12, 2.54, 0.06, ux, uz, frameRGB);
            pushOrientedBox(oppTrimBkt,  bx + fnx * 0.18, yOutside + 6.12, bz + fnz * 0.18, uw, 2.42, 0.03, ux, uz, win2RGB);
            pushOrientedBox(oppMetalBkt, bx + fnx * 0.21, yOutside + 6.40, bz + fnz * 0.21, uw, 0.06, 0.035, ux, uz, frameRGB);
            for (const f of [-0.25, 0, 0.25]) {
              pushOrientedBox(oppMetalBkt, bx + ux * (uw * f) + fnx * 0.21, yOutside + 6.12, bz + uz * (uw * f) + fnz * 0.21, 0.055, 2.42, 0.035, ux, uz, frameRGB);
            }
          } else {
            // 常规对侧商业楼 2F 整排深框横窗（如复旦国定路对侧商铺二层窗带，告别大片死灰单调外墙！）
            const uw = Math.max(1.5, sb2 - 0.66);
            pushOrientedBox(oppMetalBkt, bx + fnx * 0.14, yOutside + 5.75, bz + fnz * 0.14, uw + 0.12, 1.72, 0.06, ux, uz, frameRGB);
            pushOrientedBox(oppTrimBkt,  bx + fnx * 0.18, yOutside + 5.75, bz + fnz * 0.18, uw, 1.58, 0.03, ux, uz, win2RGB);
            pushOrientedBox(oppMetalBkt, bx + fnx * 0.21, yOutside + 6.02, bz + fnz * 0.21, uw, 0.055, 0.035, ux, uz, frameRGB);
            for (const f of [-0.25, 0, 0.25]) {
              pushOrientedBox(oppMetalBkt, bx + ux * (uw * f) + fnx * 0.21, yOutside + 5.75, bz + uz * (uw * f) + fnz * 0.21, 0.05, 1.58, 0.035, ux, uz, frameRGB);
            }
          }
        }
      }
      if (matchedZone.frontApron === true || matchedZone.frontBikes === true) {
        emitFrontApronAndBikes(p0, ux, uz, fnx, fnz, len, matchedZone.frontApron === true, matchedZone.frontBikes === true, dressedEdges + 3);
      }
      dressedEdges++;
    }
  }
  return dressedEdges;
}

function splitWallByOpenings(a, b, openings) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 0.8) return [];
  const ux = dx / len, uz = dz / len;
  const cuts = [];
  for (const op of openings) {
    const t = (op.x - a[0]) * ux + (op.z - a[1]) * uz;
    if (t < -op.halfGap - 2 || t > len + op.halfGap + 2) continue;
    const px = a[0] + ux * t, pz = a[1] + uz * t;
    if (Math.hypot(op.x - px, op.z - pz) <= (op.distTol || 10.5)) {
      const c0 = Math.max(0, Math.min(len, t - op.halfGap));
      const c1 = Math.max(0, Math.min(len, t + op.halfGap));
      if (c1 > c0 + 0.05) cuts.push([c0, c1]);
    }
  }
  if (!cuts.length) return [[a[0], a[1], b[0], b[1]]];
  cuts.sort((u, v) => u[0] - v[0]);
  const out = [];
  let cur = 0;
  for (const [c0, c1] of cuts) {
    if (c0 > cur + 1.0) {
      out.push([a[0] + ux * cur, a[1] + uz * cur, a[0] + ux * c0, a[1] + uz * c0]);
    }
    cur = Math.max(cur, c1);
  }
  if (len > cur + 1.0) {
    out.push([a[0] + ux * cur, a[1] + uz * cur, b[0], b[1]]);
  }
  return out;
}

function distPtSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function resolveSegmentStyle(mx, mz, cx, cz, perimeterSpec, edgeIdx = -1, edgeT = -1) {
  const def = perimeterSpec.defaultWall || {
    style: 'stone_iron_fence',
    plinthHex: 0xa89f92,
    pierHex: 0xb6aea0,
    capHex: 0xcdc6ba,
    ironHex: 0x262b32,
    wallHex: 0xc2b9aa,
    wallH: 2.15,
    plinthH: 0.72,
    pierSpacing: 4.2,
    withHedge: false,
  };
  // 0) Highest priority: exact street-view-mapped perimeter segments
  if (Array.isArray(perimeterSpec.wallSegments)) {
    let best = null, bestD = Infinity;
    for (const ws of perimeterSpec.wallSegments) {
      if (ws.edgeIdx != null && ws.edgeIdx === edgeIdx) {
        const t0 = ws.t0 ?? 0, t1 = ws.t1 ?? 1;
        if (edgeT >= t0 - 0.005 && edgeT <= t1 + 0.005) return { ...def, ...ws };
      }
      if (Number.isFinite(ws.x0) && Number.isFinite(ws.z0) && Number.isFinite(ws.x1) && Number.isFinite(ws.z1)) {
        const d = distPtSeg(mx, mz, ws.x0, ws.z0, ws.x1, ws.z1);
        const tol = Number.isFinite(ws.tol) ? ws.tol : 8.5;
        if (d <= tol && d < bestD) { bestD = d; best = ws; }
      }
    }
    if (best) return { ...def, ...best };
  }
  // 1) Check explicit zoneBoxes overrides first
  for (const zb of (perimeterSpec.wallZones || [])) {
    if (mx >= zb.minX && mx <= zb.maxX && mz >= zb.minZ && mz <= zb.maxZ) {
      return { ...def, ...zb };
    }
  }
  // 2) Check cardinal sector overrides (N / E / S / W)
  const rx = mx - cx, rz = mz - cz;
  const sec = Math.abs(rx) >= Math.abs(rz) ? (rx >= 0 ? 'E' : 'W') : (rz >= 0 ? 'S' : 'N');
  const secStyle = perimeterSpec.sectorWalls?.[sec];
  return secStyle ? { ...def, ...secStyle } : def;
}

function ptInPolyXZ(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = ((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function ptInPolyWithHolesXZ(x, z, outer, holes) {
  if (!ptInPolyXZ(x, z, outer)) return false;
  if (Array.isArray(holes)) {
    for (let i = 0; i < holes.length; i++) if (ptInPolyXZ(x, z, holes[i])) return false;
  }
  return true;
}

function polyBBoxXZ(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

function distPtPolyEdgesXZ(px, pz, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const d = distPtSeg(px, pz, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function segIntersectXZ(a, b, c, d) {
  const rX = b[0] - a[0], rZ = b[1] - a[1];
  const sX = d[0] - c[0], sZ = d[1] - c[1];
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpX = c[0] - a[0], qpZ = c[1] - a[1];
  const t = (qpX * sZ - qpZ * sX) / denom;
  const u = (qpX * rZ - qpZ * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [a[0] + t * rX, a[1] + t * rZ];
  return null;
}

function segIntersectsPolyXZ(a, b, poly, bb, holes = null) {
  if (Math.max(a[0], b[0]) < bb.minX || Math.min(a[0], b[0]) > bb.maxX || Math.max(a[1], b[1]) < bb.minZ || Math.min(a[1], b[1]) > bb.maxZ) return false;
  if (ptInPolyWithHolesXZ(a[0], a[1], poly, holes) || ptInPolyWithHolesXZ(b[0], b[1], poly, holes)) return true;
  if (ptInPolyWithHolesXZ((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, poly, holes)) return true;
  for (let i = 0; i < poly.length; i++) {
    if (segIntersectXZ(a, b, poly[i], poly[(i + 1) % poly.length])) return true;
  }
  return false;
}

function polysOverlapXZ(p1, bb1, p2, bb2, h2 = null) {
  if (bb1.maxX < bb2.minX || bb1.minX > bb2.maxX || bb1.maxZ < bb2.minZ || bb1.minZ > bb2.maxZ) return false;
  for (const q of p1) if (ptInPolyWithHolesXZ(q[0], q[1], p2, h2)) return true;
  for (const q of p2) if (ptInPolyXZ(q[0], q[1], p1)) return true;
  for (let i = 0; i < p1.length; i++) {
    const a = p1[i], b = p1[(i + 1) % p1.length];
    for (let j = 0; j < p2.length; j++) {
      if (segIntersectXZ(a, b, p2[j], p2[(j + 1) % p2.length])) return true;
    }
  }
  return false;
}

function rectCornersXZ(cx, cz, len, depth, ux, uz) {
  const nx = -uz, nz = ux;
  const hx = len * 0.5, hz = depth * 0.5;
  return [
    [cx - ux * hx - nx * hz, cz - uz * hx - nz * hz],
    [cx + ux * hx - nx * hz, cz + uz * hx - nz * hz],
    [cx + ux * hx + nx * hz, cz + uz * hx + nz * hz],
    [cx - ux * hx + nx * hz, cz - uz * hx + nz * hz],
  ];
}

function prepareCollisionIndex(ctx) {
  if (!ctx) return null;
  const inBldgs = [];
  for (const b of (ctx.campusBuildings || [])) {
    if (!b || !Array.isArray(b.polyPts) || b.polyPts.length < 3 || b.isGate || /门|拱|牌坊|门楼|连廊|天桥/.test(b.name || '')) continue;
    inBldgs.push({ pts: b.polyPts, holes: b.holes || null, bb: polyBBoxXZ(b.polyPts) });
  }
  const outBldgs = [];
  for (const b of (ctx.outsideBuildings || [])) {
    if (!b || !Array.isArray(b.p) || b.p.length < 3) continue;
    outBldgs.push({ pts: b.p, holes: b.o || null, bb: polyBBoxXZ(b.p) });
  }
  const inRoads = [];
  for (const r of (ctx.planRoads || [])) {
    const pts = r?.pts || r?.p;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(2.5, (Number(r.width || r.w) || 6.5) * 0.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      inRoads.push({ a, b, hw, minX: Math.min(a[0], b[0]) - hw, maxX: Math.max(a[0], b[0]) + hw, minZ: Math.min(a[1], b[1]) - hw, maxZ: Math.max(a[1], b[1]) + hw });
    }
  }
  const outRoads = [];
  for (const r of (ctx.outRoads || [])) {
    const pts = r?.p || r?.pts;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(2.8, (Number(r.w || r.width) || 8.0) * 0.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      outRoads.push({ a, b, hw, minX: Math.min(a[0], b[0]) - hw, maxX: Math.max(a[0], b[0]) + hw, minZ: Math.min(a[1], b[1]) - hw, maxZ: Math.max(a[1], b[1]) + hw });
    }
  }
  const sportsPolys = [];
  for (const sp of (ctx.sportsAreas || [])) {
    if (!sp) continue;
    if (Array.isArray(sp.polyPts) && sp.polyPts.length >= 3) {
      sportsPolys.push({ pts: sp.polyPts, bb: polyBBoxXZ(sp.polyPts) });
    } else if (Number.isFinite(sp.cx) && Number.isFinite(sp.cz)) {
      const w = Number(sp.outerW || sp.padW || sp.w) || 90;
      const d = Number(sp.outerD || sp.padD || sp.d) || 160;
      const rot = Number(sp.rotY) || 0;
      const uxS = Math.cos(rot), uzS = -Math.sin(rot);
      const pts = rectCornersXZ(sp.cx, sp.cz, w + 1.0, d + 1.0, uxS, uzS);
      sportsPolys.push({ pts, bb: polyBBoxXZ(pts) });
    }
  }
  const waterPolys = [];
  for (const w of (ctx.waters || [])) {
    const pts = w?.shorePts || w?.p;
    if (!Array.isArray(pts) || pts.length < 3) continue;
    const islands = (w.islands || w.o || []).filter((h) => Array.isArray(h) && h.length >= 3);
    waterPolys.push({ pts, holes: islands.length ? islands : null, bb: polyBBoxXZ(pts) });
  }
  const waterwaySegs = [];
  for (const ww of (ctx.waterways || [])) {
    const pts = ww?.pts || ww?.p;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const hw = Math.max(2.0, (Number(ww.width || ww.w) || 6.0) * 0.5);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      waterwaySegs.push({ a, b, hw, minX: Math.min(a[0], b[0]) - hw, maxX: Math.max(a[0], b[0]) + hw, minZ: Math.min(a[1], b[1]) - hw, maxZ: Math.max(a[1], b[1]) + hw });
    }
  }
  const ptInWater = (x, z, pad = 0.5) => {
    for (let i = 0; i < waterPolys.length; i++) {
      const w = waterPolys[i];
      if (x < w.bb.minX - pad || x > w.bb.maxX + pad || z < w.bb.minZ - pad || z > w.bb.maxZ + pad) continue;
      if (ptInPolyWithHolesXZ(x, z, w.pts, w.holes)) return true;
      if (pad > 0.3 && distPtPolyEdgesXZ(x, z, w.pts) <= pad) return true;
    }
    for (let i = 0; i < waterwaySegs.length; i++) {
      const s = waterwaySegs[i];
      if (x < s.minX - pad || x > s.maxX + pad || z < s.minZ - pad || z > s.maxZ + pad) continue;
      if (distPtSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) <= s.hw + pad) return true;
    }
    return false;
  };
  return {
    ptInAnyInBldg(x, z, minDepth = 0.0) {
      for (let i = 0; i < inBldgs.length; i++) {
        const b = inBldgs[i];
        if (x < b.bb.minX || x > b.bb.maxX || z < b.bb.minZ || z > b.bb.maxZ) continue;
        if (ptInPolyWithHolesXZ(x, z, b.pts, b.holes) && (minDepth <= 0 || distPtPolyEdgesXZ(x, z, b.pts) > minDepth)) return true;
      }
      return false;
    },
    ptInAnyOutBldg(x, z) {
      for (let i = 0; i < outBldgs.length; i++) {
        const b = outBldgs[i];
        if (x < b.bb.minX || x > b.bb.maxX || z < b.bb.minZ || z > b.bb.maxZ) continue;
        if (ptInPolyWithHolesXZ(x, z, b.pts, b.holes)) return true;
      }
      return false;
    },
    ptInWater,
    frontHitsOutBldg(rx, rz, len, ux, uz, outX, outZ, frontClear = 1.4) {
      if (!outBldgs.length) return false;
      const cxF = rx + outX * (frontClear * 0.5);
      const czF = rz + outZ * (frontClear * 0.5);
      const rect = rectCornersXZ(cxF, czF, Math.max(0.5, len), frontClear, ux, uz);
      const rbb = polyBBoxXZ(rect);
      for (let i = 0; i < outBldgs.length; i++) {
        if (polysOverlapXZ(rect, rbb, outBldgs[i].pts, outBldgs[i].bb, outBldgs[i].holes)) return true;
      }
      return false;
    },
    ptOnOutRoad(x, z, inset = 1.0) {
      for (let i = 0; i < outRoads.length; i++) {
        const s = outRoads[i];
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        const rad = Math.max(1.8, s.hw - inset);
        if (distPtSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) < rad) return true;
      }
      return false;
    },
    ptOnInRoad(x, z, pad = 0.2) {
      for (let i = 0; i < inRoads.length; i++) {
        const s = inRoads[i];
        if (x < s.minX - pad || x > s.maxX + pad || z < s.minZ - pad || z > s.maxZ + pad) continue;
        if (distPtSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1]) < s.hw + pad) return true;
      }
      return false;
    },
    segCrossesInRoad(a, b) {
      const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
      const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
      for (let i = 0; i < inRoads.length; i++) {
        const s = inRoads[i];
        if (maxX < s.minX || minX > s.maxX || maxZ < s.minZ || minZ > s.maxZ) continue;
        if (segIntersectXZ(a, b, s.a, s.b)) return true;
      }
      return false;
    },
    rectCollidesAny(cx, cz, len, depth, ux, uz) {
      const rect = rectCornersXZ(cx, cz, Math.max(0.5, len - 0.5), Math.max(0.8, depth - 0.5), ux, uz);
      const rbb = polyBBoxXZ(rect);
      if (ptInWater(cx, cz, 0.5)) return true;
      for (let q = 0; q < rect.length; q++) {
        if (ptInWater(rect[q][0], rect[q][1], 0.4)) return true;
      }
      for (let i = 0; i < inBldgs.length; i++) {
        if (polysOverlapXZ(rect, rbb, inBldgs[i].pts, inBldgs[i].bb, inBldgs[i].holes)) return true;
      }
      for (let i = 0; i < outBldgs.length; i++) {
        if (polysOverlapXZ(rect, rbb, outBldgs[i].pts, outBldgs[i].bb, outBldgs[i].holes)) return true;
      }
      for (let i = 0; i < inRoads.length; i++) {
        const s = inRoads[i];
        if (rbb.maxX < s.minX || rbb.minX > s.maxX || rbb.maxZ < s.minZ || rbb.minZ > s.maxZ) continue;
        if (segIntersectsPolyXZ(s.a, s.b, rect, rbb)) return true;
      }
      for (let i = 0; i < outRoads.length; i++) {
        const s = outRoads[i];
        if (rbb.maxX < s.minX || rbb.minX > s.maxX || rbb.maxZ < s.minZ || rbb.minZ > s.maxZ) continue;
        if (segIntersectsPolyXZ(s.a, s.b, rect, rbb)) return true;
      }
      for (let i = 0; i < sportsPolys.length; i++) {
        if (polysOverlapXZ(rect, rbb, sportsPolys[i].pts, sportsPolys[i].bb)) return true;
      }
      return false;
    },
  };
}

function splitWallCleanAgainstCollision(x0, z0, x1, z1, colIdx) {
  if (!colIdx) return [[x0, z0, x1, z1]];
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 1.2) return [];
  const steps = Math.max(2, Math.ceil(len / 2.2));
  const out = [];
  let runStart = -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    const prevT = Math.max(0, (i - 1) / steps);
    const px = x0 + (x1 - x0) * prevT, pz = z0 + (z1 - z0) * prevT;
    const blocked = i < steps && (
      colIdx.ptInAnyInBldg(x, z, 0.35) ||
      colIdx.ptInWater(x, z, 0.5) ||
      colIdx.ptOnOutRoad(x, z, 0.55) ||
      (i > 0 && colIdx.segCrossesInRoad([px, pz], [x, z])) ||
      colIdx.ptOnInRoad(x, z, 0.4)
    );
    if (!blocked && i < steps && runStart < 0) runStart = i;
    else if ((blocked || i === steps) && runStart >= 0) {
      const endI = blocked ? Math.max(runStart, i - 1) : steps;
      const t0 = runStart / steps, t1 = endI / steps;
      const sx0 = x0 + (x1 - x0) * t0, sz0 = z0 + (z1 - z0) * t0;
      const sx1 = x0 + (x1 - x0) * t1, sz1 = z0 + (z1 - z0) * t1;
      if (Math.hypot(sx1 - sx0, sz1 - sz0) >= 1.4) out.push([sx0, sz0, sx1, sz1]);
      runStart = -1;
    }
  }
  return out;
}

function emitWallRun(masonryBkt, metalBkt, hedgeGeos, x0, z0, x1, z1, yBot, st, polyForInward = null, glassBkt = null, colIdx = null, placedArcades = null) {
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1.0) return;
  const ux = dx / len, uz = dz / len;
  const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
  const style = st.style || 'stone_iron_fence';
  if (style === 'none') return; // 无围墙（建筑直接临街或全敞开广场）
  const wallH = Math.max(1.2, Math.min(3.4, Number(st.wallH) || 2.15));
  const pierSpacing = Math.max(2.8, Math.min(7.0, Number(st.pierSpacing) || 4.2));
  const nBays = Math.max(1, Math.round(len / pierSpacing));
  const bayLen = len / nBays;

  const plinthRGB = hexToLinRGB(st.plinthHex ?? 0x9e978b);
  const pierRGB = hexToLinRGB(st.pierHex ?? st.plinthHex ?? 0xb2aaa0);
  const capRGB = hexToLinRGB(st.capHex ?? 0xcfc9be);
  const wallRGB = hexToLinRGB(st.wallHex ?? 0xc4b9aa);
  const ironRGB = hexToLinRGB(st.ironHex ?? 0x252a32);

  if (style === 'open_hedge_bollards') {
    // Low granite curb + continuous trimmed hedge + spaced bollards
    pushOrientedBox(masonryBkt, mx, yBot + 0.14, mz, len, 0.28, 0.72, ux, uz, plinthRGB);
    if (len >= 1.5) {
      const hg = new THREE.BoxGeometry(len - 0.12, 0.78, 0.62);
      hg.rotateY(-Math.atan2(dz, dx));
      hg.translate(mx, yBot + 0.28 + 0.39, mz);
      hedgeGeos.push(hg);
    }
    const bCount = Math.max(2, Math.floor(len / 2.6));
    for (let i = 0; i <= bCount; i++) {
      const d = (i / bCount) * len;
      pushOrientedBox(metalBkt, x0 + ux * d, yBot + 0.42, z0 + uz * d, 0.16, 0.84, 0.16, ux, uz, capRGB);
    }
    return;
  }

  if (style === 'stone_iron_fence') {
    const plinthH = Math.max(0.35, Math.min(1.15, Number(st.plinthH) || 0.72));
    // Continuous masonry base plinth + beveled stone sill
    pushOrientedBox(masonryBkt, mx, yBot + plinthH * 0.5, mz, len, plinthH, 0.44, ux, uz, plinthRGB);
    pushOrientedBox(masonryBkt, mx, yBot + plinthH + 0.055, mz, len + 0.04, 0.11, 0.52, ux, uz, capRGB);

    // Periodic piers with chamfered base plinth & stepped stone caps
    const pierH = wallH + 0.14;
    const pierW = 0.52;
    for (let i = 0; i <= nBays; i++) {
      const d = i * bayLen;
      const px = x0 + ux * d, pz = z0 + uz * d;
      pushOrientedBox(masonryBkt, px, yBot + 0.22, pz, pierW + 0.10, 0.44, 0.62, ux, uz, plinthRGB);
      pushOrientedBox(masonryBkt, px, yBot + pierH * 0.5, pz, pierW, pierH, 0.54, ux, uz, pierRGB);
      pushOrientedBox(masonryBkt, px, yBot + pierH + 0.075, pz, pierW + 0.16, 0.15, 0.70, ux, uz, capRGB);
      pushOrientedBox(masonryBkt, px, yBot + pierH + 0.175, pz, pierW + 0.04, 0.05, 0.56, ux, uz, pierRGB);
    }

    // Iron fence horizontal rails & vertical pickets inside each bay
    const fenceBotY = yBot + plinthH + 0.14;
    const fenceTopY = yBot + wallH - 0.08;
    const fenceMidY = (fenceBotY + fenceTopY) * 0.5;
    const fenceH = Math.max(0.55, fenceTopY - fenceBotY);
    const picketPitch = Math.max(0.32, Math.min(0.55, Number(st.picketPitch) || 0.42));

    for (let bi = 0; bi < nBays; bi++) {
      const s0 = bi * bayLen + pierW * 0.5;
      const s1 = (bi + 1) * bayLen - pierW * 0.5;
      const span = s1 - s0;
      if (span < 0.4) continue;
      const sm = (s0 + s1) * 0.5;
      const bx = x0 + ux * sm, bz = z0 + uz * sm;
      // Top & bottom iron rails (+ mid accent rail if tall)
      pushOrientedBox(metalBkt, bx, fenceTopY, bz, span + 0.04, 0.065, 0.065, ux, uz, ironRGB);
      pushOrientedBox(metalBkt, bx, fenceBotY + 0.05, bz, span + 0.04, 0.06, 0.06, ux, uz, ironRGB);
      if (fenceH >= 1.1) {
        pushOrientedBox(metalBkt, bx, fenceTopY - 0.24, bz, span + 0.04, 0.045, 0.05, ux, uz, ironRGB);
      }
      // Vertical pickets
      const nPick = Math.max(2, Math.floor(span / picketPitch));
      for (let pi = 1; pi < nPick; pi++) {
        const pd = s0 + (pi / nPick) * span;
        pushOrientedBox(metalBkt, x0 + ux * pd, fenceMidY, z0 + uz * pd, 0.042, fenceH, 0.042, ux, uz, ironRGB);
      }
    }
  } else if (style !== 'snack_street_arcade' && style !== 'residential_wall_edge') {
    // 'brick_pier_wall' or 'white_pillar_wall' — solid masonry/plaster bays + piers + coping (+ optional pierced lattice top!)
    const plinthH = Math.max(0.32, Math.min(0.75, Number(st.plinthH) || 0.46));
    const hasLattice = st.openTopLattice === true;
    const solidH = hasLattice ? Math.max(1.2, wallH - 0.52) : wallH;

    // Continuous base plinth
    pushOrientedBox(masonryBkt, mx, yBot + plinthH * 0.5, mz, len, plinthH, 0.48, ux, uz, plinthRGB);
    // Main wall body
    pushOrientedBox(masonryBkt, mx, yBot + plinthH + (solidH - plinthH) * 0.5, mz, len, Math.max(0.5, solidH - plinthH), 0.36, ux, uz, wallRGB);

    // Optional traditional pierced lattice frieze at top (e.g. RUC red wall with white/grey pierced parapet!)
    if (hasLattice) {
      const latY0 = yBot + solidH;
      const latH = 0.42;
      const latRGB = hexToLinRGB(st.latticeHex ?? st.capHex ?? 0xded9cf);
      // Bottom & top stringer of lattice band
      pushOrientedBox(masonryBkt, mx, latY0 + 0.05, mz, len, 0.10, 0.42, ux, uz, capRGB);
      pushOrientedBox(masonryBkt, mx, latY0 + latH + 0.06, mz, len + 0.04, 0.12, 0.46, ux, uz, capRGB);
      // Spaced vertical lattice mullions
      for (let bi = 0; bi < nBays; bi++) {
        const s0 = bi * bayLen + 0.32;
        const s1 = (bi + 1) * bayLen - 0.32;
        const span = s1 - s0;
        if (span < 0.6) continue;
        const nM = Math.max(2, Math.floor(span / 0.62));
        for (let mi = 1; mi < nM; mi++) {
          const md = s0 + (mi / nM) * span;
          pushOrientedBox(masonryBkt, x0 + ux * md, latY0 + 0.10 + (latH - 0.10) * 0.5, z0 + uz * md, 0.10, latH - 0.10, 0.24, ux, uz, latRGB);
        }
      }
    } else {
      // Coping cornice (flat or stepped pitched-style tile cap)
      const capY = yBot + solidH;
      pushOrientedBox(masonryBkt, mx, capY + 0.07, mz, len + 0.04, 0.14, 0.50, ux, uz, capRGB);
      if (style === 'white_pillar_wall' || st.pitchedCap) {
        const ridgeRGB = hexToLinRGB(st.ridgeHex ?? st.capHex ?? 0x4b515a);
        pushOrientedBox(masonryBkt, mx, capY + 0.19, mz, len + 0.02, 0.11, 0.32, ux, uz, ridgeRGB);
      }
    }

    // Proud masonry piers with caps
    const pierH = wallH + 0.16;
    const pierW = 0.54;
    for (let i = 0; i <= nBays; i++) {
      const d = i * bayLen;
      const px = x0 + ux * d, pz = z0 + uz * d;
      pushOrientedBox(masonryBkt, px, yBot + pierH * 0.5, pz, pierW, pierH, 0.54, ux, uz, pierRGB);
      pushOrientedBox(masonryBkt, px, yBot + pierH + 0.08, pz, pierW + 0.14, 0.16, 0.68, ux, uz, capRGB);
    }
  }

  // Optional tidy green hedge ribbon strictly inside campus side (receiveShadow=false via CAMPUS_HEDGE_MAT)
  if (style === 'snack_street_arcade') {
    // 商业街连廊改由 buildCampusPerimeterKit 末端的 emitMiteredArcadeChains 统一做 2D 斜接连续转角建模
    return;
  }

  if (style === 'residential_wall_edge') {
    // 紧邻家属院/居民区的高院墙过渡界面（偏厚实暖米灰/浅赭抹灰墙 + 台阶压顶 + 宽间距砖墩）
    const rH = Math.max(2.3, Math.min(3.1, Number(st.wallH) || 2.75));
    const pH = Math.max(0.45, Math.min(0.85, Number(st.plinthH) || 0.62));
    const rStep = Math.max(4.8, Math.min(7.5, Number(st.pierSpacing) || 5.8));
    const nRB = Math.max(1, Math.round(len / rStep));
    pushOrientedBox(masonryBkt, mx, yBot + pH * 0.5, mz, len, pH, 0.38, ux, uz, plinthRGB);
    pushOrientedBox(masonryBkt, mx, yBot + pH + (rH - pH) * 0.5, mz, len, rH - pH, 0.28, ux, uz, wallRGB);
    pushOrientedBox(masonryBkt, mx, yBot + rH + 0.09, mz, len + 0.1, 0.18, 0.44, ux, uz, capRGB);
    for (let i = 0; i <= nRB; i++) {
      const d = (i / nRB) * len;
      const px = x0 + ux * d, pz = z0 + uz * d;
      pushOrientedBox(masonryBkt, px, yBot + (rH + 0.16) * 0.5, pz, 0.52, rH + 0.16, 0.52, ux, uz, pierRGB);
      pushOrientedBox(masonryBkt, px, yBot + rH + 0.24, pz, 0.64, 0.16, 0.64, ux, uz, capRGB);
    }
    return;
  }

  if (st.withHedge && len >= 3.0) {
    const hDist = Math.abs(Number(st.hedgeOffset) || 0.62);
    let inx = -uz, inz = ux;
    if (polyForInward && polyForInward.length >= 3) {
      const pPos = ptInPolyXZ(mx + inx * 2.0, mz + inz * 2.0, polyForInward);
      const pNeg = ptInPolyXZ(mx - inx * 2.0, mz - inz * 2.0, polyForInward);
      if (!pPos && pNeg) { inx = -inx; inz = -inz; }
    }
    const hg = new THREE.BoxGeometry(len - 0.30, 0.72, 0.54);
    hg.rotateY(-Math.atan2(dz, dx));
    hg.translate(mx + inx * hDist, yBot + 0.36, mz + inz * hDist);
    hedgeGeos.push(hg);
  }
}

/**
 * 构建街景实证次级校门（无文字牌匾/无Logo/无监控/零遮挡沥青主路）
 */
function emitSecondaryGate(masonryBkt, metalBkt, glassBkt, g, yBot, addCollider, boundaryPts = null, colIdx = null) {
  let gx = Number(g.x), gz = Number(g.z);
  if (!Number.isFinite(gx) || !Number.isFinite(gz)) return;
  const rotY = Number(g.rotY) || 0;
  // Local +X runs ALONG the gate width (across the road); local +Z runs perpendicular (through the gate)
  let ux = Math.cos(rotY), uz = -Math.sin(rotY);
  // 自动校准与所在校界夹角偏差 > 43°（如旧版 rotY 差 90° 横置占道）的次级校门，保证双门柱严格平行校界、跨在车行道两侧！
  if (Array.isArray(boundaryPts) && boundaryPts.length >= 3) {
    let bestD = Infinity, wUx = ux, wUz = uz;
    for (let i = 0; i < boundaryPts.length; i++) {
      const a = boundaryPts[i], b = boundaryPts[(i + 1) % boundaryPts.length];
      const d = distPtSeg(gx, gz, a[0], a[1], b[0], b[1]);
      if (d < bestD) {
        bestD = d;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        wUx = (b[0] - a[0]) / l; wUz = (b[1] - a[1]) / l;
      }
    }
    if (bestD <= 14.0 && Math.abs(ux * wUx + uz * wUz) < 0.72) {
      ux = wUx; uz = wUz;
    }
  }
  const nx = -uz, nz = ux;

  const clearHalfW = Math.max(4.5, Math.min(16.0, Number(g.clearHalfW) || 6.5));
  const pierH = Math.max(3.4, Math.min(9.5, Number(g.pierH) || 5.2));
  const pierW = Math.max(1.1, Math.min(3.0, Number(g.pierW) || 1.6));
  const pierD = Math.max(1.0, Math.min(2.8, Number(g.pierD) || 1.5));
  const mainPierX = clearHalfW + pierW * 0.5;

  // 自动校验校内法向，并对落入校外车行道红线的门柱向校内微退让（1.5–7.5m），彻底杜绝次级校门占道或穿建筑！
  let verifiedInward = Number(g.inwardSign) || 1;
  if (Array.isArray(boundaryPts) && boundaryPts.length >= 3) {
    const pPos = ptInPolyXZ(gx + nx * 6.0, gz + nz * 6.0, boundaryPts);
    const pNeg = ptInPolyXZ(gx - nx * 6.0, gz - nz * 6.0, boundaryPts);
    if (pPos && !pNeg) verifiedInward = 1;
    else if (pNeg && !pPos) verifiedInward = -1;
  }
  if (colIdx) {
    const pierBad = (wx, wz) => (
      colIdx.ptOnOutRoad(wx, wz, 1.0)
      || colIdx.ptOnInRoad(wx, wz, 0.3)
      || colIdx.ptInAnyInBldg(wx, wz, 0.2)
      || colIdx.ptInAnyOutBldg(wx, wz)
      || colIdx.ptInWater(wx, wz, 0.8)
    );
    const piersBadAt = (cx0, cz0) => {
      for (const s of [-1, 1]) {
        const wx = cx0 + ux * (s * mainPierX), wz = cz0 + uz * (s * mainPierX);
        if (pierBad(wx, wz)) return true;
      }
      return false;
    };
    if (piersBadAt(gx, gz)) {
      let fixed = false;
      for (const shift of [2.0, 3.8, 5.6, 7.5, -2.0]) {
        const tx = gx + nx * verifiedInward * shift, tz = gz + nz * verifiedInward * shift;
        if (!piersBadAt(tx, tz)) { gx = tx; gz = tz; fixed = true; break; }
      }
      if (!fixed) {
        for (const tShift of [2.5, -2.5, 5.0, -5.0, 7.5, -7.5]) {
          const tx = gx + ux * tShift, tz = gz + uz * tShift;
          if (!piersBadAt(tx, tz)) { gx = tx; gz = tz; fixed = true; break; }
        }
      }
      if (!fixed) {
        return; // 彻底避开无法退让的建筑/道路/水体严重碰撞，杜绝门柱插楼或落水
      }
    }
  }

  const mainRGB = hexToLinRGB(g.pierHex ?? 0xc4b9a8);
  const baseRGB = hexToLinRGB(g.baseHex ?? 0x7e7a74);
  const capRGB = hexToLinRGB(g.capHex ?? 0xdcd5c9);
  const accentRGB = hexToLinRGB(g.accentHex ?? 0x3b424c);
  const glassRGB = hexToLinRGB(0x6b8499);

  const worldPt = (lx, lz) => [gx + ux * lx + nx * lz, gz + uz * lx + nz * lz];
  const pushLocal = (bkt, lx, ly, lz, sx, sy, sz, rgb) => {
    const [wx, wz] = worldPt(lx, lz);
    pushOrientedBox(bkt, wx, yBot + ly, wz, sx, sy, sz, ux, uz, rgb);
  };

  // 自动校验人行边门外柱是否撞楼/占路/入水，碰撞时自动降级为双主柱门
  const sideClear = Number(g.sidePortalW) || 3.2;
  const outerPierAbsX = mainPierX + pierW * 0.5 + sideClear + pierW * 0.38;
  let useSidePortals = g.hasSidePortals !== false;
  if (useSidePortals && colIdx) {
    for (const s of [-1, 1]) {
      const [oxW, ozW] = worldPt(s * outerPierAbsX, 0);
      if (colIdx.ptOnOutRoad(oxW, ozW, 0.8) || colIdx.ptOnInRoad(oxW, ozW, 0.25) || colIdx.ptInAnyInBldg(oxW, ozW, 0.15) || colIdx.ptInAnyOutBldg(oxW, ozW) || colIdx.ptInWater(oxW, ozW, 0.7)) {
        useSidePortals = false;
        break;
      }
    }
  }

  // Symmetrical main gate piers (strictly outside clearHalfW so asphalt & sidewalk pass 100% cleanly)
  for (const s of [-1, 1]) {
    const px = s * mainPierX;
    // Plinth
    pushLocal(masonryBkt, px, 0.45, 0, pierW + 0.24, 0.90, pierD + 0.24, baseRGB);
    // Shaft
    pushLocal(masonryBkt, px, pierH * 0.5, 0, pierW, pierH, pierD, mainRGB);
    // Stepped crown cap
    pushLocal(masonryBkt, px, pierH + 0.16, 0, pierW + 0.36, 0.32, pierD + 0.36, capRGB);
    pushLocal(masonryBkt, px, pierH + 0.38, 0, pierW + 0.12, 0.16, pierD + 0.12, accentRGB);

    // Optional pedestrian side portal pier
    if (useSidePortals) {
      const outerX = s * outerPierAbsX;
      const outerH = pierH * 0.78;
      pushLocal(masonryBkt, outerX, 0.38, 0, pierW * 0.85, 0.76, pierD * 0.85, baseRGB);
      pushLocal(masonryBkt, outerX, outerH * 0.5, 0, pierW * 0.72, outerH, pierD * 0.72, mainRGB);
      pushLocal(masonryBkt, outerX, outerH + 0.12, 0, pierW * 0.94, 0.24, pierD * 0.94, capRGB);
      // Connecting low side lintel over pedestrian bay
      if (g.style === 'lintel_gate' || g.sideBeam) {
        const beamX = (px + outerX) * 0.5;
        const beamSpan = Math.abs(outerX - px);
        pushLocal(masonryBkt, beamX, outerH - 0.30, 0, beamSpan + 0.2, 0.52, pierD * 0.86, capRGB);
      }
    }

    // Pier collider only (never blocks road)
    if (typeof addCollider === 'function') {
      const [wx, wz] = worldPt(px, 0);
      const r = Math.max(pierW, pierD) * 0.55;
      addCollider(wx - r, wx + r, wz - r, wz + r);
    }
  }

  // Optional overhead lintel / modern cantilevered canopy (only for 'lintel_gate' / 'canopy_gate')
  if (g.style === 'lintel_gate' || g.style === 'canopy_gate') {
    const beamSpan = mainPierX * 2 + pierW + 1.4;
    const beamH = g.style === 'canopy_gate' ? 0.68 : 1.05;
    const beamY = pierH - beamH * 0.35;
    pushLocal(masonryBkt, 0, beamY, 0, beamSpan, beamH, pierD + 0.65, g.beamHex ? hexToLinRGB(g.beamHex) : capRGB);
    pushLocal(masonryBkt, 0, beamY + beamH * 0.5 + 0.14, 0, beamSpan + 0.6, 0.28, pierD + 1.05, accentRGB);
  }

  // Optional tidy architectural guardhouse tucked cleanly outside pedestrian side portal (zero overlap with side pier/roads/buildings/water!)
  if (g.guardhouse !== false) {
    const gsPref = g.guardSide === -1 ? -1 : 1;
    const ghW = 3.2, ghD = 2.6, ghH = 3.1;
    const ghXOuter = useSidePortals
      ? (outerPierAbsX + pierW * 0.50 + ghW * 0.5 + 0.40)
      : (mainPierX + pierW * 0.5 + 1.9);
    const ghZNear = pierD * 0.5 + ghD * 0.5 + 0.5;
    const ghZDeep = pierD * 0.5 + ghD * 0.5 + 2.3;
    const cands = useSidePortals
      ? [
          [gsPref, verifiedInward, ghXOuter, ghZNear],
          [-gsPref, verifiedInward, ghXOuter, ghZNear],
          [gsPref, verifiedInward, mainPierX + pierW * 0.5 + 1.9, ghZDeep],
          [-gsPref, verifiedInward, mainPierX + pierW * 0.5 + 1.9, ghZDeep],
        ]
      : [
          [gsPref, verifiedInward, ghXOuter, ghZNear],
          [-gsPref, verifiedInward, ghXOuter, ghZNear],
          [gsPref, -verifiedInward, ghXOuter, ghZNear],
          [-gsPref, -verifiedInward, ghXOuter, ghZNear],
        ];
    let chosen = null;
    for (const [gs, inS, absX, absZ] of cands) {
      const ghX = gs * absX;
      const ghZ = inS * absZ;
      const [wx, wz] = worldPt(ghX, ghZ);
      if (colIdx) {
        if (colIdx.ptInAnyInBldg(wx, wz, 0) || colIdx.ptInAnyOutBldg(wx, wz) || colIdx.ptOnOutRoad(wx, wz, 0.5) || colIdx.ptOnInRoad(wx, wz, 0.4) || colIdx.ptInWater(wx, wz, 1.0)) continue;
      }
      if (Array.isArray(boundaryPts) && boundaryPts.length >= 3 && inS !== verifiedInward && !ptInPolyXZ(wx, wz, boundaryPts)) continue;
      chosen = { ghX, ghZ, inS, wx, wz };
      break;
    }
    if (chosen) {
      const { ghX, ghZ, inS, wx, wz } = chosen;
      pushLocal(masonryBkt, ghX, 0.22, ghZ, ghW + 0.18, 0.44, ghD + 0.18, baseRGB);
      pushLocal(masonryBkt, ghX, ghH * 0.5, ghZ, ghW, ghH, ghD, mainRGB);
      pushLocal(masonryBkt, ghX, ghH + 0.16, ghZ, ghW + 0.62, 0.28, ghD + 0.62, capRGB);
      const winZ = ghZ - inS * (ghD * 0.5);
      pushLocal(metalBkt, ghX, 1.75, winZ - inS * 0.04, ghW * 0.72, 1.14, 0.05, accentRGB);
      pushLocal(glassBkt, ghX, 1.75, winZ - inS * 0.08, ghW * 0.64, 1.00, 0.03, glassRGB);
      pushLocal(metalBkt, ghX, 1.75, winZ - inS * 0.11, 0.06, 1.02, 0.03, accentRGB);
      if (typeof addCollider === 'function') {
        addCollider(wx - 1.8, wx + 1.8, wz - 1.5, wz + 1.5);
      }
    }
  }

  // Low granite bollards flanking road edge (strictly outside vehicle lanes)
  const bollardOffZ = verifiedInward * -1.4;
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const bx = s * (clearHalfW - 0.35 - k * 1.15);
      if (Math.abs(bx) < Math.max(3.6, clearHalfW - 2.6)) continue;
      pushLocal(metalBkt, bx, 0.38, bollardOffZ, 0.22, 0.76, 0.22, capRGB);
    }
  }
}

export function buildCampusPerimeterKit({
  parent,
  prefix,
  boundaryPts,
  enclaves = [],
  wallOpenings = [],
  yGround = 0.25,
  yEnclave = 0.24,
  perimeterSpec,
  collisionContext = null,
  addCollider = null,
}) {
  if (!perimeterSpec || !Array.isArray(boundaryPts) || boundaryPts.length < 3) return null;
  const colIdx = prepareCollisionIndex(collisionContext);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of boundaryPts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;

  const masonryBkt = { pos: [], norm: [], uv: [], col: [] };
  const trimBkt = { pos: [], norm: [], col: [] };
  const metalBkt = { pos: [], norm: [], col: [] };
  const glassBkt = { pos: [], norm: [], col: [] };
  const shopWarmBkt = { pos: [], norm: [], col: [] };
  const oppMasonryBkt = { pos: [], norm: [], uv: [], col: [] };
  const oppTrimBkt = { pos: [], norm: [], col: [] };
  const oppMetalBkt = { pos: [], norm: [], col: [] };
  const oppWarmBkt = { pos: [], norm: [], col: [] };
  const hedgeGeos = [];
  const arcadeQueue = [];
  const arcadeEdgeIdxs = new Set();
  const oppositeCommercialZones = [];

  const processPolygon = (poly, yBot, isOuter = false) => {
    const hasSegs = isOuter && Array.isArray(perimeterSpec.wallSegments) && perimeterSpec.wallSegments.length > 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const edgeLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (edgeLen < 1.0) continue;
      const runs = splitWallByOpenings(a, b, wallOpenings);
      for (const [x0, z0, x1, z1] of runs) {
        const runLen = Math.hypot(x1 - x0, z1 - z0);
        // 若存在 1:1 逐段覆盖表，按该边所有 t 分界点精确切分（零粗粒度混合！）
        if (hasSegs) {
          const cutsT = [0, 1];
          for (const ws of perimeterSpec.wallSegments) {
            if (ws.edgeIdx === i) {
              const t0 = Math.max(0, Math.min(1, ws.t0 ?? 0));
              const t1 = Math.max(0, Math.min(1, ws.t1 ?? 1));
              const ux = (b[0] - a[0]) / edgeLen, uz = (b[1] - a[1]) / edgeLen;
              const ra = ((x0 - a[0]) * ux + (z0 - a[1]) * uz) / edgeLen;
              const rb = ((x1 - a[0]) * ux + (z1 - a[1]) * uz) / edgeLen;
              const rSpan = Math.max(1e-6, rb - ra);
              const l0 = (t0 - ra) / rSpan;
              const l1 = (t1 - ra) / rSpan;
              if (l0 > 0.01 && l0 < 0.99) cutsT.push(l0);
              if (l1 > 0.01 && l1 < 0.99) cutsT.push(l1);
            }
          }
          // 若无精确 edgeIdx 切分但该边较长，也按 ~22m 细切以精确匹配坐标段
          if (cutsT.length === 2 && runLen > 24) {
            const nSub = Math.ceil(runLen / 22);
            for (let k = 1; k < nSub; k++) cutsT.push(k / nSub);
          }
          cutsT.sort((p, q) => p - q);
          for (let ci = 0; ci < cutsT.length - 1; ci++) {
            const u0 = cutsT[ci], u1 = cutsT[ci + 1];
            if (u1 - u0 < 0.005) continue;
            const sx0 = x0 + (x1 - x0) * u0, sz0 = z0 + (z1 - z0) * u0;
            const sx1 = x0 + (x1 - x0) * u1, sz1 = z0 + (z1 - z0) * u1;
            const smx = (sx0 + sx1) * 0.5, smz = (sz0 + sz1) * 0.5;
            const et = ((smx - a[0]) * (b[0] - a[0]) + (smz - a[1]) * (b[1] - a[1])) / (edgeLen * edgeLen);
            const st = resolveSegmentStyle(smx, smz, cx, cz, perimeterSpec, i, et);
            const stName = st.style || 'stone_iron_fence';
            if (st.oppositeShops === true) {
              oppositeCommercialZones.push({
                x0: sx0, z0: sz0, x1: sx1, z1: sz1,
                maxDist: Number(st.oppositeMaxDist) || 38.0,
                archetype: st.oppositeArchetype || 'sichuan_snack_strip',
                fasciaColors: st.oppositeFasciaColors || null,
                withAwnings: st.oppositeWithAwnings === true,
              });
            }
            if (stName === 'snack_street_arcade' || stName === 'flush_shopfront') {
              arcadeEdgeIdxs.add(i);
              arcadeQueue.push({ x0: sx0, z0: sz0, x1: sx1, z1: sz1, yBot, st, poly });
            } else {
              for (const [cx0, cz0, cx1, cz1] of splitWallCleanAgainstCollision(sx0, sz0, sx1, sz1, colIdx)) {
                emitWallRun(masonryBkt, metalBkt, hedgeGeos, cx0, cz0, cx1, cz1, yBot, st, poly, glassBkt, colIdx);
              }
            }
          }
        } else {
          const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
          // 飞地严格传 edgeIdx=-1，杜绝飞地误匹配主校外围 wallSegments（如误生商业街或异色围栏）！
          const st = resolveSegmentStyle(mx, mz, cx, cz, perimeterSpec, isOuter ? i : -1, 0.5);
          const stName = st.style || 'stone_iron_fence';
          if (isOuter && st.oppositeShops === true) {
            oppositeCommercialZones.push({
              x0, z0, x1, z1,
              maxDist: Number(st.oppositeMaxDist) || 38.0,
              archetype: st.oppositeArchetype || 'sichuan_snack_strip',
              fasciaColors: st.oppositeFasciaColors || null,
              withAwnings: st.oppositeWithAwnings === true,
            });
          }
          if (stName === 'snack_street_arcade' || stName === 'flush_shopfront') {
            if (isOuter) arcadeEdgeIdxs.add(i);
            arcadeQueue.push({ x0, z0, x1, z1, yBot, st, poly });
          } else {
            for (const [cx0, cz0, cx1, cz1] of splitWallCleanAgainstCollision(x0, z0, x1, z1, colIdx)) {
              emitWallRun(masonryBkt, metalBkt, hedgeGeos, cx0, cz0, cx1, cz1, yBot, st, poly, glassBkt, colIdx);
            }
          }
        }
      }
    }
  };

  processPolygon(boundaryPts, yGround, true);
  for (const enc of enclaves) {
    if (enc?.walled === false || !Array.isArray(enc?.polyPts) || enc.polyPts.length < 3) continue;
    processPolygon(enc.polyPts, yEnclave, false);
  }
  const placedArcadeQuads = emitMiteredArcadeChains(arcadeQueue, masonryBkt, trimBkt, metalBkt, glassBkt, shopWarmBkt, colIdx);

  // 收集显式配置的实证街对面商业段（perimeterSpec.oppositeCommercial）
  if (Array.isArray(perimeterSpec.oppositeCommercial)) {
    for (const oc of perimeterSpec.oppositeCommercial) {
      if (!oc) continue;
      const sharedOpts = {
        maxDist: Number(oc.maxDist) || 38.0,
        archetype: oc.archetype || 'sichuan_snack_strip',
        fasciaColors: oc.fasciaColors || null,
        withAwnings: oc.withAwnings === true,
        podiumFloors: oc.podiumFloors || 1,
        wallHex: oc.wallHex,
        plinthHex: oc.plinthHex,
        capHex: oc.capHex,
        win2FrameHex: oc.win2FrameHex,
        mode: oc.mode || 'attach',
        depth: oc.depth,
        wallH: oc.wallH,
        bayWidth: oc.bayWidth,
        outX: oc.outX,
        outZ: oc.outZ,
        frontApron: oc.frontApron,
        frontBikes: oc.frontBikes,
      };
      if (Number.isInteger(oc.edgeIdx) && oc.edgeIdx >= 0 && oc.edgeIdx < boundaryPts.length) {
        const pa = boundaryPts[oc.edgeIdx], pb = boundaryPts[(oc.edgeIdx + 1) % boundaryPts.length];
        const t0 = oc.t0 ?? 0, t1 = oc.t1 ?? 1;
        oppositeCommercialZones.push({
          x0: pa[0] + (pb[0] - pa[0]) * t0,
          z0: pa[1] + (pb[1] - pa[1]) * t0,
          x1: pa[0] + (pb[0] - pa[0]) * t1,
          z1: pa[1] + (pb[1] - pa[1]) * t1,
          ...sharedOpts,
        });
      } else if (Number.isFinite(oc.x0) && Number.isFinite(oc.z0) && Number.isFinite(oc.x1) && Number.isFinite(oc.z1)) {
        oppositeCommercialZones.push({
          x0: oc.x0, z0: oc.z0, x1: oc.x1, z1: oc.z1,
          ...sharedOpts,
        });
      }
    }
  }
  const oppBikes = [];
  const oppositeDressedCount = emitOppositeCommercialFrontages(
    oppositeCommercialZones,
    collisionContext?.outsideBuildings || [],
    oppMasonryBkt, oppTrimBkt, oppMetalBkt, oppWarmBkt, oppBikes,
    colIdx, boundaryPts, -0.18,
  );

  let gateCount = 0;
  for (const g of (perimeterSpec.secondaryGates || [])) {
    emitSecondaryGate(masonryBkt, metalBkt, glassBkt, g, yGround, addCollider, boundaryPts, colIdx);
    gateCount++;
  }

  const group = new THREE.Group();
  group.name = `${prefix}_StreetViewPerimeter`;
  group.userData.noBuildingFade = true;

  const masonryGeo = makeVColGeo(masonryBkt);
  if (masonryGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getSharedPerimeterMasonryTex(),
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(masonryGeo, mat);
    m.name = `${prefix}_PerimeterMasonry`;
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }

  const trimGeo = makeVColGeo(trimBkt);
  if (trimGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.76, metalness: 0.04, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(trimGeo, mat);
    m.name = `${prefix}_PerimeterShopTrim`;
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }

  const metalGeo = makeVColGeo(metalBkt);
  if (metalGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.68, metalness: 0.22, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(metalGeo, mat);
    m.name = `${prefix}_PerimeterIronwork`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }

  const glassGeo = makeVColGeo(glassBkt);
  if (glassGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true, _isWindowGlass: true };
    const m = new THREE.Mesh(glassGeo, mat);
    m.name = `${prefix}_PerimeterGuardGlass`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }

  const shopWarmGeo = makeVColGeo(shopWarmBkt);
  if (shopWarmGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: new THREE.Color(0xffe0a6),
      emissiveIntensity: 0.14,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(shopWarmGeo, mat);
    m.name = `${prefix}_PerimeterShopShowcase`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }

  // 街对面首排 1F 实证商铺（严格 castShadow=false，保持与校外远景楼群光影和谐）
  const oppMGeo = makeVColGeo(oppMasonryBkt);
  if (oppMGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: getSharedPerimeterMasonryTex(), vertexColors: true, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(oppMGeo, mat);
    m.name = `${prefix}_OppositeShopMasonry`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }
  const oppTGeo = makeVColGeo(oppTrimBkt);
  if (oppTGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.04, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(oppTGeo, mat);
    m.name = `${prefix}_OppositeShopTrim`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }
  const oppMetGeo = makeVColGeo(oppMetalBkt);
  if (oppMetGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.70, metalness: 0.18, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(oppMetGeo, mat);
    m.name = `${prefix}_OppositeShopMetal`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }
  const oppWGeo = makeVColGeo(oppWarmBkt);
  if (oppWGeo) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, emissive: new THREE.Color(0xffe0a6), emissiveIntensity: 0.14, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.0,
    });
    mat.userData = { _disposableCampusMat: true };
    const m = new THREE.Mesh(oppWGeo, mat);
    m.name = `${prefix}_OppositeShopShowcase`;
    m.castShadow = false;
    m.receiveShadow = true;
    m.userData.noBuildingFade = true;
    group.add(m);
  }
  if (oppBikes.length) {
    addCampusBikesBatch(group, oppBikes.slice(0, 120));
  }

  if (hedgeGeos.length) {
    // Merge all hedge BoxGeometries into 1 static mesh sharing CAMPUS_HEDGE_MAT (receiveShadow=false hard lock!)
    const pos = [], norm = [], uv = [];
    for (const raw of hedgeGeos) {
      const g = raw.index ? raw.toNonIndexed() : raw;
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv');
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        norm.push(n.getX(i), n.getY(i), n.getZ(i));
        uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      }
      if (g !== raw) g.dispose();
      raw.dispose();
    }
    const hGeo = new THREE.BufferGeometry();
    hGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    hGeo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    hGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    hGeo.computeBoundingSphere();
    const hm = new THREE.Mesh(hGeo, CAMPUS_HEDGE_MAT);
    hm.name = `${prefix}_PerimeterHedges`;
    hm.castShadow = true;
    hm.receiveShadow = false; // AGENTS.md hard lock for CAMPUS_HEDGE_MAT
    hm.userData.noBuildingFade = true;
    group.add(hm);
  }

  parent.add(group);
  return { group, gateCount, placedArcadeQuads, arcadeEdgeIdxs, oppositeDressedCount };
}
