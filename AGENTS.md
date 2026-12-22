# AGENTS.md — 网上南昌 工程约定

## 建筑建模契约（Shift Left）

旧版建筑是 9,082 个最小外接矩形（OBB）加 5 个面 + 64×64 单格贴图，地标是十几个原始几何体拼的积木。根因在输入端与生成器：抓取丢弃了建筑名称/屋顶信息，`build_world.py` 用 `oriented_box` 取代真实轮廓，`glb_writer.py` 没有屋型与细部，且没有任何质量门禁能拦截“退化成盒子”。以下规则把纠错前置到数据结构、生成器和自动校验，后续修改必须遵守：

1. **数据形状优先**
   - `pipeline/data/osm_buildings.json`：保留 `ring`（真实轮廓经纬度）、`type`、`height`、`levels`、`name`、`roof_shape` 等标签。
   - 瓦片记录（`tiles/t_c_r.json`，schema 2）：必须含 `foot`（世界坐标真实轮廓）、`x/z/w/d/yaw`（OBB，仅用于碰撞、行道树避让与 GLB 失败回退）、`h`、`floors`、`style`、`roof`。**渲染轮廓用 `foot`，不得用 OBB 替代。**
   - 地标尺寸/位置属于 `web/src/game/landmarks.ts`，不得改动地标 `id` 集合与 `content.json` 的 60 POI 计数。

2. **真实建筑优先，估算必须确定性**
   - `height` / `levels` 存在时直接采用（`hsrc` 记录来源）；缺失时才用 `world_model.estimate_height()` 的南昌形态模型（红谷滩核心区 `x<3200, z<3200` 高层住宅/CBD 塔楼，东岸老城 5–8 层）。
   - 分类先看 OSM `type`，`yes` 再用 `name` 关键词（小区/苑/栋 → 住宅；大厦/中心/广场/酒店/银行 → 办公商业；学校/医院/寺/塔/宫/阁 等）；层高、风格、屋型映射集中在 `world_model.py` 的常量和函数里，不要散落 if/else。
   - 所有随机感必须来自 `h01()`（sha256）或 `_hash2()`，禁止 `random`、时间戳或字典遍历顺序影响产物；同一输入两次 `build_world.py` 必须产出相同字节。

3. **几何生成约定（`pipeline/glb_writer.py`）**
   - 墙体沿真实轮廓多边形逐边挤出；L/U/凹形、多折角轮廓必须保留（简化容差 0.35 m、最多 24 顶点；自交退化轮廓才回落 OBB）。
   - 屋型：平屋顶女儿墙 / 檐口 / 双坡 / 四坡 / 锯齿 / 塔楼退台冠部+桅杆；**曲面扇坡只用于凸轮廓**（`world_model.is_convex`），凹轮廓一律回落女儿墙，禁止跨中庭拉扇面。
   - 立面：每瓦片按实际用到的风格生成独立图集（PNG ≤ 2 张、单图集、≤ 2048），墙面 primitive 带 `TEXCOORD_0`+`COLOR_0`，屋顶与细部 primitive 用顶点色；法线/颜色用归一化 BYTE/UBYTE 压缩顶点。
   - 细节：底层商铺带（部分建筑）、入口雨棚、女儿墙/檐口、楼梯间/电梯机房、水箱、太阳能板、塔楼机械层/桅杆/航标灯；新增细节后检查单瓦片三角面仍 ≤ `manifest.budgets.tile_max_triangles`（150,000）。

