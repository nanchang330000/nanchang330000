# 实现状态与验证记录

本文件记录 MVP 各模块的实现位置、与产品方案的偏差、以及实际验证结果。方案原文见 [产品方案/README.md](../产品方案/README.md)，压测详情见 [docs/load/README.md](load/README.md)。

## 模块对照

| 方案模块 | 实现位置 | 验证方式 | 状态 |
|---|---|---|---|
| F1 `platform` | `deploy/`、`Makefile`、`server/cmd/server`、`server/cmd/loadtest`、`server/internal/server/platform.go`、`.github/workflows/ci.yml` | `make verify`、镜像构建、`make smoke`、压测与浏览器冒烟 | 完成 |
| F2 `world-data` | `pipeline/fetch_osm.py`、`pipeline/apply_places.py`、`pipeline/glb_writer.py`、`pipeline/build_world.py`、`pipeline/data/`、`content/content.json`、`scripts/verify-content.py` | 真实 OpenStreetMap 数据（2026-12-21 Overpass）：9,082 栋建筑、2,123 条道路、4 片赣江水面 + 54 个湖泊/水体、60 个 POI；11×9 瓦片；89 个有建筑的瓦片输出 GLB 并经 Draco 压缩（合计 1,056 KB，平均约 12 KB/瓦片），JSON 瓦片保留用于碰撞与回退；`world_version=8fc756f5eca2`、`content_version=9be6a06170f1` 可复现（含 `night_markets` 两处夜市与 `mg_stall` 配置）（宿主与容器内 `make world` 结果一致）；`make verify-content` 通过 | 完成（OSM + GLB/Draco；KTX2 与 Blender 地标见偏差 1） |
| F3 `world-runtime` | `web/src/game/engine.ts`、`landmarks.ts`、`scenery.ts`、`worldMath.ts`、`audio.ts`、`../stores/session.ts` | 支持 8.8×7.2 km 矩形世界、带朝向 OBB 建筑碰撞、按类合并道路几何、多段赣江水面、Web Audio 语音；GLTFLoader + DRACOLoader 加载 Draco GLB 瓦片并在失败时回退 JSON 实例化；画质三档加自动（像素比、雾距、行道树开关与帧率自适应）；地铁乘车期间暂时退出同屏房间；场景视觉升级（黄昏天空穹顶、暖光、带窗格与屋顶的立面纹理、行道树、动态水面、人物投影）；Playwright 33 项检查；21 项 Vitest 单测；体积门禁 | 完成（KTX2 与 Blender 地标见偏差 1） |
| F4 `player` | `server/internal/server/player.go`、`server.go`（会话 / 密码 / 游客令牌 / 居民号 / 存档） | 集成测试：注册、游客合并、存档 409、封禁、解封、注销；UI 冒烟注册；居民号单测覆盖 1,000 个当日序号与 Luhn | 完成 |
| F5 `gameplay` | `server/internal/server/gameplay.go`、`server.go`（钱包、任务、印章）、`web/src/stores/session.ts` | 集成测试：小游戏、地铁、印章、诗词、购买余额不足、回滚；UI 冒烟任务 1/4 | 完成 |
| F6 `minigame` | `server/internal/server/minigame.go`、`web/src/components/MinigamePanel.vue`、`StallPanel.vue` | 奖励档边界单测 0/59/60/74/75/89/90/100；`hotspotActive`/`applyHotspot` 单测覆盖 19:59/20:00/22:59/23:00、跨零点与向下取整；集成测试 `mg_breakfast` S 档 25 币与重复提交 409，`mg_stall` 基础 20 币、热点时段 30 币且不完成 `q_breakfast`、未知玩法 400；步骤命中/失误与瓦罐汤起罐用 Web Audio 合成音效，结算播放对应摊位语音 | 完成 |
| F7 `transit` | `server/internal/server/transit.go`、`web/src/components/MetroOverlay.vue` | 集成测试 15 秒内 409 `ride_too_short`、到站完成 `q_metro`；乘车播放报站语音并保留字幕降级 | 完成 |
| F8 `events` | `server/internal/server/events.go`、`engine.ts`（喷泉、升旗、庄重区、南昌之星） | `eventWindow` 边界单测；fountain 接口 200/409；喷泉预告与升旗观礼语音 | 完成 |
| F9 `share` | `web/src/share/cards.ts`、`ResidentCardPanel.vue`、`PassportPanel.vue` | `scripts/ui_smoke.py` 下载居民证 PNG 与明信片 PNG 并校验大小；`share_export` 落库 | 完成 |
| F10 `safety` | `server/internal/server/safety.go`、白名单在 `content.go` 与 `server.go` | 白名单 / 敏感词单测；集成测试举报、去重、封禁踢线与解封 | 完成 |
| F11 `presence` | `server/internal/server/presence.go`、`web/src/game/presence.ts` | `TestPresenceBots`（50 bot + race、AOI）；`TestAssignRoom`；压测 1,000 CCU 60 秒、2,000 CCU 30 秒、断线重连、50 CCU 30 分钟 soak（见 `docs/load/`）；UI 显示「同屏可见 · 在线」 | 完成（单进程 8 条线，见偏差 4） |
| F12 `analytics` | `server/internal/server/analytics.go`、`admin.go`（Gates 查询）、`web/src/analytics/track.ts` | 集成测试事件去重；后台 Gate 指标接口与页面实测 | 完成 |
| F13 `admin` | `server/internal/server/admin.go`、`admin/src/App.vue` | 集成测试后台接口；Playwright 实测登录、Tab、Gate 指标页 | 完成 |
| M4/M5 提前项 | `server/internal/server/leaderboard.go`、`minigame.go`、`web/src/components/StallPanel.vue`、`LeaderboardPanel.vue`、`MobileGuide.vue`、`web/src/game/hotspot.ts` | 夜市摆摊：`night_markets` 两处（蛤蟆街、羊子巷），`mg_stall` 六位客人按 1–6 上菜，20:00–23:00 北京时间热点收益 ×1.5（服务端判定并返回 `base_reward`/`hotspot_applied`），游客模式本地同样计算；三个排行榜：`GET /api/v1/leaderboards` 公开可读、带会话返回 `me`（十桥打卡按过江印章数、拌粉速度按 `mg_breakfast` 最佳成绩、校友人气按当前校服人数，封禁账号不入榜），存档切换校服同步 `residents.uniform_id`；移动端 2D 导览：触屏窄屏不启动 3D 引擎，展示地图、六类 POI 与距公寓距离、居民证、护照、排行榜与登录入口，可手动「仍要继续 3D」再启动引擎；`api_flow.py`、集成测试与 `ui_smoke.py` 均有覆盖 | 完成 |
| 城主后台 6 项 | `admin/src/App.vue` | 举报处理、玩家处置/解除/回滚、开关、公告、错误聚合、邀请码、Gate 指标 | 完成 |

