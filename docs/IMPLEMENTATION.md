# 实现状态与验证记录

本文件汇总各模块的实现位置、与产品方案的偏差、验证记录及待办。方案原文见 [docs/product/README.md](product/README.md)，v2.0 版本变更见 [CHANGELOG-v2.md](CHANGELOG-v2.md)，2026-12-22 逐项开发流水已归档至 [archive/IMPLEMENTATION-LOG.md](archive/IMPLEMENTATION-LOG.md)，压测详情见 [load/README.md](load/README.md)。

> 当前本地世界包快照（`world-build/manifest.json`，2026-12-23 重建）：`world_version=e8791550df80`、`content_version=69a0b3af69e5`（`content/content.json` 的字段为 `576f81d4f967`，以重新 `make world` 后的 `world-build/content.json` 为准），8,471 栋建筑（真实轮廓 8,463 / OBB 回落 8；高度来源 estimate 8,157 / height 114 / levels 190 / override 10）、1,988 条道路段（来自 2,171 条 OSM 道路，含 251 条高架/立交道路，合计 62.1 km）、4 片赣江水面 + 53 个湖泊/水体、60 个 POI；89 个 Draco 压缩 GLB 瓦片（5,954,688 字节，总三角面 1,233,779，单瓦片最高 42,857 / 150,000）。

## 模块对照

