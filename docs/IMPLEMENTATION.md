# 实现状态与验证记录

本文件记录 MVP 各模块的实现位置、与产品方案的偏差、以及实际验证结果。方案原文见 [产品方案/README.md](../产品方案/README.md)。

## 模块对照

| 方案模块 | 实现位置 | 验证方式 | 状态 |
|---|---|---|---|
| F1 `platform` | `deploy/`、`Makefile`、`server/cmd/server`、`server/internal/server/platform.go` | `make verify`、镜像构建、`make smoke` | 完成 |
| F2 `world-data` | `pipeline/build_world.py`、`content/content.json`、`scripts/verify-content.py` | 管线产出 8,083 栋建筑 / 37 路段 / 4 处水域 / 60 POI，`world_version` 可复现；`make verify-content` 通过 | 完成（数据为示意底图，见偏差 1） |
| F3 `world-runtime` | `web/src/game/engine.ts`、`landmarks.ts`、`worldMath.ts`、`../stores/session.ts` | Playwright 实测首屏启动、移动、上下车、面板、截图；15 项 Vitest 单测；体积门禁 | 完成（无 GLB/KTX2，见偏差 1） |
| F4 `player` | `server/internal/server/player.go`、`server.go`（会话 / 密码 / 游客令牌 / 居民号 / 存档） | 集成测试：注册、游客合并、存档 409、封禁、解封、注销；UI 流程注册 | 完成 |
| F5 `gameplay` | `server/internal/server/gameplay.go`、`server.go`（钱包、任务、印章）、`web/src/stores/session.ts` | 集成测试：小游戏、地铁、印章、诗词、购买余额不足、回滚；UI 流程任务 1/4 | 完成 |
| F6 `minigame` | `server/internal/server/minigame.go`、`web/src/components/MinigamePanel.vue` | 奖励档边界单测 0/59/60/74/75/89/90/100；集成测试 S 档 25 币与重复提交 409 | 完成 |
| F7 `transit` | `server/internal/server/transit.go`、`web/src/components/MetroOverlay.vue` | 集成测试 15 秒内 409 `ride_too_short`、到站完成 `q_metro` | 完成 |
| F8 `events` | `server/internal/server/events.go`、`engine.ts`（喷泉、升旗、庄重区、南昌之星） | `eventWindow` 边界单测（19:24:59 / 19:25 / 19:30 / 19:40、周末升旗）；fountain 接口 200/409 | 完成 |
| F9 `share` | `web/src/share/cards.ts`、`ResidentCardPanel.vue`、`PassportPanel.vue` | Playwright 下载居民证 PNG 与明信片 PNG 并校验大小；`share_export` 落库 | 完成 |
| F10 `safety` | `server/internal/server/safety.go`、白名单在 `content.go` 与 `server.go` | 白名单 / 敏感词单测；集成测试举报、去重、封禁踢线与解封 | 完成 |
| F11 `presence` | `server/internal/server/presence.go`、`web/src/game/presence.ts` | 集成测试 `TestPresenceBots`：50 bot + race 检测、AOI、51 人 `room_full`；UI 显示「同屏可见 · 在线」 | 完成（单节点，见偏差 3） |
| F12 `analytics` | `server/internal/server/analytics.go`、`admin.go`（Gates 查询）、`web/src/analytics/track.ts` | 集成测试事件去重；后台 Gate 指标接口与页面实测 | 完成 |
| F13 `admin` | `server/internal/server/admin.go`、`admin/src/App.vue` | 集成测试后台接口；Playwright 实测登录、Tab、Gate 指标页 | 完成 |
| 城主后台 6 项 | `admin/src/App.vue` | 举报处理、玩家处置/解除/回滚、开关、公告、错误聚合、邀请码、Gate 指标 | 完成 |

## 与方案的偏差（诚实记录）

