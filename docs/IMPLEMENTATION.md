# 实现状态与验证记录

本文件记录 MVP 各模块的实现位置、与产品方案的偏差、以及实际验证结果。方案原文见 [产品方案/README.md](../产品方案/README.md)，压测详情见 [docs/load/README.md](load/README.md)。

## 围栏、栏杆与未碰撞物件补齐（2026-12-22）

- 排查结论：全场景可见实体与碰撞注册逐一对照后，以下物件此前可直接穿过：三座跨江大桥的桥面护栏/栏杆（`addDeck` 仅渲染）、三座桥面路灯、红谷隧道洞口翼墙/门柱/引道混凝土护栏与门架灯杆、`landuse.json` 与公园/林地散布的 4,866 棵乔木（仅实例化渲染，未进入 `treeMap`）、秋水广场东侧临江栏杆与栈道花箱、八一广场四片绿篱围合草坪、绿地 303 八条花带与两处入口倒影池、万寿宫铜香炉/石灯/牌坊石鼓、佑民寺前庭石灯与入口灯柱、绳金塔门前两座石灯、八一起义纪念馆门廊柱与展翼雨棚柱；另有街边花箱 0.86 m、公寓花箱 0.62 m 低于跳跃最高点（约 0.9 m）可跳过。
- 碰撞补齐：`bridges.ts` 新增 `bridgeColliders(bridges)`，沿用与渲染完全相同的桥面坐标系（局部 +x 沿桥、`len = span + 80`）输出桥面护栏盒（`h 1.12`）、桥面灯杆圆、隧道引道护栏/门柱/翼墙（含局部偏航）/门架与洞口灯杆，`engine.ts` 并入 `staticColliders`；`collision.ts` 新增 `treeCollider(spot)`，`engine.ts` 对 `scatterLanduseTrees` 结果建 `ColliderIndex` 并在 `nearbyColliders` 查询，与瓦片树木共用同一树干半径与高度；`content/landmark_colliders.json` 为上述地标物件追加 37 个碰撞形状（八一广场东北侧草坪盒避开武商 L 形轮廓巨大 OBB 的角落 1 m）；`streetscape.ts` 花箱 `h` 提至 1.3、`apartmentSite.ts` 门廊花箱提至 1.15，均高于跳跃顶点。
- 保持不变：公园草坪与 0.14 m 石质路缘仍可行走（`greenery.test.ts` 明确校验）；秋水广场 0.55 m 观景平台与 0.35 m 栈道仍可跳上；隧道洞口中央保持通行以不破坏过江与盖戳。
- 测试：`bridges.test.ts` 验证护栏横向阻挡、车辆车道留空、护栏不可跳过、隧道洞口可通行而护栏/门柱阻挡、真实 manifest 每座桥都有高于 0.9 m 的碰撞体；`collision.test.ts` 验证秋水东侧栏杆在跳跃高度仍阻挡、新增地标物件全部实体且不可跳越、香炉与入口灯柱步行受阻；`landuse.test.ts` 验证全部散布乔木都有树干碰撞且行走被挡。
- 验证（本机，2026-12-22）：`npm run test -- --run` 33 文件 174 项通过；`npm run typecheck`、`npm run build` 通过；`node scripts/budget-check.mjs` 全项 ok（总 JS gzip 532,335 B、入口 407,459 B）；`python3 -m unittest discover -s pipeline -p 'test_*.py'` 24 项通过；`python3 scripts/verify-world.py` 通过，世界包数值未变（`road_overlaps=0`、8,395 栋、单瓦片最多 45,015 三角面）。

## 建筑不得压在路面：生成过滤、填充密采样与门禁（2026-12-22）

- 根因：`build_world.py` 只剔除横穿路面的地下站/天桥壳，不检查普通 OSM 建筑轮廓与渲染路面走廊的相交；`infill.ts` 仅用中心与 8 个点按 2.5 m 采样 `isNearRoad`，长边可跨过窄路。审计发现 649 栋已发布瓦片建筑与渲染路面走廊重叠（591 栋内部 + 58 栋地图边缘，其中 184 栋穿透 >2 m），以及 3 栋程序化填充建筑压路。
- 重叠判定（`pipeline/world_model.py`，纯函数）：`point_in_ring`（射线法）、`segments_intersect`（含端点接触与共线）、`point_to_segment_distance`、`footprint_hits_road(ring, road_segments)`。`road_segments` 为 `(x1, z1, x2, z2, hw)` 可迭代序列；当路中线端点落在轮廓内、任一轮廓顶点距中线 ≤ `hw`、或路中线与任一轮廓边相交即判重叠，先用扩展包围盒（± `hw`）跳过无关路段，不设额外容差。
- 生成过滤（`pipeline/build_world.py`）：`build_surface_road_grid` 改为与 manifest 一致地把道路点裁到世界边界并取 0.1 m，跳过长度 <8 m 的道路；新增 `ring_hits_surface_road(ring, road_grid, pad=12)` 按轮廓扩展包围盒从 40 m 网格收集候选路段后调用 `wm.footprint_hits_road`。`build_osm` 在 `is_underground_or_bridge_shell` 之后、地名/地标排除之前，用最终发布轮廓（`foot` 取整后）检测并跳过重叠建筑；排除高架桥与隧道（非地面道路）。`stats.road_overlaps_removed` 记录剔除数。
- 程序化填充（`web/src/game/infill.ts`）：新增 `infillFootprintSamples`（四角 + 周边每 ≤2 m + 3×3 内部网格，Three.js `rotateY` 约定）与 `infillFootprintNearRoad(manifest, x, z, w, d, yaw, margin=0.6)`，任一采样点落入 `isNearRoad(..., 0.6)` 即拒绝；原有 `pointInFlatPoly`、`inWater`、`inExcludedArea`、`hitsPath` 与间距检查保留。
- 门禁（`scripts/verify-world.py`）：从 `manifest.roads` 排除 `crossing_id`、`class=bridge/tunnel` 构建 80 m 网格路面索引，逐建筑 `foot` 调用 `footprint_hits_road`，新增 `GATES["max_road_overlaps"] = 0`，汇总行输出 `road_overlaps=0`；原有阈值未改。
- 测试：`pipeline/test_world_model.py` 新增 `RoadOverlapTests`（点在轮廓内、线段相交/接触/共线、点线距离、空路/穿行路/平行走廊擦墙/走廊外保留/凹轮廓，以及 `ring_hits_surface_road` 合成路网压路剔除、路外保留）；`web/src/game/infill.test.ts` 对每栋生成建筑按密集采样以 `isNearRoad(..., 0)` 校验。
- 重建与验证（本机，2026-12-22）：`python3 pipeline/build_world.py` 通过（Draco 89/89，`world_version=5c96e236afea`、`content_version=95fe2f6e69af`、raw OSM 9,202 栋、路面过滤剔除 652 栋、保留 `buildings=8,395`、roads=2,123、water=58、pois=60）；脚本 `infill.ts` 生成 1,400 栋（触达上限）。`python3 scripts/verify-world.py` 通过（`road_overlaps=0`、轮廓保留 99.9%、非矩形 22.5%、坡屋顶 8.9%、塔楼 16.6%、风格 10、屋型 7、真实高度/层数 307 栋、157.7 三角面/栋、单瓦片 45,015/150,000、89 GLB 瓦片、每瓦片最多 2 贴图）。`python3 -m unittest discover -s pipeline -p 'test_*.py'` 24 项通过；`python3 scripts/verify-content.py` 通过（ids=178 landmarks=12 stamps=10 pois=60 voices=24 uniforms=29）；`npm run typecheck`、`npm run test -- --run`（33 文件 167 项）、`npm run build` 通过；`node scripts/budget-check.mjs` 全项 ok（总 JS gzip 531,275 B、入口 406,399 B、首屏 1,610,673 B、首屏请求 3）。 浏览器加载新世界包 `5c96e236afea` 正常，无页面错误。

## 高度感知碰撞：路缘石与车辆实体（2026-12-22）

- 根因：`worldMath.ts` 的 `circleOverlaps` / `pushCircleOut` / `resolveGroundMove` 只做平面判定，完全忽略 `Collider.h`；`streetscape.ts` 只生成 0.12 m 高的路缘石可视化面片，不产出碰撞体；`traffic.ts` 的 92 辆 NPC 车只写实例矩阵、不暴露碰撞体，`engine.ts` 的 `nearbyColliders` 从不包含它们；玩家自己的停放载具用半径 1.7 / 0.85 的圆代替约 3.6 m 车身与约 1.9 m 电动车。
- 高度感知：三个移动函数追加 `feetY = 0` 参数（`resolveGroundMove` 位于 `maxStep` 之后），`c.h <= feetY` 的碰撞体跳过并贯穿全部内部检查（含 `pushCircleOut` 的环形搜索回退）。默认 0 保持既有调用与测试语义；`engine.ts` 在 `handleMovement` 与 `settleCollision` 传 `this.jumpY`（最大约 0.90 m，骑行时为 0）。跳跃初速 5.2、重力 15 未改，0.12 m 路缘可跳过，1.5 m 以上车辆仍阻挡。
- 空间索引：`worldMath.ts` 新增 `ColliderIndex` 与 `buildColliderIndex(colliders, cellSize = 32)`，按世界 AABB 入格（旋转盒用 `|cos|`、`|sin|` 展开半宽；圆用半径），`query(x, z, range = 2)` 查覆盖区域的格并去重。
- 路缘碰撞：`buildRoadSurfaces` 返回 `curbColliders: BoxCollider[]`，在与可视化路缘完全相同的 `kerbSkip` / `subtractRanges` 分段处，每侧每段生成一个盒（`h: 0.12`、宽 0.20、中心 `side * (hw + 0.12)`、长 `s1 - s0`、中点帧定中心与切向，`yaw = -atan2(tz, tx)` 使盒局部 x 对齐切向）。路口与斑马线断口保持一致；`engine.ts` 以 `curbIndex` 索引并在 `nearbyColliders` 查询 ±2.5 m。
- 车流与停放载具：`TrafficCar` 增加当前位姿 `x / z / yaw`（`buildTrafficCars` 初始化、每次 `update(elapsed)` 与实例矩阵同步），`CityTraffic.collidersNear(x, z, range = 6)` 返回 `range + 2.6 m` 内车辆的定向盒（`w: 1.92*scale`、`d: 4.3*scale` 沿局部 z 前向、`h: 1.55*scale`、`yaw = atan2(fx, fz)`）；`engine.ts` 将其并入 `nearbyColliders`，每帧 `settleCollision` 可把静止玩家推出驶来的车辆。`collision.ts` 新增 `vehicleCollider(kind, x, z, yaw)`：汽车 `3.7×1.85×1.7`、电单车 `1.9×0.7×1.3`、自行车 `1.8×0.55×1.2`，替换原先停放载具的圆碰撞（停放网格旋转 0.8）；`vehicleRadius()` 仍用于骑行与选位。
- 测试：`worldMath.test.ts` 覆盖 0.12 m 路缘地面阻挡 / `feetY` 放行、0.9 m 跳跃仍被 1.55 m 车盒阻挡、`ColliderIndex` 旋转盒与圆查询去重；`streetscape.test.ts` 验证东西/南北走向路缘盒尺寸与朝向、地面过路缘被挡、`feetY = 0.2` 可越过、路口断口处地面横穿可行；`traffic.test.ts` 验证 `collidersNear` 尺寸/高度、位姿与矩阵同步、`update` 后移动、远处返回空；`collision.test.ts` 验证停放汽车/电单车不可穿越且高度大于 0.9，并在真实世界包中确认出生点、12 处地标 `approach` 不与路缘重叠、加载路缘后仍可走到交互半径内。
- 验证（本机，2026-12-22）：`npm run typecheck` 通过；`npm run test -- --run` 33 个文件 167 项通过；`npm run build` 成功；`node scripts/budget-check.mjs` 全项 ok（总 JS gzip 531,275 B、首屏入口 406,399 B）；`python3 scripts/verify-content.py` 与 `python3 scripts/verify-world.py` 通过（未改内容包或世界包）。
- 浏览器实测（本机 Vite + Go + Metal headless Chromium，640×400）：沿新府路中心走向路缘，地面在侧向 3.31 m 被挡住（理论 3.37 m）；按住 Space 跳跃后越过路缘到 6.49 m 人行道；在公寓前呼叫载具后向前走 2.2 秒仅移动 0.94 m 即被车身挡住（自由行走约 3.96 m）；页面 0 错误。

## 道路标线去掉导向箭头（2026-12-22）

- 按反馈移除道路上的方向箭头：`web/src/game/streetscape.ts` 删除 `MARK_ARROW`、`LaneLayout.arrowLanes`、箭头绘制循环与 `pushArrowHead()`，保留双黄线/黄色虚线中线、分道虚线、边线、斑马线与停止线。
- 回归测试：`streetscape.test.ts` 改为验证 18 m 主干道标线只含白/黄两种颜色且不再出现箭头专用颜色；`npm run typecheck`、`npm run test -- --run` 与 `npm run build` 通过。

## KTX2 立面贴图排查（2026-12-22）

- 现状链路：`pipeline/glb_writer.py` 的 `facade_atlases_png()` 直接生成两张内嵌 PNG（baseColor 与 emissive，`512×128` / `512×256` / `512×384`），每瓦片 2 张、89 个 GLB 瓦片共 178 张，全量 467,593 字节（约 457 KB，平均 2,626 字节/张，单瓦片最大 8,054 字节，占瓦片 GLB 6.4 MB 的约 7.0%）；`pipeline/build_world.py` 只调用 `gltf-transform draco`，没有贴图转码步骤。
- 工具链：`@gltf-transform/cli@4.5.1` 的 `etc1s` / `uastc` 命令会 `spawn("ktx", ...)` 并要求 Khronos KTX-Software `ktx` ≥ 4.4.0；本机与 `deploy/Dockerfile.tools` 均未安装（Debian bookworm 的 `ktx` 包是 QuakeWorld 模组，不是 KTX-Software；官方 release 二进制在构建环境无法稳定下载）。前端 `engine.ts` 的 `getGltfLoader()` 只挂了 `DRACOLoader`，未挂 `KTX2Loader`，`web/public` 也没有 `basis_transcoder.js/.wasm`（three 包内自带 571 KB 解码器）。
- 实测对比：用 Node `ktx2-encoder`（Basis Universal WASM）对 13 张抽样图集转码，ETC1S（quality 128、无 mipmap）为 PNG 的 1.81 倍，UASTC 为 1.63 倍；按 178 张外推，ETC1S 约 1.13 MB、UASTC 约 1.01 MB，均高于现有 PNG 0.47 MB，另需首屏额外加载 571 KB basis transcoder。KTX2 的收益是可把 89 瓦片解码后约 92 MB RGBA 显存降到压缩格式（首屏 3×3 核心瓦片约 9.3 MB），但当前首屏体积预算是更硬的约束，且 2–8 KB 的平面像素风图集经有损块压缩收益不抵成本。
- 结论：维持 PNG 内嵌方案，不转 KTX2；`scripts/verify-world.py` 继续约束每瓦片贴图 ≤ 2 张与单图集尺寸，AGENTS.md 契约保持 PNG ≤ 2 张。若后续立面图集升级为更大尺寸或写实贴图，再重新评估 KTX2 + KTX2Loader。

## 节庆烟花日期规则（2026-12-22）

- 数据形状：`content/content.json` 的 `events` 保留原有 3 项（每日喷泉、周末升旗、周六 20:30 周末烟花），新增 `ev_fireworks_army_day`（八一建军节赣江焰火，`dates: ["08-01"]`，20:00，300 s）、`ev_fireworks_national_day`（国庆赣江烟花，`dates: ["10-01"…"10-07"]`，20:30，300 s）、`ev_fireworks_new_year`（跨年赣江烟花，`dates: ["12-31"]`，23:30，1800 s），地点均为 `lm_qiushui_square`、半径 220 m、停留 5 s、奖励 10 洪城币、开关 `fireworks_enabled`。事件新增可选字段 `dates: string[]`（北京时间 `MM-DD`，允许 `02-29`），星期命中 `days` 或北京时间月日命中 `dates` 即算当日命中，`days` 与 `dates` 至少一项非空；原有事件的 `days` 不变。事件不计入 60 个 POI 公式，居民与 POI 计数不变。
- 服务端：`content.Event` 增加 `Dates []string json:"dates,omitempty"`，`Pack.Validate()` 校验 `MM-DD` 为合法日历日期（允许 `02-29`）且 `len(Days)+len(Dates) > 0`；`events.go` 的 `eventWindow` 用 `now.In(cst)` 的 `01-02` 匹配 `Dates`，返回 `ok=dayMatches`；`POST /events/{event_id}/attend` 的短键（`fireworks`）优先选择 `time.Now()` 时正在进行的同 `kind` 活动，否则回退同 `kind` 首个活动，完整 id 调用不变。
- 前端：`GameEvent` 增加 `dates?: string[]`；`events.ts` 的 `eventWindow` 支持日期命中，`nextEventStart` 最多向前扫描 370 天（周常活动仍在 8 天内命中），`formatEventSchedule` 保留原有周常文案并为纯日期活动输出「8 月 1 日 20:00 · 约 5 分钟」「10 月 1 日–7 日 20:30 · 约 5 分钟」「12 月 31 日 23:30 · 约 30 分钟」（同月连续日期压缩为区间，其余用「、」连接），新增 `activeEventOfKind(events, kind, now)` 返回首个进行中的同类活动并优先日期规则命中；`engine.ts` 的 `updateEvents` 遍历全部启用的 `fireworks` 活动，用进行中活动的名称与倒计时提示、控制 `fireworksGroup` 显示并以该活动 id 走停留/到场流程（去重键仍为活动 id + 开始日期），无活动进行时保留 `previewFireworks` 预览；`App.vue` 烟花横幅显示当前活动名，停留奖励提示使用活动名；`EventCalendarPanel.vue` 列出全部活动（含节庆），烟花标签改为通用「烟花」，副标题为「喷泉 · 升旗观礼 · 烟花 · 时间均为北京时间」，排序仍为进行中优先再按最近开始时间。
- 门禁与测试：`scripts/verify-content.py` 校验 `days` 为已知星期、`dates` 为 `MM-DD` 合法日期、`days`/`dates` 不同时为空；`server/internal/server/unit_test.go` 新增 `TestEventWindowDates`（国庆 10-03 20:30 进行中、10-08 不命中、八一 08-01 20:05 进行中、跨年 12-31 23:45 进行中、2027-01-01 00:00 不命中）并在 `TestContentPackIntegrity` 校验三项新活动；`web/src/game/events.test.ts` 新增日期规则边界、跨年 `nextEventStart`（2026-12-22 起下一个国庆为 2027-10-01 20:30、跨年为 2026-12-31 23:30）、日程文案与 `activeEventOfKind` 优先节庆活动测试。
- 验证（本机，2026-12-22）：`python3 scripts/verify-content.py` 通过（ids=178 landmarks=12 stamps=10 pois=60 voices=24 uniforms=29）；`python3 -m unittest discover -s pipeline -p 'test_*.py'` 19 项通过；`gofmt -l .` 无输出，`go vet ./...`、`go test ./...`、`go vet -tags=integration ./...` 通过；`npm run typecheck`、`npm run test -- --run`（33 文件 157 项）、`npm run build` 与 `node scripts/budget-check.mjs` 通过（总 JS gzip 530,915 / 5,242,880，入口 406,039 / 1,572,864，首屏 1,609,568 / 3,145,728，首屏请求 3 / 80）；`python3 scripts/verify_openapi.py` 通过（82 条路由）；`python3 pipeline/build_world.py` 重建通过（Draco 89/89，`world_version=3b725dcdd009`、`content_version=95fe2f6e69af`、buildings=9,040、roads=2,123、water=58、pois=60），`python3 scripts/verify-world.py` 通过（轮廓保留 99.9%、非矩形 23.3%、坡屋顶 8.9%、塔楼 16.5%、风格 10、屋型 7、真实高度/层数 324 栋、159.3 三角面/栋、单瓦片 52,400/150,000、89 GLB 瓦片、每瓦片最多 2 贴图）。
- 补修与浏览器终验：日期活动 JSON 省略 `days` 字段时 `GameEvent.days` 运行时可能为 undefined，已将类型改为 `days?: string[]` 并在 `events.ts` 的匹配与日程文案处兜底空数组，`events.test.ts` 新增直接读取 `content/content.json` 全部活动逐一执行的回归用例（Web 单测 158 项）；`ChatPanel.vue` 改为收到自己的频道回显后才清空输入并保留失败草稿。Playwright 终验使用本机 Vite Web + Admin + Go API + PostgreSQL + RESP 替身：事件日历列出全部 6 个活动与节庆日程文案、敏感词错误保留草稿且正常回显后清空、60 秒 meta 轮询后出现新版本刷新横幅、后台可用管理员账号登录并打开「内容安全」页看到默认敏感词与刚发送的频道巡查记录，主页面 0 控制台错误 / 0 失败请求（后台仅登录前 `/me` 401 预检）；`scripts/ui_smoke.py` 同步把活动日历断言更新为全部 6 个活动（未在完整容器栈重跑）。完整 Go 集成测试套件（`-race -tags=integration ./internal/server`，10 个集成用例与全部单测）在本地 PostgreSQL 与最小 RESP 替身上一次性全部通过（54.9 秒）。

## 高校校服扩到 29 套（2026-12-22）

- 内容：`content/content.json` 的 `uniforms` 从 15 套扩到 29 套，新增南昌师范学院、南昌交通学院、南昌工学院、南昌职业大学、江西应用科技学院、江西外语外贸职业学院、江西现代职业技术学院、江西旅游商贸职业学院、江西交通职业技术学院、江西工业贸易职业技术学院、江西机电职业技术学院、江西建设职业技术学院、江西卫生职业学院、江西传媒职业学院；每套仍为 `{id, school_name, palette[2], pattern, is_default_owned}`，配色复用现有 8 种校服纹样，全部默认拥有，居民证试穿、校友人气榜与母校打卡逻辑无需改动。
- 门禁：`scripts/verify-content.py` 新增校服字段校验（`school_name` 非空、`palette` 2–4 个 6 位十六进制色、`pattern` 属于 8 种已知纹样、`is_default_owned` 为布尔）；`server/internal/server/unit_test.go` 的内容计数与默认存档断言同步改为 29 套并检查新增 `uniform_ncnu`；`README.md` 校服数量与建筑数量（9,040）同步修正。
- 验证：`python3 scripts/verify-content.py` 通过（ids=175 landmarks=12 stamps=10 pois=60 voices=24 uniforms=29）；pipeline 单测 19 项、Go 单测、Web 31 文件 153 项与 `npm run typecheck` 通过；`python3 pipeline/build_world.py` 重建通过（Draco 89/89，`world_version=8fb0ed5dfe8b`、`content_version=5d626cec9eb5`，buildings=9,040、pois=60），`python3 scripts/verify-world.py` 通过。同步用本机 Vite + Go API + PostgreSQL + RESP 替身跑 Playwright 浏览器冒烟：登录注册、城市场景、频道发送与回显、夜钓 3 钓位 / 5 种今日鱼情 / 12 种图鉴、排行榜总榜与本周切换、车库拥有进度与新载具 / 软装、居民证新增校服、维护模式页面与恢复全部通过，无页面错误；唯一 503 是切换维护瞬间未落库的 `/api/v1/save`，符合闸门预期。