| 方案模块 | 实现位置 | 验证方式 | 状态 |
|---|---|---|---|
| F1 `platform` | `deploy/`、`Makefile`、`server/cmd/server`、`server/cmd/loadtest`、`server/internal/server/platform.go`、`.github/workflows/ci.yml` | `make verify`、镜像构建、`make smoke`、压测与浏览器冒烟 | 完成 |
| F2 `world-data` | `pipeline/fetch_osm.py`、`pipeline/apply_places.py`、`pipeline/world_model.py`、`pipeline/glb_writer.py`、`pipeline/build_world.py`、`pipeline/data/`、`content/content.json`、`scripts/verify-content.py`、`scripts/verify-world.py` | 真实 OpenStreetMap 数据（`2026-12-22` Overpass）：9,202 栋原始建筑（留用 8,471；真实轮廓 8,463 / OBB 回落 8）、2,171 条道路（并入过江触发线后输出 1,988 条道路段，含 251 条高架/立交，总长 62.1 km）、4 片赣江水面 + 53 个湖泊/水体、60 个 POI；11×9 瓦片；89 个有建筑的瓦片输出 GLB 并经 Draco 压缩（合计 5,954,688 字节，约 5.95 MB；每瓦片 baseColor 与 emissive 两张 PNG 立面图集，最大 8,054 字节），JSON 瓦片保留用于碰撞与回退；`make verify-content` 与 `make verify-world` 通过 | 完成（OSM + GLB/Draco；12 处 Blender 地标已接入；KTX2 见偏差 1） |
| F3 `world-runtime` | `web/src/game/engine.ts`、`landmarks.ts`、`landmarkModels.ts`、`scenery.ts`、`streetscape.ts`、`greenery.ts`、`bridges.ts`、`roadNetwork.ts`、`viaducts.ts`、`traffic.ts`、`trafficSignals.ts`、`mapRender.ts`、`worldMath.ts`、`audio.ts`、`../stores/session.ts` | 支持 8.8×7.2 km 矩形世界、带朝向 OBB 建筑碰撞、多段赣江水面、Web Audio 语音；GLTFLoader + DRACOLoader 加载 Draco GLB 瓦片并在失败时回退 JSON 实例化；12 处地标优先加载 Blender Draco GLB（`web/public/models/*.glb`）并保留程序化回退；道路拓扑统一由 `roadNetwork.ts` 从 OSM 折线推导节点/路段/路口，`viaducts.ts` 将 251 条高架桥面渲染为带护栏、桥墩与接地匝道的立体结构；车流按有向路网图跟驰、路口转向并遵守 `trafficSignals.ts` 的红绿灯周期（最多 92 辆）；小地图与探索地图由 `mapRender.ts` 绘制并接入付费传送；触摸/粗指针设备通过 `TouchControls.vue` 提供虚拟摇杆、动作键与紧凑停靠栏；画质低/中/高/自动四档（像素比、雾距、行道树开关与帧率自适应）；地铁乘车期间暂时退出同屏房间；程序化沥青路面、错缝人行道与路缘、标线/斑马线、弯臂红旗路灯、街具与树池、三树种与草坪花境；单测与体积门禁通过 | 完成（12 处 Blender 地标已接入；KTX2 见偏差 1） |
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
| M4/M5 提前项 | `server/internal/server/leaderboard.go`、`minigame.go`、`cruise.go`、`alumni.go`、`events.go`、`web/src/components/StallPanel.vue`、`LeaderboardPanel.vue`、`MobileGuide.vue`、`CruiseOverlay.vue`、`EventCalendarPanel.vue`、`web/src/game/hotspot.ts` | 夜市摆摊：`night_markets` 两处（蛤蟆街、羊子巷），`mg_stall` 六位客人按 1–6 上菜，20:00–23:00 北京时间热点收益 ×1.5（服务端判定并返回 `base_reward`/`hotspot_applied`），游客模式本地同样计算；三个排行榜：`GET /api/v1/leaderboards` 公开可读、带会话返回 `me`（现已扩为五个排行榜：十桥打卡 / 拌粉速度 / 赣江夜钓 / 绳金塔灯谜 / 校友人气，封禁账号不入榜），存档切换校服同步 `residents.uniform_id`；移动端 2D 导览：触屏窄屏默认不启动 3D 引擎，展示地图、九类 POI（含夜市、游船、夜钓、灯谜与过江通道）与距公寓距离、居民证、护照、排行榜与登录入口，可手动继续 3D 并启用触屏摇杆/按键；赣江游船「滕王阁号」：滕王阁/秋水广场/南昌之星三座码头、6 条航段、`cruise_rides` 表、每日首航 +10 洪城币与 4 条游船语音；城市活动日历与周末烟花：周六 20:30 秋水广场烟花 3D 粒子、到场打卡 +10、`fireworks_enabled` 开关；29 所高校校服与母校打卡：居民证切换 29 套校服、首次为母校打卡 +5 洪城币并写入 `alumni_checkins` 与 `/me`；`api_flow.py`、集成测试与 `ui_smoke.py` 均有覆盖 | 完成 |
| 城主后台 6 项 | `admin/src/App.vue` | 举报处理、玩家处置/解除/回滚、开关、公告、错误聚合、邀请码、Gate 指标 | 完成 |
| 后台控制台改版（2026-12-22） | `admin/src/App.vue`、`admin/src/style.css`、`admin/src/main.ts`、`admin/index.html` | 夜墨侧栏 + 纸色工作区 + 宋体标题的城主运营台：运营总览仪表盘、分组导航与待办徽标、玩家档案右侧抽屉、举报处理弹窗、卡片化开关/公告/邮件/世界导演/赛季/创作审核/邀请码/Gate 指标；Playwright mock 全页签 1440×960 与 390×844 截图检查，无页面错误、无横向溢出；ui_smoke 依赖的占位符、角色 tab 与指标文案保持兼容 | 完成 |
| M4+ 扩展（2026-12-22） | `server/internal/server/{ops,league,social,passes,creator}.go`、`migrations/0003..0007`、`web/src/components/{MailPanel,SocialPanel,CreatorPanel,PassportPanel,LeaderboardPanel}.vue`、`admin/src/App.vue` | 城主后台 v1：信箱（全体 / 指定居民 + 洪城币附件幂等领取）、世界导演（烟花 / 全城横幅经 presence WS 下发，20 秒内重连补发）、经济倍率（0.5–3.0 只作用于玩法正向收益）；社交：好友申请、私信、同乘邀请与跟随；校园联赛赛季与校园战队榜；文旅套票与商户券（洪城币内购，无真实支付）；近郊专线定点传送讲解答题；创作者三类投稿与后台审核发布；集成测试 `TestIntegrationExtensions` 覆盖全链路 | 完成 |
| PWA 离线壳 | `web/public/{manifest.webmanifest,sw.js,icons/*}`、`web/src/main.ts`、`web/index.html`、`scripts/verify_pwa.py`、`deploy/Caddyfile`、`deploy/nginx/nanchang330000.conf` | manifest 与图标、生产环境注册 service worker、导航 network-first 回退缓存 index、同源静态 stale-while-revalidate、跳过 API/WS/admin；支持默认 base 与 `VITE_PUBLIC_BASE` 子路径；`make verify-pwa` 58 项通过（在线 / 离线重载 / 深链接回退 / 缓存隔离 / dev 不注册） | 完成 |