1. 世界数据是示意底图。抓取时 Overpass 公共镜像不可用（kumi 与 private.coffee 数据库报错，osm.ch 返回空，官方 406，mail.ru 504），`pipeline/build_world.py` 改为确定性示意生成器（`manifest.source = "schematic-fallback"`）：8,083 栋建筑、37 条路段、赣江 + 3 个湖泊、4 座过江通道，位置为示意而非测绘精度。瓦片是 JSON 建筑数据，由客户端 InstancedMesh 实例化渲染；未产出 GLB/Draco/KTX2，12 个地标为 three.js 程序化低模，没有 Blender 产出。
2. 方言语音没有音频文件，按方案降级为字幕（content.json 保留 20 条字幕与释义、审稿字段）。
3. presence 为单进程内存房间 + Redis 踢人频道，没有跨节点广播发布订阅；`TestPresenceBots` 是 50 bot 短时集成测试（含 `-race`），方案要求的 30 分钟 soak 与 2,000 CCU 压测尚未执行。
4. 前端游客存档用 IndexedDB 并回退到 localStorage；`make dev` 用 `go run` 容器而非 Air 热重载；包管理用 npm 而非 pnpm。
5. 没有接入 sqlc 与 oapi-codegen：SQL 用 pgx 直接写，OpenAPI 契约由 `scripts/verify_openapi.py` 校验与路由一致（41 条路由全部覆盖）。
6. 端到端验证：自动化部分是 `make smoke` 与 `make smoke-api`（容器网络内 40 余项检查）；3D 有头 Playwright 冒烟（注册、面板、导出 PNG、移动与载具、任务 1/4、后台登录与指标页）在 macOS 上实测通过，脚本未入库（方案约定 3D E2E 不进 Linux 容器）。
7. 方案中延后到 M4 以后的项（好友、私聊、同乘、游船、2D 导览、夜市摆摊、排行榜、创作者工具、移动端 3D）均未实现；MVP 的 2D 降级页只展示居民证信息。
8. 客户端提交的到访 / 过桥位置由客户端判定（服务端只做频率、次数与幂等控制），与方案 03 的说明一致。
9. 新建居民号格式修正为 6 位区划码 + 6 位注册日期 `YYMMDD` + 2 位当日序号 + 1 位 Luhn（共 15 位）。方案原文的 6+8+1 会在同日同区碰撞，已同步修订 01 与 03。
10. 本地坐标系原点修正为西北角（`lat 28.7059, lon 115.8520`），`x` 向东、`z` 向南均为正，瓦片 `row` 自北向南 0–7，与 03 修订一致。

## 验证记录（2026-12-21 本机）

| 检查 | 命令 | 结果 |
|---|---|---|
| 单元测试（Go） | `go test ./...` | `internal/server` ok，覆盖计分、居民号 Luhn、白名单、敏感词、事件时间窗、游客令牌、密码、存档清洗、内容完整性 |
| 单元测试（Web） | `npm run test -- --run` | 3 个文件 15 项通过（世界数学、事件窗口、分享图辅助） |
| 集成测试 | `make test-integration`（`-race -tags=integration`） | `TestIntegrationFullFlow` 与 `TestPresenceBots` 通过，无数据竞争 |
| 一条龙校验 | `make verify`（tools 容器） | verify ok：内容校验、OpenAPI 41 路由、gofmt、go vet、go test、web 构建与测试、admin 构建、体积门禁 |
| 体积门禁 | `scripts/budget-check.mjs` | 全量 JS gzip 193,809 / 5,242,880；首屏入口 JS gzip 193,809 / 1,572,864；首屏字节 706,985 / 3,145,728；首屏请求 3 / 80 |
| 容器冒烟 | `make smoke` | web、admin、meta、healthz、world manifest、ws 路由全部 ok |
| API 业务流 | `make smoke-api` | 0 failures（40 余项，含注册合并、存档冲突、小游戏、地铁 15 秒、印章、诗词、购买不足、举报、后台封禁/解除、邀请码、Gate 指标） |
| 浏览器冒烟 | Playwright（headless Chromium，Metal 参数，1440×900） | 首屏 3D 渲染成功；注册、护照/居民证/地图/车库/设置面板、居民证与明信片 PNG 下载、呼叫并跨上共享电单车完成「下楼取车」+10 洪城币、后台登录与 Gate 指标页全部通过；无页面异常 |
| 本地容器栈 | `make up` | gateway、api、postgres、redis、migrate 全部 healthy，meta 的 `world_version=2c401961fc3c`、`content_version=8d26ba0ccad0` 与 manifest 一致 |

## 尚未完成的事项

- 接入真实 OSM / 公开建筑轮廓数据管线，产出 GLB/Draco/KTX2 瓦片与 Blender 地标模型（替换示意底图）。
- 录制或生成 20 条方言语音并接入 Web Audio 播放（当前仅字幕）。
- 30 分钟 50 CCU soak、登录 20 次/秒哈希压测、公测前表 9b 全部 7 个场景。
- 把 Playwright UI 冒烟固化为独立脚本与本机/CI 运行说明。
- 服务器 beta 环境、镜像仓库、ICP 备案、审图与商标合规事项（属运营动作）。
