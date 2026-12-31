/**
 * 共创资产包一键准入校验器（ingest_pack_gate.mjs · hiunigo-pack/1.0）
 *
 * 批量共创的核心守门员：任何外部 Blender/GLB 或改造包在合入平台前，一键完成 4 重硬校验：
 *   1) Schema & 地建分离校验：核验 pack.json 必填字段、layerMode (buildings_only | hybrid_legacy)、bounds、asset；
 *   2) 二进制 GLB 直接拆包审计（纯 Node <20ms，零外部依赖）：
 *      - 统计网格数、图元数、总顶点数、总三角面数、单网格最大三角数、材质数、外部纹理数，超预算直接红灯；
 *      - `buildings_only` 模式下硬拦截私自夹带的未标注道路/沥青/道牙/草坪/静树（严守平台独占 Layer 0/1 地盘）；
 *      - 统计 `hiu_mat:*` / `hiu_slot:*` 显式语义覆盖率；
 *      - 在 GLB 节点/材质名层面直接拦截监控摄像头/消防/配电箱/商业 Logo/屋顶空调外机等违禁元素！
 *   3) 资产文件体积 & 存在性校验；
 *   4) 可选 `--verify-live` 全链路实机准入：串联 `fast-gate` + `road-xray` + `golden-gate`，出 JSON 准入报告！
 *
 * 用法：
 *   node packages/workflow-tools/src/ingest_pack_gate.mjs --pack=demo3d/shahe/v5/shahe-pack.json [--glb=<path.glb>] [--verify-live] [--isolated] [--out=<dir>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { REPO_ROOT, TOOLS_DIR, DEMO_DIR } from './_env.mjs';
const WORKSPACE_ROOT = REPO_ROOT;
const CAMPUS_DIR = REPO_ROOT;
const SCHEMA_PATH = path.join(TOOLS_DIR, 'hiunigo_pack_schema.json');

const argv = process.argv.slice(2);
const getArg = (prefix, def = '') => {
  const hit = argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : def;
};

const packCli = getArg('--pack=', '');
const glbCli = getArg('--glb=', '');
const outDir = getArg('--out=', '');
const verifyLive = argv.includes('--verify-live');
const isolated = argv.includes('--isolated');
const noFail = argv.includes('--no-fail');

if (!packCli) {
  console.error('用法：node packages/workflow-tools/src/ingest_pack_gate.mjs --pack=<pack.json> [--glb=<model.glb>] [--verify-live] [--isolated] [--out=<dir>]');
  process.exit(1);
}

function resolveFile(raw) {
  if (!raw) return '';
  if (path.isAbsolute(raw) && fs.existsSync(raw)) return raw;
  for (const base of [process.cwd(), CAMPUS_DIR, DEMO_DIR, WORKSPACE_ROOT]) {
    const p = path.resolve(base, raw);
    if (fs.existsSync(p)) return p;
  }
  return path.resolve(raw);
}

/**
 * 纯 Node 二进制 GLB 解析器（解析 12B Header + 8B JSON Chunk Header → 完整 glTF JSON）
 */