## 与方案的偏差（诚实记录）

1. 瓦片几何已输出 GLB 并经 Draco 压缩（`pipeline/glb_writer.py` 写标准 glTF 2.0，墙面与屋顶/细部双 primitive，`@gltf-transform/cli` 做 Draco 压缩，`make world` 在 tools 容器内离线可用），客户端用 GLTFLoader + DRACOLoader 加载。立面贴图已升级为逐瓦片内嵌 PNG 图集（baseColor 与 emissive 共 2 张，`512×128` / `512×256` / `512×384`；89 瓦片共 178 张、全量 467,593 字节约 457 KB，单瓦片最大 8,054 字节）。KTX2 已按「KTX2 立面贴图排查」实测评估，转换后体积约为 PNG 的 1.6–1.8 倍且需额外 571 KB basis transcoder，维持 PNG 不转码。JSON 瓦片仍保留用于碰撞和 GLB 失败回退。12 处地标已全部改为 Blender 4.5 无头建模的 Draco GLB 资产（`web/public/models/*.glb`，合计 `2,212,068` 字节，约 `2.21 MB`），并保留 `web/src/game/landmarks.ts` 程序化回退。
2. 世界数据来源：OpenStreetMap，经 `overpass.openstreetmap.fr` 抓取（`osm_meta.json`：`2026-12-22T02:08:53Z`，ODbL；道路 `layer` 标签 2026-12-23 补抓，重抓会自动写入）。`pipeline/data/` 提交了紧凑后的 `osm_buildings.json`、`osm_roads.json`、`osm_water.json`、`osm_meta.json`，共约 2.3 MB；Overpass 其余公共镜像当时不可用（kumi / private.coffee 数据库报错，官方 406，mail.ru 504）。
3. 语音音频是普通话 TTS 占位，不是南昌方言录音。24 条 m4a 由 `pipeline/make_voice_audio.py` 调 macOS `say`（婷婷）生成，放在 `web/public/voices/`（约 516 KB），`content.json` 每条带 `audio_url` 与 `audio_source: tts-placeholder`。前端用 Web Audio 播放（地铁报站、游船讲解、过早摊与夜市摆摊结算、滕王阁答对、喷泉预告、升旗观礼、住所问候、首次点击欢迎、设置页 24 条试听），设置里可关闭语音，音频失败时降级为字幕。上线前由本地母语者按同名文件重录替换即可，不需要改代码。
4. presence 是单进程内 8 条线 × 300 人自动分房（`line_core_0` 至 `line_core_7`，`PRESENCE_ROOM_CAPACITY` 与 `PRESENCE_MAX_ROOMS` 可调，总容量 2,400）；Redis 只用于踢人频道，没有跨节点的线间广播发布订阅。单客户端同屏最多渲染 50 个远端玩家。
5. 前端游客存档用 IndexedDB 并回退到 localStorage；`make dev` 用 `go run` 容器而非 Air 热重载；包管理用 npm 而非 pnpm。
6. 没有接入 sqlc 与 oapi-codegen：SQL 用 pgx 直接写，OpenAPI 契约由 `scripts/verify_openapi.py` 校验与路由一致（86 条路由全部覆盖）。
7. 端到端验证：容器内自动化为 `make smoke` 与 `make smoke-api`；浏览器冒烟是入库的 `scripts/ui_smoke.py`（Playwright + Chromium，40 项检查），在宿主机或 macOS 有头环境运行，不进 Linux 容器。`.github/workflows/ci.yml` 已写好两个任务（ubuntu 跑 `make verify` 与集成测试，macos 跑本地栈与 `ui_smoke.py`），仓库已配置远程 `origin`（`github.com:nanchang333000/nanchang330000`），远端运行状态以 GitHub Actions 记录为准。
8. 方案中延后到 M4 以后的项里，夜市摆摊、五个排行榜（十桥打卡 / 拌粉速度 / 赣江夜钓 / 绳金塔灯谜 / 校友人气）、移动端 2D 导览与触屏 3D 操控、赣江游船、城市活动日历与周末烟花、29 所高校校服与母校打卡、好友 / 私信 / 同乘、全城与附近 150 米聊天、每日签到与每日委托、校园联赛与赛季、文旅套票与商户券、近郊专线与创作者投稿、洪城手记寻访收集、PWA 离线壳与城主后台 v1 完整版（信箱 / 世界导演 / 经济倍率 / 赛季 / 创作审核 / 内容安全）均已实现。触屏窄屏默认进入 2D 导览页，选择继续 3D 或 URL 带 `?touch=1` 时启用 `TouchControls.vue` 虚拟摇杆与动作键（不再沿用 01 §4.2 的移动端 3D Won't 口径）。仍保留为外部或不做项：独立赣江轮渡线路（水上交通由「滕王阁号」游船覆盖）、正式时长压测与 CDN、远端 CI 验收、beta 服务器 / ICP / 审图 / 商标等运营动作。游船当前是码头面板 + 航程动画与到岸传送，没有做全 3D 船体驾驶。
9. 客户端提交的到访 / 过桥位置由客户端判定（服务端只做频率、次数与幂等控制），与方案 03 的说明一致。
10. 新建居民号格式：6 位区划码 + 2 位年份 + 3 位年内第几天 + 3 位当日序号 + 1 位 Luhn（共 15 位）。首选红谷滩区 360113，容量不足时按 360102、360103、360104、360111、360112、360121、360123、360124 轮转，每个区县码每日 1,000 个，合计每日 9,000 个。原方案的 6+8+1 以及中途的 2 位当日序号都在同日批量注册时触发过碰撞或 500，已修复并同步修订 01 与 02。
11. 坐标原点与核心区范围按真实数据定稿：原点为西北角（`lat 28.7059, lon 115.8350`），`x` 向东、`z` 向南均为正；为覆盖真实的八一大桥、南昌大桥、朝阳大桥、红谷隧道与南昌站，核心区由规划估算的 6×6 km 调整为 WGS84 南 28.6411、西 115.8350、北 28.7059、东 115.9252，约 8.8×7.2 km，800 米瓦片 11×9 共 99 个。已同步修订 01、03 与 README。
12. OSM 建筑高度多数缺失（当前留用 8,471 栋中 114 栋采用 `height`、190 栋采用 `building:levels`、10 栋为地标/规则 override，合计 314 栋）；其余 8,157 栋按 `world_model.estimate_height()` 的确定性南昌形态模型估算。地标、地铁站、街区、四座桥隧、公寓锚点取自 OSM；美食、过早摊、夜市、游船码头与生活点为锚点附近 20–200 米的示意偏移（码头位置已校验不在水域与建筑内）。滕王阁的 OSM 中心落在河东岸水体边界内侧约 12 米，实现里东移约 190 米到岸上；秋水广场喷泉池等 2 个 reservoir 不计入阻挡水域，避免广场中心不可到达。
13. OSM 中 `bridge=yes` 且 `layer=1..3` 的 251 条高架/立交道路由 `viaducts.ts` 抬升为立体结构（桥面、护栏、桥墩与接地匝道，总长 62.1 km）；普通桥梁与四座过江通道的桥面仍由内容包的触发线段绘制（按轴线旋转，不再假设正东西向）。`roadNetwork.ts` 统一推导道路图，路口、斑马线与路缘缺口由同一拓扑生成。
14. 表 9b 压测在单台开发机（8 核 Apple Silicon，Docker Desktop）上缩短时长执行：API 混合、登录哈希、存档落库各 60 秒，1,000 CCU 60 秒，2,000 CCU 30 秒，断线重连一次，50 CCU soak 30 分钟。压测客户端与 API 同机回环，延迟与吞吐口径不代表目标 4 核 8G 云主机或公网。静态资源 / CDN 一行未运行（本地只有 Caddy）。数据见 `docs/load/README.md`。