## 与方案的偏差（诚实记录）

1. 瓦片几何已输出 GLB 并经 Draco 压缩（`pipeline/glb_writer.py` 写标准 glTF 2.0，墙面与屋顶双 primitive，`@gltf-transform/cli` 做 Draco 压缩，`make world` 在 tools 容器内离线可用），客户端用 GLTFLoader + DRACOLoader 加载。立面贴图是内嵌的 64×64 PNG（未转 KTX2，体量仅约 1 KB/瓦片）。JSON 瓦片仍保留用于碰撞和 GLB 失败回退。12 个地标仍是 three.js 程序化低模，没有 Blender 产出。
2. 世界数据来源：OpenStreetMap，经 `overpass.openstreetmap.fr` 抓取（2026-12-21，ODbL）。`pipeline/data/` 提交了紧凑后的 `osm_buildings.json`、`osm_roads.json`、`osm_water.json`、`osm_meta.json`，共约 2.3 MB；Overpass 其余公共镜像当时不可用（kumi / private.coffee 数据库报错，官方 406，mail.ru 504）。
3. 语音音频是普通话 TTS 占位，不是南昌方言录音。20 条 m4a 由 `pipeline/make_voice_audio.py` 调 macOS `say`（婷婷）生成，放在 `web/public/voices/`（约 395 KB），`content.json` 每条带 `audio_url` 与 `audio_source: tts-placeholder`。前端用 Web Audio 播放（地铁报站、过早摊结算、滕王阁答对、喷泉预告、升旗观礼、住所问候、首次点击欢迎、设置页 20 条试听），设置里可关闭语音，音频失败时降级为字幕。上线前由本地母语者按同名文件重录替换即可，不需要改代码。
4. presence 是单进程内 8 条线 × 300 人自动分房（`line_core_0` 至 `line_core_7`，`PRESENCE_ROOM_CAPACITY` 与 `PRESENCE_MAX_ROOMS` 可调，总容量 2,400）；Redis 只用于踢人频道，没有跨节点的线间广播发布订阅。单客户端同屏最多渲染 50 个远端玩家。
5. 前端游客存档用 IndexedDB 并回退到 localStorage；`make dev` 用 `go run` 容器而非 Air 热重载；包管理用 npm 而非 pnpm。
6. 没有接入 sqlc 与 oapi-codegen：SQL 用 pgx 直接写，OpenAPI 契约由 `scripts/verify_openapi.py` 校验与路由一致（42 条路由全部覆盖）。
7. 端到端验证：容器内自动化为 `make smoke` 与 `make smoke-api`；浏览器冒烟是入库的 `scripts/ui_smoke.py`（Playwright + Chromium，33 项检查），在宿主机或 macOS 有头环境运行，不进 Linux 容器。`.github/workflows/ci.yml` 已写好两个任务（ubuntu 跑 `make verify` 与集成测试，macos 跑本地栈与 `ui_smoke.py`），但仓库还没有配置远程，工作流尚未在远端实际执行。
8. 方案中延后到 M4 以后的项里，夜市摆摊、三个排行榜（十桥打卡 / 拌粉速度 / 校友人气）与移动端 2D 导览已提前实现；仍延后的是好友、私聊、同乘、游船、创作者工具、移动端 3D、15 所高校校服与母校打卡。分线房间已在网关落地。
9. 客户端提交的到访 / 过桥位置由客户端判定（服务端只做频率、次数与幂等控制），与方案 03 的说明一致。
10. 新建居民号格式：6 位区划码 + 2 位年份 + 3 位年内第几天 + 3 位当日序号 + 1 位 Luhn（共 15 位）。首选红谷滩区 360113，容量不足时按 360102、360103、360104、360111、360112、360121、360123、360124 轮转，每个区县码每日 1,000 个，合计每日 9,000 个。原方案的 6+8+1 以及中途的 2 位当日序号都在同日批量注册时触发过碰撞或 500，已修复并同步修订 01 与 02。
11. 坐标原点与核心区范围按真实数据定稿：原点为西北角（`lat 28.7059, lon 115.8350`），`x` 向东、`z` 向南均为正；为覆盖真实的八一大桥、南昌大桥、朝阳大桥、红谷隧道与南昌站，核心区由规划估算的 6×6 km 调整为 WGS84 南 28.6411、西 115.8350、北 28.7059、东 115.9252，约 8.8×7.2 km，800 米瓦片 11×9 共 99 个。已同步修订 01、03 与 README。
12. OSM 建筑高度多数缺失（仅 100 栋带 `height`、213 栋带 `building:levels`）；其余按建筑类型加确定性哈希生成 8–36 米估值。地标、地铁站、街区、四座桥隧、公寓锚点取自 OSM；美食、过早摊、夜市与生活点为锚点附近 20–200 米的示意偏移。滕王阁的 OSM 中心落在河东岸水体边界内侧约 12 米，实现里东移约 190 米到岸上；秋水广场喷泉池等 2 个 reservoir 不计入阻挡水域，避免广场中心不可到达。
13. 高架与普通桥梁道路（除四座过江通道外）按 OSM 线型画成桥面颜色；四座过江通道的桥面由内容包的触发线段绘制（按轴线旋转，不再假设正东西向）。
14. 表 9b 压测在单台开发机（8 核 Apple Silicon，Docker Desktop）上缩短时长执行：API 混合、登录哈希、存档落库各 60 秒，1,000 CCU 60 秒，2,000 CCU 30 秒，断线重连一次，50 CCU soak 30 分钟。压测客户端与 API 同机回环，延迟与吞吐口径不代表目标 4 核 8G 云主机或公网。静态资源 / CDN 一行未运行（本地只有 Caddy）。数据见 `docs/load/README.md`。