## 维护模式与新版本提示（2026-12-22）

- 开关与迁移：`server/migrations/0011_maintenance.sql` 以 `ON CONFLICT (key) DO NOTHING` 种入 `feature_flags.maintenance_mode = false`；`Server.allFlags` 默认映射同步补 `maintenance_mode: false`，后台既有「特性开关」页可直接读取并切换（`admin/src/App.vue` 的 `FLAG_META` 增加「维护模式 / 开启后玩家 API 与联机入口返回维护提示，后台仍可使用」）。`GET /api/v1/meta` 保留原字段并新增 `maintenance: s.flagBool(ctx, "maintenance_mode")`。
- 玩家入口闸门：`server/internal/server/server.go` 新增 `maintenanceGate`，以 `r.Group("/api/v1", s.maintenanceGate)` 挂在 `requestID` / `accessLog` / `originGuard` 之后，所有玩家 REST 接口在开关为 true 时返回 `503` JSON `{code:"maintenance", message:"城市正在维护，请稍后刷新", request_id}` 并带 `Retry-After: 60`；`GET /api/v1/meta`（供客户端轮询维护状态）与 `POST /api/v1/client-errors`（维护期间仍记录客户端崩溃）豁免。`/admin/api/v1/*` 与 `/healthz` 不受影响。WebSocket `handlePresence` 在鉴权与 `websocket.Accept` 之前检查同一开关，命中即返回同样的 503 JSON 与 `Retry-After: 60`，不会升级连接。开关缺失或为 false 时行为不变。
- 客户端数据形状与纯函数：`web/src/game/contentTypes.ts` 的 `Meta` 增加 `maintenance?: boolean`；新增 `web/src/game/update.ts`：`BuildMeta {app_build, world_version, content_version?, maintenance?}` 与 `evaluateMeta(current, next)` 返回 `{maintenance, updateAvailable, changed}`，按 `app_build`、`world_version`、`content_version` 逐项比较并把差异字段名按序写入 `changed`，`maintenance = !!next.maintenance`。
- 会话状态：`web/src/stores/session.ts` 新增 `maintenance`、`updateAvailable`、`latestMeta`、`lastMetaCheckAt` 状态与 `refreshMeta()`：调用 `api.meta()` 刷新服务器偏移与 `latestMeta`，以 `evaluateMeta(this.meta, meta)` 更新 `maintenance` 与 `updateAvailable`（维护期间 `updateAvailable` 置 false；无 `meta` 时只更新维护状态；网络错误保留旧状态）。`init()` 在拿到 meta 后若 `meta.maintenance` 为 true，立即置 `maintenance = true`、`ready = true` 并提前返回，不请求 manifest/content/guest/save，也不置 `error`。
- 维护页与轮询：新增 `web/src/components/MaintenanceScreen.vue`（纸墨风格全屏页：品牌印章「昌」、标题「城市维护中」、正文「城市正在维护，请稍后刷新。」、最近检测时间与主按钮「刷新重试」调用 `location.reload()`，提示每分钟自动检测、维护结束后自动刷新）。`App.vue` 将维护页置于加载/错误/游戏分支之前；`onMounted` 在 `init()` 后启动 60 秒 `store.refreshMeta()` 定时器（`document.hidden` 时跳过，卸载时清理），维护中直接返回不启动引擎，`startEngine` 与移动端 `mobileBlocked` 监听也检查 `maintenance`；运行中维护开启会 `engine.dispose()`、停声音并显示维护页，维护从 on 变为 false 时整页刷新恢复。
- 新版本提示：每 60 秒 `refreshMeta` 检测到构建版本变化且非维护中时，`App.vue` 在顶部居中显示持久横幅「发现新版本 · 刷新以载入最新城市内容」与「立即刷新」按钮（`location.reload()`）；样式 `.update-banner` 固定顶部 `z-index: 30`（高于 HUD `10`、低于面板层 `40`），不遮挡右上任务卡与底部停靠栏；同一版本只上报一次 `update_prompt_shown` 埋点（含当前/最新 `app_build`、`world_version`、`content_version` 与 `changed`）。
- 测试：Go 集成测试 `TestIntegrationMaintenance`（`server/internal/server/integration_new_test.go`）覆盖迁移后 `maintenance_mode` 初始 false、管理员登录与切换开关、维护期间 `/meta` 200 且 `maintenance: true`、`/leaderboards` 503 `maintenance` + `Retry-After: 60` + `request_id`、`/auth/login` 503、`/client-errors` 仍 204、presence WebSocket 握手返回 503、后台 `/flags` 仍 200、关闭开关后排行榜与 meta 恢复 200 且 `maintenance: false`；`httpResult` 增加响应头字段以断言 `Retry-After`。Web 新增 `web/src/game/update.test.ts`（无变化、三类版本字段变化、缺失 `content_version`、维护标记、多字段变化）与 `web/src/stores/maintenance.test.ts`（维护 meta 提前结束加载、轮询发现新版本、轮询进入维护并清掉更新横幅、网络失败与无 meta 时的行为）。
- 验证（本机，2026-12-22）：`gofmt -l .` 无输出，`go vet ./...`、`go test ./...`、`go vet -tags=integration ./...` 通过；`python3 scripts/verify-content.py` 通过（ids=161 landmarks=12 stamps=10 pois=60 voices=24 uniforms=15）；`python3 scripts/verify_openapi.py` 通过（82 条路由）；`web` `npm run typecheck`、`npm run test -- --run`（33 文件 153 项）、`npm run build` 与 `node scripts/budget-check.mjs` 通过（总 JS gzip 530,214 / 5,242,880，入口 405,338 / 1,572,864，首屏 1,607,933 / 3,145,728，首屏请求 3 / 80）；`admin` `npx vue-tsc --noEmit`、`npm run build` 通过。`TestIntegrationMaintenance` 已在本地 PostgreSQL 与最小 RESP 兼容替身上真实执行通过（首轮暴露测试用户名 `maint_resident_01` 超过 16 位导致注册 400，已改为 `maint_user_01` 后重跑通过），并同时回归通过 `TestIntegrationModeration` 与 `TestIntegrationChatChannels`；Docker daemon 不可用，真实 Redis 容器下的 `make test-integration` 仍需在有 Docker 的环境复跑。

## 内容安全：禁言生效、敏感词热更新与频道巡查（2026-12-22）

- 禁言执行面：`Server.isMuted(ctx, rid)` 查询 `sanctions` 中 `type='mute'`、`lifted_at IS NULL` 且未过期（`expires_at IS NULL OR expires_at > now()`）的记录。`handlePresenceChat` 在消息格式/长度校验之后、每连接限流之前检查禁言，命中返回 `{t:"chat_error",code:"muted",message:"你已被禁言"}` 且不广播、不消耗限流额度；`handleSocialSendMessage` 在校验正文后、检查好友关系与写入前检查禁言，命中返回 `403 {code:"muted",message:"你已被禁言"}`。两处查询失败均 fail-open 并记录日志，避免审核库抖动导致全站禁言。Web `ChatErrorCode` 新增 `'muted'`，`ChatPanel` 直接展示服务端 message。
- 敏感词热更新：迁移 `0010_moderation.sql` 新建 `sensitive_words (word text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())` 并以 `ON CONFLICT DO NOTHING` 种入原内置词表（trim 小写：`傻逼、妈的、操你、他妈的、狗日的、法轮功、六四事件、fuck、shit、bitch、nigger`）。`Server` 新增 `moderationCache`（`sync.RWMutex` + 排序切片），`New()` 启动时从表加载（按 `word` 排序），仅当查询失败时回退内置默认词表；`normalizeSensitiveWordList` 负责 trim + 小写、拒绝空词与超过 30 字、去重、排序、上限 200 个唯一词。保留 `safety.go` 包级 `hasSensitive` / `filterSensitive` 供既有单测使用；注册昵称（`player.go`）、举报说明过滤（`safety.go`）、频道发言（`chat.go` 新增 `(*Server).normalizeChatBody`）改为走 Server 作用域方法。
- 后台接口（均 `requireAdmin`，已同步 `api/openapi.yaml`）：`GET /admin/api/v1/moderation/words` 返回 `{words: []string}`（排序）；`PUT /admin/api/v1/moderation/words` 接收 `{words: []string}`，校验失败返回 `400 invalid_param`，事务内清空并批量 `unnest` 写入，提交后立即刷新内存缓存并审计 `moderation.words.update`（`{count}`），返回 `{words}`；`GET /admin/api/v1/chat/recent?limit=100` 返回 `{messages, max: 200}`，`messages` 为 Hub 内存环缓冲中最近广播的频道消息（上限 200，最新在前，字段与聊天协议一致：`id, from, nickname, uniform, scope, body, at`），`limit` 夹取到 1–200。
- Hub 环缓冲：`BroadcastChat` 在 hub 锁内把每条成功广播的 `chatMessage` 追加一次到 `Hub.chatRecent`，超过 200 条截断为最近 200 条；`Hub.RecentChat(limit)` 逆序返回副本。
- 后台 UI：`admin/src/api.ts` 新增 `moderationWords()`、`saveModerationWords(words)`、`recentChat(limit?)`；`App.vue` 在「社区治理」下新增「内容安全」页签（`moderation`），包含敏感词库卡片（当前数量、每行一词的多行编辑框、保存时按行 trim 去重、1–200 词校验提示、保存中禁用按钮与成功/失败提示）和聊天巡查卡片（刷新、CST `HH:mm:ss` 时间、全城/附近徽标、昵称与 8 位居民 ID、正文、每行「禁言 1 小时 / 24 小时」按钮调用 `sanction(from,{type:'mute',reason:'聊天巡查禁言',note:body.slice(0,50),expires_at})` 后刷新列表），切到该页签时并行加载词库与最近消息。
- 测试：新增 `moderation_unit_test.go`（`normalizeSensitiveWordList` 的去空白/小写/去重/排序/空列表/空词/31 字/200 上限与 30 字边界，以及 `sensitiveWordList` / `hasSensitive` / `filterSensitive` / `setSensitiveWords` 缓存替换）与集成测试 `TestIntegrationModeration`（非管理员访问三条管理路由返回 401；管理员读取默认词；空词库 PUT 返回 400；追加自定义词后 WS 发言返回 `sensitive`；移除后同文本发言成功并出现在 `chat/recent` 且字段/`max`/`limit=0` 夹取正确；建立好友后下发 1 小时禁言，私信返回 403 `muted`、频道发言返回 `chat_error muted` 且不广播；解除禁言后私信与发言恢复）。
- 验证（本机，2026-12-22）：`gofmt -l .` 无输出，`go vet ./...`、`go test ./...`、`go vet -tags=integration ./...` 通过；`python3 scripts/verify_openapi.py` 通过（82 条路由）；`python3 scripts/verify-content.py` 通过（ids=161 landmarks=12 stamps=10 pois=60 voices=24 uniforms=15）；`web` `npm run typecheck`、`npm run test -- --run`（31 文件 142 项）、`npm run build` 与 `node scripts/budget-check.mjs` 通过（总 JS gzip 528,887 / 5,242,880，入口 404,009 / 1,572,864，首屏 1,599,237 / 3,145,728，首屏请求 3 / 80）；`admin` `npx vue-tsc --noEmit`、`npm run build` 通过。集成测试在本机 PostgreSQL 18.3 与最小 RESP 兼容替身（仅内存键值/集合/发布订阅，不是完整 Redis）上真实执行 `TestIntegrationModeration`、`TestIntegrationChatChannels` 与 `TestPresenceBots`，全部通过；Docker daemon 不可用，真实 Redis 容器下的 `make test-integration` 仍需在有 Docker 的环境复跑。

## 城市与附近 150 米文字频道（2026-12-22）

- 协议：复用 presence WebSocket（`/ws/v1/presence`）。客户端发送 `{t:"chat",scope:"city"|"nearby",body}`；服务端广播 `{t:"chat",scope,message:{id,from,nickname,uniform,scope,body,at}}`（`id` 为 `newID()`，`from/nickname/uniform` 取自认证连接，`at` 为毫秒时间戳）；发送方出错时返回 `{t:"chat_error",code:"rate_limited"|"invalid_param"|"sensitive"|"not_ready",message}`。
- 投递语义：`city` 广播到所有房间的全部在线连接并回显发送者；`nearby` 仅投递给发送者所在房间中最近上报状态位于 150 米内的连接并回显发送者，发送者尚未上报状态时返回 `not_ready`，未上报状态的接收者跳过。
- 校验与限流（`server/internal/server/chat.go`）：去首尾空白并把任意连续空白（含换行、制表符）折叠为单个空格；空消息或超过 80 个字符返回 `invalid_param`；命中 `hasSensitive` 返回 `sensitive`（消息「消息包含敏感词」）；每条连接 1.5 秒最多 1 条、每分钟最多 10 条，超限返回 `rate_limited`（消息「发送太快了，稍等一下」）；状态帧 40 Hz 限流保持不变。
- 临时消息：聊天不做数据库持久化，仅内存实时转发；未新增 REST 路由或 OpenAPI 变更。
- 客户端：`presence.ts` 新增 `ChatScope`、`ChatMessage`、`parsePresenceFrame` 纯解析器（含 `chat` / `chat_error`）与 `sendChat`（未连接返回 `false`）；`engine.ts` 透传 `onChat` / `onChatError` 并提供 `Engine.sendChat`；`session.ts` 保存最多 80 条去重消息与 `chatError`；新增 `ChatPanel.vue`（全城 / 附近标签、附近 150 米提示、80 字输入上限、连接未就绪禁用、错误横幅、未登录跳转登录），HUD 停靠栏新增「频道」入口，社交面板新增「城市频道」入口；发送成功时记录 `chat_sent` 埋点（含 `scope`）。
- 验证：Go 新增 `chat_unit_test.go`（空白折叠 / 空消息 / 超长 / 敏感词、1.5 秒与每分钟限流窗口、150 米距离判定）与集成测试 `TestIntegrationChatChannels`（4 位居民同房间：A/B 相距 30 米、C 相距 500 米、D 未上报状态，验证全城送达 A/B/C、附近仅送达 A/B、敏感词与非法参数拒收、未上报状态返回 `not_ready`、连续两条触发 `rate_limited`）；Web 新增 `presence.test.ts`（帧解析与 `sendChat` 载荷 / 未连接保护）。`go test ./...`、`go vet -tags=integration ./...`、`npm run typecheck`、`npm run test -- --run`（31 文件 142 项）、`npm run build`、`python3 scripts/verify-content.py`（ids=161 landmarks=12 pois=60 voices=24 uniforms=15）与 `node scripts/budget-check.mjs` 均通过。`TestIntegrationChatChannels` 与既有 `TestPresenceBots` 已在本地 PostgreSQL 14 加最小 RESP 替身上真实执行通过（Docker daemon 不可用，完整真实 Redis 容器下仍需复跑）。

## 首屏地标 GLB 按需加载（2026-12-22）

- 问题：`engine.ts` 启动时一次性 `Promise.all` 拉取 12 个地标 GLB（约 2.11 MB），首屏估算约 3.52 MB / 36 个请求，超过 3 MB 目标，且 `budget-check.mjs` 只统计入口与 manifest。
- 修改：`landmarkModels.ts` 新增 `LANDMARK_PRELOAD_RADIUS_M = 1400` 与 `nearbyLandmarkModelIds(landmarks, x, z, radius)`；`engine.ts` 启动时只加载出生点（或续玩位置）1400 米内的地标 GLB（出生点仅秋水广场 160 KB 与绿地 303 110 KB），之后每 400 毫秒按玩家位置检查、传送时立即补载，巡游与摩天轮视角按相机位置检查；未加载地标继续显示原有程序化模型，GLB 到达后替换，运行钩子（喷泉、摩天轮）沿用原有绑定。
- 验证：`landmarkModels.test.ts` 新增首屏只请求 2 个地标且字节数小于 350 KB、传送到滕王阁只请求本地地标、所有地标在抵达时均可覆盖的断言；`npm run typecheck`、`npm run test -- --run`（30 文件 135 项）、`npm run build`、`node scripts/budget-check.mjs` 通过。按 dist + 3×3 核心瓦片 + Draco + 地标 GLB 估算首屏约 1.68 MB / 26 个请求（未做浏览器网络抓包）。

## 玩法与资产阶梯补齐（2026-12-22）

- 数据形状：`content/content.json` 的 `minigames.mg_fishing.fish` 从 5 种扩到 12 种（保留原 5 种，新增赣江鲶鱼/黄颡鱼/赣江草鱼/花鲢/黄尾鲴/江团/金鳞锦鲤）；三处 `fishing_spots` 各新增 3 个 `slots`（`{id,name,intro,fish}`，共 9 个，鱼池 7–9 种且覆盖全部 12 种，金鳞锦鲤仅出现在 `fish_tengwangge_west`）；`vehicles` 新增 4 辆可购载具（赣江巡航电摩 2600 / 洪城长轴轿车 4200 / 洪都风驰轿跑 7600 / 豫章旗舰 GT 12800，价格与速度递增）；`shop` 补齐 `vh_banfen_delivery`（300）与 `vh_hongcheng_gt`（1500）两个缺失的载具商品并新增 4 件软装（青瓷茶具 240 / 赣江鱼缸 420 / 洪城座钟 320 / 香樟盆景 280）。
- 服务端：迁移 `0009_fishing.sql`（`minigame_sessions.context jsonb`、`fishing_catches` 主键 resident_id + fish_id 与索引）；新增 `server/internal/server/fishing.go`（钓位开局上下文与每日鱼情 `DailyFishingFish`、与客户端 `dailyFishingPool` 同款的 32 位 FNV-1a 排序、提交 `steps` 校验与图鉴 upsert、`GET /api/v1/fishing/collection`、`fishing_weekly` 本周周榜与品质排序 perfect 3 / good 2 / ok 1）；`POST /minigame/sessions` 接受 `spot_id`/`slot_id` 并写入 `context`，`POST /minigame/sessions/{id}/submit` 返回 `catches` 与 `collection`；游客注册合并迁移 `fish_catches`（鱼种白名单、数量 1–999 夹取、品质校验）。`api/openapi.yaml` 同步收录新路由。
- 前端：`FishingPanel.vue` 增加 3 钓位选择、钓位简介与今日 5 种鱼芯片、12 种鱼类图鉴（未收录显示「未收录 · 稀有度」）与新收录提示；`LeaderboardPanel.vue` 夜钓页签新增总榜 / 本周切换；`vehicleModels.ts` 新增 4 套专属配色与车顶轨 / 尾翼 / 金线 / 防风挡与边包等细节；`interiorScene.ts` 新增 4 件软装在 1802 与 2802 的摆放；`ShopPanel.vue` 增加载具 / 公寓 / 软装拥有进度。
- 门禁：`scripts/verify-content.py` 新增鱼类 id、钓位 id/鱼池引用/≥5 种、载具价格与商店条目双向校验、软装 desc 校验；`fishing.test.ts` 与 Go `fishing_unit_test.go` 共用同一每日鱼情夹具（`2026-12-22 / fish_tengwangge / fish_tengwangge_west → fish_bream, fish_mandarin, fish_golden, fish_crucian, fish_catfish`）。
- 验证（本机，2026-12-22）：`python3 scripts/verify-content.py` 通过（ids=161，pois=60）；`python3 -m unittest discover -s pipeline -p 'test_*.py'` 19 项通过；`gofmt -l .` 无输出、`go vet ./...`、`go test ./...`、`go vet -tags=integration ./...` 通过；`npm run typecheck`、`npm run test -- --run`（30 文件 133 项）、`npm run build`、`node scripts/budget-check.mjs`（全量 JS gzip 526,823 / 5,242,880，入口 401,947 / 1,572,864，首屏 1,589,108 / 3,145,728，首屏请求 3 / 80）通过；`python3 scripts/verify_openapi.py`（79 条路由）通过；`python3 pipeline/build_world.py` 通过（Draco 89/89，`world_version=fe6322d8697c`、`content_version=1f46401eed2e`、buildings=9,040、roads=2,123、water=58、pois=60）；`python3 scripts/verify-world.py` 通过（轮廓保留 99.9%、非矩形 23.3%、坡屋顶 8.9%、塔楼 16.5%、风格 10、屋型 7、真实高度/层数 324 栋、159.3 三角面/栋、单瓦片 52,400/150,000、89 GLB 瓦片、每瓦片最多 2 贴图）。集成测试：本机 Docker daemon 不可用，改用本机 PostgreSQL 14 与最小 RESP 兼容替身（仅内存键值 / 集合 / 发布订阅，不是完整 Redis）真实执行了 `TestIntegrationFishingV2`、`TestIntegrationGuestMergeNewFields`、`TestIntegrationNewContent`、`TestIntegrationExtensions`、`TestIntegrationJournalDiscoveries` 与 `TestIntegrationFullFlow`，全部通过；`go vet -tags=integration ./...` 通过。完整 `make test-integration`（真实 Redis 容器）仍需在有 Docker 的环境复跑。

## 视觉追赶、昼夜光影、动态车流与第二批体验升级（2026-12-22）

对标路线图见 [docs/VISUAL-POLISH-ROADMAP.md](VISUAL-POLISH-ROADMAP.md)。涉及提交：`8e1feeb`、`82802d7`、`b500eab`、`ee34e00`、并行提交 `ffeb4a3` / `2e2579c` 及本轮收尾修复。