15. 城主后台 v1 扩展（`0003_admin_v1.sql`）：`ops_settings` 存经济倍率（0.5 至 3.0，只放大任务 / 印章 / 小游戏 / 活动 / 游船 / 母校打卡 / 近郊 / 创作通过等正收益，不影响购买与游客合并）；`mails` + `mail_claims` 支持全体或指定居民来信与随信洪城币 (0–1000)，领取幂等；世界导演指令写 `world_commands` 并经 presence WebSocket 广播（`fireworks` 触发客户端烟花，`banner` 弹 HUD 公告；20 秒内重连补发一次）。邮件与领取在客户端通过 HUD「信箱」（N）查看。
16. 社交（`0005_social.sql`、`social.go`、`SocialPanel.vue`）：按居民号发送好友申请 / 接受 / 婉拒 / 解除；好友间私信（REST 拉取 + presence WS `social` 事件提醒，面板每 2.5 秒刷新）；同乘邀请 2 分钟有效，接受后返回驾驶者 presence 坐标并把乘客传送到身边、客户端以跟随模式同步位置（`engine.startRidingWith` / `stopRiding`），HUD 可随时结束；两人需处于同一线路才可见驾驶者坐标，否则回落到 (0,0) 并仍可跟随当前位置。跨节点线间广播仍未实现。
17. 校园联赛与赛季（`0004_league.sql`、`league.go`、LeaderboardPanel「校园联赛」页签、后台「赛季」页）：迁移预置「洪城冬季校园联赛」；`season_scores` 按基础收益自动累计赛季积分；`GET /api/v1/league/current` 返回当前赛季、校园战队榜（按校服聚合）、个人积分榜与我的名次 / 母校战队名次；后台可开启新赛季（自动结束旧赛季）或提前结束。赛季积分与个人收益同事务写入；没有额外报名流程，任何居民获得收益即自动加入。
18. 文旅套票与商户券（`0006_passes.sql`、`passes.go`）：`content.json` 新增 `tourism_passes`（2 套）与 `merchant_coupons`（4 张）；用洪城币购买套票（30 / 20），随票发放商户券，每张券兑换一次洪城币补贴（5 / 3）；无真实支付能力，属于游戏内经济消耗。护照面板新增「文旅套票与商户券」区。
19. 近郊专线与创作者工具（`0007_creator.sql`、`creator.go`、`CreatorPanel.vue`、后台「创作审核」页）：`content.json` 新增 3 条 `suburban_routes`（海昏侯国遗址、梅岭、鄱阳湖观鸟），每题一题，答对首次抵达奖励 15 洪城币并计入赛季积分；居民可投稿 `route` / `shop` / `uniform` 三类作品，后台审核通过后公开展示并奖励作者 20 洪城币，驳回可附备注。
20. PWA 离线壳（`web/public/manifest.webmanifest`、`web/public/sw.js`、`web/public/icons/`、`web/src/main.ts`）：生产构建且安全上下文（https / localhost）下注册 service worker，按 scope 推导子路径 base；缓存版本 `nanchang-shell-v1` / `nanchang-runtime-v1`；导航网络优先回退缓存 index，同源静态资源 stale-while-revalidate，跳过 `/api/`、`/ws/`、`/admin` 与 Range 请求；manifest 与 SW 在 Caddy / Nginx 配置中加 `Cache-Control: no-cache`。`scripts/verify_pwa.py` 对默认 `/` 与 `/nanchang330000/` 两种构建做 58 项校验。
21. 延期项的取舍：节庆烟花已补齐日历日期规则（`events` 的 `dates` 字段：八一 8 月 1 日、国庆 10 月 1–7 日、跨年 12 月 31 日），世界导演的 `fireworks` 指令保留用于临时运营动作；「赞赏入口」因产品明确无支付能力不做；独立轮渡线路未单独建航线，水上交通暂由游船覆盖。
22. 付费传送（`server/internal/server/teleport.go`、`POST /api/v1/teleport`）：登录居民从探索地图传送至 POI，每次扣除 `economy.teleport_cost`（默认 10）洪城币并写钱包流水，幂等键去重；服务端校验 POI ID 与坐标范围（0–20000），余额不足返回 409 `insufficient_funds`，游客不可调用。
23. 触屏操控（`web/src/components/TouchControls.vue`、`web/src/game/touchInput.ts`）：粗指针设备或 `?touch=1` 启用虚拟摇杆、动作键（交互/跳跃/加速/刹车/视角）与紧凑停靠栏；视口窄于 900px 时默认先显示 2D 导览页，玩家可主动选择继续 3D。
24. 高架与车流（`web/src/game/viaducts.ts`、`roadNetwork.ts`、`traffic.ts`、`trafficSignals.ts`）：`bridge=yes` 且 `layer>=1` 的 251 条道路抬升为高架/立交；车流在有向路网图上按车道跟驰、路口转向并遵守红绿灯，仍保持最多 92 辆、同时服务主干道与三座跨江大桥。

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

