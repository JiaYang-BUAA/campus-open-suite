#!/usr/bin/env node
/**
 * Universal Single-Campus Co-Creator Sandbox Exporter (export_cocreator_kit.mjs · v1.0)
 *
 * Exports a self-contained, zero-dependency (~1 MB) standalone 3D sandbox for ANY campus
 * in either monorepo (`packages/map-system/maps/<id>/`) or standalone (`demo3d/maps/<id>/`) layout:
 *   - Traces the exact ES import closure of the target campus + Three.js + watercolor shading;
 *   - Automatically trims `interior-kit/index.js` to avoid pulling character/wardrobe chains;
 *   - Enforces zero-leak security boundaries (blocks private configs, other maps, app/server code);
 *   - Post-verifies 0 missing relative ES imports and optionally emits a ready-to-share `.zip`;
 *   - Generates `index.html` (`importmap` + data favicon), `viewer.js` (`alpha:false`, `premultipliedAlpha:false`,
 *     `uOutAlpha=1.0`, `layers.enable(7)`), `start.js`, `package.json`, and `README.md`.
 *
 * Usage:
 *   node packages/workflow-tools/src/campus_cli.mjs export-cocreator-kit --campus=<id> [--out=<dir>] [--no-zip] [--port=8188]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT, IS_MONOREPO, MAPS_DIR, resolveMapFiles } from './_env.mjs';

const __filename = fileURLToPath(import.meta.url);

const FORBIDDEN_LEAK_RE = [
  /(^|\/)(ai|mail|oss)-config\.json$/i,
  /(^|\/)feishu\.json$/i,
  /(^|\/)\.env($|\.)/i,
  /\.(pem|key|p12|pfx|db|sqlite|sqlite3)$/i,
  /(^|\/)(avatar-lab|nekketsu)\//i,
  /(^|\/)(main|character|wardrobe-catalog|pixel-face-rig|pixel-diy-creator)\.js$/i,
];

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) opts[a.slice(2, eq)] = a.slice(eq + 1);
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts[a.slice(2)] = argv[++i];
    else opts[a.slice(2)] = true;
  }
  return opts;
}

function toPosix(p) {
  return p.replace(/\\/g, '/');
}

function dateStamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function extractRelativeImports(code) {
  const specs = new Set();
  const cleaned = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');
  for (const re of [
    /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g,
    /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g,
  ]) {
    let m;
    while ((m = re.exec(cleaned)) !== null) specs.add(m[1]);
  }
  return [...specs];
}

function detectCampusMeta(mf) {
  const worldSrc = fs.readFileSync(mf.worldPath, 'utf8');
  const buildFnM = worldSrc.match(/export\s+(?:async\s+)?function\s+(build\w*World)\b/)
    || worldSrc.match(/export\s+(?:const|let|var)\s+(build\w*World)\s*=/);
  const buildFnName = buildFnM ? buildFnM[1] : null;

  let mapName = mf.id;
  let teleportsSym = null;
  let spawnSym = null;
  if (mf.configPath && fs.existsSync(mf.configPath)) {
    const cfgSrc = fs.readFileSync(mf.configPath, 'utf8');
    const nm = cfgSrc.match(/export\s+const\s+(?:MAP_NAME|[A-Z0-9_]+_NAME)\s*=\s*['"]([^'"]+)['"]/);
    if (nm) mapName = nm[1];
    const tp = cfgSrc.match(/export\s+const\s+(MAP_TELEPORTS|[A-Z0-9_]+_TELEPORTS)\b/);
    if (tp) teleportsSym = tp[1];
    const sp = cfgSrc.match(/export\s+const\s+(DEFAULT_SPAWN|[A-Z0-9_]+_SPAWN)\b/);
    if (sp) spawnSym = sp[1];
  }
  let shiftXSym = null;
  let shiftZSym = null;
  if (mf.planPath && fs.existsSync(mf.planPath)) {
    const pSrc = fs.readFileSync(mf.planPath, 'utf8');
    const sx = pSrc.match(/export\s+const\s+([A-Z0-9_]+_SHIFT_X)\b/);
    const sz = pSrc.match(/export\s+const\s+([A-Z0-9_]+_SHIFT_Z)\b/);
    if (sx && sz) { shiftXSym = sx[1]; shiftZSym = sz[1]; }
  }
  let bounds = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
  if (mf.configPath && fs.existsSync(mf.configPath)) {
    const cfgSrc = fs.readFileSync(mf.configPath, 'utf8');
    const bm = cfgSrc.match(/MAP_BOUNDS\s*=\s*\{([^}]+)\}/);
    if (bm) {
      const pickN = (k, def) => { const m = bm[1].match(new RegExp(k + '\\s*:\\s*(-?[0-9.]+)')); return m ? Number(m[1]) : def; };
      bounds = { minX: pickN('minX', -200), maxX: pickN('maxX', 200), minZ: pickN('minZ', -200), maxZ: pickN('maxZ', 200) };
    }
  }
  return { buildFnName, mapName, teleportsSym, spawnSym, shiftXSym, shiftZSym, bounds };
}

function resolveRuntimeCorePaths() {
  if (IS_MONOREPO) {
    return {
      threeMod: path.join(REPO_ROOT, 'vendor', 'three', 'build', 'three.module.js'),
      threeCore: path.join(REPO_ROOT, 'vendor', 'three', 'build', 'three.core.js'),
      orbitControls: path.join(REPO_ROOT, 'vendor', 'three', 'examples', 'jsm', 'controls', 'OrbitControls.js'),
      pixelShading: path.join(REPO_ROOT, 'packages', 'art-engine', 'src', 'pixel-shading.js'),
      ghibliSky: path.join(REPO_ROOT, 'packages', 'art-engine', 'src', 'campus-ghibli-sky.js'),
      uniforms: path.join(REPO_ROOT, 'packages', 'art-engine', 'src', 'campus-uniforms.js'),
      interiorKitIndex: path.join(REPO_ROOT, 'packages', 'world-kits', 'src', 'interior-kit', 'index.js'),
      gltfLoader: path.join(REPO_ROOT, 'vendor', 'three', 'examples', 'jsm', 'loaders', 'GLTFLoader.js'),
      bufferGeoUtils: path.join(REPO_ROOT, 'vendor', 'three', 'examples', 'jsm', 'utils', 'BufferGeometryUtils.js'),
      cocreatorLoader: path.join(REPO_ROOT, 'packages', 'world-kits', 'src', 'campus-cocreator-loader.js'),
      cocreatorWorldTex: path.join(REPO_ROOT, 'packages', 'world-kits', 'src', 'campus-cocreator-worldtex.js'),
      clearanceGuard: path.join(REPO_ROOT, 'packages', 'world-kits', 'src', 'campus-clearance-guard.js'),
    };
  }
  const demo = path.join(REPO_ROOT, 'demo3d');
  return {
    threeMod: path.join(demo, 'vendor', 'three', 'build', 'three.module.js'),
    threeCore: path.join(demo, 'vendor', 'three', 'build', 'three.core.js'),
    orbitControls: path.join(demo, 'vendor', 'three', 'examples', 'jsm', 'controls', 'OrbitControls.js'),
    pixelShading: path.join(demo, 'pixel-shading.js'),
    ghibliSky: path.join(demo, 'campus-ghibli-sky.js'),
    uniforms: path.join(demo, 'zones', 'campus-3to2-uniforms.js'),
    interiorKitIndex: path.join(demo, 'zones', 'interior-kit', 'index.js'),
    gltfLoader: path.join(demo, 'vendor', 'three', 'examples', 'jsm', 'loaders', 'GLTFLoader.js'),
    bufferGeoUtils: path.join(demo, 'vendor', 'three', 'examples', 'jsm', 'utils', 'BufferGeometryUtils.js'),
    cocreatorLoader: path.join(demo, 'zones', 'campus-cocreator-loader.js'),
    cocreatorWorldTex: path.join(demo, 'zones', 'campus-cocreator-worldtex.js'),
    clearanceGuard: path.join(demo, 'zones', 'campus-clearance-guard.js'),
  };
}

function buildHtml(meta, mapId, threeModRel) {
  const title = meta.mapName.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} · 3D Co-Creator Sandbox</title>
  <link rel="icon" href="data:," />
  <script type="importmap">
    {
      "imports": {
        "three": "./${threeModRel}"
      }
    }
  </script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body, #stage { width: 100%; height: 100%; overflow: hidden; background: #cfe4f5; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    canvas { display: block; width: 100%; height: 100%; }
    .hud { position: fixed; z-index: 10; pointer-events: none; inset: 0; transition: opacity 0.2s; }
    body.hide-ui .hud { opacity: 0; }
    .card { pointer-events: auto; background: rgba(18, 26, 38, 0.78); color: #f2f6fb; backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.14); border-radius: 12px; box-shadow: 0 8px 28px rgba(10,18,30,0.28); }
    .top-left { position: fixed; top: 14px; left: 14px; padding: 10px 14px; display: flex; align-items: center; gap: 10px; }
    .badge { background: #3b82f6; color: #fff; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 999px; }
    .title { font-size: 14px; font-weight: 600; }
    .sub { font-size: 11px; color: #9fb3c8; margin-top: 2px; }
    .top-right { position: fixed; top: 14px; right: 14px; padding: 6px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .btn { pointer-events: auto; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #eaf2fb; padding: 6px 10px; border-radius: 8px; font-size: 12px; cursor: pointer; }
    .btn:hover { background: rgba(255,255,255,0.18); }
    .btn.on { background: #2563eb; border-color: #60a5fa; color: #fff; font-weight: 600; }
    .sidebar { position: fixed; top: 76px; left: 14px; width: 224px; max-height: calc(100vh - 140px); overflow-y: auto; padding: 10px; }
    .sec-title { font-size: 11px; font-weight: 700; color: #8fa6bf; letter-spacing: 0.5px; margin: 8px 4px 6px; }
    .sec-title:first-child { margin-top: 2px; }
    .tp-list { display: grid; grid-template-columns: 1fr; gap: 4px; }
    .tp-btn { text-align: left; padding: 6px 9px; font-size: 12px; border-radius: 7px; border: 1px solid transparent; background: rgba(255,255,255,0.05); color: #e5effa; cursor: pointer; }
    .tp-btn:hover { background: rgba(59,130,246,0.28); border-color: rgba(96,165,250,0.45); }
    .tp-btn.active { background: rgba(37,99,235,0.5); border-color: #60a5fa; font-weight: 600; }
    .picker-box { position: fixed; bottom: 52px; right: 14px; padding: 9px 13px; font-size: 12px; line-height: 1.55; max-width: 380px; display: none; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
    .picker-box.show { display: block; }
    .hint { position: fixed; bottom: 14px; left: 50%; transform: translateX(-50%); padding: 6px 14px; font-size: 12px; color: #d6e4f2; white-space: nowrap; }
    .loading { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: #dcebf7; color: #1f3347; font-size: 15px; font-weight: 600; z-index: 99; transition: opacity 0.25s; }
    .loading.done { opacity: 0; pointer-events: none; }
    @media (max-width: 720px) { .sidebar { display: none; } }
  </style>
</head>
<body>
  <div id="stage"></div>
  <div id="loading" class="loading">Building ${title} 3D Sandbox…</div>
  <div class="hud">
    <div class="card top-left">
      <span class="badge">Co-Creator Sandbox</span>
      <div>
        <div class="title">${title}</div>
        <div class="sub" id="stats">${mapId} · Loading…</div>
      </div>
    </div>
    <div class="card top-right">
      <button class="btn on" data-time="day">Day</button>
      <button class="btn" data-time="sunset">Sunset</button>
      <button class="btn" data-time="night">Night</button>
      <button class="btn" id="btn-season">Summer</button>
      <button class="btn" id="btn-load-glb" title="Mount Layer 2 .glb (or drag-and-drop)">Load GLB (Layer 2)</button>
      <input type="file" id="glb-file-input" accept=".glb,.gltf" style="display:none" />
      <button class="btn" id="btn-pick">Pick (C)</button>
      <button class="btn" id="btn-ui">Hide HUD (H)</button>
    </div>
    <div class="card sidebar" id="sidebar">
      <div class="sec-title" id="sec-out-title">Outdoor Landmarks</div>
      <div class="tp-list" id="tp-outdoor"></div>
      <div class="sec-title" id="sec-in-title" style="display:none">Interiors</div>
      <div class="tp-list" id="tp-interior"></div>
    </div>
    <div class="card picker-box" id="pack-toast" style="bottom:108px;display:none"></div>
    <div class="card picker-box" id="picker-box">Click any surface to inspect world coordinates (wx, wy, wz)</div>
    <div class="card hint">LMB Orbit · RMB Pan · Wheel Zoom · WASD Fly · Q/E Up/Down · Shift Fast · C Pick · H HUD</div>
  </div>
  <script type="module" src="./viewer.js"></script>
</body>
</html>
`;
}

function buildViewerJs(meta, mf, core) {
  const relOf = (p) => './' + toPosix(path.relative(REPO_ROOT, p));
  const imports = [
    `import * as THREE from ${JSON.stringify(relOf(core.threeMod))};`,
    `import { OrbitControls } from ${JSON.stringify(relOf(core.orbitControls))};`,
    `import * as WORLD_MOD from ${JSON.stringify(relOf(mf.worldPath))};`,
  ];
  if (mf.configPath) imports.push(`import * as CFG_MOD from ${JSON.stringify(relOf(mf.configPath))};`);
  const hasShift = Boolean(mf.planPath && meta.shiftXSym && meta.shiftZSym);
  if (hasShift) imports.push(`import { ${meta.shiftXSym} as SHIFT_X, ${meta.shiftZSym} as SHIFT_Z } from ${JSON.stringify(relOf(mf.planPath))};`);
  if (fs.existsSync(core.pixelShading)) imports.push(`import * as SHADING_MOD from ${JSON.stringify(relOf(core.pixelShading))};`);
  if (fs.existsSync(core.ghibliSky)) imports.push(`import * as SKY_MOD from ${JSON.stringify(relOf(core.ghibliSky))};`);
  if (fs.existsSync(core.uniforms)) imports.push(`import * as UNIFORM_MOD from ${JSON.stringify(relOf(core.uniforms))};`);
  if (core.gltfLoader && fs.existsSync(core.gltfLoader)) imports.push(`import { GLTFLoader } from ${JSON.stringify(relOf(core.gltfLoader))};`);
  if (core.cocreatorLoader && fs.existsSync(core.cocreatorLoader)) imports.push(`import { ingestCocreatorScene } from ${JSON.stringify(relOf(core.cocreatorLoader))};`);

  return `${imports.join('\n')}

const $ = (id) => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false,
  premultipliedAlpha: false,
  logarithmicDepthBuffer: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdcebee);
scene.fog = new THREE.Fog(0xe6ece9, 420, 1400);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.minDistance = 2.0;
controls.maxDistance = 1400;
controls.maxPolarAngle = Math.PI * 0.495;

const hemi = new THREE.HemisphereLight(0xf4f8ff, 0x88806c, 1.06);
const sun = new THREE.DirectionalLight(0xfff3de, 2.02);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 1100;
sun.shadow.bias = -0.00022;
sun.shadow.normalBias = 0.045;
sun.shadow.camera.layers.enable(7);
scene.add(hemi, sun, sun.target);

const SkyCtor = typeof SKY_MOD !== 'undefined' ? SKY_MOD.CampusGhibliSky : null;
const sky = SkyCtor ? new SkyCtor(scene) : null;
sky?.setOvercast?.(0.10);

const buildFnPref = ${meta.buildFnName ? JSON.stringify(meta.buildFnName) : 'null'};
const buildFn = (buildFnPref && typeof WORLD_MOD[buildFnPref] === 'function')
  ? WORLD_MOD[buildFnPref]
  : Object.values(WORLD_MOD).find((v) => typeof v === 'function' && /^build.*World$/i.test(v.name || ''));
if (typeof buildFn !== 'function') throw new Error('No build*World export found in world entry');
const world = await buildFn();
world.flushAllDeferredZones?.();
scene.add(world.root);

function fixCozyOutAlpha(rootObj, cozyRef) {
  if (cozyRef?.shared?.uOutAlpha) cozyRef.shared.uOutAlpha.value = 1.0;
  if (Array.isArray(cozyRef)) for (const c of cozyRef) if (c?.shared?.uOutAlpha) c.shared.uOutAlpha.value = 1.0;
  rootObj?.traverse?.((o) => {
    const u = o.material?.userData?._cozyUniforms?.uOutAlpha || o.userData?._cozyShared?.uOutAlpha;
    if (u) u.value = 1.0;
  });
}
if (typeof SHADING_MOD !== 'undefined') {
  SHADING_MOD.applyCampusPixelShading?.(world.root);
  SHADING_MOD.setPixelShadingMix?.(true, false);
}
fixCozyOutAlpha(world.root, world.cozyTrees);

const u32 = typeof UNIFORM_MOD !== 'undefined' ? (UNIFORM_MOD.CAMPUS_3TO2_UNIFORMS || UNIFORM_MOD.CAMPUS_UNIFORMS || null) : null;
$('stats').textContent = ${JSON.stringify(mf.id)} + ' · Standalone Co-Creator Sandbox';

const MOODS = {
  day:    { bg: 0xdcebee, fog: 0xe6ece9, sunCol: 0xfff3de, sunInt: 2.02, sunPos: [85, 138, 70],  hemiSky: 0xf4f8ff, hemiGnd: 0x88806c, hemiInt: 1.06, exp: 1.02, dayF: 1, sunF: 0 },
  sunset: { bg: 0xf4c09a, fog: 0xf0c7a4, sunCol: 0xffa45c, sunInt: 2.15, sunPos: [-135, 61, 74], hemiSky: 0xffd2ae, hemiGnd: 0x866388, hemiInt: 1.04, exp: 1.04, dayF: 0.7, sunF: 1 },
  night:  { bg: 0x203357, fog: 0x1c2c4a, sunCol: 0x95bfff, sunInt: 0.88, sunPos: [-85, 110, -70], hemiSky: 0x819bc8, hemiGnd: 0x495775, hemiInt: 0.92, exp: 1.08, dayF: 0, sunF: 0 },
};
let curSeason = 'summer';
const sunDir = new THREE.Vector3();
const envState = { sunInt: 2.02, sunDir: new THREE.Vector3(85, 138, 70), playerPos: camera.position };

function updateShadowFrustum(force = false) {
  const focus = controls.target;
  const dist = camera.position.distanceTo(focus);
  const r = dist > 220 ? 360 : dist > 110 ? 180 : dist > 55 ? 95 : 52;
  sun.target.position.set(focus.x, 0, focus.z);
  sun.position.set(focus.x, 0, focus.z).addScaledVector(sunDir, 500);
  if (force || Math.abs(sun.shadow.camera.right - r) > 1) {
    sun.shadow.camera.left = -r; sun.shadow.camera.right = r;
    sun.shadow.camera.top = r; sun.shadow.camera.bottom = -r;
    sun.shadow.camera.updateProjectionMatrix();
  }
}

function setTimeMood(preset) {
  const m = MOODS[preset] || MOODS.day;
  scene.background.setHex(m.bg);
  scene.fog.color.setHex(m.fog);
  sun.color.setHex(m.sunCol);
  sun.intensity = m.sunInt;
  hemi.color.setHex(m.hemiSky);
  hemi.groundColor.setHex(m.hemiGnd);
  hemi.intensity = m.hemiInt;
  renderer.toneMappingExposure = m.exp;
  sunDir.set(...m.sunPos).normalize();
  envState.sunInt = m.sunInt;
  envState.sunDir.set(...m.sunPos);
  sky?.setTimePreset?.(preset);
  if (u32) {
    u32.uSunDir?.value?.copy(sunDir);
    u32.uSunTint?.value?.setHex(m.sunCol);
    if (u32.uDayFactor) u32.uDayFactor.value = m.dayF;
    if (u32.uSunsetFactor) u32.uSunsetFactor.value = m.sunF;
  }
  world.cozyTrees?.setSunDir?.(sunDir);
  updateShadowFrustum(true);
  document.querySelectorAll('[data-time]').forEach((b) => b.classList.toggle('on', b.dataset.time === preset));
}
document.querySelectorAll('[data-time]').forEach((b) => b.addEventListener('click', () => setTimeMood(b.dataset.time)));
$('btn-season').addEventListener('click', () => {
  curSeason = curSeason === 'summer' ? 'autumn' : 'summer';
  world.cozyTrees?.setSeason?.(curSeason);
  $('btn-season').textContent = curSeason === 'autumn' ? 'Autumn' : 'Summer';
});

const cfgMod = ${mf.configPath ? 'CFG_MOD' : '{}'};
const rawTp = world.teleports || cfgMod[${meta.teleportsSym ? JSON.stringify(meta.teleportsSym) : `'MAP_TELEPORTS'`}] || cfgMod.MAP_TELEPORTS || {};
const defSpawn = world.defaultSpawn || cfgMod[${meta.spawnSym ? JSON.stringify(meta.spawnSym) : `'DEFAULT_SPAWN'`}] || cfgMod.DEFAULT_SPAWN || { x: 0, y: 0.2, z: 40, camOff: [28, 24, 52] };
const TELEPORTS = Object.keys(rawTp).length ? rawTp : { origin: { name: 'Spawn', x: defSpawn.x || 0, z: defSpawn.z || 0, y: defSpawn.y, camOff: defSpawn.camOff || [28, 24, 52] } };

function jumpTo(key) {
  const tp = TELEPORTS[key];
  if (!tp) return;
  if (tp.isInterior && typeof world.ensureInteriorAt === 'function') {
    world.ensureInteriorAt(tp.x, tp.z);
    if (typeof SHADING_MOD !== 'undefined') SHADING_MOD.applyCampusPixelShading?.(world.root);
    fixCozyOutAlpha(world.root, world.cozyTrees);
  }
  const off = tp.camOff || [22, 20, 42];
  const gY = typeof world.getGroundY === 'function' ? world.getGroundY(tp.x, tp.z) : 0;
  const ty = typeof tp.y === 'number' ? tp.y : Math.max(0, Number.isFinite(gY) ? gY : 0);
  controls.target.set(tp.x, ty + (tp.isInterior ? 1.4 : 2.5), tp.z);
  camera.position.set(tp.x + off[0], ty + off[1], tp.z + off[2]);
  controls.update();
  updateShadowFrustum(true);
  document.querySelectorAll('.tp-btn').forEach((b) => b.classList.toggle('active', b.dataset.key === key));
}

const outList = $('tp-outdoor'), inList = $('tp-interior');
let outCnt = 0, inCnt = 0;
for (const [key, tp] of Object.entries(TELEPORTS)) {
  if (!tp || typeof tp.x !== 'number' || typeof tp.z !== 'number') continue;
  const btn = document.createElement('button');
  btn.className = 'tp-btn'; btn.dataset.key = key; btn.textContent = tp.name || key;
  btn.onclick = () => jumpTo(key);
  if (tp.isInterior) { inList.appendChild(btn); inCnt++; } else { outList.appendChild(btn); outCnt++; }
}
$('sec-out-title').textContent = 'Outdoor (' + outCnt + ')';
if (inCnt > 0) { $('sec-in-title').style.display = ''; $('sec-in-title').textContent = 'Interiors (' + inCnt + ')'; }

let pickMode = false;
const pickerBox = $('picker-box');
const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
function togglePick() {
  pickMode = !pickMode;
  $('btn-pick').classList.toggle('on', pickMode);
  pickerBox.classList.toggle('show', pickMode);
  renderer.domElement.style.cursor = pickMode ? 'crosshair' : '';
}
$('btn-pick').addEventListener('click', togglePick);
$('btn-ui').addEventListener('click', () => document.body.classList.toggle('hide-ui'));
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!pickMode || e.button !== 0) return;
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(world.root.children, true);
  if (!hits.length) return;
  const h = hits[0];
  const wx = +h.point.x.toFixed(2), wy = +h.point.y.toFixed(2), wz = +h.point.z.toFixed(2);
  const name = h.object?.name || '(unnamed)';
  ${hasShift
    ? `pickerBox.innerHTML = '<b>Mesh:</b> ' + name + '<br><b>Local:</b> (' + (wx - SHIFT_X).toFixed(2) + ', ' + wy + ', ' + (wz - SHIFT_Z).toFixed(2) + ')<br><b>World:</b> (' + wx + ', ' + wy + ', ' + wz + ')';`
    : `pickerBox.innerHTML = '<b>Mesh:</b> ' + name + '<br><b>World:</b> (' + wx + ', ' + wy + ', ' + wz + ')';`}
});

const keys = new Set();
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'c') { togglePick(); return; }
  if (k === 'h') { document.body.classList.toggle('hide-ui'); return; }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), moveVec = new THREE.Vector3();
function applyKeyboardMove(dt) {
  if (!keys.size) return;
  const speed = (keys.has('shift') ? 68 : 26) * dt;
  camera.getWorldDirection(fwd); fwd.y = 0; if (fwd.lengthSq() > 1e-4) fwd.normalize();
  right.crossVectors(fwd, camera.up).normalize();
  moveVec.set(0, 0, 0);
  if (keys.has('w') || keys.has('arrowup')) moveVec.add(fwd);
  if (keys.has('s') || keys.has('arrowdown')) moveVec.sub(fwd);
  if (keys.has('d') || keys.has('arrowright')) moveVec.add(right);
  if (keys.has('a') || keys.has('arrowleft')) moveVec.sub(right);
  if (keys.has('e')) moveVec.y += 1;
  if (keys.has('q')) moveVec.y -= 1;
  if (moveVec.lengthSq() > 0) {
    moveVec.normalize().multiplyScalar(speed);
    camera.position.add(moveVec); controls.target.add(moveVec);
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

setTimeMood('day');
const initKey = TELEPORTS.mainGate ? 'mainGate' : Object.keys(TELEPORTS)[0];
if (initKey) jumpTo(initKey);
$('loading').classList.add('done');
window.__cocreatorSandbox = { THREE, scene, camera, controls, world, jumpTo, setTimeMood, campusId: ${JSON.stringify(mf.id)}, activePackGroup: null };
const packToast = $('pack-toast');
const gltfLoader = typeof GLTFLoader === 'function' ? new GLTFLoader() : null;
let activePackRoot = null;
function showPackToast(htmlMsg, isWarn = false) {
  if (!packToast) return;
  packToast.innerHTML = htmlMsg;
  packToast.style.display = 'block';
  packToast.style.borderColor = isWarn ? 'rgba(248,113,113,0.75)' : 'rgba(52,211,153,0.65)';
}
async function mountCocreatorGlbBuffer(buf, fileName = 'model.glb') {
  if (!gltfLoader || typeof ingestCocreatorScene !== 'function') return;
  try {
    let packSpec = { schemaVersion: 'hiunigo-pack/1.0', campusId: ${JSON.stringify(mf.id)}, layerMode: 'buildings_only' };
    try { const pr = await fetch('./pack/pack.json?t=' + Date.now()); if (pr.ok) packSpec = await pr.json(); } catch {}
    const gltf = await gltfLoader.parseAsync(buf, '');
    if (activePackRoot) { scene.remove(activePackRoot); activePackRoot = null; }
    const ingested = ingestCocreatorScene(gltf, packSpec, { rootName: 'Cocreator_Layer2_Preview' });
    activePackRoot = ingested.group;
    scene.add(activePackRoot);
    SHADING_MOD?.applyCampusPixelShading?.(activePackRoot);
    window.__cocreatorSandbox.activePackGroup = activePackRoot;
    let clearanceMsg = 'Road clearance: no index';
    let hasIntrusion = false;
    const rc = world.roadClearance;
    if (rc && typeof rc.retreatBoxOutsideRoad === 'function') {
      const bb = new THREE.Box3().setFromObject(activePackRoot);
      if (!bb.isEmpty()) {
        const chk = rc.retreatBoxOutsideRoad({ cx: (bb.min.x + bb.max.x) * 0.5, cz: (bb.min.z + bb.max.z) * 0.5, w: Math.max(0.5, bb.max.x - bb.min.x), d: Math.max(0.5, bb.max.z - bb.min.z), yaw: 0 }, { padM: 0.4, includeSidewalk: false });
        if (chk.ok) clearanceMsg = '✅ Road clearance PASS (0 intrusion)';
        else { hasIntrusion = true; clearanceMsg = '⚠️ Road intrusion ' + chk.intrudedM + 'm (dx=' + chk.dx + ', dz=' + chk.dz + ')'; }
      }
    }
    const ex = ingested.extracted;
    showPackToast('<b>Layer 2 mounted:</b> ' + fileName + ' (' + (packSpec.layerMode || 'buildings_only') + ')<br>Meshes ' + ingested.stats.meshesVisited + ' · Stripped ground ' + ingested.stats.strippedGround + ' · Trees ' + ex.trees.length + ' · Benches ' + ex.benches.length + '<br>' + clearanceMsg, hasIntrusion);
  } catch (err) {
    showPackToast('❌ GLB mount error: ' + String(err?.message || err), true);
  }
}
window.__cocreatorSandbox.mountCocreatorGlbBuffer = mountCocreatorGlbBuffer;
const glbInput = $('glb-file-input');
$('btn-load-glb')?.addEventListener('click', () => glbInput?.click());
glbInput?.addEventListener('change', async (e) => { const f = e.target.files?.[0]; if (!f) return; await mountCocreatorGlbBuffer(await f.arrayBuffer(), f.name); glbInput.value = ''; });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f && /\.(glb|gltf)$/i.test(f.name)) await mountCocreatorGlbBuffer(await f.arrayBuffer(), f.name); });
fetch('./pack/model.glb?t=' + Date.now()).then(async (r) => { if (r.ok) await mountCocreatorGlbBuffer(await r.arrayBuffer(), 'pack/model.glb'); }).catch(() => {});

const clock = new THREE.Clock();
let shadowTick = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  const elapsed = clock.elapsedTime;
  applyKeyboardMove(dt);
  controls.update();
  shadowTick += dt;
  if (shadowTick > 0.25) { shadowTick = 0; updateShadowFrustum(false); }
  if (u32?.uTime) u32.uTime.value = elapsed;
  sky?.update?.(camera, elapsed, { sunDir, fogColor: scene.fog.color, visible: camera.position.x < 1000 });
  world.update?.(dt, elapsed, envState);
  world.preRender?.(renderer, scene, camera, { maxReflections: 1 });
  renderer.render(scene, camera);
}
animate();
`;
}

function buildStartJs(meta, port) {
  return `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || ${port};
const HOST = process.env.HOST || '127.0.0.1';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
};

http.createServer((req, res) => {
  const rel = decodeURIComponent(((req.url || '/').split('?')[0]) === '/' ? '/index.html' : (req.url || '/').split('?')[0]);
  const abs = path.resolve(ROOT, '.' + rel);
  if (!abs.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(abs, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not Found: ' + rel); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(abs).pipe(res);
  });
}).listen(PORT, HOST, () => {
  console.log(\`\\n  ${meta.mapName} Co-Creator Sandbox -> http://\${HOST}:\${PORT}/\\n  Edit files and press F5 to preview (Ctrl+C to stop)\\n\`);
});
`;
}

function dirStats(dir) {
  let bytes = 0, files = 0;
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const fp = path.join(d, ent.name);
      if (ent.isDirectory()) walk(fp); else { files++; bytes += fs.statSync(fp).size; }
    }
  };
  walk(dir);
  return { bytes, files };
}

export function exportCocreatorKit({ campusId, outDir, makeZip = true, port = 8188 }) {
  const mf = resolveMapFiles(campusId);
  if (!mf.worldPath || !fs.existsSync(mf.worldPath)) {
    throw new Error(`World entry not found for campus "${campusId}" under ${MAPS_DIR}`);
  }
  const meta = detectCampusMeta(mf);
  const core = resolveRuntimeCorePaths();
  const finalOut = path.resolve(outDir || path.join(os.tmpdir(), `${mf.id}-cocreator-kit`));

  const seeds = [
    mf.worldPath, mf.configPath, mf.planPath,
    core.threeMod, core.threeCore, core.orbitControls,
    core.pixelShading, core.ghibliSky, core.uniforms, core.gltfLoader, core.bufferGeoUtils, core.cocreatorLoader, core.cocreatorWorldTex, core.clearanceGuard,
  ].filter((p) => p && fs.existsSync(p));

  const interiorSafeSubs = [
    path.join(path.dirname(core.interiorKitIndex), 'interior-materials.js'),
    path.join(path.dirname(core.interiorKitIndex), 'interior-wall-compiler.js'),
    path.join(path.dirname(core.interiorKitIndex), 'interior-props.js'),
  ];
  let stubInteriorIndex = false;

  const visited = new Set();
  const queue = seeds.map((p) => path.resolve(p));
  const copiedRel = new Set();
  const importVia = new Map();

  while (queue.length) {
    const abs = queue.shift();
    const key = abs.toLowerCase();
    if (visited.has(key) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const rel = toPosix(path.relative(REPO_ROOT, abs));
    if (rel.startsWith('..')) throw new Error(`Dependency escapes repository root: ${abs}`);
    visited.add(key);
    copiedRel.add(rel);

    if (rel.endsWith('vendor/three/build/three.module.js') || rel.endsWith('vendor/three/build/three.core.js')) continue;
    if (abs.toLowerCase() === path.resolve(core.interiorKitIndex).toLowerCase()) {
      stubInteriorIndex = true;
      for (const sub of interiorSafeSubs) {
        if (fs.existsSync(sub) && !visited.has(sub.toLowerCase())) {
          importVia.set(sub.toLowerCase(), rel);
          queue.push(sub);
        }
      }
      continue;
    }

    const code = fs.readFileSync(abs, 'utf8');
    for (const sp of extractRelativeImports(code)) {
      const tgt = path.resolve(path.dirname(abs), sp);
      if (fs.existsSync(tgt) && fs.statSync(tgt).isFile() && !visited.has(tgt.toLowerCase())) {
        importVia.set(tgt.toLowerCase(), rel);
        queue.push(tgt);
      }
    }
  }

  // Zero-leak guard
  const mapsRelPrefix = toPosix(path.relative(REPO_ROOT, MAPS_DIR)).replace(/\/+$/, '') + '/';
  const leaks = [];
  for (const rel of copiedRel) {
    if (FORBIDDEN_LEAK_RE.some((re) => re.test(rel))) {
      leaks.push({ rel, via: importVia.get(path.resolve(REPO_ROOT, rel).toLowerCase()) || 'seed' });
      continue;
    }
    if (rel.toLowerCase().startsWith(mapsRelPrefix.toLowerCase())) {
      const sub = rel.slice(mapsRelPrefix.length).split('/')[0].toLowerCase();
      if (sub !== mf.id && sub !== '_shared') {
        leaks.push({ rel, via: importVia.get(path.resolve(REPO_ROOT, rel).toLowerCase()) || 'seed' });
      }
    }
  }
  if (leaks.length) {
    console.error('SECURITY_LEAK_BLOCKED:', leaks);
    process.exit(1);
  }

  fs.rmSync(finalOut, { recursive: true, force: true, maxRetries: 4, retryDelay: 120 });
  fs.mkdirSync(finalOut, { recursive: true });

  const interiorRel = toPosix(path.relative(REPO_ROOT, core.interiorKitIndex)).toLowerCase();
  for (const rel of copiedRel) {
    const dst = path.join(finalOut, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (stubInteriorIndex && rel.toLowerCase() === interiorRel) {
      const stubText = ['interior-materials.js', 'interior-wall-compiler.js', 'interior-props.js']
        .map((m) => `export *` + ` from './${m}';`)
        .join('\n') + '\n';
      fs.writeFileSync(dst, stubText, 'utf8');
    } else {
      fs.copyFileSync(path.join(REPO_ROOT, rel), dst);
    }
  }

  const threeModRel = toPosix(path.relative(REPO_ROOT, core.threeMod));
  fs.writeFileSync(path.join(finalOut, 'package.json'), JSON.stringify({
    name: `${mf.id.replace(/[^a-z0-9-]/g, '-')}-cocreator-kit`,
    version: '1.0.0', private: true, type: 'module',
    scripts: { start: 'node start.js', check: 'node check-pack.mjs' },
  }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(finalOut, 'start.js'), buildStartJs(meta, port), 'utf8');
  fs.writeFileSync(path.join(finalOut, 'index.html'), buildHtml(meta, mf.id, threeModRel), 'utf8');
  fs.writeFileSync(path.join(finalOut, 'viewer.js'), buildViewerJs(meta, mf, core), 'utf8');
  // Emit hiunigo-pack/1.0 pack/ template + zero-dep local self-check CLI
  const packOut = path.join(finalOut, 'pack');
  fs.mkdirSync(packOut, { recursive: true });
  fs.writeFileSync(path.join(packOut, 'pack.json'), JSON.stringify({
    schemaVersion: 'hiunigo-pack/1.0',
    campusId: mf.id,
    displayName: meta.mapName + ' · Co-Creator Building Pack',
    layerMode: 'buildings_only',
    author: 'Your Name',
    bounds: meta.bounds,
    asset: { url: './model.glb', format: 'glb' },
    compliance: { zeroRooftopEquipment: true, zeroLogosAndCalligraphy: true, zeroRealRoomNumbers: true },
  }, null, 2) + '\n', 'utf8');
  const schemaSrc = path.join(path.dirname(__filename), 'hiunigo_pack_schema.json');
  if (fs.existsSync(schemaSrc)) fs.copyFileSync(schemaSrc, path.join(packOut, 'hiunigo_pack_schema.json'));
  const docSrc = path.join(REPO_ROOT, 'docs', 'HIUNIGO_PACK_V1.md');
  if (fs.existsSync(docSrc)) fs.copyFileSync(docSrc, path.join(packOut, 'HIUNIGO_PACK_V1.md'));
  fs.writeFileSync(path.join(finalOut, 'check-pack.mjs'), `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const getArg = (p, d = '') => { const h = argv.find((a) => a.startsWith(p)); return h ? h.slice(p.length) : d; };
const packPath = path.resolve(ROOT, getArg('--pack=', 'pack/pack.json'));
const schemaPath = path.resolve(ROOT, 'pack/hiunigo_pack_schema.json');
const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
const fails = [], warns = [];
for (const k of (schema.required || [])) { if (pack[k] === undefined || pack[k] === null || pack[k] === '') fails.push('Missing pack.json field: ' + k); }
if (pack.schemaVersion !== schema.version) fails.push('schemaVersion must be ' + schema.version);
const glbPath = path.resolve(path.dirname(packPath), getArg('--glb=', '') || pack.asset?.url || './model.glb');
let glbStats = null;
if (!fs.existsSync(glbPath)) {
  warns.push('No GLB yet at ' + path.relative(ROOT, glbPath) + ' (OK for JS-only zone editing)');
} else {
  const buf = fs.readFileSync(glbPath);
  const sizeMB = +(buf.length / 1048576).toFixed(2);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) fails.push('Invalid glTF 2.0 binary .glb');
  else {
    const gltf = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
    const accessors = gltf.accessors || [], meshes = gltf.meshes || [], nodes = gltf.nodes || [], materials = gltf.materials || [];
    let totalTris = 0, maxSingle = 0;
    for (const m of meshes) {
      let mt = 0;
      for (const p of (m.primitives || [])) {
        const ia = p.indices !== undefined ? accessors[p.indices] : null;
        const pa = p.attributes?.POSITION !== undefined ? accessors[p.attributes.POSITION] : null;
        mt += ia ? Math.floor((ia.count || 0) / 3) : Math.floor((pa?.count || 0) / 3);
      }
      totalTris += mt; if (mt > maxSingle) maxSingle = mt;
    }
    const b = schema.budgets || {};
    if (b.maxFileSizeMB && sizeMB > b.maxFileSizeMB) fails.push('GLB too large: ' + sizeMB + 'MB');
    if (b.maxTotalTriangles && totalTris > b.maxTotalTriangles) fails.push('Total triangles exceeded: ' + totalTris);
    const semMatRe = /^hiu_mat[:\\s_]+([a-z0-9_-]+)/i;
    const semSlotRe = /^hiu_slot[:\\s_]+([a-z0-9_-]+)/i;
    const rawGroundRe = /(?:^|[\\s|_:-])(asphalt|carriageway|roadway|motorway|curb|kerb|sidewalk|lawn|meadow|grass)(?:$|[\\s|_:-])/i;
    const compRes = (schema.forbiddenCompliancePatterns || []).map((p) => new RegExp(p, 'i'));
    let semMats = 0, semSlots = 0;
    const smuggled = [], compHits = [];
    for (const m of materials) {
      const nm = String(m?.name || ''); const sm = nm.match(semMatRe);
      if (sm) { semMats++; if (pack.layerMode === 'buildings_only' && ['asphalt', 'lawn'].includes(sm[1].toLowerCase())) smuggled.push(nm); }
      else if (pack.layerMode === 'buildings_only' && rawGroundRe.test(nm)) smuggled.push(nm);
      if (compRes.some((r) => r.test(nm) || r.test(nm.replace(/[_-]+/g, ' ')))) compHits.push(nm);
    }
    for (const nd of nodes) {
      const nm = String(nd?.name || ''); if (!nm) continue;
      if (semSlotRe.test(nm)) semSlots++;
      else if (pack.layerMode === 'buildings_only' && rawGroundRe.test(nm)) smuggled.push(nm);
      if (compRes.some((r) => r.test(nm) || r.test(nm.replace(/[_-]+/g, ' ')))) compHits.push(nm);
    }
    if (smuggled.length) fails.push('Layer separation violation (buildings_only forbids ground/roads): ' + smuggled.slice(0, 6).join(', '));
    if (pack.layerMode === 'buildings_only' && materials.length > 0 && semMats === 0) fails.push('buildings_only requires hiu_mat:* semantic material prefixes');
    if (compHits.length) fails.push('Compliance violation: ' + compHits.slice(0, 6).join(', '));
    glbStats = { sizeMB, meshes: meshes.length, totalTris, maxSingle, materials: materials.length, semMats, semSlots };
  }
}
fs.writeFileSync(path.join(path.dirname(packPath), 'self_check_receipt.json'), JSON.stringify({ schemaVersion: schema.version, campusId: pack.campusId, checkedAt: new Date().toISOString(), passed: fails.length === 0, glbStats, fails, warns }, null, 2) + '\\n', 'utf8');
console.log('SELF_CHECK_RESULT: ' + (fails.length === 0 ? 'PASS' : 'FAIL (' + fails.join('; ') + ')'));
process.exit(fails.length === 0 ? 0 : 1);
`, 'utf8');
  fs.writeFileSync(path.join(finalOut, 'README.md'), `# ${meta.mapName} (${mf.id}) · 3D Co-Creator Sandbox\n\nRun locally with zero install:\n\n\`\`\`bash\nnode start.js\n\`\`\`\n\nOpen http://127.0.0.1:${port}/ (Press \`C\` to pick coordinates, \`H\` to hide HUD).\n`, 'utf8');

  // Verify 0 missing relative imports
  const missing = [];
  for (const fp of [path.join(finalOut, 'viewer.js'), ...[...copiedRel].filter((r) => !r.includes('vendor/three/build/') && /\.(m?js)$/i.test(r)).map((r) => path.join(finalOut, r))]) {
    for (const sp of extractRelativeImports(fs.readFileSync(fp, 'utf8'))) {
      if (!fs.existsSync(path.resolve(path.dirname(fp), sp))) {
        missing.push({ from: toPosix(path.relative(finalOut, fp)), spec: sp });
      }
    }
  }
  if (missing.length) {
    console.error('MISSING_IMPORTS_IN_KIT:', missing);
    process.exit(1);
  }

  const { bytes: rawBytes, files: totalFiles } = dirStats(finalOut);
  let zipPath = null, zipBytes = 0;
  if (makeZip) {
    zipPath = `${finalOut}-${dateStamp()}.zip`;
    if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
    if (process.platform === 'win32') {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${finalOut.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    } else {
      const r = spawnSync('zip', ['-rq', zipPath, '.'], { cwd: finalOut, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    }
    zipBytes = fs.statSync(zipPath).size;
  }

  console.log(`EXPORT_COCREATOR_KIT_OK | campus=${mf.id} | files=${totalFiles} | rawMB=${(rawBytes / 1048576).toFixed(2)} | zipMB=${zipPath ? (zipBytes / 1048576).toFixed(2) : 'none'} | missing=0 | leaks=0`);
  console.log(`  OUT: ${finalOut}`);
  if (zipPath) console.log(`  ZIP: ${zipPath}`);
  return { outDir: finalOut, zipPath, totalFiles, rawBytes, zipBytes, missing: 0 };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isCli) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.campus) {
    console.log('Usage: node export_cocreator_kit.mjs --campus=<id> [--out=<dir>] [--no-zip] [--port=8188]');
    process.exit(opts.help ? 0 : 1);
  }
  exportCocreatorKit({
    campusId: opts.campus,
    outDir: opts.out || '',
    makeZip: !opts['no-zip'],
    port: Number(opts.port) || 8188,
  });
}