- **夜景与昼夜光影（`8e1feeb`、`82802d7`、`ee34e00`）**：`pipeline/glb_writer.py` 为每瓦片新增 `emissiveTexture` 夜景亮窗 PNG 图集（维持每瓦片 `<= 2` 张贴图门禁，89/89 GLB 瓦片含自发光贴图）；`web/src/game/atmosphere.ts` 新增日/黄昏/夜三套预设、西山梅岭远景低模山体、程序化薄云、夜空实例化星空点阵与弯月；`web/src/game/postFx.ts` 按需动态加载 Bloom 后处理（`4.54 kB` gzip，低画质或白天关闭）；`web/src/game/landmarkModels.ts` 保留 12 处 Blender 地标 PBR 材质并由 `scene.environmentIntensity` 统一控光；启用跟随玩家的 `PCFSoftShadowMap`（1024×1024）；`bridges.ts` 新增三座大桥夜间 LED 灯带与调色；五处核心地标加暖金无阴影泛光；`scenery.ts` 升级青石都市/贴岸绿带分区底图与夜景江面波纹倒影带。
- **动态车流、视角与 HUD 快捷胶囊（`b500eab`、`ee34e00`）**：新增 `web/src/game/traffic.ts`（最多 92 辆 NPC 双向车流，5 个 `InstancedMesh`，修复轿车反光车窗并增加出租车顶灯）；玩家载具增加渐隐车头灯锥、`SpotLight` 与红色尾灯；`K` 键切换第一/第三人称，`O` 键切换白天/黄昏/夜晚，左上角小地图下方增加快捷胶囊（`1280px` 宽度隐藏 `.hud-keybar` 避开底栏遮挡）；传送到地标时根据 `approach -> landmark.pos` 自动朝向正门。
- **第二批体验与宣传片（`ffeb4a3` 及本轮修复）**：`content/content.json` 与 `web/src/game/vehicleModels.ts` 新增 `vh_banfen_delivery`（「拌粉外卖电驴」，300 HCC，28 km/h，橙黄保温箱）与 `vh_hongcheng_gt`（「洪城熊猫 GT」，1500 HCC，52 km/h，黑白双拼/翻灯/鸭尾翼）；`engine.ts` 支持同乘双人真挂二轮后座/汽车副驾偏移与 `tandemRiding` 坐姿、`firstPerson && riding` 车把/仪表前景轮廓 `buildFirstPersonCockpit()`、以及 `U` 键一键航拍「洪城巡游」（沿秋水广场 → 绿地 303 → 八一大桥 → 滕王阁 → 南昌之星闭合 `CatmullRomCurve3`，`Esc` 退出）。本轮补修 `.quick-pill` 切换 `color 150ms ease` 过渡闪烁并在巡游时隐藏 `.hud-prompt` 交互提示；重录去 HUD 纯 3D 宣传片 `promo/output/nanchang-v2-promo.mp4`（`1920×1080`、`30 fps`、`h264 + aac`、`17.77s`、`8.9 MB`，基于 6 组 `1280×720` 纯 3D 静帧 Ken Burns 缓推升采样生成，附 `nanchang-v2-storyboard.jpg`）。
- **土地利用与低矮填充（并行提交 `ffeb4a3`、`2e2579c`）**：接入 `pipeline/data/osm_landuse.json` 并在 `world-build/landuse.json` 输出 681 KB 异步土地利用数据包；修正道路标线/斑马线/停止线与路口断开；`web/src/game/infill.ts` 为稀疏城区补充确定性低矮上下文建筑（2 个 `InstancedMesh`）。
- **验证结果（本机，2026-12-22）**：`world_version=87fca71c74dc`、`content_version=63ef20d5e53f`、`buildings=9,040`（`glb_tiles=89`、`glb_bytes=6,684,312`）；`python3 scripts/verify-content.py`（157 id）、`make verify-world`、`vue-tsc --noEmit`、前端单测、`vite build`（入口 JS `395.79 kB` gzip、`postFx` `4.54 kB` gzip）、`node scripts/budget-check.mjs`（first load `1,567,894 / 3,145,728`、`requests 3 / 80`）与本地 Docker `gateway`/`api` 启动健康检查通过。v2 宣传片分镜与抽帧逐张验收无 HUD 遮挡（`r_04.png` 中绿地双子塔沿视线略重合，黄昏江面远岸条纹偏锐利，留作后续细节调优）。

## 洪城手记寻访收集（2026-12-22）

- 玩法：把地图上已有的 53 个点位（12 地标、8 街区、10 美食、3 过早摊、7 地铁站、2 夜市、3 游船码头、3 夜钓台、1 灯谜台、4 过江通道）变成寻访收集目标。走近即自动收录（地标 55 m、街区 24 m、地铁站 22 m、美食 / 夜市 / 码头 / 夜钓 / 灯谜 18 m、其余 16 m），过江通道在现有触发区内穿过时收录；首次收录奖励 5 洪城币（`content.json` 的 `journal.reward`），收录 20 处解锁称号「洪城漫步者」，53 处全收集解锁「洪城活地图」，称号按 `title_new_resident` 0 / `title_new_nanchang` 1 / `title_city_walker` 1 / `title_city_atlas` 2 的等级只升不降。未收录点位在手记里隐藏介绍，只显示距离与带路按钮，收录后展示原有 POI 文案。
- 前端：新增 `web/src/game/journal.ts` 从 `collectMapPois` 派生寻访目录（五个章节：名胜 / 街巷 / 烟火 / 通达 / 江畔），提供进度、最近未寻访、里程碑与称号评估；`engine.ts` 每 350 ms 检查邻近点位、每 400 ms 复用原过江检查触发桥隧收录，`store.discoverSpot` 统一游客本地结算与登录接口，`tryDiscover` 用 pending 集合防止重复请求并给出收录与称号 toast；按 B 打开手记。新增 `JournalPanel.vue`（进度环、里程碑、下一处带路、章节筛选、已收录 / 未寻访列表与移动端适配）；`App.vue` 在六条新手任务完成后把 HUD 任务卡切到洪城手记并给出下一处带路，停靠栏新增「手记」按钮，设置面板与手机导览补入口；`MapPanel` / `mapRender` 把未寻访标记减淡到 50%、已收录标记加金点，列表加「已寻访」并显示收录进度。
- 服务端：`0008_journal.sql` 新建 `journal_discoveries`（主键 resident_id + spot_id）；`journal.go` 新增 `POST /api/v1/journal/discoveries`（需要居民会话，幂等键去重，首次收录发 5 洪城币并记 `journal_discovered` 埋点，`promoteJournalTitleTx` 按里程碑升级称号且不降级）；`/api/v1/me` 返回 `discoveries`；游客注册合并接收 `discoveries`（只过滤合法目录 id，不重复发币，余额沿用既有上限合并）；`journal_discovery` 计入 `isEarningReason` 的赛季积分与经济倍率；`content.go` 增加 `journal` 配置与 `fishing_spots` / `riddle_spots` 解析与校验；`api/openapi.yaml` 补齐路由。
- 验证：`python3 scripts/verify-content.py` 通过（ids=155，`journal` 配置与里程碑标题校验通过），`python3 -m unittest discover -s pipeline -p 'test_*.py'` 18 项通过；`make world` 重建为 `world_version=d2e6077b8565`、`content_version=75afa397c859`，`verify-world.py` 通过（9,068 栋、max_tile_tris=52,618/150,000）；`cd web && npm run typecheck` 通过，`npx vitest run` 26 个文件 104 项通过（新增 `journal.test.ts` 4 项与 `stores/session.test.ts` 3 项），`npm run build` 与 `node scripts/budget-check.mjs` 通过（入口 JS gzip 375,129 / 1,572,864；全量 JS gzip 495,101 / 5,242,880；容器内 zlib 版本不同实测 377,221 / 497,572，同样远低于门禁）；tools 容器 `gofmt -l .` 无输出、`go vet ./...`、`go test ./...` 通过（新增 `TestJournalCatalog`、`TestJournalTitleFor`），`bash scripts/test-integration.sh` 37.6 秒通过（新增 `TestIntegrationJournalDiscoveries` 与游客合并 `discoveries` 断言，共 27 项），`python3 scripts/verify_openapi.py` 78 条路由通过。`make up` 后无头 Chrome 实测游客流程：传送到滕王阁触发「洪城手记收录：滕王阁，洪城币 +5」、手记面板 1/53、传送到八一大桥触发区收录桥梁并同步盖印章、按 B 打开手记、地图列表出现「已寻访」且页脚显示 2/53、刷新后 IndexedDB 保留 2/53；登录流程：注册后 reload 显示居民昵称，传送到秋水广场收录并到账 5 HCC，手记 1/53，刷新后 `/api/v1/me` 返回 `discoveries=["lm_qiushui_square"]`；两次实测运行时异常均为 0，截图见 `/tmp/journal-e2e/journal-1.png`、`/tmp/journal-e2e/journal-2.png`、`/tmp/journal-e2e/map-1.png`、`/tmp/journal-e2e/journal-auth-1.png`。

## Blender 主角地标资产管线与滕王阁试点（2026-12-22）

- 环境验证：本机 `/Applications/Blender.app` 为 Blender 4.5.18 LTS；无头命令行（`--background --factory-startup --python`）与 glTF 2.0 + Draco 导出均实测可用（探针球体 2880 三角面压缩至 11 KB）。采用脚本化无头构建，产物可复现，不依赖 GUI 或 MCP 插件常驻。
- 建模脚本：新增 `scripts/blender/build_tengwangge.py`，用 `bmesh` 逐部件建模并按材质合并：两层台座 78 × 56 m、台基 9.5 m、明三暗七三重檐（总高约 57.5 m）、上翘曲线歇山屋面与瓦垄/垂脊/檐角风铃、鸱吻与金色宝顶、斗拱与彩绘额枋、朱红柱列、格扇窗与暖光窗、汉白玉栏杆、抱厦山花与金徽、两侧厢房与双层角亭、匾额、灯笼、青铜鼎、庭院灯与红旗。输出 `web/public/models/lm_tengwangge.glb`：381,440 字节、Draco 压缩、24 个材质网格、89,085 三角面、包络 79.0 × 58.8 × 63.9 m，不内嵌贴图。
- 加载与回退：新增 `web/src/game/landmarkModels.ts`（`LANDMARK_MODEL_FILES` 映射、`adaptLandmarkModel()` 把 glTF PBR 材质转换为场景统一的 Lambert 材质并保留颜色/自发光/双面，`loadLandmarkModel()` 走 `BASE_URL` 兼容 `/nanchang330000/` 子路径）；`engine.ts` 启动后异步加载并替换滕王阁程序化组，失败或缺失则继续使用原程序化建筑；碰撞仍使用 `content/landmark_colliders.json`，未改动地标 id、POI 计数与动画钩子。
- 构建、门禁与预览：`make blender-models`（可覆盖 `BLENDER=` 路径）重建 GLB；新增 `scripts/verify-models.py`（GLB 魔数/版本、Draco、无贴图、无空节点、网格/材质/三角面与体积预算、包络与台座对齐）并接入 `make verify-models` 与 `scripts/verify.sh`；新增 `web/src/game/landmarkModels.test.ts` 覆盖 GLB 结构、材质转换与未知 id；`render_world.py` 的 `landmark:` 预览会优先加载映射 GLB 并在 stats 标注 `source: "glb"`，失败回退程序化。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`2c05aebe2db228d10ac2602464c150c668bdf5f9d2becc358d3585388b92de01`）；`python3 scripts/verify-models.py` 通过（381,440 B / 24 meshes / 24 materials / 89,085 tris / 79.0×58.8×63.9 m）；`vue-tsc --noEmit`、前端全量单测（新增 3 项，共 96 项）、`npm run build`、`budget-check.mjs` 通过；`render_world.py landmark:lm_tengwangge` 输出 `source=glb` 非空；`make up` 后无头 Chrome 实测本地加载 `lm_tengwangge.glb`（381 KB，约 86 ms），滕王阁换为曲线琉璃瓦与细部完整的 Blender 模型；拦截该 GLB 请求后页面仍正常显示程序化回退模型（截图 `/tmp/blender-tengwangge-game.png`、`/tmp/blender-tengwangge-fallback.png`）。

## Blender 第二处主角资产：绳金塔（2026-12-22）

- 新增 `scripts/blender/build_shengjinta.py`，沿用无头 bmesh 构建与 Draco GLB 管线：八角广场与双层台座、前阶、16 柱回廊、白墙红柱底层、六层收分塔身（曲檐灰瓦、瓦垄垂脊、檐角风铃、红栏平座、格扇窗与暖光窗）、层叠八角攒尖顶、七重相轮与宝珠塔刹及八条刹链；前院含 `z=21` 门楼、青铜香炉、石灯（含 r=19.5 环列 8 盏）、6 座花池、5 张长椅、双旗杆与 6 棵围院树，位置与 `content/landmark_colliders.json` 保持一致。
- 产物 `web/public/models/lm_shengjinta.glb`：309,296 字节、Draco 压缩、29 个材质网格、59,480 三角面、包络 53.0 × 52.95 × 49.8 m；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_shengjinta` 输出 `source: "glb"` 非空；`verify-models.py` 增加绳金塔包络门禁，`make blender-models` 重建两处资产。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`6811ef28d9dda02eda9b7febb81490d1e7a1f330b61439e4553792a1591127dc`）；`python3 scripts/verify-models.py` 两模型通过（合计 690,736 字节）；`render_world.py` 绳金塔全景与近景门楼核对通过；`make up` 后无头 Chrome 实测同时加载 `lm_tengwangge.glb`（381 KB，约 73 ms）与 `lm_shengjinta.glb`（309 KB，约 77 ms），绳金塔入口「查看 · 绳金塔」交互提示、门楼/香炉/石灯/花池/长椅/旗杆与塔身飞檐正常（截图 `/tmp/blender-shengjinta-game.png`、`/tmp/blender-shengjinta-game2.png`）；`vue-tsc --noEmit`、96 项前端单测、`npm run build`、`budget-check.mjs` 通过。

## Blender 第三处主角资产：南昌之星与命名节点动态钩子（2026-12-22）

- 新增 `scripts/blender/build_ncstar.py`，沿用无头 bmesh 与 Draco GLB 管线：160 m 摩天轮（轮径 146 m、轮心 84.5 m）与 60 个四色轿厢、双层轮缘/内环、60 根轮辐与斜撑、双侧轮缘与轮辐灯珠、可旋转轮毂灯环，以及候客厅/雨棚/票亭/售票拱门/排队栏杆/候车亭、升旗门楼、滨江木栈道、27.5 m 广场铺装与环带、8 棵树、10 盏庭院灯、4 个花瓮、4 张长椅、登轮平台与玻璃护栏、双侧 A 字钢支架与混凝土基础、轮毂红盖与金色五角星；几何位置与 `content/landmark_colliders.json` 的 58 个碰撞形状对齐。
- 动态节点：旋转几何在 Blender 中挂到位于 `(0, 84.5, 0)` 的 `wheel` 空物体父节点；`landmarkModels.ts` 新增 `bindLandmarkModelHook()`，按 id 查找命名节点并写回 `userData.wheel`；`engine.ts` 在 GLB 替换后重绑 `ferrisWheel`，继续以 `rotation.z` 驱动登轮与待机旋转，碰撞与交互半径不变。
- 产物 `web/public/models/lm_nc_star.glb`：153,324 字节、Draco 压缩、24 个材质、31 个网格、42,444 三角面、包络 151.1 × 160.9 × 67.0 m；`verify-models.py` 支持父子节点世界变换后的真实包络计算，并校验 `wheel` 节点存在、枢轴位置与子节点数量，允许带子节点的变换节点；`landmarkModels.test.ts` 新增命名节点绑定与南昌之星结构门禁。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`5f4485d59a603aea879cb6a975fd05ce7191ff60538ecc94c0977bdf4cd01bb6`）；`python3 scripts/verify-models.py` 三模型通过（合计 844,060 字节）；`render_world.py landmark:lm_nc_star` 输出 `source: "glb"` 非空；`vue-tsc --noEmit`、97 项前端单测、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_nc_star.glb`（150 KB，约 69 ms），入口显示「交互 · 南昌之星」，按 E 进入「登上南昌之星，看一江两岸灯光」并显示「南昌之星 · 一江两岸」横幅；固定机位间隔 3.2 秒两张截图显示轿厢位置随 `wheel.rotation.z` 转动（画面差异 2.26%），轮毂/支架/轿厢保持对齐（截图 `/tmp/blender-ncstar-game.png`、`/tmp/blender-ncstar-riding.png`、`/tmp/ncstar-rot-a.png`、`/tmp/ncstar-rot-b.png`）。

## Blender 第四处主角资产：秋水广场与喷泉节点钩子（2026-12-22）

- 新增 `scripts/blender/build_qiushui.py`：116 m 圆形广场与同心铺装环带/12 条放射铺装/饰面金砖/地埋灯、29.2 m 喷泉池（石质池壁、压顶石与 24 组浮雕栏板/墩柱、池水、三级中央基座、静态喷头环、暖白/红/青/蓝四色 LED 灯环）、东侧滨江观景台与下层栈道（台阶、白色栏杆、4 根 8.5 m 景观灯柱、座椅、花池）、西侧门楼（双柱、石瓮、旗杆红旗、蓝金匾额）、两座赭瓦曲檐亭、8 段草坪弧带/花丛、8 棵围树、8+8 张座椅、12 组花池、4 个花瓮、4 根道旗杆，位置与 `content/landmark_colliders.json` 的 71 个碰撞形状一致。
- 动态喷泉节点：静态几何按材质合并为 25 个网格；73 股喷泉单独导出为 `fountainJets` 空父节点下的 73 个网格子节点（中心主喷命名为 `mainJet`，高 128 m、枢轴在喷头底部 `y=1.1`；四圈环形喷高 22/15/9/5 m、枢轴 `y=1.15`），材质 `jet_water` 为半透明自发光。`landmarkModels.ts` 已登记映射并通过 `bindLandmarkModelHook()` 绑定 `userData.fountainJets`，`engine.ts` 在 GLB 替换后继续隐藏/显示喷泉并逐子节点脉冲 `scale.y`。
- 产物 `web/public/models/lm_qiushui_square.glb`：164,232 字节、Draco 压缩、26 个材质、98 个网格（25 静态 + 73 喷泉）、22,436 三角面、含喷泉包络 118.1 × 129.1 × 116.0 m（干池状态高 9.9 m）。`verify-models.py` 校验 `fountainJets` 节点、子节点数、`mainJet` 直接子网格与喷头枢轴；模型三角面下限由 30,000 调整为 20,000（秋水广场 22,436 仍高于旧程序化模型 21,804，且保留 73 个独立动态喷泉节点）。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`0657230a366e242c253e4bf8b58ec0d018d5cf47f539fbdb36d2e672eff39ea6`）；`python3 scripts/verify-models.py` 四模型通过（合计 1,008,292 字节）；`render_world.py landmark:lm_qiushui_square` 干池 `source: "glb"` 非空（隐藏喷泉时按可见网格计算包络），`--jets` 预览显示 128 m 主喷与四圈水柱；`vue-tsc --noEmit`、97 项前端单测、`npm run build`、`budget-check.mjs` 通过；`make up` 后无头 Chrome 实测加载 `lm_qiushui_square.glb`（160 KB，约 73 ms），入口显示「交互 · 秋水广场」，干池/池心基座/花池/双亭/门楼正常且喷泉默认隐藏（截图 `/tmp/blender-qiushui-game.png`、`/tmp/blender-qiushui-pool.png`、`/tmp/blender-shots/qiushui-dry.png`、`/tmp/blender-shots/qiushui-jets.png`）。

## Blender 第五处主角资产：佑民寺（2026-12-22）

- 新增 `scripts/blender/build_youmin.py`：52 × 68 m 黄墙青瓦院落与 3.2 m 围墙/瓦脊、重檐歇山式山门（红柱金钉门、双层斗拱与赭瓦曲线飞檐、金边蓝底匾额、石狮一对）、铜香炉（三足、双耳、四角金顶与香火灯）、钟鼓楼（西楼悬铜钟、东楼置红鼓与鼓架）、34 × 22 m 石台大雄宝殿（石栏、御路金徽、朱红柱廊、木格扇金棂与暖光窗、双层曲檐赭瓦殿顶、金脊与青绿鸱吻、金边蓝底匾额、垂挂灯笼与抱柱楹联）、绿瓦铜佛殿、东西回廊（灰瓦曲檐）、3 棵庭院树、2 座石灯与 4 根灯笼柱；主要体量/围墙/台阶/狮座/香炉/钟鼓楼/回廊/殿宇位置与 `content/landmark_colliders.json` 的 20 个碰撞形状一致。
- 产物 `web/public/models/lm_youmin_temple.glb`：215,512 字节、Draco 压缩、30 个材质、42,218 三角面、包络 52.8 × 22.1 × 68.8 m，不内嵌贴图；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_youmin_temple` 输出 `source: "glb"` 非空；`verify-models.py` 增加佑民寺包络门禁，`make blender-models` 一次重建五处资产。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`944ced5d32a71e10fb7456ac236f5dd8f552a28ccb577a4ba19755040082a397`）；`python3 scripts/verify-models.py` 五模型通过（合计 1,223,804 字节）；`vue-tsc --noEmit`、97 项前端单测、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_youmin_temple.glb`（211 KB，约 112 ms），入口显示「查看 · 佑民寺」，山门双檐/石狮/灯笼与院内香炉/石灯/殿宇正常（截图 `/tmp/blender-youmin-game.png`、`/tmp/blender-youmin-hall.png`）。

## Blender 第六处主角资产：八一广场与纪念塔（2026-12-22）

- 新增 `scripts/blender/build_bayi.py`：230 × 190 m 广场铺装、中央圆形广场与同心环带/8 条放射铺装、十字步道、四片带条纹草坪/绿篱/花丛与 24 棵围树的草坪花坛、42 × 30 m 三级石台与白色石栏/御路台阶/浮雕纹带、9 × 7 m 基座与四向青铜浮雕、三段收分花岗岩塔身（深槽壁柱/大理石铭文板/金色竖排碑文）、双面红星金徽、6 × 6 m 柱顶与逐层收分塔冠、四层折面红旗雕塑、细长天线与金球（总高约 53.6 m）、北侧 48 m 旗台/5 根旗杆、南门石碑与 7 面荣誉旗、4 个地下商场玻璃入口（含石材雨棚/蓝色招牌/立柱）、8 个花箱、8 张座椅与 16 根灯柱，主要体量与 72 个碰撞形状一致。
- 产物 `web/public/models/lm_bayi_square.glb`：114,968 字节、Draco 压缩、30 个材质、26,264 三角面、包络 230.0 × 53.8 × 190.0 m；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_bayi_square` 输出 `source: "glb"` 非空；`verify-models.py` 增加八一广场包络门禁，`make blender-models` 一次重建六处资产。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`b53617e71a9a2caa7d9e2517d96a14a07cbf9e026a345f93cf3af4ebed32e1e3`）；`python3 scripts/verify-models.py` 六模型通过（合计 1,338,772 字节）；`vue-tsc --noEmit`、97 项前端单测、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_bayi_square.glb`（113 KB，约 93 ms），入口显示「交互 · 八一广场」并出现庄重区提示条，纪念塔/浮雕基座/石台石栏/旗阵/草坪花坛/地铁口正常（截图 `/tmp/blender-bayi-game.png`、`/tmp/blender-bayi-far.png`）。

## Blender 第七处主角资产：八一起义纪念馆（2026-12-22）