4. **地标参考真实建筑（`web/src/game/landmarks.ts`）**
   - 每个 builder 要按真实原型建模并保留关键尺寸注释：滕王阁（明三暗七、三层重檐、绿琉璃瓦红柱白栏、约 57.5 m）、绳金塔（八角七层楼阁式砖塔、约 51 m、金顶）、绿地 303 双子塔（303 m / 59 层、玻璃幕墙、退台冠部）、南昌之星（高 160 m、约 60 个彩色轿厢、A 字支架）、秋水广场（同心铺装、音乐喷泉池与多环水柱）、八一起义纪念塔（台阶与浮雕基座+花岗岩塔身竖排金字碑文+红星+顶部红旗与天线，约 53.6 m）、八一起义纪念馆（灰砖四层拱券窗与连续石栏阳台“江西大旅社”+中央拱门+屋顶旗杆+现代展翼）、万寿宫街区（马头墙、白墙灰瓦、牌坊、红柱大殿）、江西省博物馆（“赣地宝盒”方盒体量+米白竖向格栅+深色玻璃盒子+退台基座与广场青铜鼎）、江西省美术馆（暖黄石材立面+七柱巨门廊+双塔楼灯亭+屋顶红绸金圆盘红星）、佑民寺（黄墙、重檐斗拱山门、钟鼓楼、斗拱重檐大雄宝殿）、中山路骑楼（连续拱廊、店面招牌、女儿墙招牌）。
   - 引擎钩子不可破坏：`lm_qiushui_square` 的 `userData.fountainJets`（子对象含 `mainJet`，喷泉时 `visible` 切换并缩放 `scale.y`）；`lm_nc_star` 的 `userData.wheel`（绕 z 轴旋转）。
   - `mergeStatic()` 按材质合并静态网格；动态分组标记 `userData.dynamic`，独立动画子对象标记 `userData.individual`。
   - 主角地标可改为 Blender 脚本生成的 Draco GLB（`web/public/models/*.glb`，构建脚本放 `scripts/blender/`），必须在 `web/src/game/landmarkModels.ts` 登记并保留程序化回退；导入后用 `adaptLandmarkModel()` 统一为 Lambert 材质。带动态组件的 GLB（如南昌之星的 `wheel` 旋转父节点、秋水广场的 `fountainJets` 父节点与 73 个喷泉子节点及 `mainJet`）用同名父节点组织几何，由 `bindLandmarkModelHook()` 绑定到 `userData` 并同步 `engine.ts` 里的运行钩子。改动 GLB 后跑 `make verify-models` 与 `python3 scripts/render_world.py --out /tmp/world-shots landmark:<id>`，确认门禁通过且预览 `source=glb` 非空。
   - 碰撞与可达性：所有实体必须可碰撞。OSM 建筑使用瓦片 OBB；地标必须在 `content/landmark_colliders.json` 维护实体碰撞形状（box / circle）与 `approach` 可达点，改模型必须同步更新该表；摊位、夜市、码头、站牌、住宅、行道树与停放载具由 `web/src/game/collision.ts` 与 `engine.ts` 注册。玩家移动只能走 `resolveGroundMove`（子步进 + 多轮推出 + 轴分离滑动），禁止绕过碰撞直接改位置；`teleportTo` / `skipFerris` 后必须 `settleCollision`。地标的带路 / 导航目标统一用 `waypointTarget()` 落到 `approach` 点，交互半径用 `landmarkInteractRadius()` 保证从外部可触发。`pipeline/build_world.py` 必须剔除与地标、夜市与码头碰撞体重叠的 OSM 建筑（`landmark_shape_hit`），避免静态模型互相穿插。

5. **质量门禁前置（修 bug 必须同时加门禁，不能只调模型）**
   - 单元测试：`python3 -m unittest discover -s pipeline -p 'test_*.py'`
   - 世界包门禁：`make world` 后执行 `python3 scripts/verify-world.py`（`make verify-world` 可单独跑）。阈值集中在 `scripts/verify-world.py` 的 `GATES`：轮廓保留率 ≥ 95%、非矩形轮廓 ≥ 10%、坡屋顶 ≥ 5%、塔楼 5–35%、立面风格 ≥ 8 种、屋型 ≥ 6 种、采用真实 OSM 高度/层数 ≥ 150 栋、平均每栋 ≥ 80 三角面（盒子模型约 10）、单瓦片 ≤ 150,000 三角面、每瓦片 ≤ 2 贴图，并核对 manifest/JSON/GLB 三角面数一致与几何边界。
   - 类型检查与构建：`cd web && npm run typecheck && npm run build`；`node scripts/budget-check.mjs`。
   - 视觉回归：`python3 scripts/render_world.py --out /tmp/world-shots all` 用无头 Chromium + three.js 渲染 3 个代表瓦片与 12 个地标 PNG；改模型后逐张核对轮廓、屋型、立面与地标辨识度（改前基线可保留在 `/tmp/nc-before/`）。
   - 碰撞门禁：`web/src/game/collision.test.ts` 验证每个地标都有碰撞形状与可达 `approach`、从入口走向中心全程不穿透且交互半径可达、真实世界包中地标/夜市不与 OSM 建筑重叠、瓦片建筑不可穿越、出生点不在碰撞体内；`pipeline/test_world_model.py` 校验碰撞表覆盖全部地标且剔除函数命中重叠建筑。新增或调整地标、道具、世界生成后必须跑 `npm run test -- --run` 与 `python3 scripts/verify-world.py`。
   - 调整 `GATES` 阈值必须在提交说明中给出实测数据与理由；禁止用降低门禁来让回归通过。

6. **边界与体积**
   - `pipeline/data/` 为 OSM 数据（© OpenStreetMap contributors, ODbL），重新抓取用 `python3 pipeline/fetch_osm.py`（当前可用镜像 overpass.openstreetmap.fr）。
   - `world-build/` 为 gitignore 产物，由 `make world` 生成；`glb_writer.py` 仅用标准库 + 离线 `@gltf-transform/cli` Draco 压缩（Dockerfile.tools 预装）。
   - 首屏/总 JS 体积门禁见 `scripts/budget-check.mjs`；瓦片 GLB 预算见 `manifest.budgets`。

## 常用命令

```bash
# 重建世界包（含 Draco）并跑模型门禁
make world
# 只跑门禁 / 单测 / 类型检查
make verify-world
python3 -m unittest discover -s pipeline -p 'test_*.py'
cd web && npm run typecheck
# 渲染瓦片与地标截图到 /tmp/world-shots
python3 scripts/render_world.py --out /tmp/world-shots all
# 输出单瓦片/地标近景
python3 scripts/render_world.py --out /tmp/world-shots --zoom 0.45 --el 28 --az 28 tile:t_5_4
python3 scripts/render_world.py --out /tmp/world-shots landmark:lm_tengwangge
```