## 2026-12-23 增量验证（未提交改动）

| 检查 | 命令 | 结果 |
|---|---|---|
| 内容校验 | `python3 scripts/verify-content.py` | content ok：ids=178、landmarks=12、stamps=10、pois=60、voices=24、uniforms=29 |
| 接口契约 | `python3 scripts/verify_openapi.py` | openapi ok：86 routes documented（含 `POST /api/v1/teleport`） |
| 世界包 | `python3 scripts/verify-world.py` | world model ok：buildings=8471、max_tile_tris=42857/150000、glb_tiles=89、road/crossing/river overlaps=0 |
| Web 单测 | `cd web && npx vitest run` | 37 个测试文件、211 个用例全部通过 |
| 道路 / 高架 / 车流单测 | `cd web && npx vitest run src/game/roadNetwork.test.ts src/game/viaducts.test.ts src/game/trafficSignals.test.ts src/game/traffic.test.ts` | 4 个测试文件、17 个用例全部通过 |

## 尚未完成的事项

- 用本地母语者重录 24 条方言语音，替换 `web/public/voices/` 下的 TTS 占位文件（同名替换即可，不改代码；属人工录音与审听事项）。
- 独立赣江轮渡线路（当前水上交通由「滕王阁号」游船覆盖）；节庆烟花已按日历日期规则实现（八一 8 月 1 日、国庆 10 月 1–7 日、跨年 12 月 31 日），世界导演指令保留用于临时下发；赞赏入口因产品无支付定位不做；移动端窄屏默认进入 2D 导览页，也可继续 3D 使用触屏摇杆/动作键（`?touch=1` 可直接进入）。
- 表 9b 剩余正式时长与目标机型复跑：API 与存档 30 分钟、登录 5 分钟、1,000 CCU 60 分钟、2,000 CCU 30 分钟；静态首屏已在本地 Caddy 验证 500 新用户/分钟，CDN 命中率与源站带宽需在带 CDN 的环境验证。50 CCU 30 分钟 soak 已完成；新扩容项未重新跑长时压测。
- 在远端 CI 确认 `.github/workflows/ci.yml` 全绿运行（已配置 `origin`：`github.com:nanchang333000/nanchang330000`）。
- 服务器 beta 环境、镜像仓库、ICP 备案、审图与商标合规事项（属运营动作）。
