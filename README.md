# 网上南昌 · NANCHANG ONLINE

把一座城市做成可以走进去的 3D 开放世界。

基于 OpenStreetMap 与 GlobalBuildingAtlas 真实数据构建南昌约 8.8 × 7.2 km 核心区：一江两岸、12 处地标、11,355 栋建筑与 1,997 条道路，支持昼夜与天气氛围、车流红绿灯、步行/骑行/驾车、联机社交和一系列南昌本地玩法。

![网上南昌宣传封面](promo/output/nanchang-v2-poster.jpg)

## 主要功能

- **真实城市**：800 米瓦片流式加载、OSM 真实轮廓建筑、高架与跨江大桥、动态赣江水面、三档昼夜、420 辆 NPC 车流与红绿灯。
- **12 处地标**：滕王阁、绳金塔、秋水广场、南昌之星、佑民寺、八一广场、八一起义纪念馆、中山路骑楼、江西省美术馆、江西省博物馆、绿地 303 双子塔、万寿宫街区；带 Blender 建模 GLB 与程序化回退。
- **本地玩法**：过早摊、地铁过江与十桥护照、滕王阁诗词印章、洪城手记 54 处寻访、赣江夜钓、夜市摆摊、绳金塔灯谜、滕王阁号游船、秋水广场烟花。
- **成长与社交**：每日签到与委托、排行榜、校园联赛与 29 所高校校服、好友/私信/同乘、全城与附近频道、信箱、文旅套票与商户券、创作者投稿。
- **角色与外观**：VRM 角色、居民证试穿、载具与公寓室内、4 种离线 PNG 分享图、24 条普通话语音与程序化环境声。
- **移动端与离线**：窄屏自动进入 2D 导览并可切回 3D 触屏操控；PWA 离线壳。
- **城主后台**：玩家/举报/公告/邀请码/赛季/创作审核/经济倍率/世界导演/维护模式/特性开关/Gate 指标。
- **联机**：按线自动分房 WebSocket（`line_core_0`–`line_core_7`，默认 8 × 300 人），10 Hz 状态同步。

## 快速开始

需要 Docker Engine 或 Docker Desktop（Compose v2）。

```bash
make up        # 构建并启动 gateway / api / postgres / redis / migrate
make smoke     # 检查页面、/api/v1/meta、/healthz、world manifest 与 WebSocket 路由
make smoke-api # 容器网络内跑完整 API 业务流
```

- 游戏：<http://localhost:8088>
- 城主后台：<http://localhost:8088/admin/>，账号密码见 `deploy/.env` 的 `ADMIN_USERNAME` / `ADMIN_PASSWORD`
- 更多命令：`make help`

### 常用命令

```bash
make dev               # 本地热重载（Vite 5173 / 后台 5174 + Go 容器）
make down              # 停止本地栈，保留数据卷
make test              # Go 单测 + Web 单测
make test-integration  # 临时 PostgreSQL/Redis 集成测试
make verify            # 内容校验、OpenAPI、gofmt、vet、单测、构建、体积门禁
make world             # 重建世界包 world-build/
make ui-smoke          # Playwright 浏览器冒烟
make load-api          # 压测（另有 load-auth / load-saves / load-room 等）
```

## 技术栈与结构

- **前端**：Vue 3 + TypeScript + Vite + Pinia + three.js / `@pixiv/three-vrm`
- **后台**：Vue 3 + Element Plus
- **服务端**：Go 1.24 单体（Gin、coder/websocket、pgx、PostgreSQL 15+、Redis 7），编译为 distroless 二进制
- **数据管线**：Python 抓取 OSM / GBA、合并建筑、Blender 建模地标、生成 GLB/瓦片/语音
- **部署**：Docker Compose；生产支持宿主机 Nginx 子路径 + Caddy