function inspectGlbBinary(glbPath, schema, layerMode) {
  const buf = fs.readFileSync(glbPath);
  const sizeMB = +(buf.length / (1024 * 1024)).toFixed(2);
  if (buf.length < 20) {
    return { ok: false, fails: [`GLB 文件过小 (${buf.length} bytes)`], warns: [], stats: { sizeMB } };
  }
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  if (magic !== 0x46546c67 || version !== 2) {
    return { ok: false, fails: [`非法 GLB 文件头 (magic=0x${magic.toString(16)}, version=${version}，仅支持 glTF 2.0 .glb)`], warns: [], stats: { sizeMB } };
  }
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  if (chunkType !== 0x4e4f534a || 20 + chunkLen > buf.length) {
    return { ok: false, fails: ['GLB 首块非 JSON Chunk 或长度越界'], warns: [], stats: { sizeMB } };
  }
  const gltf = JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf8'));
  const accessors = gltf.accessors || [];
  const meshes = gltf.meshes || [];
  const nodes = gltf.nodes || [];
  const materials = gltf.materials || [];
  const images = gltf.images || [];

  let totalVerts = 0;
  let totalTris = 0;
  let maxSingleMeshTris = 0;
  let maxSingleMeshName = '';
  let primitiveCount = 0;

  for (let mi = 0; mi < meshes.length; mi++) {
    const m = meshes[mi];
    let meshTris = 0;
    for (const prim of (m.primitives || [])) {
      primitiveCount++;
      const posAcc = prim.attributes?.POSITION !== undefined ? accessors[prim.attributes.POSITION] : null;
      const vCnt = posAcc?.count || 0;
      totalVerts += vCnt;
      let tris = 0;
      if (prim.indices !== undefined && accessors[prim.indices]) {
        tris = Math.floor((accessors[prim.indices].count || 0) / 3);
      } else {
        tris = Math.floor(vCnt / 3);
      }
      meshTris += tris;
      totalTris += tris;
    }
    if (meshTris > maxSingleMeshTris) {
      maxSingleMeshTris = meshTris;
      maxSingleMeshName = m.name || `Mesh_${mi}`;
    }
  }

  const fails = [];
  const warns = [];
  const budgets = schema.budgets || {};
  if (budgets.maxFileSizeMB && sizeMB > budgets.maxFileSizeMB) {
    fails.push(`GLB 文件体积超预算 (${sizeMB} MB > ${budgets.maxFileSizeMB} MB)`);
  }
  if (budgets.maxTotalTriangles && totalTris > budgets.maxTotalTriangles) {
    fails.push(`总三角面数超预算 (${totalTris.toLocaleString()} > ${budgets.maxTotalTriangles.toLocaleString()})`);
  }
  if (budgets.maxSingleMeshTriangles && maxSingleMeshTris > budgets.maxSingleMeshTriangles) {
    fails.push(`单网格三角面数超限 (${maxSingleMeshName}: ${maxSingleMeshTris.toLocaleString()} > ${budgets.maxSingleMeshTriangles.toLocaleString()}，请按楼栋拆网格)`);
  }
  if (budgets.maxMaterials && materials.length > budgets.maxMaterials) {
    warns.push(`材质数量较多 (${materials.length} > 建议上限 ${budgets.maxMaterials})`);
  }
  if (budgets.maxRawExternalTextures && images.length > budgets.maxRawExternalTextures) {
    warns.push(`内嵌贴图数量较多 (${images.length} > 建议上限 ${budgets.maxRawExternalTextures})`);
  }

  // 语义前缀审计 & 地建分离检查 & 合规扫描
  const semanticMatRe = /^hiu_mat[:\s_]+([a-z0-9_-]+)/i;
  const semanticSlotRe = /^hiu_slot[:\s_]+([a-z0-9_-]+)/i;
  const rawGroundSmuggleRe = /(?:^|[\s|_:-])(asphalt|carriageway|roadway|motorway|curb|kerb|sidewalk|lawn|meadow|grass)(?:$|[\s|_:-])/i;
  const rawStaticPropRe = /(?:^|[\s|_:-])(tree|canopy|willow|ginkgo|pine|bench|bicycle|scooter)(?:$|[\s|_:-])/i;
  const complianceRes = (schema.forbiddenCompliancePatterns || []).map((p) => new RegExp(p, 'i'));

  let semMatCount = 0;
  let semSlotCount = 0;
  const untaggedMats = [];
  const smuggledGround = [];
  const complianceHits = [];

  for (const mat of materials) {
    const nm = String(mat?.name || '');
    const sm = nm.match(semanticMatRe);
    if (sm) {
      semMatCount++;
      if (layerMode === 'buildings_only' && (sm[1].toLowerCase() === 'asphalt' || sm[1].toLowerCase() === 'lawn')) {
        smuggledGround.push(`material:${nm}`);
      }
    } else if (nm) {
      untaggedMats.push(nm);
      if (layerMode === 'buildings_only' && rawGroundSmuggleRe.test(nm)) {
        smuggledGround.push(`material:${nm}`);
      }
    }
    const normCompliance = nm.replace(/[_-]+/g, ' ');
    for (const cre of complianceRes) {
      if (cre.test(nm) || cre.test(normCompliance)) complianceHits.push(`material:${nm}`);
    }
  }

  for (const nd of nodes) {
    const nm = String(nd?.name || '');
    if (!nm) continue;
    const ss = nm.match(semanticSlotRe);
    if (ss) {
      semSlotCount++;
    } else {
      if (layerMode === 'buildings_only' && rawGroundSmuggleRe.test(nm)) {
        smuggledGround.push(`node:${nm}`);
      }
      if (layerMode === 'buildings_only' && rawStaticPropRe.test(nm)) {
        warns.push(`节点 "${nm}" 疑似静态植被/街具，建议改名为 hiu_slot:tree:<species> / hiu_slot:bench / hiu_slot:bike 交由平台模板化`);
      }
    }
    const normCompliance = nm.replace(/[_-]+/g, ' ');
    for (const cre of complianceRes) {
      if (cre.test(nm) || cre.test(normCompliance)) complianceHits.push(`node:${nm}`);
    }
  }

  if (layerMode === 'buildings_only' && smuggledGround.length > 0) {
    fails.push(`地建分离违规（buildings_only 模式禁止夹带外部道路/道牙/草坪地盘，请移除或标为 hiu_slot:ground_strip）：${smuggledGround.slice(0, 6).join(', ')}`);
  }
  if (layerMode === 'buildings_only' && materials.length > 0 && semMatCount === 0) {
    fails.push(`buildings_only 模式要求使用显式语义材质前缀 hiu_mat:*（当前 ${materials.length} 个材质中 0 个带语义标签；示例未标注：${untaggedMats.slice(0, 5).join(', ')}）`);
  }
  if (complianceHits.length > 0) {
    fails.push(`GLB 合规脱敏拦截（检出 ${complianceHits.length} 处疑似监控/消防/配电/商业Logo/屋顶设备命名）：${complianceHits.slice(0, 6).join(', ')}`);
  }

  const semMatCoveragePct = materials.length ? +((semMatCount / materials.length) * 100).toFixed(1) : 100;
  return {
    ok: fails.length === 0,
    fails,
    warns,
    stats: {
      sizeMB,
      meshes: meshes.length,
      nodes: nodes.length,
      primitives: primitiveCount,
      totalVerts,
      totalTris,
      maxSingleMeshTris,
      maxSingleMeshName,
      materials: materials.length,
      images: images.length,
      semMatCount,
      semMatCoveragePct,
      semSlotCount,
    },
  };
}