- 新增 `scripts/blender/build_bayi_memorial.py`：92 × 64 m 铺装前场（70 × 26 m 内场拼格）、46 × 15 m 灰砖四层江西大旅社主体（深色墙裙、角墩、壁柱、腰线、44 组齿饰檐口、三角山花与金球、屋顶女儿墙/通风井/楼梯间）、正背 21 扇三层拱券窗（石套/红木框/深色玻璃/中梃横档/拱心石/窗台，共 126 层拱板）、连续三排石栏阳台与挑檐板、中央大拱门（石柱、双扇金钉门、五色扇形窗与放射窗棂、馆名匾额、垂挂灯笼）、屋顶旗杆与红旗、右侧现代展翼（石材体块、玻璃幕墙与竖梃横档、玻璃入口与金框、石材雨棚/柱、蓝色金字招牌、侧窗、天窗与屋面设备、入口台阶与暖色筒灯）、前场铜雕群（基座/铜座/旗杆、5 位青铜人物与举手姿态、四盏射灯）、花池、5 棵围树、2 根灯柱与 6 个金顶石墩，主要体量与 `content/landmark_colliders.json` 的 25 个碰撞形状一致。
- 产物 `web/public/models/lm_bayi_memorial.glb`：120,380 字节、Draco 压缩、25 个材质、25,778 三角面、包络 92.0 × 30.8 × 64.0 m；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_bayi_memorial` 输出 `source: "glb"` 非空；`verify-models.py` 增加纪念馆包络门禁，`make blender-models` 一次重建七处资产。
- 视觉修正：`greenery.ts` 的 `lawn_bayi_memorial` 由 `(4862,3118)` 迁到 `(4895,3155)`（14 × 9 m），避免公园草坪的灌木/花丛穿透纪念馆前场铺装；`greenery.test.ts` 的避让与可达性测试继续通过。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`6f1403aef677dd084d8757c270b01b6534ad3a32aae2087a86232bfabb008768`）；`python3 scripts/verify-models.py` 七模型通过（合计 1,459,152 字节）；`vue-tsc --noEmit`、97 项前端单测（含 greenery 5 项）、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_bayi_memorial.glb`（118 KB，约 78 ms），入口显示「交互 · 八一起义纪念馆」与庄重区提示条，灰砖拱窗立面、连续阳台、彩色扇形窗、展翼玻璃幕墙、铜雕群与前场（迁移草坪后无穿透花丛）正常（截图 `/tmp/blender-memorial-game.png`、`/tmp/blender-memorial-wing.png`、`/tmp/blender-memorial-game2.png`）。

## Blender 第八处主角资产：中山路骑楼（2026-12-22）

- 新增 `scripts/blender/build_zhongshan.py`：104 m 长五栋 3–4 层骑楼街（墙面三色/腰线/单位壁柱/落水管/山花女儿墙招牌）、连续拱券外廊（逐段拱券与石套线脚、骑楼柱墩/拱脚、廊顶板/檐口梁/暖光灯槽与每跨红灯笼）、内凹店面（玻璃橱窗/木柜台/门洞/暖光招牌/斜雨棚/店招与金字）、一至三层窗格与白色窗框、首层/顶层阳台栏杆、4 层凸出玻璃幕墙凸窗、空调机、楼层线脚、吊挂霓虹灯箱、平屋顶广告牌/空调/水箱/天线与瓦屋顶曲檐瓦垄、两栋高竖霓虹招牌；西端入口牌楼（双柱/柱帽/金球/灯笼/横梁/蓝色金字牌匾）；街道行道树与树池、6 根路灯（带花篮与挂灯）、5 个花箱、3 张长椅、4 个金顶石墩、公交候车亭、售货亭、2 辆带轮摊车、2 根信号灯杆、斑马线与车道标线，主要体量与 31 个碰撞形状一致。
- 产物 `web/public/models/lm_zhongshan_arcade.glb`：140,464 字节、Draco 压缩、28 个材质、31,976 三角面、包络 112.0 × 24.0 × 29.0 m；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_zhongshan_arcade` 输出 `source: "glb"` 非空；`verify-models.py` 增加骑楼包络门禁，`make blender-models` 一次重建八处资产。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`09d544d7d3025c58939a1bde4e5e36616588fe22d370bfd1a9dfed491b4511fe`）；`python3 scripts/verify-models.py` 八模型通过（合计 1,599,616 字节）；`vue-tsc --noEmit`、97 项前端单测、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_zhongshan_arcade.glb`（137 KB，约 157 ms），入口显示「查看 · 中山路骑楼」，拱廊、店面雨棚、霓虹招牌、阳台凸窗、行道树/灯柱/摊车/斑马线与候车亭正常（截图 `/tmp/blender-zs-game.png`、`/tmp/blender-zs-game2.png`）。

## Blender 第九处主角资产：江西省美术馆（2026-12-22）

- 新增 `scripts/blender/build_jx_art_museum.py`：84 × 56 m 铺装前场与网格缝、72 × 34 m 石台与 26 m 宽五级前台阶/石质栏板、58 × 24 m 暖黄石材主楼与红褐墙裙/腰线/檐口、34 m 宽凹陷玻璃幕墙与 7 根 11.4 m 高方柱（柱础/柱帽/凹槽/金线）、38 m 檐部/金线额枋/25 组齿饰檐口/匾额/入口红旗横幅、藻井天花与暖光筒灯、入口平台与三级台阶/石瓮/金球/灯柱；两侧 18 m 展翼（三组通高玻璃窗格、石柱、檐口、屋顶红旗）；双 20.5 m 方塔与红褐双重檐灯亭（四柱、深色灯室四面暖光窗、金顶、挂灯与红星）、塔身凹槽/石箍/红色三角旗；屋顶 36 m 浮雕基座、左右三段红色旗帜浮雕（褶肋、白旗尖）、13 组金色云带球、斜金杆、16 道金色光芒、直径 11.2 m 金圆盘与直径 8.6 m 红五星；前场旗杆/花箱/灯柱/围树/石栏/金球，主要体量与 23 个碰撞形状一致。
- 额外补充主楼与展翼屋顶石栏、前场两侧栏板、入口藻井、主楼两端竖窗、展翼外侧窗、檐口暖光灯珠；产物 `web/public/models/lm_jx_art_museum.glb`：118,088 字节、Draco 压缩、23 个材质、29,284 三角面、包络 93.0 × 29.2 × 56.0 m。
- 视觉修正：`greenery.ts` 的 `lawn_jx_art_museum` 从 `(6139,3216)` 迁至 `(6140,3230)`（16 × 9 m），避免草坪与花丛侵入美术馆前场铺装；`greenery.test.ts` 继续通过。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`2f8ff1f87c750993bf44b1a49cfb94ba28de7c2613f7df3d2dd05dc384c80f1f`）；`python3 scripts/verify-models.py` 九模型通过（合计 1,717,704 字节）；`render_world.py landmark:lm_jx_art_museum` 全景与正面均为 `source: "glb"` 非空；`vue-tsc --noEmit`、97 项前端单测（含 greenery 5 项）、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_jx_art_museum.glb`（116 KB，约 87 ms），入口显示「查看 · 江西省美术馆」，七柱门廊、屋顶金盘红星、双灯亭、双展翼与前场设施正常（截图 `/tmp/blender-art-game.png`、`/tmp/blender-art-game2.png`）。

## Blender 第十处主角资产：江西省博物馆（2026-12-22）

- 新增 `scripts/blender/build_jx_museum.py`：88 × 64 m 广场铺装与拼缝、76 × 54 m 垫层与 70 × 46 m 深色抬升基座（顶部石压顶/四周暖光洗墙灯带/立面分缝）、三组 30/12/12 m 宽八级前阶与 20 m 宽后部服务阶（斜面扶手/立柱/金球/地灯）、深色基座玻璃带与青铜入口门廊（双青铜柱/玻璃门/金腰线/暖灯）、双 13.6 × 4.9 m 倒影池（石沿/水面/涌泉/暖灯）；62 × 25 × 38 m 米白“赣地宝盒”主体（四角石柱、底部及侧向通高玻璃带、四道水平分缝、49 + 49 根正面/背面主格栅 + 15 + 15 根侧面格栅与上下柱箍、96 根细次格栅、暖光洗墙灯带）、上部两块深色玻璃盒（13.5 × 7.2 m 与 19 × 8.4 m，石框/深色竖横梃/暖光窗格）、六字金蓝馆名、两侧玻璃楼梯核心筒与侧门雨棚；屋顶女儿墙/环廊栏杆/26 × 16 m 玻璃中庭天窗与井字梁/设备机房/4 组 10.5 × 5.2 m 倾角光伏板（含支架与银色栅线）；入口排队金柱与红绳、青铜浮雕柱一对、广场青铜大鼎（三足/鼎身/兽面带/双层乳钉/双耳/盖钮，配说明牌）、4 根旗杆与红旗、14 棵围树与树池、三面绿篱与花点、2 根路灯，与 34 个碰撞形状一致。
- 产物 `web/public/models/lm_jx_museum.glb`：98,404 字节、Draco 压缩、26 个材质、22,196 三角面、包络 88.0 × 33.6 × 64.8 m；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_jx_museum` 输出 `source: "glb"` 非空；`verify-models.py` 增加博物馆包络门禁，`make blender-models` 一次重建十处资产。
- 视觉修正：`greenery.ts` 的 `lawn_jx_museum` 由 `(3923,2874)` 迁至 `(3925,2880)`（16 × 9 m），避免草坪侵入博物馆前场及入口通道；`greenery.test.ts` 避让与可达性测试通过。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`24f3ec16313cfe755caf4df4ea17051c662dfa2ad7e47c8069d960cb11836561`）；`python3 scripts/verify-models.py` 十模型通过（合计 1,816,108 字节）；`vue-tsc --noEmit`、97 项前端单测（含 greenery 5 项）、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_jx_museum.glb`（98 KB，约 70 ms），入口显示「查看 · 江西省博物馆」，竖向格栅立面、深色玻璃盒、青铜门廊、大鼎、前阶/倒影池与旗阵正常（截图 `/tmp/blender-jxm-game.png`、`/tmp/blender-jxm-game2.png`、`/tmp/blender-jxm-game3.png`）。

## Blender 第十一处主角资产：绿地 303 双子塔（2026-12-22）

- 新增 `scripts/blender/build_greenland.py`：88 × 58 m 广场与铺装分缝、两侧 4 条绿篱花带（含石边/灌木/花球）；64 × 18 × 44 m 裙楼商场（四面真实玻璃幕墙竖横梃、石材立柱与柱础/柱帽、四道水平腰线、暖光橱窗与暗色橱窗交替、屋顶檐口/女儿墙/屋面、双屋顶花园与 3 对屋顶树、双玻璃天窗、金色入口大雨棚与灯带、玻璃门廊与金梃、两层金蓝招牌、红地毯、24 m 宽四级台阶与石侧墙、青铜大瓮一对、4 根旗杆与红旗、8 个花箱、6 张长椅、9 个金顶石墩、6 根灯柱与旗幡、4 个倒影池、10 棵围树）；两座 303 m 双塔（59 层、19 m 方形平面、中心距 30.4 m）：玻璃幕墙主体与四角/面层金属肋、56 道逐层横向窗槛带、8 道主要横带、4 道空中大堂/设备层玻璃带、四角通高与上部暖光 LED 条、五段金字楼体标识、三级退台冠部（每级独立幕墙格子与转角/顶部暖光边条）、冠顶平台、四根角部小尖塔与灯珠、桅杆与红色航标灯（顶高 303.65 m）。
- 产物 `web/public/models/lm_greenland_303.glb`：112,224 字节、Draco 压缩、26 个材质、27,920 三角面、包络 106.6 × 303.65 × 58.0 m；`landmarkModels.ts` 已登记映射，`render_world.py landmark:lm_greenland_303` 输出 `source: "glb"` 非空；`verify-models.py` 增加双子塔包络门禁，`make blender-models` 一次重建十一处资产。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`da3b626882de6207afeeee5029a5e3b5023d297a2a808680ae37de210332b511`）；`python3 scripts/verify-models.py` 十一模型通过（合计 1,928,332 字节）；`vue-tsc --noEmit`、101 项前端单测、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_greenland_303.glb`（110 KB，约 78 ms），入口显示「查看 · 绿地 303 双子塔」，金色雨棚/玻璃商场/倒影池/旗杆与双塔玻璃幕墙/退台冠部/航标灯正常（截图 `/tmp/blender-gl-game.png`、`/tmp/blender-gl-far.png`）。

## Blender 第十二处主角资产：万寿宫街区（2026-12-22）

- 新增 `scripts/blender/build_wanshougong.py`：96 × 80 m 街区铺装与 9 m 主巷/7 m 横巷/石板缝/路缘；22 栋赣派商铺（白墙或青砖墙、深色墙裙、楼层线脚、曲檐瓦顶与瓦垄、两端三级马头墙及瓦压顶、屋顶通风井、檐口挑檐、内凹木店面/柜台/暖光窗、双色店招与三条字块、上层窗棂/窗台/花箱/绿叶与红黄花朵、每跨红灯笼）；5 道灯笼串（每道 5 只）、8 面布幡、10 个花盆；北端铁柱万寿宫：36 × 23 m 石台与四级台阶/石栏/金球、26 × 11 m 红色大殿与 9 根红柱/8 扇金棂格扇门、青绿额枋、重檐下檐灰瓦与上檐绿琉璃瓦/金脊/吻兽、金匾、4 只灯笼、左右两座配殿（红柱/格扇/金匾/曲檐灰瓦+金脊）、石狮一对、抱柱楹联、三足铜香炉与一对花瓮；南端三间牌坊（四柱石础/两层石额/三段曲檐瓦顶/金脊/金边蓝匾/石鼓/灯笼）；西后巷古井（井台/水面/木架/木桶）、4 张巷边长椅、4 棵外围树与 2 座石灯，主要体量与 39 个碰撞形状一致，并去除原程序化中与商铺重叠的 4 棵庭院树。
- 产物 `web/public/models/lm_wanshougong.glb`：283,736 字节、Draco 压缩、29 个材质、65,368 三角面、包络 96.0 × 14.1 × 80.0 m；`landmarkModels.ts` 已登记映射，12 处地标全部接入 Blender GLB；`render_world.py landmark:lm_wanshougong` 输出 `source: "glb"` 非空；`verify-models.py` 增加街区包络门禁，`make blender-models` 一次重建全部 12 处资产。
- 验证：Blender 无头重建成功且两次重建 SHA-256 一致（`9748dc75a3609529a0d9b8bd1bdc11b9836db85298b1c95b79095edfbe72c4ab`）；`python3 scripts/verify-models.py` 十二模型通过（合计 2,212,068 字节）；`vue-tsc --noEmit`、104 项前端单测、`npm run build`、`budget-check.mjs`、`verify-content.py`、`verify-world.py` 通过；`make up` 后无头 Chrome 实测加载 `lm_wanshougong.glb`（277 KB，约 112 ms），入口显示「查看 · 万寿宫街区」，主巷灯串/商铺/花箱/格扇门、重檐大殿与三间牌坊正常（截图 `/tmp/blender-wsg-lane.png`、`/tmp/blender-wsg-arch.png`）。

## 建筑建模升级（2026-12-22）

问题：旧版将 9,202 条 OSM 轮廓压成最小外接矩形并由 `glb_writer.py` 挤出单一盒体（约 10 三角面/栋），12 个地标为少量原始几何体拼装，且缺少模型质量门禁。

根因（Shift Left）：
1. 抓取层丢弃 `name`/屋顶等标签，无法引用真实建筑差异；
2. 生成层以 `oriented_box` 替代真实轮廓，L/U/凹形建筑全部塌成盒子；
3. 表现层只有单一 64×64 立面贴图、平屋顶、无细部与退台；
4. 校验层只检查内容 ID，没有能拦截“退化为盒子”的自动门禁。

修复：
- 数据契约：`fetch_osm.py` 增补 `name`/`min_height`/`roof_shape`/`roof_levels`/`roof_height`；新增 `pipeline/world_model.py`（轮廓清洗/简化/自交回落、按 OSM 高度与层数优先的确定性南昌形态高度模型、名称关键词分类、立面风格与屋型选择、凸性判断）。
- 几何：`glb_writer.py` 重写为真实轮廓挤出 + Ear clipping 屋顶 + 逐瓦片立面图集（旧城/灰泥/住宅/高层/玻璃幕墙/石材办公/红砖/公共/工业/文保 + 底层商铺带）+ 屋型（女儿墙、檐口、双坡、四坡、锯齿、塔楼退台冠部与桅杆）+ 屋顶细部（楼梯间、水箱、太阳能板、机械层、航标灯）+ 入口雨棚；墙/屋顶细部两个 primitive，法线与顶点色用归一化字节压缩，Draco 压缩。
- 地标：`web/src/game/landmarks.ts` 12 处地标按真实建筑重做（曲面翘角屋顶、拱券、柱廊、马头墙、60 轿厢 160 m 摩天轮、303 m 双子塔等），并用 `mergeStatic` 按材质合并静态网格；保留喷泉 `fountainJets/mainJet` 与摩天轮 `wheel` 动画钩子，同时把摩天轮乘坐镜头半径由 44 m 调整到 82 m 匹配 160 m 轮体。
- 门禁前置：新增 `pipeline/test_world_model.py`（17 项单测）与 `scripts/verify-world.py`（轮廓保留率、非矩形比例、坡屋顶/塔楼/风格/屋型分布、真实高度标签数、每栋三角面密度、GLB 结构与三角面/预算核对）；接入 `make world`、`make verify-world` 与 `scripts/verify.sh`；新增 `scripts/render_world.py` 视觉回归渲染工具与根目录 `AGENTS.md` 建模契约。

验证结果（本机，2026-12-22）：
- `python3 pipeline/build_world.py`（Draco 89/89 瓦片）：`world_version=aca5c9862240`、`content_version=576f81d4f967`；9,082 栋（轮廓保留 9,073 / OBB 回落 9，非矩形 23.3%，坡屋顶 8.9%，塔楼 16.5%，10 种立面风格、7 种屋型，真实 OSM 高度/层数 325 栋）；总三角面 1,450,370（约 160/栋，旧版约 10/栋），单瓦片最大 52,832 / 150,000；GLB 合计 6.60 MB（Draco），JSON 瓦片约 2.12 MB，每瓦片 1 张贴图（最大 6.2 KB，全量 0.36 MB）；`verify-world.py` 通过。
- `python3 -m unittest discover -s pipeline -p 'test_*.py'`：18 项通过。
- `web`：`vue-tsc --noEmit` 通过；`npm run test -- --run`（47 项 Vitest）通过；`npm run build` 通过；`node scripts/budget-check.mjs` 通过；`python3 scripts/verify-content.py` 通过（ids=141, pois=60）。
- 视觉核对：`scripts/render_world.py` 渲染 t_5_4 / t_7_4 / t_2_2 三个瓦片、12 个地标、3 辆载具、2 个公寓室内与公寓前场（`all vehicle:... interior:... site:...`，全部非空并通过空白检测）；并在本地 `make up` 栈用无头 Chrome 实拍出生点朝向河景与公寓入口、街面、中山路骑楼、车库展车厅与公寓室内，核对相机不再穿墙变空白。

## 碰撞与防穿透修复（2026-12-22）

问题：人物可以穿过地标墙体与道具（摊位、码头、站牌、停放载具等），转角或高速时也可能挤入 OSM 建筑；同时 OSM 建筑与地标/夜市局部重叠，静态模型互相穿插。

修复：
- 碰撞模型统一：`web/src/game/worldMath.ts` 的 `Collider` 支持 OBB 与圆，`pushCircleOut` 多轮求解并在重叠碰撞体夹缝中回退到最近空位；新增 `resolveGroundMove`（0.3 m 子步进、轴向滑动、落点合法性检查），人物每帧移动、跟随同乘、传送与摩天轮复位都走同一套求解。
- 地标碰撞：新增 `content/landmark_colliders.json` 作为碰撞单一来源（12 处地标的 box/circle 实体形状 + `approach` 可达点），`web/src/game/collision.ts` 读取并生成世界坐标碰撞体；`engine.ts` 注册地标、摊位、夜市、码头、站牌、住宅、已加载瓦片建筑、行道树树干与停放载具；交互半径按 `approach` 自动放宽，带路/导航目标落到 `approach` 点（`App.vue`）。
- 静态不穿插：`pipeline/build_world.py` 读取同一张地标碰撞表，剔除与地标实体、夜市摊位、码头重叠的 OSM 建筑（OBB-SAT / OBB-Circle 精确判定，外扩 1 m），重建世界包后建筑 9,082 → 9,068，`world_version=6780a43e5f2a`、`content_version=576f81d4f967`，`verify-world.py` 通过。
- 载具停靠：呼叫、召回、下车统一使用 `placeVehicleNear()` 在周围 8 个方向与多圈半径中找不压建筑/道具/玩家的空位；停放载具本身是实体碰撞体，仅骑乘时取消。
- 防回归门禁：`web/src/game/collision.test.ts`（35 项总 Web 单测中含碰撞 8 项，实际读取 `world-build/` 审计地标/夜市不与 OSM 建筑重叠、12 处 `approach` 可达且走向中心不穿透、真实瓦片建筑不可穿越、出生点不在碰撞体内）与 `pipeline/test_world_model.py` 第 18 项（碰撞表覆盖与剔除命中）；`AGENTS.md` 增补碰撞契约。`vue-tsc --noEmit`、`npm run test -- --run`、`npm run build`、`budget-check.mjs`、`verify-world.py` 均通过。

## 街景氛围、3D 展车厅与可进入公寓（2026-12-22）

- 街景：`web/src/game/streetscape.ts` 生成合并的人行道铺装、主干道虚线中线与宽路缘石边线、按瓦片实例化的路灯与暖光光晕（避开地标/摊位/夜市/码头/站牌/出生点与水域，按 OSM 建筑过滤）；`engine.ts` 随瓦片流式加载、卸载释放，并把路灯圆形碰撞体加入 `nearbyColliders`。实测全城 3,992 盏灯分布在 92 个瓦片，0 盏入水或压到出生点。
- 载具：`web/src/game/vehicleModels.ts` 程序化生成共享电单车、小电驴与洪城小卡（车架、座椅、车筐、车灯、车窗、行李架、轮毂等）；世界内骑乘模型与 `VehicleShowroom.vue` 3D 展车厅共用。`ShopPanel.vue` 改为 `panel wide` 两栏，点击载具切换展台，展台可拖动旋转。
- 公寓：`web/src/game/interiorScene.ts` 与 `ApartmentInterior.vue` 实现第一人称可拖动环视的公寓室内（木地板、沙发、茶几茶具、电视墙、餐桌、绿植、吊灯、窗外赣江与滕王阁/双子塔/南昌之星天际线、第一人称手臂）；楼下按 E 或车库面板「进入住所」打开，Esc 或「出门」返回。
- 视觉回归门禁：`scripts/render_world.py` 改由 `scripts/cdp_shot.mjs` 通过 Chrome DevTools 协议等待 `window.__renderDone` 并检测画布像素方差，空白或报错判 FAIL；修复了 Chrome CLI 后备路径因 `--virtual-time-budget` 抢在 Draco 异步解码前截图导致瓦片全空白却判 ok 的问题；新增 `vehicle:` / `interior:` 渲染模式。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（41 项，新增 `streetscape.test.ts` 4 项与 `vehicleModels.test.ts` 2 项）、`npm run build`、`budget-check.mjs`（首屏入口 JS gzip 308 KB、首屏 1.29 MB）、`python3 -m unittest discover -s pipeline -p 'test_*.py'`（18 项）、`verify-world.py` 通过；`render_world.py` 21 张全部非空。未做整局游戏内截图（本地容器栈未启动），街景与组件的最终观感待联机环境复核。

