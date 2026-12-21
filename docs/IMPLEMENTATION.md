# 实现状态与验证记录

本文件记录 MVP 各模块的实现位置、与产品方案的偏差、以及实际验证结果。方案原文见 [产品方案/README.md](../产品方案/README.md)。

## 模块对照

| 方案模块 | 实现位置 | 验证方式 | 状态 |
|---|---|---|---|
| F1 `platform` | `deploy/`、`Makefile`、`server/cmd/server`、`server/internal/server/platform.go` | `make verify`、镜像构建、`make smoke` | 完成 |
| F2 `world-data` | `pipeline/fetch_osm.py`、`pipeline/apply_places.py`、`pipeline/build_world.py`、`pipeline/data/`、`content/content.json`、`scripts/verify-content.py` | 真实 OpenStreetMap 数据（2026-12-21 Overpass）：9,082 栋建筑、2,123 条道路、4 片赣江水面 + 54 个湖泊/水体、60 个 POI；11×9 瓦片；`world_version=975454bb1103`、`content_version=9936943dbc9a` 可复现；`make verify-content` 通过 | 完成（OSM 数据；无 GLB/KTX2，见偏差 1） |
| F3 `world-runtime` | `web/src/game/engine.ts`、`landmarks.ts`、`worldMath.ts`、`../stores/session.ts` | 支持 8.8×7.2 km 矩形世界、带朝向 OBB 建筑碰撞、按类合并道路几何、多段赣江水面；Playwright 实测首屏、移动、上下车、面板、截图；16 项 Vitest 单测；体积门禁 | 完成（无 GLB/KTX2，见偏差 1） |
| F4 `player` | `server/internal/server/player.go`、`server.go`（会话 / 密码 / 游客令牌 / 居民号 / 存档） | 集成测试：注册、游客合并、存档 409、封禁、解封、注销；UI 流程注册 | 完成 |
| F5 `gameplay` | `server/internal/server/gameplay.go`、`server.go`（钱包、任务、印章）、`web/src/stores/session.ts` | 集成测试：小游戏、地铁、印章、诗词、购买余额不足、回滚；UI 流程任务 1/4 | 完成 |
| F6 `minigame` | `server/internal/server/minigame.go`、`web/src/components/MinigamePanel.vue` | 奖励档边界单测 0/59/60/74/75/89/90/100；集成测试 S 档 25 币与重复提交 409 | 完成 |
| F7 `transit` | `server/internal/server/transit.go`、`web/src/components/MetroOverlay.vue` | 集成测试 15 秒内 409 `ride_too_short`、到站完成 `q_metro` | 完成 |
| F8 `events` | `server/internal/server/events.go`、`engine.ts`（喷泉、升旗、庄重区、南昌之星） | `eventWindow` 边界单测（19:24:59 / 19:25 / 19:30 / 19:40、周末升旗）；fountain 接口 200/409 | 完成 |
| F9 `share` | `web/src/share/cards.ts`、`ResidentCardPanel.vue`、`PassportPanel.vue` | `scripts/ui_smoke.py` 下载居民证 PNG 与明信片 PNG 并校验大小；`share_export` 落库 | 完成 |
| F10 `safety` | `server/internal/server/safety.go`、白名单在 `content.go` 与 `server.go` | 白名单 / 敏感词单测；集成测试举报、去重、封禁踢线与解封 | 完成 |
| F11 `presence` | `server/internal/server/presence.go`、`web/src/game/presence.ts` | 集成测试 `TestPresenceBots`：50 bot + race 检测、AOI、51 人 `room_full`；UI 冒烟显示「同屏可见 · 在线」 | 完成（单节点，见偏差 3） |
| F12 `analytics` | `server/internal/server/analytics.go`、`admin.go`（Gates 查询）、`web/src/analytics/track.ts` | 集成测试事件去重；后台 Gate 指标接口与页面实测 | 完成 |
| F13 `admin` | `server/internal/server/admin.go`、`admin/src/App.vue` | 集成测试后台接口；Playwright 实测登录、Tab、Gate 指标页 | 完成 |
| 城主后台 6 项 | `admin/src/App.vue` | 举报处理、玩家处置/解除/回滚、开关、公告、错误聚合、邀请码、Gate 指标 | 完成 |

## 与方案的偏差（诚实记录）