const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
const packPath = resolveFile(packCli);
if (!fs.existsSync(packPath)) {
  console.error(`INGEST_PACK_NOT_FOUND: ${packPath}`);
  process.exit(1);
}

const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
const fails = [];
const warns = [];

// 1) Schema 基础契约校验
for (const reqKey of (schema.required || [])) {
  if (pack[reqKey] === undefined || pack[reqKey] === null || pack[reqKey] === '') {
    fails.push(`pack.json 缺少必填字段: ${reqKey}`);
  }
}
if (pack.schemaVersion !== schema.version) {
  fails.push(`schemaVersion="${pack.schemaVersion}" 非法，必须为 "${schema.version}"`);
}
const validModes = Object.keys(schema.layerModes || {});
if (!validModes.includes(pack.layerMode)) {
  fails.push(`layerMode="${pack.layerMode}" 非法，必须为 ${validModes.join(' | ')}`);
}
const b = pack.bounds || {};
if (![b.minX, b.maxX, b.minZ, b.maxZ].every(Number.isFinite) || b.maxX <= b.minX || b.maxZ <= b.minZ) {
  fails.push('bounds 必须包含合法有限数字 minX < maxX 且 minZ < maxZ');
}

// 2) 资产文件存在性与体积校验（优先相对 pack.json 所在目录解析，再回退 demo3d / campus 根目录）
let assetAbsPath = '';
if (pack.asset?.url) {
  const rawUrl = String(pack.asset.url);
  const rel = rawUrl.replace(/^\.?\//, '');
  const nearPack = path.resolve(path.dirname(packPath), rawUrl);
  if (fs.existsSync(nearPack)) {
    assetAbsPath = nearPack;
  } else {
    assetAbsPath = resolveFile(rel);
    if (!fs.existsSync(assetAbsPath)) {
      const alt = path.join(DEMO_DIR, rel);
      if (fs.existsSync(alt)) assetAbsPath = alt;
    }
  }
  if (!fs.existsSync(assetAbsPath)) {
    fails.push(`资产文件不存在: ${pack.asset.url}`);
  } else {
    const szMB = +(fs.statSync(assetAbsPath).size / (1024 * 1024)).toFixed(2);
    if (schema.budgets?.maxFileSizeMB && szMB > schema.budgets.maxFileSizeMB) {
      fails.push(`资产包体积超预算 (${szMB} MB > ${schema.budgets.maxFileSizeMB} MB)`);
    }
  }
}

// 3) 若提供 --glb 或 asset.url 为 .glb，执行二进制 GLB 秒级拆包审计
let glbAudit = null;
const glbTarget = glbCli ? resolveFile(glbCli) : (/\.glb$/i.test(assetAbsPath) ? assetAbsPath : '');
if (glbTarget) {
  if (!fs.existsSync(glbTarget)) {
    fails.push(`指定 GLB 不存在: ${glbTarget}`);
  } else {
    glbAudit = inspectGlbBinary(glbTarget, schema, pack.layerMode);
    fails.push(...glbAudit.fails);
    warns.push(...glbAudit.warns);
  }
} else if (pack.layerMode === 'hybrid_legacy') {
  warns.push(`当前资产为自定义压缩格式 (${path.basename(assetAbsPath || pack.asset?.url || 'bin')})，跳过离线 GLB 头解析，已交由运行时与 --verify-live 3D 门禁验真`);
}

// 4) 水体注册与地建分离完整性提醒
if (pack.layerMode === 'hybrid_legacy') {
  if (!pack.compliance || pack.compliance.zeroRooftopEquipment !== true || pack.compliance.zeroLogosAndCalligraphy !== true) {
    fails.push('hybrid_legacy 包必须在 compliance 中显式声明 zeroRooftopEquipment=true 与 zeroLogosAndCalligraphy=true');
  }
}

console.log(`\n=== [HIUNIGO-PACK v1 共创资产准入校验] campus=${pack.campusId || '?'} mode=${pack.layerMode || '?'} ===`);
console.log(`PACK_FILE : ${packPath}`);
if (assetAbsPath) {
  const szMB = fs.existsSync(assetAbsPath) ? (fs.statSync(assetAbsPath).size / (1024 * 1024)).toFixed(2) : 'MISSING';
  console.log(`ASSET_FILE: ${assetAbsPath} (${szMB} MB, format=${pack.asset?.format || 'glb'})`);
}
if (glbAudit) {
  const st = glbAudit.stats;
  console.log(
    `GLB_AUDIT : meshes=${st.meshes} tris=${st.totalTris.toLocaleString()} (maxSingle=${st.maxSingleMeshTris.toLocaleString()} ${st.maxSingleMeshName}) ` +
    `mats=${st.materials} semMatCoverage=${st.semMatCoveragePct}% (${st.semMatCount}/${st.materials}) semSlots=${st.semSlotCount}`
  );
}
for (const w of warns) console.log(`  ⚠️ ${w}`);
for (const f of fails) console.log(`  ❌ ${f}`);

// 5) 可选 --verify-live：静态通过后自动串联 fast-gate + road-xray + golden-gate
const liveSteps = [];
if (verifyLive && fails.length === 0 && pack.campusId) {
  const cid = String(pack.campusId).toLowerCase();
  const runStep = (name, script, args) => {
    console.log(`\n--- [INGEST LIVE GATE: ${name}] ---`);
    const res = spawnSync(process.execPath, [path.join(TOOLS_DIR, script), ...args], {
      cwd: WORKSPACE_ROOT,
      stdio: 'inherit',
      timeout: 180_000,
    });
    const ok = res.status === 0;
    liveSteps.push({ name, ok, exitCode: res.status });
    if (!ok) fails.push(`实机门禁未通过: ${name} (exit=${res.status})`);
  };

  if (Array.isArray(pack.verifyFiles) && pack.verifyFiles.length) {
    runStep('fast-gate', 'campus_cli.mjs', ['fast-gate', `--campus=${cid}`, `--files=${pack.verifyFiles.join(',')}`, '--skip-cad']);
  }
  const rxArgs = [`--campus=${cid}`, '--no-fail'];
  if (isolated) rxArgs.push('--isolated');
  if (outDir) rxArgs.push(`--out=${path.join(outDir, 'road_xray')}`);
  runStep('road-xray (report+zero-asphalt-guard)', 'road_xray_gate.mjs', rxArgs);

  const gdArgs = [`--campus=${cid}`];
  if (isolated) gdArgs.push('--isolated');
  if (outDir) gdArgs.push(`--out=${path.join(outDir, 'golden')}`);
  if (fs.existsSync(path.join(TOOLS_DIR, 'golden_regression_gate.mjs'))) runStep('golden-gate', 'golden_regression_gate.mjs', gdArgs);
}

if (outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const repPath = path.join(outDir, `${pack.campusId || 'pack'}_ingest_report.json`);
  fs.writeFileSync(repPath, JSON.stringify({
    checkedAt: new Date().toISOString(),
    packPath,
    campusId: pack.campusId,
    layerMode: pack.layerMode,
    passed: fails.length === 0,
    fails,
    warns,
    glbStats: glbAudit?.stats || null,
    liveSteps,
  }, null, 2), 'utf8');
  console.log('SAVED_INGEST_REPORT:', repPath);
}

console.log(`INGEST_PACK_RESULT: ${fails.length === 0 ? 'PASS (符合 hiunigo-pack/1.0 准入标准)' : (noFail ? `REPORT_ONLY (${fails.length} 项未通过)` : `FAIL (${fails.length} 项未通过，已硬拦截！)`)}`);
if (fails.length > 0 && !noFail) process.exit(1);