```text
web/         3D 游戏客户端（场景、HUD、小游戏、分享图、语音、PWA）
admin/       城主后台
server/      Go API、迁移、压测工具（cmd/server、cmd/loadtest、internal/、migrations/）
pipeline/    OSM/GBA 城市数据管线、Blender 地标构建、GLB 瓦片生成
content/     内容包：地标、街区、美食、校服、语音、任务、活动、经济数值
api/         OpenAPI 3.1 契约
deploy/      Compose、Dockerfile、Caddy/Nginx 配置、部署与备份脚本
scripts/     校验、冒烟、压测、部署辅助脚本
docs/        产品方案、实现记录、部署说明、压测与调研文档（见下方文档索引）
launch/      静态中转页（独立 GitHub Pages 项目）
promo/       宣传片与素材
world-build/ 管线产物（gitignore，由 make world 生成）
```

## 环境变量与密钥

- 本地开发运行 `make env`，会从 `deploy/.env.example` 生成 `deploy/.env`。
- 真实环境文件（`deploy/.env`、`deploy/.env.deploy`、`.env.*`）均已 gitignore，**禁止提交**。
- 服务端机密只放 `deploy/.env`：`POSTGRES_PASSWORD`、`DATABASE_URL`、`REDIS_PASSWORD`、`SESSION_SECRET`、`ADMIN_PASSWORD`；生产环境须使用随机值（`deploy/scripts/oldbird-env-init.sh` 可自动生成）。
- 部署目标与域名等非机密配置放 `deploy/.env.deploy`（模板：`deploy/.env.deploy.example`），或在 CI 中通过环境变量注入。
- `VITE_*`（`VITE_PUBLIC_BASE`、`VITE_PROXY_TARGET`）会被编译进公开前端，只能放构建配置，**不要放密钥**。

## 部署

- 子路径部署：复制 `deploy/.env.deploy.example` 为 `deploy/.env.deploy` 并填写服务器信息，然后执行 `make deploy-oldbird`。
- 标准服务器部署：`make deploy ENV=beta TAG=<sha>`；PostgreSQL 备份：`make backup`。
- 中转页发布：设置 `LAUNCH_REMOTE` 后执行 `make launch-publish`。
- 完整说明见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

## 文档索引

- [产品方案](docs/product/README.md)
- [实现状态、验证记录与已知偏差](docs/IMPLEMENTATION.md)
- [v3.0 更新说明](docs/CHANGELOG-v3.md)
- [v2.0 更新说明](docs/CHANGELOG-v2.md)
- [数据覆盖说明](docs/DATA-COVERAGE.md)
- [部署说明](docs/DEPLOYMENT.md)
- [压测记录](docs/load/README.md)
- [presence 扩容 ADR](docs/adr/0001-presence-scale-out.md)
- [宣传片与素材](promo/README.md)

## 数据来源与许可

- **OpenStreetMap**（`pipeline/data/osm_*.json`，含 `osm_functional.json`）：地图数据 © OpenStreetMap 贡献者，按 ODbL-1.0 使用与署名。
- **GlobalBuildingAtlas LoD1**（`pipeline/data/gba_buildings.json`，由 `pipeline/fetch_gba.py` 获取）：部分建筑高度与补齐轮廓来自 GlobalBuildingAtlas LoD1，其中 `GBA.Height` / `GBA.LoD1` 采用 **CC BY-NC 4.0**，需署名 Technical University of Munich, zhu-xlab，且**限制商业使用**；任何商业化部署前必须重新评估许可并取得授权。
- `content/content.json` 与 `world-build/manifest.json` 的 `attribution` 携带 `osm`、`gba`、`disclaimer` 三段署名，游戏内多处展示；`scripts/verify-content.py` 会在任一段缺失时失败。
- 合并后统计（11,355 栋建筑、9,202 OSM 原始轮廓、3,410 GBA 补齐等）与历史对比见 [docs/DATA-COVERAGE.md](docs/DATA-COVERAGE.md)。

## 贡献与安全

欢迎提交 Issue 和 Pull Request。请不要在 Issue、PR 或日志中粘贴真实服务器地址、账号密码、Token 或 `.env` 内容。
