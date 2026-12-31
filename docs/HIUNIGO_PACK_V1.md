# hiunigo-pack v1 共创资产契约（地建分离标准）

> **核心原则**：平台 100% 独占 **Layer 0/1 地盘层**（道路、道牙、人行道、草坪、60Hz 水面、CozyTrees、可骑载具、交互长椅）；共创者专注 **Layer 2 内容层**（建筑单体、地标雕塑、展品、室内），通过显式语义前缀与 `pack.json` 接入通用加载器，**零手写胶水、零正则猜材质**。

---

## 1. 两种接入模式（`layerMode`）

| 模式 | 适用场景 | 平台行为 |
|---|---|---|
| `buildings_only` *(默认推荐)* | 所有新共创校区 / 单栋楼 / 建筑群 GLB | 平台编译底盘与路网水系；共创 GLB 只含建筑与锚点，若夹带未标注 `hiu_slot:ground_strip` 的外部道路/草坪/静树，`ingest-pack` 直接拦截 |
| `hybrid_legacy` | 存量整校烘焙 GLB（如沙河 V5） | 允许通过 `legacyRules` 将既有材质/节点映射到平台语义层，但仍强制过合规剥离、标准模板替换、`road-xray` 与 `golden-gate` |

## 2. 显式语义命名协议（Blender / glTF 直接填写即可）

### 材质前缀（`hiu_mat:*`）
- `hiu_mat:window_glass` / `hiu_mat:skylight_glass`：自动绑定哑光防闪 + `#764` 三时段天空玻璃
- `hiu_mat:plaza_stone` / `hiu_mat:wall_warm` / `hiu_mat:brick_warm` / `hiu_mat:roof_slate`：自动注入无 UV 世界空间水彩石材/砖缝/屋面肌理
- `hiu_mat:lawn` / `hiu_mat:hedge` / `hiu_mat:asphalt`：替换为全站共享模板材质
- `hiu_mat:water:<id>`：捕获动态水面交由平台 60Hz 实时平面反射控制器接管
- `hiu_mat:metal_trim`：金属/深色窗框防死黑限幅
- `hiu_mat:compliance_strip`：入库自动剥离（校徽/商业 Logo/书法/违禁牌）

### 节点/实例插槽（`hiu_slot:*`）
- `hiu_slot:tree:<species>`（`auto|ginkgo|huai|haitang|willow|cypress|pine`）→ 转 CozyTrees v2.0
- `hiu_slot:shrub` → 转 `Campus_T3ssel8r_LushShrubs`
- `hiu_slot:bench` → 转可按 `F` 坐下的交互长椅
- `hiu_slot:bike` / `hiu_slot:scooter` → 转可按 `F` 骑行载具
- `hiu_slot:lamp:<kind>`（`street|garden|bollard|cluster|flood`）→ 保留灯杆并点亮夜间暖光晕
- `hiu_slot:placard:<id>` → 保留展签并注册互动导览坐标
- `hiu_slot:state:<group>:<stateName>` → 注册双态/多态显隐切换组（如蓄水/放水）
- `hiu_slot:ground_strip` → 仅作建模参考的地盘，入库自动剥离

## 3. 一键校验与入库验收

```powershell
# 1) 静态契约 + GLB 二进制头/预算/语义覆盖/合规秒级审计
node packages/workflow-tools/src/campus_cli.mjs ingest-pack --pack=<pack.json> [--glb=<model.glb>]

# 2) 全链路实机准入（静态契约 + fast-gate + road-xray + golden-gate）
node packages/workflow-tools/src/campus_cli.mjs ingest-pack --pack=<pack.json> --verify-live
```