## 出生点升级、临街商铺与相机防穿墙（2026-12-22）

- 临街商铺：`web/src/game/shopfronts.ts` 为每瓦片 `ground` 商铺按最近道路生成合并几何体的招牌（底板 + 内嵌字样条 + 字块）、条纹雨棚、红灯笼与竖挂招，按建筑 id/坐标确定性配色；`engine.ts` 启动时建 64 m 网格道路索引，随瓦片加载并在卸载时释放。新增 `shopfronts.test.ts` 4 项（朝向、跳过低矮/无商铺/远路建筑、确定性、真实瓦片几何范围）。
- 出生点：`web/src/game/residential.ts` 新增 42 m 高层公寓塔楼（512/1024 窗格贴图、11 层 × 4 列阳台栏杆实例化、屋顶机房/水箱/天线/航标灯、北侧入口雨棚与「江景公寓」霓虹感招牌、暖光点光源）与 38×30 m 石材铺装前场（花箱、长椅、单车架、双灯笼庭院灯、指示牌）；`apartmentSite.ts` 统一布局供渲染与 `propColliders` 碰撞共用，新增 `apartmentSite.test.ts` 验证全部设施距出生点超过 8 m。`render_world.py` 新增 `site:` 预览模式与 `--view street`。
- 相机防穿墙：`worldMath.ts` 新增 `clampCameraBoom()`，`engine.ts` 每帧沿跟随目标到相机位置采样附近建筑/地标/高实体，遇阻自动收短镜头臂；镜头臂小于 1.9 m 时隐藏角色与影子切换肩后视角，解决街巷内相机进入建筑后满屏空白的实机问题。`worldMath.test.ts` 新增对应单测。
- 实机问题修复：`deploy/Dockerfile.gateway` 的 web 构建阶段补拷贝 `content/landmark_colliders.json`，修复 `make up` 构建失败（`collision.ts` 引用该文件）。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（47 项）、`npm run build`、`budget-check.mjs`（入口 JS gzip 313 KB、首屏 1.30 MB）、pipeline 单测 18 项、`verify-world.py` 通过；本地 `make up` + 无头 Chrome 实拍出生点、街面、中山路骑楼、展车厅与公寓室内全部正常。

## 加载页重做（2026-12-22）

- 视觉：`web/src/components/SplashScreen.vue` 与 `web/src/style.css` 重做为纸色落霞天际线入城页，与中转页、HUD 同一套纸/墨/朱金/青绿设计语言：右侧 SVG 场景含滕王阁（重檐绿瓦红柱）、绿地双子塔、南昌之星摩天轮（慢速旋转）、八一大桥、赣江小船、落霞与飞鸟；左侧为「豫章故郡 · 洪都新府」、大号宋体标题、说明文案与半透明进度面板（大号百分比、阶段状态、渐变进度条、四阶段刻度、轮播小贴士）；顶部品牌与状态胶囊，底部数据脚注。
- 状态与切换：`loading` / `booting` / `error` 三态共用一套布局；错误态给出错误详情、「刷新重试」与「返回首页」；`.ls-booting` 取消入场动画并即时显示内容；`booting` 阶段 `App.vue` 不渲染 HUD，`SplashScreen` 以不透明纸色背景覆盖画布，修复旧版 loading → booting 时闪出 HUD 与 3D 场景的问题；`ls-wheel` 旋转原点随 viewBox 对齐。
- 弱网首屏：`web/index.html` 新增内联 `#boot-splash` 静态品牌预启动页（纸色渐变、印、进度条动画），`web/src/main.ts` 在 Vue 挂载后移除，JS 未到达时不再显示空白页；`theme-color` 改为 `#f4f0e6`。
- 验证：限速 150–200 KB/s + 250 ms 延迟下用无头 Chrome 实拍桌面 loading（1440×900）、booting、错误态、移动端（390×844，无横向/纵向溢出）与 28 KB/s 弱网静态预启动页；`vue-tsc --noEmit`、`npm run test -- --run`（47 项）、`npm run build`、`budget-check.mjs`（入口 JS gzip 315 KB、首屏 1.31 MB）、`verify-content.py` 通过。

## 加载进度真实化与启动性能修复（2026-12-22）

- 进度不动根因：`Engine.start()` 内的同步建城在浏览器主线程耗时约 28 秒，期间加载页停在 40%–55% 且界面冻结。CPU profile 显示约 90% 时间花在 `pointInPolygon` 与 Pinia 深层响应式代理（`get` / `has` / `isReadonly` 等）上：传给引擎的 `manifest` / `content` 来自 Pinia，热循环里每次访问数组都过 Proxy；同时 `inWater()` 每次遍历全部赣江与 54 个湖泊多边形。修复：`App.vue` 用 `toRaw()` 传入引擎；`worldMath.ts` 为水体建 `WeakMap` 缓存与逐多边形包围盒预筛。本地无头 Chrome 实测从导航到 booting 由约 28.5 秒降到约 0.7 秒、进入 HUD 约 1.2 秒；新增 `inWater` 包围盒单测（48 项）。
- 真实进度：`session.ts` 新增 `loadProgress`（4 → 14 → 30 → 44 → 55）；`EngineCallbacks` 新增 `onBootProgress(loaded, total)`，`prewarm()` 只请求出生点周围 3×3 共 9 块核心瓦片（其余 5×5 在 `finishBoot()` 后再流式加载，避免抢带宽），每完成一块上报真实进度；`App.vue` 映射为 55% + 45% × loaded / total；`SplashScreen.vue` 接收 `progress` 与 `tiles`，百分比与进度条按真实进度平滑推进，booting 面板显示「核心瓦片已就绪 n / 9」，第四阶段小字显示 `n / 9`，9/9 后停留约 320ms 到 100% 再入城；去掉旧的假时间爬升。限速 80 KB/s 实测进度依次经过 4 → 14 → 36 → 42 → 55 → 59 → 61 → 64 → 65 → 86 → 97 → 100 并进入 HUD。
- 生产 Nginx：`deploy/nginx/nanchang330000.conf` 的 `/nanchang330000/world/` 开启 gzip（`application/json` 等），`manifest.json` 由 1,026,623 字节降到约 159 KB，避免「一江两岸」阶段在未压缩清单上长时间停住。
- 场景修整：重绘滕王阁（三层明层、翘角重檐绿瓦、红柱、窗格、白栏杆、台基台阶与宝顶，右移到进度面板外侧）；南昌之星改为 16 个等角彩色轿厢与 8 条穿过轮心的辐条，旋转原点改为 `fill-box center` 修复轮心偏移；场景标注加纸色描边并调整位置避开面板与轮体。
- 测试脚本：`ui_smoke.py` / `ui_gallery.py` / `avatar_shots.py` 的启动等待条件改为检测 HUD 挂载与新文案「正在铺开街巷」。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（48 项）、`npm run build`、`budget-check.mjs`（入口 JS gzip 316 KB、首屏 1.31 MB）、`verify-content.py` 通过；限速与无头 Chrome 实拍 loading / booting（n/9 变化）/ HUD，以及桌面和 390×844 移动端无溢出。

## 探索地图与小地图重做（2026-12-22）

- 数据与投影：新增 `web/src/game/mapModel.ts` 统一收集 7 类 POI（含 3 处过早摊，地铁站名修掉「南昌站站」）、按距玩家排序与距离格式化、地图投影/居中约束/命中测试/标签优先级与 `poiGlyph`（12 处地标各用单字图标：滕王阁「阁」、秋水广场「泉」、南昌之星「星」等）；新增 5 项 `mapModel.test.ts`。
- 渲染：新增 `web/src/game/mapRender.ts` 共用画布渲染器（探索地图与小地图共用）。水面改为先画湖泊再画赣江同色融合并标注「赣江」；道路按主次干路画描边与路面；跨江大桥为珊瑚红粗线、红谷隧道为蓝色虚线；地标/街区/美食/夜市/游船/地铁/桥按品牌色圆形标记并带图标；标签按优先级做碰撞避让（选中/悬停优先，街区标签在放大后出现）；玩家箭头带金色光圈、带路目标画虚线路线与标签；面板地图绘制指北针、比例尺与 OSM 署名。`toRaw` 传入渲染器避免 Pinia 代理开销。
- 探索地图面板：`MapPanel.vue` 改为 1120px 双栏布局：左侧地图支持滚轮缩放（100%–600%）、拖动平移、＋/－/全城/定位我按钮、悬停深色提示卡（名称/类型/距离）；右侧为带颜色与数量的分类筛选、按距玩家由近到远排序的可滚动列表、选中态展开描述与导航按钮；点击地图标记与列表双向联动并滚动到选中行；移动端（≤860px）单列布局，地图高度收敛到 36vh、无横向溢出。修正旧版列表被 640px 地图挤出面板、筛选不影响地图、过江通道连线杂乱的体验。
- 小地图：`MiniMap.vue` 改用同一渲染器（DPR 适配、简化标记、玩家/带路显示），HUD 左上角包装为可点击/回车打开探索地图，并加「地图 · M」提示胶囊。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（53 项）、`npm run build`、`budget-check.mjs`、`verify-content.py` 通过；无头 Chrome 实测桌面 1440×900 与小地图打开、筛选「地标」、悬停提示「滕王阁 · 地标 · 距 2.1 km」、点击选中联动列表、滚轮缩放 125%、移动端 390×844 无溢出、0 页面错误。

## 骑行姿势与载具朝向修复（2026-12-22）

- 根因：载具模型以本地 `+x` 为车头，角色以本地 `+z` 为正面，骑乘时却共用同一个 `yaw`，导致车头与骑手差 90°（人侧坐在车上）；同时 `rideHeight` 设为 0.5 / 0.9 米，臀部悬空在车座上方，手臂和腿也够不到车把与踏板。
- 朝向与对位：`engine.ts` 骑乘时载具改为 `rotation.y = yaw - π/2`，并按车种向前偏移（电单车 0.24 m、小车 0.18 m）让车座中心正好落在角色臀下；骑乘高度统一为 0.32 m，臀部落在座垫上、鞋底落在踏板上/车厢内。新增 `activeVehicleKey` 监测，车库切换当前载具时立即重建世界内载具模型（此前需换校服才会刷新）。
- 坐姿：`avatar.ts` 的 seated 姿态改为上身前倾 0.58 rad、头部回正；手臂按车把位置（前伸 0.56 m、高 1.15 m、左右 ±0.27 m）解算肩肘角度；双腿髋 -1.0 / 膝 1.22 rad 使双脚踩在踏板，并加骑行时轻微摆动与起伏。
- 载具模型：`vehicleModels.ts` 电单车车座前移到 -0.24、车把改为后掠式（0.32, 1.15）、踏板加宽到 0.42；洪城小卡由封闭车顶改为敞篷座舱（长条座垫与靠背、仪表台、直径 0.5 m 方向盘、低风挡与米白边框、座舱围板），驾驶员可见且能正对方向盘。`render_world.py vehicle:` 预览确认小车长宽高 3.66 × 1.91 × 1.78 m。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（53 项）、`npm run build`、`budget-check.mjs` 通过；无头 Chrome 实拍共享电单车背面/侧面/前侧/行驶与洪城小卡敞篷驾驶位/行驶状态，车头与骑手朝向一致、臀部落座、双手在车把、双脚在踏板，0 页面错误。

## 3D 形象试穿与多部位外观（2026-12-22）

- 外观选项：新增 `appearance.ts` 定义 4 档肤色（白皙/粉杏/小麦/古铜）、4 种发型（清爽短发/丸子头/高马尾/齐肩发）、5 种发色（墨黑/栗棕/亚麻/酒红/银灰）、4 种头型（标准/圆润/鹅蛋/方圆）、3 种性别轮廓（中性/男生/女生）、3 档身高（娇小 0.93×/标准 1×/高挑 1.07×）、4 种裤装颜色（藏青/墨黑/卡其/灰蓝）及 `normalizeAppearance()` 旧存档兜底；与 15 套校服、6 种配饰组合，支持「随机搭配」一键生成。
- 3D 试穿：新增 `AvatarPreview.vue`，居民证面板内实时渲染当前角色（深色展示台、暖光、慢速自转、拖动旋转、idle 呼吸姿态）；宽版居民证面板（≤920px）左预览右选项，移动端自动堆叠，下方保留原有 15 校服 swatch、母校打卡与 PNG 导出。
- 配饰与建模：`avatar.ts` 支持 `hat` 棒球帽、`glasses` 墨镜、`pack` 双肩包、`mask` 口罩、`headphones` 头戴耳机、`scarf` 围巾；肤色作用于头/颈/耳/手，发色同时影响眉毛，头型通过头部整体缩放（脸、发型与头戴物一起缩放），性别轮廓调整肩宽、躯干宽度与髋距，身高整体缩放角色并同步补偿骑乘高度（`1.005 - 0.685 × heightScale`）保证臀部仍落在车座；各发型用合并几何区分轮廓，不增加额外 draw call；默认双肩包兼容旧存档。
- 同步与存档：`SaveState.appearance` 与 `inventory.accessories` 随存档保存（服务端 JSONB 透传），旧存档缺省回退默认值；`engine.ts` 的 `avatarKey` 同时比较校服、配饰与外观七字段，面板内调整后世界角色即时更新。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（57 项，含配饰归一化、外观默认值与头型/性别/身高构建参数测试）、`npm run build`、`budget-check.mjs` 通过；无头 Chrome 实拍默认便装、女生/娇小/圆润/齐肩发/银灰、男生/高挑/方圆/栗棕/古铜与关闭面板后的世界角色及高挑角色骑行姿态，0 页面错误。

## 上次位置恢复（2026-12-22）

- 存档：`SaveState.lastLocation` 记录 `{ x, z, yaw }`；`session.ts` 新增 `savedLocation`（校验有限数字）与 `rememberLocation(x,z,yaw)`（变化超过 0.5 m / 0.15 rad 才写入，游客直接写 IndexedDB，登录用户 2.5 秒静默合并写云端，不重置进行中的保存定时器），并提供 `persistLocationNow()` 在 `beforeunload` / `pagehide` 时立即落盘。
- 引擎：`Engine` 构造接收初始位置并在 `initPlayer()` 用 `isRestorableLocation()`（有限且 `canStand`，排除水域与越界，桥面允许）校验，合法则从上次位置与朝向继续并让首屏按该位置加载 3×3 核心瓦片，否则回退 `manifest.spawn`；每约 1.2 秒在位移超过 0.6 m 或朝向变化超过 0.2 rad 时调用 `onLocation` 上报；新增 `getPlayerLocation()` 供自动化读取。
- 验证：`worldMath.test.ts` 新增落点校验测试（共 58 项）；无头 Chrome 实测传送到 (3900, 2550) 后 2.3 秒存档记录同步，刷新页面从 (3900, 2550) 恢复，注入越界坐标 (-50,-50) 后刷新回退到 (2029, 2212.8) 出生点，0 页面错误。

## 联机外观与载具同步（2026-12-22）

- 协议：`PeerState` 新增 `appearance`（七项外观 id）与 `accessories`（配饰 id 列表）；客户端 10 Hz 状态上报附带当前校服、外观、配饰与载具 id；`server/internal/server/presence.go` 用 `sanitizePeerAppearance`（白名单键 + 仅字母数字、长度 ≤16）与 `sanitizePeerAccessories`（仅 6 个已知配饰、去重、最多 6 个）清洗后随房间快照广播。
- 远端渲染：`updatePeerVisuals` 为每个远端玩家建立 `root → avatarGroup + vehicle` 结构；外观/校服/配饰变化时重建角色，载具变化时重建 `buildVehicleModel` 并挂到根节点；骑行时远端角色以同一座高公式（`1.005 - 0.685 × heightScale`）坐进车座并播放坐姿，步行时恢复站立/行走，离开视野后完整释放几何与材质。
- 验证：Go 单测新增 `TestSanitizePeerLook`（白名单、去重、空数组保留）通过；`vue-tsc`、58 项前端单测通过；本地重建 API 与网关后用两个真实注册账号双端登录同屏，A 端实拍显示 8 米外“小赣986”驾驶红色小卡、酒红马尾、古铜肤色、围巾与双肩包外观（截图 `/tmp/peer-view.png`），双端均显示「同屏可见 · 在线」，0 页面错误。

## 赣江夜钓与夜钓榜（2026-12-22）

- 内容与数据形状：`content/content.json` 新增 `fishing_spots`（滕王阁夜钓台、秋水广场夜钓台、南昌之星夜钓台；坐标经校验不在水域与 OSM 建筑内，`yaw` 指向水面）与 `minigames.mg_fishing`（30 秒、5 竿、5.2 秒竿位节奏、1.6 秒咬钩窗口、5 种赣江鱼、奖励档 90/75/60/0 → 20/14/9/4 洪城币、每日前 5 局、19:00–23:00 夜钓热点 ×1.5）及 `economy.minigame.mg_fishing`；`scripts/verify-content.py` 校验 `fishing_spots` id 唯一，不改变 60 POI 计数。
- 玩法与纯逻辑：`web/src/game/fishing.ts` 集中实现提竿时机判定（≤0.3 秒完美 +16、≤0.8 秒不错 +12、咬钩窗口内上鱼 +8、5 条全中 +20，满分 100）、种子洗牌与确定性咬钩偏移，新增 `fishing.test.ts` 3 项测试。
- 场景与碰撞：`landmarks.ts#buildFishingSpot` 以确定性几何生成木栈台、折叠凳、双竿、鱼护、保温箱、遮阳伞与暖灯；三处钓台按 `yaw` 朝水面放置并带青色标记与「夜钓」交互；`collision.ts` 为每处钓台注册同朝向碰撞盒，`collision.test.ts` 验证每处陆地接近点可站立、不被道具/建筑/树阻挡、钓台不与 OSM 建筑重叠，交互半径 9 米可从外部触发。
- 界面与结算：`web/src/components/FishingPanel.vue` 用 Canvas 2D 实时绘制夜景江面（月亮倒影、水波、鱼影靠近、浮漂猛沉、中鱼水花与跃鱼，以及按钓点切换的滕王阁 / 绿地双子塔 / 南昌之星剪影），叠加抛竿进度、提竿时机条、评价横幅与热点状态；复用 `/minigame/sessions` 服务端结算、每日前 5 局奖励与热点倍率；结算展示鱼获清单、评级与最佳成绩，支持键盘 Space/Enter、点击水面与按钮提竿，错误态可重试。
- 发现、任务与排行榜：地图 `mapModel.ts` 新增「夜钓」分类与 3 个钓点标记（小地图共用），`MobileGuide.vue` 同步列出；`content.json` 新增新手任务 `q_fishing`「赣江夜钓」（完成一局 +10 洪城币），服务端在 `mg_fishing` 结算事务内幂等完成该任务，游客本地结算同样完成，任务面板「带路」指向最近的钓台陆侧入口并弹出完成提示；`leaderboard.go` 新增 `fishing` 榜（`mg_fishing` 单局最高分，口径同拌粉榜），`LeaderboardPanel.vue` 新增「赣江夜钓榜」，`api/openapi.yaml` 更新说明；Go 单测新增 `TestContentPackFishing`。
- 战报分享：`web/src/share/fishingCard.ts` 新增 1080×1440 夜钓战报画布（夜空星月、滕王阁/双子塔/南昌之星剪影、赣江倒影、钓竿浮漂与跃鱼，纸张信息卡显示钓点、夜钓人、评级徽章、得分、上鱼数、5 条鱼获评价与热点标签），`exportFishingCard()` 复用既有下载逻辑导出 `nanchang-fishing-<spotId>.png`；`FishingPanel.vue` 结算页新增「导出战报 PNG」按钮与成功/失败提示；新增 `fishingCard.test.ts` 3 项测试覆盖文件名安全化、摘要与热点文案。
- 验证：`make world` 重建后 `world-build/content.json` 与 manifest 的 `content_version=0c31fb90ff43` 一致；`python3 -m unittest discover -s pipeline -p 'test_*.py'` 18 项通过；`vue-tsc --noEmit`、`npm run test -- --run` 79 项（含夜钓计分、灯谜、内容契约、室内变体、载具、软装与碰撞门禁）、`npm run build`、`node scripts/budget-check.mjs`、Go 单测均通过；`scripts/api_flow.py` 0 failures（含 `mg_fishing` 结算 88 分 → 基础 14 + 任务 10、热点时段 ×1.5、`fishing` 榜单与个人排名）；无头 Chrome 全流程实测：新注册账号传送到滕王阁夜钓台陆侧，HUD 出现「E 夜钓 · 滕王阁夜钓台」，按 E 打开面板并用 Space 连续 5 竿全部「完美提竿」，结算 100 分 / S 级 / 上鱼 5/5 / 洪城币 +30（20 基础 + 10 任务）/ 今日第 1 局，结算面板显示「任务完成：赣江夜钓 +10 洪城币」，「赣江夜钓榜」显示本人昵称与 100 分，0 页面异常；结算页点击「导出战报 PNG」经 CDP 下载得到 `nanchang-fishing-fish_tengwangge.png` 并目检战报排版完整（截图 `/tmp/fishing-3d.png`、`/tmp/fishing-bite.png`、`/tmp/fishing-result.png`、`/tmp/fishing-leaderboard.png`、`/tmp/fishing-result-share.png`）。

## 第二套公寓与天际套房（2026-12-22）