## 验证记录（2026-12-21 本机）

| 检查 | 命令 | 结果 |
|---|---|---|
| 数据抓取与建包 | `python3 pipeline/fetch_osm.py`、`apply_places.py`、`build_world.py`；`make world` | 9,202 条 OSM 建筑轮廓（留用 9,082）、2,171 条道路（加 4 条过江触发线后 2,123）、60 个水体；89 个 GLB 瓦片经 Draco 压缩合计 1,056 KB（世界包 3.0 MB，此前未压缩 11 MB）；加入夜市与 `mg_stall` 后重建：`world_version=8fc756f5eca2`、`content_version=9be6a06170f1`，API 与 manifest 版本一致 |
| 语音生成 | `python3 pipeline/make_voice_audio.py` | 20 条 m4a 写入 `web/public/voices/`，共约 395 KB；`/voices/voice_metro_01.m4a` 经网关返回 200 |
| 单元测试（Go） | `go test ./...` | `internal/server` ok，含居民号 Luhn 与 1,000 序号、房间分配 `TestAssignRoom`、计分、白名单、敏感词、事件时间窗、游客令牌、密码、存档清洗、内容完整性 |
| 单元测试（Web） | `npm run test -- --run` | 5 个文件 21 项通过（世界数学含旋转碰撞、事件窗口、分享图辅助、语音 URL 解析、热点时段窗口与倍率取整） |
| 集成测试 | `make test-integration`（`-race -tags=integration`） | `TestIntegrationFullFlow` 与 `TestPresenceBots` 通过，无数据竞争（约 33 秒）；新增覆盖校服同步、`mg_stall` 奖励与热点倍率、三榜公开/个人排名 |
| 一条龙校验 | `make verify`（tools 容器） | verify ok：内容校验（ids=114，含 2 处夜市与 `mg_stall`）、OpenAPI 42 路由、gofmt、go vet、go test、web 构建与测试、admin 构建、体积门禁 |
| 体积门禁 | `scripts/budget-check.mjs` | 加入夜市、三榜与 2D 导览后：全量 JS gzip 359,583 / 5,242,880；首屏入口 JS gzip 240,741 / 1,572,864；首屏字节（入口 + world manifest）1,029,925 / 3,145,728；首屏请求 3 / 80 |
| 压测（表 9b 场景，缩短时长） | `make load-api` / `load-auth` / `load-saves` / `load-room` / `load-reconnect` / `load-soak` | API 200 RPS：P99 26.8 ms、0 错误；登录 20 次/秒：P99 487.6 ms、0 错误；存档 100 次/秒：P99 57.2 ms、0 错误；1,000 CCU 60 秒：0 读错误、平均 15.7 个可见同伴、间隔 99.5 ms；2,000 CCU 30 秒：0 读错误、CPU 1.23 核、RSS 188 MB、goroutine 回到 16；重连风暴 300/300 用时 0.31 秒；50 CCU 30 分钟 soak：50/50 在线 1800 秒、0 读错误、间隔均值 99.5 ms、RSS 44 至 47 MB |
| 容器冒烟 | `make smoke` | web、admin、meta、healthz、world manifest、ws 路由全部 ok |
| API 业务流 | `make smoke-api` | 0 failures（50 余项，含注册合并、存档冲突、校服同步、`mg_breakfast`/`mg_stall`、热点倍率、三个排行榜、地铁 15 秒、印章、诗词、购买不足、举报、后台封禁/解除、邀请码、Gate 指标） |
| 界面视觉升级 | 浏览器截图检查（1440×900） | 加载页改为品牌 splash；HUD 改为品牌锁定区 + 进度段任务卡 + 图标停靠栏；面板纸张/朱金/青绿设计系统与入场动效；3D 场景加入天空渐变、立面窗格、广场树阵、动态赣江水面与人物投影；后台换用同套纸墨样式 | 完成 |
| 可用性修复 | 浏览器截图检查（1440、1024、390 宽） | 设置面板改为双列键位并完整落在 900 高内；1024 宽隐藏键位条避免与停靠栏重叠；触屏窄屏显示「请在电脑上打开 3D 城市」降级页并可查看居民证；新增带路系统：任务卡「带路」、任务面板与地图 POI「导航」在街面升起金色光柱并在小地图画出虚线路线，导航胶囊随镜头旋转并在 8 米内自动到达提示；游客点同屏居民提示需登录；toast 限 3 条、3.2 秒消失并移到顶部 | 完成 |
| GLB 加载 | 浏览器网络与渲染检查 | 25 个首屏瓦片中 22 个 GLB 返回 200（其余 3 个为无建筑空瓦片），`draco_wasm_wrapper.js` 与 `draco_decoder.wasm` 加载成功，页面无异常，截图与 JSON 实例化版本一致 |
| 静态首屏压测 | `make load-static`（`docs/load/static-500upm.json`） | 500 新用户/分钟模拟 20 秒：166 位冷访客（约 498/分钟），人均传输 563.8 KB、23 个请求，P50 44 ms、P95 46.3 ms，错误 0；本地 Caddy 单源，无 CDN |
| 浏览器冒烟 | `make ui-smoke`（`scripts/ui_smoke.py`，headless Chromium，1440×900 + 390×844 手机视口） | 33 项通过：首屏 3D 渲染、注册、面板、居民证与明信片 PNG、地图导航按钮、排行榜面板三榜与个人排名块、传送到蛤蟆街夜市按 E 打开摆摊面板并端对一位客人、载具任务 +10、带路设置与取消、设置页列出 20 条语音、画质档位作用于渲染器、语音文件经网关可取、浏览器 Web Audio 可解码语音、后台登录与 Gate 指标页、手机视口显示 2D 导览页（未创建 3D canvas）并可切换夜市、选中 POI、打开登录面板；无页面异常 |
| 本地容器栈 | `make up` | gateway、api、postgres、redis、migrate 全部 healthy；`/api/v1/meta` 与 `/world/manifest.json` 的 `world_version`、`content_version` 一致 |

## 尚未完成的事项

- KTX2 贴图（立面贴图目前为内嵌 64×64 PNG）与 Blender 地标模型（地标仍为 three.js 程序化低模）。
- 用本地母语者重录 20 条方言语音，替换 `web/public/voices/` 下的 TTS 占位文件（同名替换即可）。
- 表 9b 剩余正式时长与目标机型复跑：API 与存档 30 分钟、登录 5 分钟、1,000 CCU 60 分钟、2,000 CCU 30 分钟；静态首屏已在本地 Caddy 验证 500 新用户/分钟，CDN 命中率与源站带宽需在带 CDN 的环境验证。50 CCU 30 分钟 soak 已完成。
- 在远端 CI 实际运行 `.github/workflows/ci.yml`（仓库尚未配置远程）。
- 服务器 beta 环境、镜像仓库、ICP 备案、审图与商标合规事项（属运营动作）。