1. 瓦片仍是 JSON 而不是 GLB/Draco/KTX2。建筑来自 OSM 真实轮廓，在管线里转成最小外接矩形（`{x, z, w, d, h, yaw}`，`yaw` 为朝向），客户端用 InstancedMesh 实例化；12 个地标仍是 three.js 程序化低模，没有 Blender 产出。
2. 世界数据来源：OpenStreetMap，经 `overpass.openstreetmap.fr` 抓取（2026-12-21，ODbL）。`pipeline/data/` 提交了紧凑后的 `osm_buildings.json`、`osm_roads.json`、`osm_water.json`、`osm_meta.json`，共约 2.3 MB；Overpass 其余公共镜像当时不可用（kumi / private.coffee 数据库报错，官方 406，mail.ru 504）。
3. 方言语音没有音频文件，按方案降级为字幕（content.json 保留 20 条字幕与释义、审稿字段）。
4. presence 为单进程内存房间 + Redis 踢人频道，没有跨节点广播发布订阅；`TestPresenceBots` 是 50 bot 短时集成测试（含 `-race`），方案要求的 30 分钟 soak、2,000 CCU 与公测前表 9b 全部 7 个场景尚未执行。
5. 前端游客存档用 IndexedDB 并回退到 localStorage；`make dev` 用 `go run` 容器而非 Air 热重载；包管理用 npm 而非 pnpm。
6. 没有接入 sqlc 与 oapi-codegen：SQL 用 pgx 直接写，OpenAPI 契约由 `scripts/verify_openapi.py` 校验与路由一致（41 条路由全部覆盖）。
7. 端到端验证：容器内自动化为 `make smoke` 与 `make smoke-api`；浏览器冒烟是入库的 `scripts/ui_smoke.py`（Playwright + Chromium，16 项检查），按方案约定在宿主机或 macOS 有头环境运行，不在 Linux 容器内跑。脚本会在当前库里创建测试居民与举报数据。
8. 方案中延后到 M4 以后的项（好友、私聊、同乘、游船、2D 导览、夜市摆摊、排行榜、创作者工具、移动端 3D）均未实现；MVP 的 2D 降级页只展示居民证信息。
9. 客户端提交的到访 / 过桥位置由客户端判定（服务端只做频率、次数与幂等控制），与方案 03 的说明一致。
10. 新建居民号格式修正为 6 位区划码 + 6 位注册日期 `YYMMDD` + 2 位当日序号 + 1 位 Luhn（共 15 位）。方案原文的 6+8+1 会在同日同区碰撞，已同步修订 01 与 03。
11. 坐标原点与核心区范围按真实数据定稿：原点为西北角（`lat 28.7059, lon 115.8350`），`x` 向东、`z` 向南均为正；为覆盖真实的八一大桥、南昌大桥、朝阳大桥、红谷隧道与南昌站，核心区由规划估算的 6×6 km 调整为 WGS84 南 28.6411、西 115.8350、北 28.7059、东 115.9252，约 8.8×7.2 km，800 米瓦片 11×9 共 99 个。已同步修订 01、03 与 README。
12. OSM 建筑高度多数缺失（仅 100 栋带 `height`、213 栋带 `building:levels`）；其余按建筑类型加确定性哈希生成 8–36 米估值。地标、地铁站、街区、四座桥隧、公寓锚点取自 OSM；美食、过早摊与生活点为锚点附近 20–200 米的示意偏移。滕王阁的 OSM 中心落在河东岸水体边界内侧约 12 米，实现里东移约 190 米到岸上；秋水广场喷泉池等 2 个 reservoir 不计入阻挡水域，避免广场中心不可到达。
13. 高架与普通桥梁道路（除四座过江通道外）按 OSM 线型画成桥面颜色；四座过江通道的桥面由内容包的触发线段绘制（按轴线旋转，不再假设正东西向）。

## 验证记录（2026-12-21 本机）

| 检查 | 命令 | 结果 |
|---|---|---|
| 数据抓取与建包 | `python3 pipeline/fetch_osm.py`、`apply_places.py`、`build_world.py` | 9,202 条 OSM 建筑轮廓（留用 9,082）、2,171 条道路（加 4 条过江触发线后 2,123）、60 个水体；`world_version=975454bb1103`、`content_version=9936943dbc9a`；`world-build/manifest.json` 1.0 MB（gzip 约 151 KB） |
| 单元测试（Go） | `go test ./...` | `internal/server` ok，覆盖计分、居民号 Luhn、白名单、敏感词、事件时间窗、游客令牌、密码、存档清洗、内容完整性 |
| 单元测试（Web） | `npm run test -- --run` | 3 个文件 16 项通过（世界数学含旋转碰撞、事件窗口、分享图辅助） |
| 集成测试 | `make test-integration`（`-race -tags=integration`） | `TestIntegrationFullFlow` 与 `TestPresenceBots` 通过，无数据竞争（约 33 秒） |
| 一条龙校验 | `make verify`（tools 容器） | verify ok：内容校验、OpenAPI 41 路由、gofmt、go vet、go test、web 构建与测试、admin 构建、体积门禁 |
| 体积门禁 | `scripts/budget-check.mjs` | 全量 JS gzip 194,095 / 5,242,880；首屏入口 JS gzip 194,095 / 1,572,864；首屏字节（入口 + world manifest）848,618 / 3,145,728；首屏请求 3 / 80 |
| 容器冒烟 | `make smoke` | web、admin、meta、healthz、world manifest、ws 路由全部 ok |
| API 业务流 | `make smoke-api` | 0 failures（40 余项，含注册合并、存档冲突、小游戏、地铁 15 秒、印章、诗词、购买不足、举报、后台封禁/解除、邀请码、Gate 指标） |
| 浏览器冒烟 | `ADMIN_PASSWORD=... python3 scripts/ui_smoke.py`（headless Chromium，1440×900） | 16 项通过：首屏 3D 渲染（真实 OSM 街区）、注册、护照/居民证/地图/车库/设置面板、居民证与明信片 PNG 下载、呼叫并跨上共享电单车完成「下楼取车」+10 洪城币、后台登录与 Gate 指标页；无页面异常 |
| 本地容器栈 | `make up` | gateway、api、postgres、redis、migrate 全部 healthy；`/api/v1/meta` 返回 `world_version=975454bb1103`、`content_version=9936943dbc9a`，与 `/world/manifest.json` 一致 |

## 尚未完成的事项

- 产出 GLB/Draco/KTX2 瓦片与 Blender 地标模型（OSM 建筑与道路数据已接入）。
- 录制或生成 20 条方言语音并接入 Web Audio 播放（当前仅字幕）。
- 30 分钟 50 CCU soak、2,000 CCU 房间压测、登录 20 次/秒哈希压测与公测前表 9b 全部 7 个场景。
- 在 macOS runner 上把 `scripts/ui_smoke.py` 固化为 CI 发布前检查。
- 服务器 beta 环境、镜像仓库、ICP 备案、审图与商标合规事项（属运营动作）。