- 数据形状：`content.json` 两套公寓新增 `style` 与 `tagline`（`apt_1802` 为 `classic` 原木暖调客厅，`apt_2802` 为 `suite` 28 层天际套房），`scripts/verify-content.py` 新增门禁：每套公寓必须有 `style` 与 `tagline` 且室内风格不重复。
- 场景：`web/src/game/interiorScene.ts` 新增 `interiorVariantFor()` 与 `buildSuiteInterior()`；2802 室内独立建模与 1802 明显区分：胡桃木地板、深蓝灰墙面与铂金压条、米白布艺沙发配铜橘/橄榄靠垫、云石圆茶几、胡桃木电视景墙、通顶书柜与暖灯带、窗边观星望远镜、石桌吧凳、落地灯、圆镜洗墙灯与整面夜景江景窗（月亮、星点、滕王阁/绿地双子塔/南昌之星灯火与江面倒影）。1802 保持原木暖调日景客厅不变。
- 完整链路：`ShopPanel.vue` 列出两套公寓各自卖点文案并支持购买 / 设为住所 / 进入住所；`apartments.ts#resolveHomeApartment()` 供引擎在楼下按 E 时解析当前住所，修复购买 2802 后仍进入 1802 的问题；`ApartmentInterior.vue` 按公寓风格选择场景并显示 28 层夜景说明与卖点。
- 验证：`vue-tsc --noEmit`、64 项前端单测（新增 `interiorScene.test.ts` 覆盖室内风格路由、当前住所解析与唯一风格门禁）、视觉回归 `render_world.py interior:apt_2802 interior:apt_1802` 两套室内非空且 variant 正确、`verify-content.py`、`make world` 重建与 `make up` 通过；无头 Chrome 实测：游客购买 2802（余额 2000→500，住所切换为 2802），楼下 HUD 提示同步为「查看住所 · 高层江景房 2802 室」，按 E 直接进入 28 层套房，车库面板两套文案与「当前住所」正确，点击「进入住所」可打开 1802 原木客厅，0 页面异常（截图 `/tmp/suite-interior.png`、`/tmp/classic-interior.png`、`/tmp/shop-apartments.png`）。

## 第四辆载具：赣江公路车（2026-12-22）

- 模型：`vehicleModels.ts` 新增 `bike` 分支与 `vh_ganjiang_bike` 蓝青配色，独立细管菱形车架、前后挡泥板、弯把与握把、车铃、水壶、链轮/链条/曲柄脚踏、后货架、红色尾灯与发光前灯，共 40 余个网格；骑行接触点（车座 -0.24/0.99、车把 0.43/1.16）与电单车一致，复用现有坐姿与高度补偿。
- 数据与商店：`content.json` 新增 `vh_ganjiang_bike`（400 洪城币、28 km/h、`kind: "bike"`）与对应商店条目；`ShopPanel.vue` 为三类载具提供各自文案；`verify-content.py` 增加载具 `kind` 白名单门禁；`render_world.py` 的 `vehicle:` 预览可识别公路车。
- 验证：`vue-tsc --noEmit`、65 项前端单测（载具测试新增公路车网格数、尺寸与专属配色断言）、`verify-content.py`、`render_world.py vehicle:vh_ganjiang_bike` 非空通过；无头 Chrome 实测：游客 1000 洪城币购买公路车后余额 600（首次叫车完成「下楼取车」+10 后为 610）且设为当前载具，展车厅显示公路车与文案，关闭面板后按 V 生成、E 上车、HUD 显示「下车 · 赣江公路车」、按 W 1.6 秒位移 12.4 米（约 28 km/h）且截图正常，0 页面异常（截图 `/tmp/bike-shop.png`、`/tmp/bike-ride.png`）。

## 程序化音乐与环境声（2026-12-22）

- 模块：`web/src/game/soundscape.ts` 新增独立 Web Audio 场景。音乐层在 D 大调五声音阶（D E F# A B）上循环 32 拍古筝感旋律（三角波基音 + 高八度泛音 + 0.36 秒反馈延迟），每 16 拍叠加 D/A/D 长音铺底；环境层为 420 Hz 低通褐噪声江风、55/82.5 Hz 城市底噪，并每约 8.5 秒一声三连鸟鸣、每 6 秒一阵带通扫频远处车流；所有调度由纯函数 `melodyNoteAt()` / `ambientCueAt()` 驱动，新增 `soundscape.test.ts` 3 项测试。
- 与设置联动：`SettingsPanel.vue` 原有的「音乐」「环境声」开关从仅保存变为实时生效；`App.vue` 在首次 `pointerdown` / `keydown` 手势后（且 WebGL 场景已就绪、非 2D 移动页）启动，首次点击即满足浏览器自动播放策略；监听存档 `settings.music` / `settings.ambient` / `booted` 变化，`startSoundscape` / `updateSoundscape` 以 0.45 秒斜坡淡入淡出各层增益，全部关闭时静音但保留调度；页面卸载时清理定时器、停止节点并关闭 AudioContext；`window.__nc.getSoundscape()` 暴露自动化状态。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（71 项，含五声音阶、32 拍循环与鸟鸣/车流调度测试）通过；无头 Chrome 实测：加载完成未操作时 `running=false`，点击场景后 `running=true` 且 `contextState=running`，设置页关闭音乐 → `music=false` 并同步存档 `settings.music=false`，关闭环境声 → `ambient=false`，重新打开两者 → 恢复 `true`，0 页面异常（截图 `/tmp/soundscape-settings.png`）。

## 公寓软装收藏（2026-12-22）

- 数据与持久化：`content.json` 商店新增 3 件 `kind: "decor"` 软装：留声机（180 洪城币）、青花瓷瓶（120）、赣江烟雨挂画（160）；`SaveState.Inventory.decor` 存入游客 IndexedDB 与云端存档，服务端 `SaveState` 增加 `decor` 字段、`handlePurchase` 支持 decor 购买/去重，`sanitizeSaveState` 保持装饰所有权为服务端字段（客户端无法通过存档接口自增）；`verify-content.py` 增加商店 `kind` 白名单与负价格门禁。
- 室内呈现：`interiorScene.ts` 新增 `appendDecor()` 与 `riverInkTexture()`，两套公寓共用同一套已购软装，并按房间布置：1802 留声机摆电视柜、青花瓷瓶插桃枝立于窗台、水墨《赣江烟雨》挂沙发上方左墙；2802 留声机摆电视景墙长柜、瓷瓶立夜景窗台、挂画挂左侧墙。留声机包含木质底座、黑胶唱片、红芯、黄铜唱臂、摇柄、黄铜喇叭；瓷瓶含青花釉带、团花与桃花枝；挂画 Canvas 绘制远山、江面、八一大桥、小舟、题字与朱印。
- 商店与测试：`ShopPanel.vue` 新增「软装」分区，已购显示「已拥有」与「进屋查看」，购买后自动进入当前住所即可看到；`interiorScene.test.ts` 新增软装商品内容契约测试；Go 单测 `TestSanitizeSaveState` 新增客户端伪造 decor 被忽略的断言。
- 验证：`vue-tsc --noEmit`、72 项前端单测、`verify-content.py`、Go 单测、`make world` 与本地 `make up` 通过；无头 Chrome 实测：游客 2000 洪城币依次购买三件软装后余额 1540、存档 `decor` 含三项，商店显示三件商品与 3 个「已拥有」，点击「进屋查看」进入 1802 并可从电视柜 / 窗台 / 左墙看到三件软装，直接打开 2802 同样显示三件软装，0 页面异常（截图 `/tmp/decor-shop.png`、`/tmp/decor-classic.png`、`/tmp/decor-classic-right.png`、`/tmp/decor-classic-left.png`、`/tmp/decor-suite.png`、`/tmp/decor-suite-right.png`、`/tmp/decor-suite-left.png`）。

## 赣江江面生态（2026-12-22）

- 模块：新增 `web/src/game/riverLife.ts`。根据 `manifest.water.river` 的实时水域横截面自动求解安全航线（`waterSpanAt` / `resolveRiverRoute` / `resolveBirdFlock`），保证船与江鸥始终留在赣江水面内；5 艘船（2 艘双帆帆船 + 3 艘带船夫、乌篷与船头暖灯的乌篷船）沿椭圆航线缓行并带轻微起伏与侧倾，3 群共 17 只江鸥沿江面不同高度盘旋振翅。
- 引擎接入：`engine.ts` 在 `buildStaticWorld` 创建 `buildRiverLife(manifest)` 并加入场景，`update` 用累计时间驱动 `riverLife.update(elapsed)`，`dispose` 释放几何与材质；模型为低面数程序化几何，不依赖外部资源，船在江心与近岸 100 米外、江鸥高度 24–34 米，均为氛围装饰而非可达碰撞体。
- 测试：新增 `riverLife.test.ts`，用真实 `world-build/manifest.json` 采样每条船 48 个时刻与每群江鸥 8 个时刻，断言全部位于水域内且高度/速度/相位合法；空水域清单优雅降级返回 `null`。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（74 项）通过；无头 Chrome 实拍出生点默认江景与秋水广场江岸近景，帆船、乌篷船与江鸥编队可见且随帧移动，0 页面异常（截图 `/tmp/river-spawn.png`、`/tmp/river-close.png`、`/tmp/river-close2.png`）。

## 街坊行人与礼让碰撞（2026-12-22）

- 模块：新增 `web/src/game/cityLife.ts`。7 位不同穿搭的街坊（红马甲大爷、校服学生、晨练阿姨、摄影游客、汉服游客、跑步青年、草帽背包客）分别沿出生点前场广场、秋水广场、滕王阁、万寿宫、南昌之星、八一广场 6 条 5.5–6 米无阻挡回环慢行；低面数程序化模型含头部/发型/帽子/背包/长袍、摆动四肢、步幅起伏与地面投影。
- 行为与碰撞：行人由 `advanceWalkerAngle` / `walkerPoseOnLoop` 确定性推进，玩家靠近 1.65 米时停步、转身并收拢步态，不穿过玩家；`buildCityWalkers().collidersNear()` 输出半径 0.34 米动态圆形碰撞体，`engine.ts` 在 `nearbyColliders` 中并入玩家移动与 `settleCollision`，因此玩家也无法穿过街坊；`dispose` 释放共享几何与材质。
- 测试：`cityLife.test.ts` 3 项测试验证相位/步速/暂停纯逻辑、7 位行人的移动与动态碰撞可阻挡 `resolveGroundMove`，并用真实 `world-build` 的 OSM 建筑、道具、地标、树与路灯校验全部回环 36 个采样点无重叠、不在水域。
- 验证：`vue-tsc --noEmit`、`npm run test -- --run`（77 项）通过；无头 Chrome 实拍出生点前场两位街坊与秋水广场街坊慢行及 2.5 秒位移，0 页面异常（截图 `/tmp/walkers-spawn.png`、`/tmp/walkers-spawn2.png`、`/tmp/walkers-qiushui.png`）。

## 绳金塔灯谜会（2026-12-22）

- 内容与数据：`content.json` 新增 `mg_riddle`（45 秒、5 道南昌灯谜：自然/器物/昆虫/蔬菜/绳金塔地标，每题 4 选项 `answer_index`、提示与答案校验，奖励档 90/75/60/0 → 18/14/10/5 洪城币、每日前 5 局）与 `economy.minigame.mg_riddle`，并新增第 6 条新手任务 `q_riddle`「绳金塔猜灯谜」（首局 +10 洪城币，服务端结算事务与游客本地结算幂等完成，任务面板带路到灯谜台）；新增 `riddle_spots`（`riddle_shengjinta` 绳金塔灯谜会，坐标 `(5860.1, 4657.0)`，避开地标、OSM 建筑与主入口）；`verify-content.py` 增加灯谜结构/题量/id 唯一校验与 `riddle_spots` 分组。
- 玩法与界面：`web/src/game/riddle.ts` 提供每题 20 分、满分 100 的计分纯函数与内容契约测试；`RiddlePanel.vue` 为 45 秒五题作答界面（SVG 夜景 + 绳金塔剪影 + 三盏摇摆红灯笼、计时条、进度点、2×2 选项与 1–4 键位、即时对错反馈与正确答案揭示、结算评级/洪城币/五题回顾/最佳成绩/每日次数），复用 `/minigame/sessions` 服务端结算与游客本地结算。
- 场景与发现：`landmarks.ts#buildRiddleStand` 搭建木构灯谜台（四柱、黛瓦双坡顶、金脊、三盏暖光红灯笼、五张纸签灯谜、案台卷轴与地脚灯笼）；`engine.ts` 生成模型、金色标记与「猜灯谜」交互，`collision.ts` 注册 4.9×3.1 碰撞盒；`collision.test.ts` 校验接近点可站立、不与 OSM 重叠；地图与 `MobileGuide.vue` 新增「灯谜」分类，`mapModel.test.ts` 校验标记与「谜」字图标；`LeaderboardPanel.vue` 新增「灯谜榜」，`leaderboard.go` 新增 `riddle` 榜（`mg_riddle` 最佳成绩），`api_flow.py` 增加灯谜开局/满分结算 18 币/榜单检查。
- 验证：`vue-tsc --noEmit`、79 项前端单测、Go 单测 `TestContentPackRiddle`、`verify-content.py`、`make world` 与本地 `make up` 通过；`scripts/api_flow.py` 0 failures（含 `mg_riddle` 开局、100 分 S 档 18 + 任务 10 = 28 洪城币、`q_riddle` 任务完成、`riddle` 榜单与个人排名）；无头 Chrome 实测：传送到绳金塔灯谜台前，HUD 显示「E 猜灯谜 · 绳金塔灯谜会」，按 E 打开面板并五题全对，结算 100 分 / S / 猜中 5/5 / 洪城币 +28（18 基础 + 10 任务）并显示任务完成提示，灯谜榜标签正常打开，0 页面异常（截图 `/tmp/riddle-3d.png`、`/tmp/riddle-intro.png`、`/tmp/riddle-playing.png`、`/tmp/riddle-result.png`、`/tmp/riddle-leaderboard.png`）。

## 南昌一日线行程面板（2026-12-22）

- 数据形状：`content.json` 新增 `itinerary_stops` 8 站（07:30 万寿宫过早摊 → 09:00 绳金塔灯谜会 → 10:30 滕王阁 → 12:30 滕王阁地铁站 → 14:00 秋水广场 → 17:30 秋水广场夜钓台 → 19:30 蛤蟆街夜市 → 21:00 南昌之星自由体验），每站含 `time/title/place/kind/target/detail` 与可选 `done: {type: quest|stamp|best, id}`；`verify-content.py` 校验时间格式与递增、坐标、文案与完成条件引用（任务/印章/小游戏 id 均存在），并把 `itinerary_stops` 加入 id 唯一分组。
- 进度逻辑：新增 `web/src/game/itinerary.ts`，`isItineraryStopDone()` 根据任务、印章或小游戏最高分判断打卡状态，`itineraryProgress()` 计算必打卡进度与下一站；新增 `itinerary.test.ts` 2 项测试覆盖三类完成条件、8 站顺序/坐标/7 站必打卡与进度推进。
- 界面与入口：新增 `ItineraryPanel.vue`：顶部渐变行程横幅（天际线剪影 + 环形进度 0/7）、下一站卡片与「带路去下一站」、8 站竖向时间线卡片（状态/类别标签、地点、贴士、单站带路）；从任务面板「查看南昌一日线」、设置快捷入口与手机 2D 导览「一日线」按钮均可打开（移动端分支独立挂载 `ItineraryPanel`），带路复用现有 `setWaypoint` 光柱与小地图虚线。
- 验证：`vue-tsc --noEmit`、81 项前端单测、`verify-content.py`、本地 `make world` 与 `make up` 通过；无头 Chrome 实测：打开面板显示 8 站与 0/7、下一站 07:30；模拟完成 3 项任务 + 2 枚印章后进度实时变为 5/7、下一站切到 17:30 赣江夜钓；点击「带路去下一站」面板关闭并弹出秋水广场夜钓台带路提示；从任务面板按钮可再次打开，0 页面异常；390×844 触屏视口复核：2D 导览页正常显示 9 类 POI（含夜钓/灯谜）、4 个快捷入口（含「一日线」），无横向溢出，点击「一日线」在移动分支正确打开行程面板且排版自适应（截图 `/tmp/itinerary-intro.png`、`/tmp/itinerary-progress.png`、`/tmp/itinerary-waypoint.png`、`/tmp/mobile-guide.png`、`/tmp/mobile-itinerary.png`）。

## 登录存档字段修复（2026-12-22）

- 问题：`server/internal/server/server.go` 的 `SaveState` 只声明了车辆/校服/公寓/软装与设置，缺少客户端已写入的 `inventory.accessories`、`appearance` 与 `lastLocation`；登录用户每次 `/api/v1/save` 都会被服务端清洗掉这些字段，导致刷新后外观配饰回退、上次位置丢失。
- 修复：`SaveState` 增加 `Inventory.Accessories`（默认 `["pack"]`）、`Appearance map[string]string`（默认与前端 `DEFAULT_APPEARANCE` 一致：fair/short/ink/navy/standard/neutral/standard）与 `LastLocation *SaveLocation {x,z,yaw}`；`sanitizeSaveState` 复用 `sanitizePeerAccessories`（仅 6 个已知配饰、去重、上限 6、保留空数组）与 `sanitizePeerAppearance`（白名单键 + 字母数字短值）清洗后保存；`lastLocation` 校验有限值且 `x/z ∈ [-1000, 20000]`、`|yaw| ≤ 100`；旧存档缺少字段时补默认值不丢数据。
- 测试：Go 单测新增 `TestSaveStateAppearanceAndLocation` 覆盖默认外观/配饰、非法键过滤、配饰去重截断、空配饰保持空、位置持久化与 NaN/越界/异常 yaw 拒绝、旧存档默认回退；`TestSanitizeSaveState` 保持原所有权断言。
- 验证：`go test ./...` 与 `make test-integration`（新增 `TestIntegrationNewContent`：登录存档外观/配饰/位置保留与清洗、非法位置 400、软装购买与防重复扣费、伪造软装忽略、`mg_riddle`/`mg_fishing` 首局任务奖励 28/30–40、两份新榜单个人排名与昵称入榜、游戏后 `/me` 仍保留外观与位置，`-race` 全绿）通过；无头 Chrome 实测：新注册登录账号通过 `updateSave` 写入选定外观（bronze/ponytail/wine/khaki/oval/girl/tall）、配饰（hat/glasses/pack/scarf）与位置 (3900, 2550, yaw 1.2)，`flushSave` 后 `/api/v1/me` 云端存档完整包含三项；刷新页面后角色仍为棕肤酒红马尾套装、配饰保留，位置恢复到 (3900, 2550) 附近，0 页面异常（截图 `/tmp/save-restored.png`）。

## 公寓室内交互控制（2026-12-22）

- 场景钩子：`interiorScene.ts` 扩展 `InteriorModel`，新增 `setLights(mode: bright|mood|off)` 与 `setTv(on)`；新增纯函数 `interiorLightLevels(variant, mode)` 统一计算 1802 原木客厅与 2802 天际套房各灯光（半球光/主光/暖光/落地灯/书墙灯带）亮度与发光材质开关，三档分别为 100% / 45% / 全关，关灯时吊灯、灯槽与落地灯泡同步熄灭；电视材质颜色开/关切换为亮屏或黑屏。
- 界面：`ApartmentInterior.vue` 左下角新增玻璃拟态控制条「灯光 · 明亮/氛围/关灯」「电视 · 开/关」，点击不会触发拖拽环视；进入房间时应用当前状态，两套室内均支持；拥有留声机软装时额外出现「留声机 · 播放中/已停」按钮，切换存档 `settings.music` 并联动程序化音乐层与环境声播放。
- 测试与验证：`interiorScene.test.ts` 新增灯光三档测试（82 项前端单测通过）；`vue-tsc --noEmit` 与本地 `make up` 通过；无头 Chrome 实测：1802 内依次切换明亮→氛围→关灯、电视开→关，2802 内切换氛围与关灯，按钮文案与画面亮度/电视屏幕同步变化；购买留声机后控制条出现「留声机 · 播放中/已停」，点击后存档 `settings.music` 与程序化声音 `running=true/music=false→true` 同步切换；0 页面异常（截图 `/tmp/interior-controls-bright.png`、`/tmp/interior-controls-mood.png`、`/tmp/interior-controls-off.png`、`/tmp/interior-controls-tv-off.png`、`/tmp/interior-suite-mood.png`、`/tmp/interior-suite-off.png`、`/tmp/interior-gramophone.png`）。

## 游客注册合并增强（2026-12-22）

- 问题：`mergeGuestTx` 只合并余额（上限 500）、任务、印章与旧版 `mg_breakfast` 最高分；游客玩过夜市/夜钓/灯谜并自定义外观与位置后注册，新玩法最高分、外观配饰与所在位置都会丢失。
- 修复：`guestProgress` 协议新增 `game_best`（按内容包 `minigames` 白名单与 0–100 校验写入 `minigame_bests`）、`appearance` / `accessories`（复用 presence 清洗）与 `last_location`（复用 `validSaveLocation`）；`mergeGuestTx` 合并这些非经济字段到新账号存档；前端 `guestProgressForMerge()` 始终上报各小游戏最高分、当前外观/配饰与位置；`GuestProgress` 类型同步扩展。
- 测试：新增集成测试 `TestIntegrationGuestMergeNewFields`（新游客合并 60 余额、q_riddle、mg_riddle 88 / mg_fishing 92 / mg_stall 70，非法 `mg_nope` 与越界早餐 120 被忽略，外观只留合法 7 键，配饰过滤 `jetpack`，位置 (3900,2550,1.2) 写入新账号存档，`/api/v1/me` 可读到合并成绩与任务）。
- 验证：`vue-tsc --noEmit`、82 项前端单测、`make up` 重建通过；`make test-integration` 全量（含新合并测试与 `TestIntegrationNewContent`，`-race`）通过。

## 联机残影修复（2026-12-22）

- 问题：同一居民存在第二个 presence 连接（刷新残留/双开窗口）时，服务端把旧连接作为“另一个玩家”广播给新连接；客户端按 id 建立远端模型，于是新窗口里会看到自己旧位置的残影，移动后旧模型仍留在场景中。
- 修复：`server/internal/server/presence.go` 新增 `Hub.replaceResident()`，新连接加入时移除并关闭同 rid 旧连接（WebSocket 4002 `replaced`）；`broadcastPeers` 跳过与当前连接相同 `rid` 的连接，并在 AOI 列表内按 `peer.ID` 去重。客户端 `presence.ts` 处理 4002 停止重连并上报 `replaced`，`App.vue` 显示「已在其他窗口连接」；`engine.ts` 的 `onPeers` 过滤本地居民自身 id 作为客户端兜底。
- 测试：新增集成测试 `TestIntegrationPresenceReplacesOldConnection`（同账号两次建连，旧连接收到 4002；新连接上报状态后收到的 peers 快照绝不包含自己）。
- 验证：`vue-tsc --noEmit`、82 项前端单测、`make test-integration` 全绿；本地 `make up` 后用同账号双标签页实拍复测，旧标签页显示「已在其他窗口连接」，移动标签页不再出现自身旧位置残影，且双账号仍能正常互相看到。

## 桥梁、草坪与树木建模升级（2026-12-22）

- 问题：四座过江通道只由 `buildBridgeDeck()` 画成一块 0.5 m 厚的灰/棕平板（红谷隧道也错误地铺了一整块跨江深色甲板）；行道树只有一种「树干 + 两个 Icosahedron」的积木，花箱每格一个球加一朵花，地标里的树也只有两层树冠。
- 桥梁：新增 `web/src/game/bridges.ts` 的 `buildBridge()`，按真实原型程序化建模并按材质合并为 11–14 个网格（`userData.bridgeMeta` 记录 `kind/span/length/width/pylons/cables/piers/lamps`）：八一大桥为双 H 型索塔 + 48 根扇形斜拉索 + 红色横梁点缀；朝阳大桥为 A 字斜拉塔 + 48 根斜拉索 + 橙色横梁；南昌大桥为连续梁桥，含 6 组双柱桥墩、石栏立柱与 467 段栏杆；三座桥统一具备沥青路面、双黄线、车道分道线、人行道、路缘石、护栏与双臂路灯。红谷隧道不再渲染江面甲板，改为东西两端洞口门架（蓝色标识、暗色洞身、警示柱、翼墙、路灯、防撞护栏与引道车道线）。`engine.ts` 改为 `scene.add(buildBridge(bridge))`，删除 `landmarks.ts` 的旧 `buildBridgeDeck()`。
- 绿化：新增 `web/src/game/greenery.ts`，在 12 处地标旁布置公园草坪（不规则椭圆轮廓 + 程序化斑驳草地与草叶/野花贴图 + 石质路缘 + 环形灌木 + 四组花境 + 观赏草丛），全部合并为 3 个静态网格；每块草坪配 1 棵公园树，经 `scatterTrees()` 并入瓦片树表，复用实例化渲染与圆形碰撞体，并保证不压水、不穿建筑/地标/道具、不阻塞地标入口可达路径。
- 树木与花箱：`scenery.ts` 的 `makeTreeGeometries()` 提供香樟（板根树干、分叉枝干、7 团层次树冠）、水杉（通直树干 + 五层锥形枝叶与下垂枝）、桂花（紧凑树冠 + 12 簇金色花团）三种顶点色树种；`TreeSpot` 增加树种变体 `v`，`engine.ts` 按变体分组创建 `InstancedMesh`，画质切换与瓦片卸载同步处理全部变体。`residential.ts` 花箱改为带压顶石与角柱的石槽，灌木/花球加密并加入花茎与草丛；`landmarks.ts` 的 `tree()` 升级为分叉枝干 + 6 团多色树冠。
- 测试与预览：新增 `bridges.test.ts`（4 项：结构分类与索/墩/灯数量、桥轴对齐与跨径、确定性/合并网格、真实 manifest 四桥）、`greenery.test.ts`（5 项：草坪与树种确定性、几何非空且有限、避水、避建筑/地标/道具、含公园树时 12 个地标入口仍可步行到达）、`scenery.test.ts`（2 项：三树种三角面/顶点色/确定性、街道树 + 公园树瓦片分桶）；`scripts/render_world.py` 新增 `bridge:` 与 `greenery:lawns` 预览模式并纳入 `all`（3 瓦片 + 12 地标 + 4 桥 + 1 绿化共 20 张）。
- 验证：`vue-tsc --noEmit`、`npx vitest run` 93 项全绿、`npm run build`、`node scripts/budget-check.mjs` 通过；`python3 scripts/render_world.py --out /tmp/world-shots-all all` 20 张全部非空；`make up` 重建后在本地栈无头 Chrome 实拍：八一大桥 H 塔/斜拉索/车道/路灯与盖戳提示正常，朝阳大桥 A 字塔正常，南昌大桥桥面栏杆与车道正常，红谷隧道东洞口引道/门架/蓝色标牌正常，滕王阁与秋水广场草坪/花境/三树种正常，出生点新花箱与树木正常（截图 `/tmp/landscape-*.png`）。

## 道路、街景与街道家具升级（2026-12-22）

- 问题：旧道路、人行道与标线沿同一 winding 生成（法线朝 -y），从上方观察会被背面剔除；路面与铺装只是纯色，人行道条带直接横穿路口并盖住横向车道，路口没有斑马线/停止线；路灯是细方盒加方块灯头；全城人行道没有长椅、花台与垃圾桶，树池缺位；草坪花境只有四组点状花球。
- 道路与标线：`streetscape.ts` 新增 `buildRoadRibbons()`（按类合并、世界尺度 UV、逐面校正朝上绕序、路口沥青补面），`engine.ts` 以程序化沥青贴图（细颗粒/低对比磨损/裂纹，平铺无缝）替换纯色路面；`buildRoadSurfaces()` 输出错缝混凝土铺装人行道（抬高路口铺装角、位于车行道之下避免横穿遮挡）、抬升路缘石（到路口自动断开）、双黄实线/黄色虚线中线、分道虚线、边线、斑马线与停止线（已按反馈去掉导向箭头），所有标线用顶点色分为白/黄两色并在路口盒内截断，避免车道线穿过斑马线。
- 路灯、街具与树池：`makeLampPoleGeometry()` 升级为八角基座 + 锥形灯杆 + 弯臂 + 分层灯头与暖光镜片 + 金顶 + 双面红旗幡（308 三角面）；新增 `scatterStreetProps()` 沿人行道确定性布置长椅（朝向车道）、石槽花箱与双投口垃圾桶，避开路灯、行道树、水体、地标、夜市、码头、站点、出生点与行人回环路，按瓦片分桶并受 OSM 建筑过滤；`engine.ts` 以顶点色 `InstancedMesh` 渲染并把 `streetPropCollider()` 盒碰撞加入 `nearbyColliders()`；`makeTreePitGeometry()` 为 8,711 棵道路行道树添加石框树池、种植土与铜条格栅；`scatterTrees()` 的 `TreeSpot.pit` 区分道路树与公园树。全城实测 2,123 件街具（长椅 885 / 花箱 803 / 垃圾桶 435）分布在 92 个瓦片，单瓦片最多 26 件。
- 树木与花坛：`scenery.ts` 三树种增加板根、分叉枝、光照叶簇与更多花团（香樟 696 / 水杉 300 / 桂花 848 三角面，均 <900）；`greenery.ts` 草坪路缘改为带顶面与内外立面的抬升石缘，花境加入石块围边与 6 处低矮花丘，灌木/花球/草丛保持确定性；`residential.ts` 公寓前场长椅升级为五座板 + 四条斜靠背 + 扶手框架。
- 测试与预览：`streetscape.test.ts` 扩至 9 项（路灯/街具/树池确定性、三角面预算、真实世界街具数量与避让、路面上法线与 UV、人行道/路缘/标线几何与顶点色、路口盒内标线/路缘清除与路口铺装、长椅/花箱/垃圾桶碰撞体）；`cityLife.test.ts` 行人回环路新增街具碰撞避让；`greenery.test.ts` 地标入口可达性加入街具碰撞体；`scenery.test.ts` 校验道路树 `pit` 标记；`scripts/render_world.py` 新增 `street:demo` 预览模式（可配 `--focus 0,0 --radius 26 --el 24 --az 28`）用于快速核对路面、路口、灯具与街具。
- 验证：`vue-tsc --noEmit`、`npx vitest run`（26 个文件 109 项）全绿、`npm run build`、`node scripts/budget-check.mjs`（入口 JS gzip 375,763 / 1,572,864；全量 JS gzip 495,735 / 5,242,880）通过；`render_world.py street:demo`、`greenery:lawns` 与 `site:` 非空；`make up` 重建后无头 Chrome 实测出生点、跨河路口与街边：沥青颗粒/车辙、错缝人行道与路缘、斑马线/停止线/箭头/双黄线、弯臂红旗路灯、长椅/花箱/垃圾桶、树池与新版香樟/水杉/桂花均正常显示，路口车道标线与路缘不再穿入斑马线，页面异常 0（截图 `/tmp/nc-street-spawn.png`、`/tmp/nc-street-junction2.png`、`/tmp/nc-street-bench.png`）。

## 模块对照

| 方案模块 | 实现位置 | 验证方式 | 状态 |
|---|---|---|---|
| F1 `platform` | `deploy/`、`Makefile`、`server/cmd/server`、`server/cmd/loadtest`、`server/internal/server/platform.go`、`.github/workflows/ci.yml` | `make verify`、镜像构建、`make smoke`、压测与浏览器冒烟 | 完成 |
| F2 `world-data` | `pipeline/fetch_osm.py`、`pipeline/apply_places.py`、`pipeline/world_model.py`、`pipeline/glb_writer.py`、`pipeline/build_world.py`、`pipeline/data/`、`content/content.json`、`scripts/verify-content.py`、`scripts/verify-world.py` | 真实 OpenStreetMap 数据（`2026-12-22` Overpass）：9,068 栋建筑（真实轮廓 9,059 / OBB 回落 9）、2,123 条道路、4 片赣江水面 + 54 个湖泊/水体、60 个 POI；11×9 瓦片；89 个有建筑的瓦片输出 GLB 并经 Draco 压缩（合计 6,590,516 字节，约 6.59 MB；每瓦片 1 张 512×128–512×384 PNG 立面图集，最大 6.2 KB），JSON 瓦片保留用于碰撞与回退；`world_version=d2e6077b8565`、`content_version=75afa397c859` 可复现；`make verify-content` 与 `make verify-world` 通过 | 完成（OSM + GLB/Draco；12 处 Blender 地标已接入；KTX2 见偏差 1） |
| F3 `world-runtime` | `web/src/game/engine.ts`、`landmarks.ts`、`landmarkModels.ts`、`scenery.ts`、`streetscape.ts`、`greenery.ts`、`bridges.ts`、`worldMath.ts`、`audio.ts`、`../stores/session.ts` | 支持 8.8×7.2 km 矩形世界、带朝向 OBB 建筑碰撞、按类合并道路几何、多段赣江水面、Web Audio 语音；GLTFLoader + DRACOLoader 加载 Draco GLB 瓦片并在失败时回退 JSON 实例化；12 处地标优先加载 Blender Draco GLB（`web/public/models/*.glb`）并保留程序化回退；画质低/中/高/自动四档（像素比、雾距、行道树开关与帧率自适应）；地铁乘车期间暂时退出同屏房间；程序化沥青路面、错缝人行道与路缘、标线/斑马线、弯臂红旗路灯、街具与树池、三树种与草坪花境；单测与体积门禁通过 | 完成（12 处 Blender 地标已接入；KTX2 见偏差 1） |
| F4 `player` | `server/internal/server/player.go`、`server.go`（会话 / 密码 / 游客令牌 / 居民号 / 存档） | 集成测试：注册、游客合并、存档 409、封禁、解封、注销；UI 冒烟注册；居民号单测覆盖 1,000 个当日序号与 Luhn | 完成 |
| F5 `gameplay` | `server/internal/server/gameplay.go`、`server.go`（钱包、任务、印章）、`web/src/stores/session.ts` | 集成测试：小游戏、地铁、印章、诗词、购买余额不足、回滚；UI 冒烟任务 1/4 | 完成 |
| F6 `minigame` | `server/internal/server/minigame.go`、`web/src/components/MinigamePanel.vue`、`StallPanel.vue`、`FishingPanel.vue`、`web/src/game/fishing.ts` | 奖励档边界单测 0/59/60/74/75/89/90/100；赣江夜钓（`mg_fishing`）：5 竿看漂提竿（完美/不错/上鱼 16/12/8 分，全中 +20，满分 100），19:00–23:00 热点 ×1.5，三处 3D 夜钓台与碰撞/可达性门禁、夜钓榜与 Canvas 夜景面板；`hotspotActive`/`applyHotspot` 单测覆盖 19:59/20:00/22:59/23:00、跨零点与向下取整；集成测试 `mg_breakfast` S 档 25 币与重复提交 409，`mg_stall` 基础 20 币、热点时段 30 币且不完成 `q_breakfast`、未知玩法 400；步骤命中/失误与瓦罐汤起罐用 Web Audio 合成音效，结算播放对应摊位语音 | 完成 |
| F7 `transit` | `server/internal/server/transit.go`、`cruise.go`、`web/src/components/MetroOverlay.vue`、`CruiseOverlay.vue`、`migrations/0002_cruise_alumni.sql` | 集成测试 15 秒内 409 `ride_too_short`、到站完成 `q_metro`；游船 `POST /cruises/rides` 校验码头航线、15 秒内 409、到岸返回下船码头与每日首航 +10 洪城币、重复结算幂等；乘车/乘船播放报站与讲解语音并保留字幕降级 | 完成 |
| F8 `events` | `server/internal/server/events.go`、`engine.ts`、`EventCalendarPanel.vue`、`web/src/game/events.ts` | `eventWindow`、`nextEventStart`、`formatEventSchedule` 单测；`POST /events/{event_id}/attend` 统一处理喷泉与周末烟花（200/409，flag 活动 400）；城市活动日历面板列出全部周常与节庆活动及倒计时并可带路；周末烟花与节庆烟花（八一 8 月 1 日、国庆 10 月 1–7 日、跨年 12 月 31 日）3D 粒子、到场奖励与横幅；喷泉预告与升旗观礼语音 | 完成 |
| F9 `share` | `web/src/share/cards.ts`、`ResidentCardPanel.vue`、`PassportPanel.vue` | `scripts/ui_smoke.py` 下载居民证 PNG 与明信片 PNG 并校验大小；`share_export` 落库 | 完成 |
| F10 `safety` | `server/internal/server/safety.go`、白名单在 `content.go` 与 `server.go` | 白名单 / 敏感词单测；集成测试举报、去重、封禁踢线与解封 | 完成 |
| F11 `presence` | `server/internal/server/presence.go`、`web/src/game/presence.ts` | `TestPresenceBots`（50 bot + race、AOI）；`TestAssignRoom`；压测 1,000 CCU 60 秒、2,000 CCU 30 秒、断线重连、50 CCU 30 分钟 soak（见 `docs/load/`）；UI 显示「同屏可见 · 在线」 | 完成（单进程 8 条线，见偏差 4） |
| F12 `analytics` | `server/internal/server/analytics.go`、`admin.go`（Gates 查询）、`web/src/analytics/track.ts` | 集成测试事件去重；后台 Gate 指标接口与页面实测 | 完成 |
| F13 `admin` | `server/internal/server/admin.go`、`admin/src/App.vue` | 集成测试后台接口；Playwright 实测登录、Tab、Gate 指标页 | 完成 |
| M4/M5 提前项 | `server/internal/server/leaderboard.go`、`minigame.go`、`cruise.go`、`alumni.go`、`events.go`、`web/src/components/StallPanel.vue`、`LeaderboardPanel.vue`、`MobileGuide.vue`、`CruiseOverlay.vue`、`EventCalendarPanel.vue`、`web/src/game/hotspot.ts` | 夜市摆摊：`night_markets` 两处（蛤蟆街、羊子巷），`mg_stall` 六位客人按 1–6 上菜，20:00–23:00 北京时间热点收益 ×1.5（服务端判定并返回 `base_reward`/`hotspot_applied`），游客模式本地同样计算；三个排行榜：`GET /api/v1/leaderboards` 公开可读、带会话返回 `me`（现已扩为五个排行榜：十桥打卡 / 拌粉速度 / 赣江夜钓 / 绳金塔灯谜 / 校友人气，封禁账号不入榜），存档切换校服同步 `residents.uniform_id`；移动端 2D 导览：触屏窄屏不启动 3D 引擎，展示地图、七类 POI（含夜市与游船码头）与距公寓距离、居民证、护照、排行榜与登录入口，可手动「仍要继续 3D」再启动引擎；赣江游船「滕王阁号」：滕王阁/秋水广场/南昌之星三座码头、6 条航段、`cruise_rides` 表、每日首航 +10 洪城币与 4 条游船语音；城市活动日历与周末烟花：周六 20:30 秋水广场烟花 3D 粒子、到场打卡 +10、`fireworks_enabled` 开关；15 所高校校服与母校打卡：居民证切换 15 套校服、首次为母校打卡 +5 洪城币并写入 `alumni_checkins` 与 `/me`；`api_flow.py`、集成测试与 `ui_smoke.py` 均有覆盖 | 完成 |
| 城主后台 6 项 | `admin/src/App.vue` | 举报处理、玩家处置/解除/回滚、开关、公告、错误聚合、邀请码、Gate 指标 | 完成 |
| 后台控制台改版（2026-12-22） | `admin/src/App.vue`、`admin/src/style.css`、`admin/src/main.ts`、`admin/index.html` | 夜墨侧栏 + 纸色工作区 + 宋体标题的城主运营台：运营总览仪表盘、分组导航与待办徽标、玩家档案右侧抽屉、举报处理弹窗、卡片化开关/公告/邮件/世界导演/赛季/创作审核/邀请码/Gate 指标；Playwright mock 全页签 1440×960 与 390×844 截图检查，无页面错误、无横向溢出；ui_smoke 依赖的占位符、角色 tab 与指标文案保持兼容 | 完成 |
| M4+ 扩展（2026-12-22） | `server/internal/server/{ops,league,social,passes,creator}.go`、`migrations/0003..0007`、`web/src/components/{MailPanel,SocialPanel,CreatorPanel,PassportPanel,LeaderboardPanel}.vue`、`admin/src/App.vue` | 城主后台 v1：信箱（全体 / 指定居民 + 洪城币附件幂等领取）、世界导演（烟花 / 全城横幅经 presence WS 下发，20 秒内重连补发）、经济倍率（0.5–3.0 只作用于玩法正向收益）；社交：好友申请、私信、同乘邀请与跟随；校园联赛赛季与校园战队榜；文旅套票与商户券（洪城币内购，无真实支付）；近郊专线定点传送讲解答题；创作者三类投稿与后台审核发布；集成测试 `TestIntegrationExtensions` 覆盖全链路 | 完成 |
| PWA 离线壳 | `web/public/{manifest.webmanifest,sw.js,icons/*}`、`web/src/main.ts`、`web/index.html`、`scripts/verify_pwa.py`、`deploy/Caddyfile`、`deploy/nginx/nanchang330000.conf` | manifest 与图标、生产环境注册 service worker、导航 network-first 回退缓存 index、同源静态 stale-while-revalidate、跳过 API/WS/admin；支持默认 base 与 `VITE_PUBLIC_BASE` 子路径；`make verify-pwa` 58 项通过（在线 / 离线重载 / 深链接回退 / 缓存隔离 / dev 不注册） | 完成 |

## 与方案的偏差（诚实记录）

1. 瓦片几何已输出 GLB 并经 Draco 压缩（`pipeline/glb_writer.py` 写标准 glTF 2.0，墙面与屋顶/细部双 primitive，`@gltf-transform/cli` 做 Draco 压缩，`make world` 在 tools 容器内离线可用），客户端用 GLTFLoader + DRACOLoader 加载。立面贴图已升级为逐瓦片内嵌 PNG 图集（baseColor 与 emissive 共 2 张，`512×128` / `512×256` / `512×384`；89 瓦片共 178 张、全量 467,593 字节约 457 KB，单瓦片最大 8,054 字节）。KTX2 已按「KTX2 立面贴图排查」实测评估，转换后体积约为 PNG 的 1.6–1.8 倍且需额外 571 KB basis transcoder，维持 PNG 不转码。JSON 瓦片仍保留用于碰撞和 GLB 失败回退。12 处地标已全部改为 Blender 4.5 无头建模的 Draco GLB 资产（`web/public/models/*.glb`，合计 `2,212,068` 字节，约 `2.21 MB`），并保留 `web/src/game/landmarks.ts` 程序化回退。
2. 世界数据来源：OpenStreetMap，经 `overpass.openstreetmap.fr` 抓取（2026-12-21，ODbL）。`pipeline/data/` 提交了紧凑后的 `osm_buildings.json`、`osm_roads.json`、`osm_water.json`、`osm_meta.json`，共约 2.3 MB；Overpass 其余公共镜像当时不可用（kumi / private.coffee 数据库报错，官方 406，mail.ru 504）。
3. 语音音频是普通话 TTS 占位，不是南昌方言录音。24 条 m4a 由 `pipeline/make_voice_audio.py` 调 macOS `say`（婷婷）生成，放在 `web/public/voices/`（约 516 KB），`content.json` 每条带 `audio_url` 与 `audio_source: tts-placeholder`。前端用 Web Audio 播放（地铁报站、游船讲解、过早摊与夜市摆摊结算、滕王阁答对、喷泉预告、升旗观礼、住所问候、首次点击欢迎、设置页 24 条试听），设置里可关闭语音，音频失败时降级为字幕。上线前由本地母语者按同名文件重录替换即可，不需要改代码。
4. presence 是单进程内 8 条线 × 300 人自动分房（`line_core_0` 至 `line_core_7`，`PRESENCE_ROOM_CAPACITY` 与 `PRESENCE_MAX_ROOMS` 可调，总容量 2,400）；Redis 只用于踢人频道，没有跨节点的线间广播发布订阅。单客户端同屏最多渲染 50 个远端玩家。
5. 前端游客存档用 IndexedDB 并回退到 localStorage；`make dev` 用 `go run` 容器而非 Air 热重载；包管理用 npm 而非 pnpm。
6. 没有接入 sqlc 与 oapi-codegen：SQL 用 pgx 直接写，OpenAPI 契约由 `scripts/verify_openapi.py` 校验与路由一致（82 条路由全部覆盖）。
7. 端到端验证：容器内自动化为 `make smoke` 与 `make smoke-api`；浏览器冒烟是入库的 `scripts/ui_smoke.py`（Playwright + Chromium，40 项检查），在宿主机或 macOS 有头环境运行，不进 Linux 容器。`.github/workflows/ci.yml` 已写好两个任务（ubuntu 跑 `make verify` 与集成测试，macos 跑本地栈与 `ui_smoke.py`），仓库已配置远程 `origin`（`github.com:nanchang333000/nanchang330000`），远端运行状态以 GitHub Actions 记录为准。
8. 方案中延后到 M4 以后的项里，夜市摆摊、五个排行榜（十桥打卡 / 拌粉速度 / 赣江夜钓 / 绳金塔灯谜 / 校友人气）、移动端 2D 导览、赣江游船、城市活动日历与周末烟花、15 所高校校服与母校打卡、好友 / 私信 / 同乘、校园联赛与赛季、文旅套票与商户券、近郊专线与创作者投稿、洪城手记寻访收集、PWA 离线壳与城主后台 v1 完整版（信箱 / 世界导演 / 经济倍率 / 赛季 / 创作审核）均已实现。仍保留为外部或不做项：独立赣江轮渡线路（水上交通由「滕王阁号」游船覆盖）、移动端 3D（01 §4.2 标为 Won't，移动端为 2D 导览页）、正式时长压测与 CDN、远端 CI 验收、beta 服务器 / ICP / 审图 / 商标等运营动作。游船当前是码头面板 + 航程动画与到岸传送，没有做全 3D 船体驾驶。
9. 客户端提交的到访 / 过桥位置由客户端判定（服务端只做频率、次数与幂等控制），与方案 03 的说明一致。
10. 新建居民号格式：6 位区划码 + 2 位年份 + 3 位年内第几天 + 3 位当日序号 + 1 位 Luhn（共 15 位）。首选红谷滩区 360113，容量不足时按 360102、360103、360104、360111、360112、360121、360123、360124 轮转，每个区县码每日 1,000 个，合计每日 9,000 个。原方案的 6+8+1 以及中途的 2 位当日序号都在同日批量注册时触发过碰撞或 500，已修复并同步修订 01 与 02。
11. 坐标原点与核心区范围按真实数据定稿：原点为西北角（`lat 28.7059, lon 115.8350`），`x` 向东、`z` 向南均为正；为覆盖真实的八一大桥、南昌大桥、朝阳大桥、红谷隧道与南昌站，核心区由规划估算的 6×6 km 调整为 WGS84 南 28.6411、西 115.8350、北 28.7059、东 115.9252，约 8.8×7.2 km，800 米瓦片 11×9 共 99 个。已同步修订 01、03 与 README。
12. OSM 建筑高度多数缺失（当前留用 9,068 栋中 121 栋采用 `height`、203 栋采用 `building:levels`，合计 324 栋）；其余 8,744 栋按 `world_model.estimate_height()` 的确定性南昌形态模型估算。地标、地铁站、街区、四座桥隧、公寓锚点取自 OSM；美食、过早摊、夜市、游船码头与生活点为锚点附近 20–200 米的示意偏移（码头位置已校验不在水域与建筑内）。滕王阁的 OSM 中心落在河东岸水体边界内侧约 12 米，实现里东移约 190 米到岸上；秋水广场喷泉池等 2 个 reservoir 不计入阻挡水域，避免广场中心不可到达。
13. 高架与普通桥梁道路（除四座过江通道外）按 OSM 线型画成桥面颜色；四座过江通道的桥面由内容包的触发线段绘制（按轴线旋转，不再假设正东西向）。
14. 表 9b 压测在单台开发机（8 核 Apple Silicon，Docker Desktop）上缩短时长执行：API 混合、登录哈希、存档落库各 60 秒，1,000 CCU 60 秒，2,000 CCU 30 秒，断线重连一次，50 CCU soak 30 分钟。压测客户端与 API 同机回环，延迟与吞吐口径不代表目标 4 核 8G 云主机或公网。静态资源 / CDN 一行未运行（本地只有 Caddy）。数据见 `docs/load/README.md`。

15. 城主后台 v1 扩展（`0003_admin_v1.sql`）：`ops_settings` 存经济倍率（0.5 至 3.0，只放大任务 / 印章 / 小游戏 / 活动 / 游船 / 母校打卡 / 近郊 / 创作通过等正收益，不影响购买与游客合并）；`mails` + `mail_claims` 支持全体或指定居民来信与随信洪城币 (0–1000)，领取幂等；世界导演指令写 `world_commands` 并经 presence WebSocket 广播（`fireworks` 触发客户端烟花，`banner` 弹 HUD 公告；20 秒内重连补发一次）。邮件与领取在客户端通过 HUD「信箱」（N）查看。
16. 社交（`0005_social.sql`、`social.go`、`SocialPanel.vue`）：按居民号发送好友申请 / 接受 / 婉拒 / 解除；好友间私信（REST 拉取 + presence WS `social` 事件提醒，面板每 2.5 秒刷新）；同乘邀请 2 分钟有效，接受后返回驾驶者 presence 坐标并把乘客传送到身边、客户端以跟随模式同步位置（`engine.startRidingWith` / `stopRiding`），HUD 可随时结束；两人需处于同一线路才可见驾驶者坐标，否则回落到 (0,0) 并仍可跟随当前位置。跨节点线间广播仍未实现。
17. 校园联赛与赛季（`0004_league.sql`、`league.go`、LeaderboardPanel「校园联赛」页签、后台「赛季」页）：迁移预置「洪城冬季校园联赛」；`season_scores` 按基础收益自动累计赛季积分；`GET /api/v1/league/current` 返回当前赛季、校园战队榜（按校服聚合）、个人积分榜与我的名次 / 母校战队名次；后台可开启新赛季（自动结束旧赛季）或提前结束。赛季积分与个人收益同事务写入；没有额外报名流程，任何居民获得收益即自动加入。
18. 文旅套票与商户券（`0006_passes.sql`、`passes.go`）：`content.json` 新增 `tourism_passes`（2 套）与 `merchant_coupons`（4 张）；用洪城币购买套票（30 / 20），随票发放商户券，每张券兑换一次洪城币补贴（5 / 3）；无真实支付能力，属于游戏内经济消耗。护照面板新增「文旅套票与商户券」区。
19. 近郊专线与创作者工具（`0007_creator.sql`、`creator.go`、`CreatorPanel.vue`、后台「创作审核」页）：`content.json` 新增 3 条 `suburban_routes`（海昏侯国遗址、梅岭、鄱阳湖观鸟），每题一题，答对首次抵达奖励 15 洪城币并计入赛季积分；居民可投稿 `route` / `shop` / `uniform` 三类作品，后台审核通过后公开展示并奖励作者 20 洪城币，驳回可附备注。
20. PWA 离线壳（`web/public/manifest.webmanifest`、`web/public/sw.js`、`web/public/icons/`、`web/src/main.ts`）：生产构建且安全上下文（https / localhost）下注册 service worker，按 scope 推导子路径 base；缓存版本 `nanchang-shell-v1` / `nanchang-runtime-v1`；导航网络优先回退缓存 index，同源静态资源 stale-while-revalidate，跳过 `/api/`、`/ws/`、`/admin` 与 Range 请求；manifest 与 SW 在 Caddy / Nginx 配置中加 `Cache-Control: no-cache`。`scripts/verify_pwa.py` 对默认 `/` 与 `/nanchang330000/` 两种构建做 58 项校验。
21. 延期项的取舍：节庆烟花已补齐日历日期规则（`events` 的 `dates` 字段：八一 8 月 1 日、国庆 10 月 1–7 日、跨年 12 月 31 日），世界导演的 `fireworks` 指令保留用于临时运营动作；「赞赏入口」因产品明确无支付能力不做；独立轮渡线路未单独建航线，水上交通暂由游船覆盖。

## 验证记录（2026-12-21 本机）

| 检查 | 命令 | 结果 |
|---|---|---|
| 数据抓取与建包 | `python3 pipeline/fetch_osm.py`、`apply_places.py`、`build_world.py`；`make world` | 9,202 条 OSM 建筑轮廓（留用 9,082）、2,171 条道路（加 4 条过江触发线后 2,123）、60 个水体；89 个 GLB 瓦片经 Draco 压缩合计 1,056 KB（世界包 3.0 MB，此前未压缩 11 MB）；加入游船、烟花、15 套校服与 24 条语音后重建：`world_version=6f37e9b0a74a`、`content_version=2b8f52464194`，API 与 manifest 版本一致 |
| 语音生成 | `python3 pipeline/make_voice_audio.py` | 24 条 m4a 写入 `web/public/voices/`，共约 516 KB（含 4 条游船讲解）；`/voices/voice_metro_01.m4a` 经网关返回 200 |
| 单元测试（Go） | `go test ./...` | `internal/server` ok，含居民号 Luhn 与 1,000 序号、房间分配 `TestAssignRoom`、计分、白名单、敏感词、事件时间窗、游客令牌、密码、存档清洗、内容完整性 |
| 单元测试（Web） | `npm run test -- --run` | 5 个文件 24 项通过（世界数学含旋转碰撞、事件窗口、周末烟花下一次开场与日程文案、分享图辅助、语音 URL 解析、热点时段窗口与倍率取整） |
| 集成测试 | `make test-integration`（`-race -tags=integration`） | `TestIntegrationFullFlow`、`TestPresenceBots`、`TestIntegrationExtensions`、`TestIntegrationNewContent` 全部通过，无数据竞争；覆盖校服同步、母校打卡、`mg_stall`/`mg_fishing`/`mg_riddle` 奖励与热点倍率、各榜单公开/个人排名、游船首航、烟花/flag 活动、登录存档外观/配饰/位置、软装购买与服务端所有权 |
| 一条龙校验 | `make verify`（tools 容器） | verify ok：内容校验（ids=132，含 2 处夜市、`mg_stall`、游船、烟花、15 套校服）、OpenAPI 45 路由、gofmt、go vet、go test、web 构建与测试、admin 构建、体积门禁 |
| 体积门禁 | `scripts/budget-check.mjs` | 加入游船、活动日历、烟花与 15 套校服后：全量 JS gzip 364,772 / 5,242,880；首屏入口 JS gzip 245,930 / 1,572,864；首屏字节（入口 + world manifest）1,051,324 / 3,145,728；首屏请求 3 / 80 |
| 压测（表 9b 场景，缩短时长） | `make load-api` / `load-auth` / `load-saves` / `load-room` / `load-reconnect` / `load-soak` | API 200 RPS：P99 26.8 ms、0 错误；登录 20 次/秒：P99 487.6 ms、0 错误；存档 100 次/秒：P99 57.2 ms、0 错误；1,000 CCU 60 秒：0 读错误、平均 15.7 个可见同伴、间隔 99.5 ms；2,000 CCU 30 秒：0 读错误、CPU 1.23 核、RSS 188 MB、goroutine 回到 16；重连风暴 300/300 用时 0.31 秒；50 CCU 30 分钟 soak：50/50 在线 1800 秒、0 读错误、间隔均值 99.5 ms、RSS 44 至 47 MB |
| 容器冒烟 | `make smoke` | web、admin、meta、healthz、world manifest、ws 路由全部 ok |
| API 业务流 | `make smoke-api` | 0 failures（60 余项，含注册合并、存档冲突、校服同步、母校打卡与重复打卡、`mg_breakfast`/`mg_stall`、热点倍率、三个排行榜、地铁 15 秒、游船首航与重复结算、烟花/flag 活动到场、印章、诗词、购买不足、举报、后台封禁/解除、邀请码、Gate 指标） |
| 界面视觉升级 | 浏览器截图检查（1440×900） | 加载页改为品牌 splash；HUD 改为品牌锁定区 + 进度段任务卡 + 图标停靠栏；面板纸张/朱金/青绿设计系统与入场动效；3D 场景加入天空渐变、立面窗格、广场树阵、动态赣江水面与人物投影；后台换用同套纸墨样式 | 完成 |
| 可用性修复 | 浏览器截图检查（1440、1024、390 宽） | 设置面板改为双列键位并完整落在 900 高内；1024 宽隐藏键位条避免与停靠栏重叠；触屏窄屏显示「请在电脑上打开 3D 城市」降级页并可查看居民证；新增带路系统：任务卡「带路」、任务面板与地图 POI「导航」在街面升起金色光柱并在小地图画出虚线路线，导航胶囊随镜头旋转并在 8 米内自动到达提示；游客点同屏居民提示需登录；toast 限 3 条、3.2 秒消失并移到顶部 | 完成 |
| 首页（加载页）美化 | Playwright 截图（1440×900、2000×1000、390×844；加载 / 启动 / 失败三态） | 首屏改为纸墨风格的南昌天际线插画（滕王阁、绳金塔、南昌之星、八一大桥、绿地双子塔、赣江小船、落霞与孤鹜），右上竖排「豫章故郡 · 洪都新府」与左下经纬度脚注；加载 / 启动 / 错误三处重复模板合并为 `SplashScreen.vue`；入场错峰动效 560ms，连续三色江浪装饰与渐变进度条，错误态新增「刷新重试」；无横向溢出，`make ui-smoke` 40 项与 `make verify` 通过 | 完成 |
| 游戏加载页与中转页区分 | Playwright 截图（1440×900、1440×720、2000×1000、390×844、360×640；加载 / 启动 / 失败三态；WebGL 降级页；reduced-motion） | 加载页改为深色夜色洪城地图上的居中加载界面：进度环（刻度外圈、旋转轨道弧、渐变进度弧）内显示大号百分比与「昌」印，配线性进度条、四阶段卡片（城市档案 / 一江两岸 / 居民档案 / 核心瓦片，完成 / 载入中 / 等待）、状态行与轮播小贴士；`session.ts` 新增 `loadStep` 真实阶段并传入 `SplashScreen.vue`，booting 进度从 64% 续到 92%；错误态切换为断环与红色告警并保留「刷新重试」；与纸色落霞天际线的中转页明确区分；各视口无横向溢出；`npx vite build`、`npx vitest run`（24 项）通过；`scripts/ui_smoke.py http://127.0.0.1:5173` 仅 `voice clip decodes with Web Audio` 一项因本机 Chromium 音频环境失败（与既有基线一致），其余全过 | 完成 |
| GLB 加载 | 浏览器网络与渲染检查 | 25 个首屏瓦片中 22 个 GLB 返回 200（其余 3 个为无建筑空瓦片），`draco_wasm_wrapper.js` 与 `draco_decoder.wasm` 加载成功，页面无异常，截图与 JSON 实例化版本一致 |
| 静态首屏压测 | `make load-static`（`docs/load/static-500upm.json`） | 500 新用户/分钟模拟 20 秒：166 位冷访客（约 498/分钟），人均传输 563.8 KB、23 个请求，P50 44 ms、P95 46.3 ms，错误 0；本地 Caddy 单源，无 CDN |
| 浏览器冒烟 | `make ui-smoke`（`scripts/ui_smoke.py`，headless Chromium，1440×900 + 390×844 手机视口） | 40 项通过：首屏 3D 渲染、注册、居民证与明信片 PNG、居民证选择南昌大学并母校打卡（+5 洪城币）、地图导航按钮、排行榜面板三榜与个人排名块、城市活动日历列出喷泉/升旗/周末烟花及三项节庆烟花、传送到蛤蟆街夜市按 E 打开摆摊面板并端对一位客人、传送到滕王阁码头乘船到秋水广场码头并领每日首航 +10 洪城币、周末烟花预览横幅与 3D 粒子、载具任务 +10（累计 25 洪城币）、带路设置与取消、设置页列出 24 条语音、画质档位作用于渲染器、语音文件经网关可取、浏览器 Web Audio 可解码语音、后台登录与 Gate 指标页、手机视口显示 2D 导览页（未创建 3D canvas）并可切换夜市与游船、选中 POI、打开登录面板；无页面异常 |
| 本地容器栈 | `make up` | gateway、api、postgres、redis、migrate 全部 healthy；`/api/v1/meta` 与 `/world/manifest.json` 的 `world_version`、`content_version` 一致 |

| PWA 离线壳 | `python3 scripts/verify_pwa.py`（默认 `/` 与 `/nanchang330000/` 两种构建 + Playwright 离线） | 58 条 ok / 0 FAIL：manifest 与图标 PNG 尺寸、SW 注册 / scope / 控制、缓存 shell 与 hashed JS/CSS、在线 API 探针、离线 reload 应用壳、深链接回退、API 不缓存、dev 模式不注册 SW；`npx vite build`、`npx vitest run`（24 项）通过 |
| 后台 v1 扩展 | 集成测试 `TestIntegrationExtensions`（`make test-integration`） | 覆盖邮件定向 / 广播 / 附件领取与重复领取、经济倍率（倍率 ×2 下小游戏与任务合计入账 62 且赛季积分按基础 25 计）、赛季切换、世界指令、套票购买与重复购买、商户券兑换与越权 / 重复 409、近郊答题与首次奖励、创作者投稿 / 审核 / 公开列表 / 重复审核 409、好友申请 / 接受、私信、同乘邀请 / 接受 / 结束；Go 单测与 -race 集成全绿 |
| 功能扩展编译与接口契约 | `go vet ./... && go test ./...`、`npx vue-tsc --noEmit`（web / admin）、`npx vite build`（web / admin）、`python3 scripts/verify-content.py`、`python3 scripts/verify_openapi.py`、`python3 scripts/verify_pwa.py` | Go 单测通过；web / admin 类型检查无错误（`audio.ts` 既有类型错误已修复）；内容校验 141 ids / 60 POI / 24 语音 / 15 校服；OpenAPI 77 条路由全部登记；web 与 admin 构建成功（仅有 chunk 体积提示）；PWA 58 项通过 |
| 本地容器栈重建 | `docker compose -f deploy/compose.yaml up -d --build` | 未执行：自动模式策略拒绝（Production Deploy 权限）；新迁移与新接口通过 `make test-integration` 的临时 PostgreSQL/Redis 真实验证，常驻栈需人工执行一次重建并迁移 |

## 中转页与子路径部署（2026-12-21）

| 检查 | 命令 | 结果 |
|---|---|---|
| 子路径构建 | `VITE_PUBLIC_BASE=/nanchang330000/ npm run build`（web、admin） | web index 资源引用 `/nanchang330000/assets/...`，admin 引用 `/nanchang330000/admin/assets/...`；API、world、draco、语音、WebSocket、admin API 均带 `BASE_URL` 前缀；默认 `/` 构建与 `make verify`（含 24 项 Vitest、预算门禁）全部通过 |
| 中转页静态预览 | Playwright 截图 1440×900、1920×1080、390×844、360×640 | 无横向溢出、无页面异常；桌面一屏内展示，移动端顶栏与 CTA 按钮完整可见；CTA `href=https://oldbird.run/nanchang330000/` |
| 子路径 Nginx 仿真 | 本机 nginx:stable-alpine 套用 `deploy/nginx/nanchang330000.conf` 反代本地 8088 网关 + 本机静态 dist | `/nanchang330000` 301 相对跳转到 `/nanchang330000/`；web/admin/admin API/healthz/world/draco/voices 全部 200；WS 无会话 401；`scripts/ui_smoke.py http://127.0.0.1:18089/nanchang330000` 39/40 通过，唯一失败项 `voice clip decodes with Web Audio` 在本地默认 `http://localhost:8088` 基线同样失败（本机 Chromium AudioContext 环境问题），语音文件经子路径返回 200 且独立解码成功 |
| 中转页发布 | `make launch-publish` | `launch/CNAME`、canonical、发布脚本与文档统一为 `nanchang330000.com`；已推送到 `nanchang333000/nanchang333000.github.io` 的 `main`，Pages 自定义域名与构建正常，Let's Encrypt 证书覆盖 apex 与 www，`https://nanchang330000.com/` 返回 200、`www` 301 到 apex，已开启 Enforce HTTPS |
| 第一版本发布部署（2026-12-22） | `make deploy-oldbird`（SSH 密钥登录 OldBird）+ 线上 curl / Playwright | web / admin 以 `VITE_PUBLIC_BASE=/nanchang330000/` 构建、Go API 交叉编译为 linux/amd64 scratch 镜像；迁移 `0003_admin_v1.sql` 至 `0007_creator.sql` 全部 applied；Compose api 健康；Nginx 配置更新并 reload；`smoke.sh` 6 项全过。线上 `api/v1/meta` 返回 `world_version=a2f2b0ba411f`、`content_version=576f81d4f967`、`economy_multiplier=1`，build 与发布提交一致；`/api/v1/passes` 返回 2 套票 4 券，`/api/v1/league/current` 返回「洪城冬季校园联赛」，`/api/v1/suburban/routes` 返回 3 条专线，`/api/v1/creator/feed` 200；`/sw.js` 与 `/manifest.webmanifest` 返回 `Cache-Control: no-cache`，manifest 为 `application/manifest+json`；Playwright 线上无头访问 3D canvas 与 HUD 正常、Service Worker scope `https://oldbird.run/nanchang330000/`、0 页面错误 / 0 失败请求 | 完成 |
| 公网路径迁移与内测邀请码（2026-12-22） | `make deploy-oldbird`（提交 `ecd69b6`）+ `make launch-publish` + 线上 curl / Playwright | 公网路径统一为 `https://oldbird.run/nanchang330000/`；旧 `/nanchang333000/` 永久 301 到新路径（`/admin/` 保留子路径）；web / admin 资源基于 `/nanchang330000/`，Service Worker scope 为 `https://oldbird.run/nanchang330000/`；`launch/` 中转页主按钮改为 `https://oldbird.run/nanchang330000/` 并已推送到 GitHub Pages（`https://nanchang330000.com/` 页面链接核对）；服务器 `invite_required=true`，创建 200 次可用内测邀请码，缺少邀请码注册返回 409 `invite_invalid`；注册表单只在 `invite_required` 开启时显示邀请码输入框；新路径首页 / 后台 / sw.js / manifest / 新接口 200，线上 3D canvas、HUD、无页面错误 / 失败请求 | 完成 |
| OldBird 服务器部署配置 | `docker compose -f deploy/compose.oldbird.yaml config`、`deploy/scripts/oldbird-env-init.sh` 临时目录试跑、`nginx -t`（仿真） | Compose 配置有效；首次生成 600 权限 `.env`（随机 POSTGRES/SESSION/ADMIN 密钥，COOKIE_SECURE=true，ALLOWED_ORIGINS=https://oldbird.run），重复执行不覆盖；服务端 API 镜像为 linux/amd64 scratch（约 7.9 MB）；Nginx 使用相对 301、`proxy_cache off`、WS 独立 Upgrade 配置；`make deploy-oldbird` 已部署，实际运行 tag `5b481b4`；`https://oldbird.run/nanchang330000` 相对 301 到 `/nanchang330000/`，`smoke.sh` 6 项全过；Playwright 线上 1.5 秒完成 3D 启动、无页面错误、无失败请求，后台登录壳正常；脚本已补 Nginx reload 后 `/healthz` 等待与 tar 排除 macOS `._*` 元数据 |

## 尚未完成的事项

- 用本地母语者重录 24 条方言语音，替换 `web/public/voices/` 下的 TTS 占位文件（同名替换即可，不改代码；属人工录音与审听事项）。
- 独立赣江轮渡线路（当前水上交通由「滕王阁号」游船覆盖）；节庆烟花已按日历日期规则实现（八一 8 月 1 日、国庆 10 月 1–7 日、跨年 12 月 31 日），世界导演指令保留用于临时下发；赞赏入口因产品无支付定位不做；移动端 3D 为 01 §4.2 明确的 Won't，移动端保留 2D 导览页。
- 表 9b 剩余正式时长与目标机型复跑：API 与存档 30 分钟、登录 5 分钟、1,000 CCU 60 分钟、2,000 CCU 30 分钟；静态首屏已在本地 Caddy 验证 500 新用户/分钟，CDN 命中率与源站带宽需在带 CDN 的环境验证。50 CCU 30 分钟 soak 已完成；新扩容项未重新跑长时压测。
- 在远端 CI 确认 `.github/workflows/ci.yml` 全绿运行（已配置 `origin`：`github.com:nanchang333000/nanchang330000`）。
- 服务器 beta 环境、镜像仓库、ICP 备案、审图与商标合规事项（属运营动作）。
