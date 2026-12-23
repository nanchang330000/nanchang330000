# 功能收尾与验证记录（2026-12-22）

> 状态说明（2026-12-23）：本文件是 2026-12-22 的阶段性台账，部分当时标记的延后项随后已完成（12 处 Blender 地标 GLB、节庆烟花日历规则、每日签到与委托、地图付费传送、触屏 3D 操控、高架与车流信号等）。当前实现状态与验证以 [IMPLEMENTATION.md](IMPLEMENTATION.md) 和根目录 [README.md](../README.md) 为准；本文件保留原始记录不改写。

本文件沉淀本轮「继续完成未完成功能，直到所有功能完成，逐项验证」的执行台账。按单元记录改动、验证证据、遗留 blocker 与下一步。

## 退出条件

- 仓库可实现的未完成项全部落地，并有可重跑验证：[x] 城主后台 v1 完整版、[x] 好友 / 私信 / 同乘、[x] 校园联赛与赛季、[x] 文旅套票与商户券、[x] 近郊专线与创作者工具、[x] PWA 离线壳、[x] 基线类型 / 语音解码问题、[x] 加载页与中转页区分及加载态设计。
- 外部依赖项明确记录、不伪装完成：[ ] KTX2 / Blender 资产、[ ] 方言母语录音、[ ] 远端 CI 与 beta / 合规运营、[ ] 30–60 分钟正式压测复跑、[ ] 独立轮渡线路（游船覆盖水上交通）。
- 常驻本地容器栈 `deploy/compose.yaml up -d --build` 因自动模式安全策略被拒绝，需人工执行一次让新迁移和新接口在 `localhost:8088` 生效（新接口已通过临时 PostgreSQL/Redis 的真实集成测试）。

## 逐项完成清单

| # | 功能 / 修复 | 实现文件 | 验证证据 | 状态 |
|---|---|---|---|---|
| 1 | 加载页改为深色洪城地图 + 居中进度环（大号百分比、阶段条、四阶段卡片、转置小贴士、断环错误态），接入真实加载阶段 `loadStep` | `web/src/components/SplashScreen.vue`、`web/src/style.css`、`web/src/App.vue`、`web/src/stores/session.ts` | Playwright 加载 14% / 64% / booting 92% / error 截图；1440×900、1440×720、2000×1000、390×844、360×640 无横向溢出；reduced-motion 直接显示目标值；booting 从 64% 续到 92% | 完成 |
| 2 | 修复 `audio.ts` 既有类型错误与 Web Audio 空值分支 | `web/src/game/audio.ts` | `npx vue-tsc --noEmit`（web / admin）无错误 | 完成 |
| 3 | PWA 离线壳 + 可重跑脚本 | `web/public/manifest.webmanifest`、`web/public/sw.js`、`web/public/icons/`、`web/src/main.ts`、`web/index.html`、`scripts/verify_pwa.py`、`deploy/Caddyfile`、`deploy/nginx/nanchang330000.conf` | `python3 scripts/verify_pwa.py` 58 ok / 0 FAIL；`npx vite build`；`npx vitest run` 24 项；nginx 配置 `nginx -t` 通过 | 完成 |
| 4 | 城主后台 v1：邮件、世界导演、经济倍率 | `server/migrations/0003_admin_v1.sql`、`server/internal/server/ops.go`、`admin/src/App.vue`、`admin/src/api.ts`、`web/src/components/MailPanel.vue`、`web/src/App.vue` | `TestIntegrationExtensions` 覆盖定向 / 广播邮件、附件幂等、倍率 ×2（余额 62、赛季积分 25）、世界指令 current；`npx vue-tsc` 与构建通过 | 完成 |
| 5 | 校园联赛与赛季 | `server/migrations/0004_league.sql`、`server/internal/server/league.go`、`web/src/components/LeaderboardPanel.vue`、`admin/src/App.vue` | 集成测试：预置赛季、积分自动累计、赛季切换后新赛季为空；类型检查与构建通过 | 完成 |
| 6 | 好友 / 私信 / 同乘 | `server/migrations/0005_social.sql`、`server/internal/server/social.go`、`web/src/components/SocialPanel.vue`、`web/src/game/{presence,engine}.ts`、`web/src/App.vue` | 集成测试：好友申请 / 接受、私信读取、同乘邀请 / 接受 / 结束；`onSocial` 事件接入 presence 与 HUD 横幅；类型检查与构建通过 | 完成 |
| 7 | 文旅套票与商户券 | `server/migrations/0006_passes.sql`、`server/internal/server/passes.go`、`content/content.json`、`web/src/components/PassportPanel.vue` | 集成测试：套票购买 / 重复购买、商户券兑换 / 重复 409 / 未持有 403；内容校验 141 ids / 60 POI | 完成 |
| 8 | 近郊专线与创作者工具 | `server/migrations/0007_creator.sql`、`server/internal/server/creator.go`、`content/content.json`、`web/src/components/CreatorPanel.vue`、`admin/src/App.vue` | 集成测试：近郊答错 / 答对首访奖励 / 重复无奖励；投稿 / 审核通过 +20 / 重复审核 409 / feed 可见 | 完成 |
| 9 | 世界内容与契约同步 | `content/content.json`、`world-build/{content,manifest}.json`（本地）、`pipeline/build_world.py`、`scripts/verify-content.py`、`server/internal/content/content.go`、`api/openapi.yaml` | `verify-content.py` 通过；`build_world.validate_content` 返回 `[]`；`verify_openapi.py` 77 条路由一致；内容版本 `576f81d4f967`，本地 manifest `world_version=a2f2b0ba411f` | 完成 |
| 10 | 文档沉淀 | `README.md`、`docs/IMPLEMENTATION.md`、本文件 | 已更新模块表、偏差 15–21、验证记录、尚未完成事项 | 完成 |

## 验证命令与实测结果

```bash
cd server && gofmt -l . && go vet ./... && go test ./...
# ok online-nanchang/server/internal/server；无 gofmt / vet 输出

bash scripts/test-integration.sh
# TestIntegrationFullFlow PASS（18.24s）
# TestPresenceBots PASS（12.85s）
# TestIntegrationExtensions PASS（1.09s）
# 其余单元测试全部 PASS

python3 scripts/verify-content.py        # content ok: ids=141 landmarks=12 stamps=10 pois=60 voices=24 uniforms=15
python3 scripts/verify_openapi.py        # openapi ok: 77 routes documented
python3 scripts/verify_pwa.py            # 58 ok / 0 FAIL
cd web && npx vue-tsc --noEmit && npx vitest run && npx vite build
cd admin && npx vue-tsc --noEmit && npx vite build
# 均通过；仅现有 chunk >500KB 提示
node scripts/budget-check.mjs
# total js gzip 385,551 / 5,242,880；entry js gzip 265,200 / 1,572,864；
# first load bytes 1,135,970 / 3,145,728；first load requests 3 / 80

python3 scripts/ui_smoke.py http://127.0.0.1:5173
# 38/40 通过；失败项：
#   voice clip decodes with Web Audio：既有 Chromium 音频环境基线
#   no console errors besides expected 401：PassportPanel 加载新套票接口 /api/v1/passes 打到未重建的旧 8088 后端返回 404
# 新的 5 个面板（护照套票 / 信箱 / 社交与私聊 / 近郊与共创 / 联赛页签）另用 Playwright + 路由 mock 截图核对，页面无异常
```

## 延后项与原因

| 项 | 原因 / 现状 | 下一步 |
|---|---|---|
| KTX2 贴图 | 已排查：`gltf-transform etc1s/uastc` 需 Khronos KTX-Software `ktx` CLI（未在宿主与 tools 镜像安装）；实测抽样转码后 KTX2 体积为 PNG 的 1.6–1.8 倍，另需 571 KB basis transcoder，而当前图集仅 2–8 KB/张，维持 PNG 更划算 | 暂不转换；未来图集变大或写实化时再接 KTX-Software 与 KTX2Loader 重新评估 |
| Blender 地标模型 | 本机无 Blender；12 个地标保留了 `landmarks.ts` 程序化低模，GLTFLoader 路径已具备 | 由美术按现有地标 ID 产出 GLB 后放入 `web/public/models/` 并在 `landmarks.ts` 替换 |
| 方言语音母语录音 | 需要本地母语者录音，机器无法替代；现有 24 条 TTS 占位同名可替换 | 按 `content.json` 的 voice id 录制同名 `.m4a` 覆盖 `web/public/voices/` |
| 独立轮渡线路 | 水上交通由「滕王阁号」游船覆盖，未新增第二组码头与航线 | 若产品坚持独立轮渡，补内容 `cruises` 新码头坐标与 UI 区分 |
| 节庆限定烟花日历规则 | 世界导演 `fireworks` 指令已支持实时全城烟花；日期规则未进内容日历 | 在 `Event` 增加日期区间字段并扩展 `events.ts` / `events.go` / 日历文案 |
| 正式时长压测 | 本轮未复跑 30–60 分钟压测；已有缩短版与 50 CCU 30 分钟 soak | 在目标 4C8G 上跑 `make load-api` 等长时目标 |
| 远端 CI / beta / 备案 | 仓库无 git remote，服务器与合规属运营操作 | 配置远程仓库启用 `.github/workflows/ci.yml`；按 `docs/DEPLOYMENT.md` 推进 |
| 常驻本地栈重建 | 自动模式拒绝 `docker compose -f deploy/compose.yaml up -d --build` | 人工执行一次，随后观察 `/api/v1/meta` 返回 `economy_multiplier` 与迁移 0003–0007 |

## 迭代记录

- 迭代 1（2026-12-22 00:40–00:50）：修复 `audio.ts`；并行完成 PWA 离线壳，58 项验证通过。
- 迭代 2（00:50–01:00）：实现后台 v1、赛季、社交、套票、近郊/创作后端与前端；补集成测试并全绿。
- 迭代 3（01:00–01:10）：同步内容校验与本地 world-build 内容版本；更新文档、部署缓存头，记录未执行项与权限阻塞。
- 迭代 4（01:10–01:20）：修复 gofmt；重跑完整构建、内容 / 契约 / 预算与 PWA 58 项验证；用 Playwright 截图核对全部新面板与联赛页签，并运行既有 UI 冒烟 38/40（仅既有音频环境项与旧常驻栈 404 项失败）。


## 服务器部署（2026-12-22）

- 发布分支：`feat/v1-release`，提交包含加载页、PWA、后台 v1、赛季/社交/套票/近郊共创与宣传片。
- 部署命令：`make deploy-oldbird`（OldBird SSH 密钥免密登录，`sudo -n` 与 Docker 可用）。
- 结果：
  - web / admin 子路径构建成功，API linux/amd64 scratch 镜像上传并加载；
  - 服务器迁移 `0003_admin_v1`、`0004_league`、`0005_social`、`0006_passes`、`0007_creator` 全部 applied；
  - `smoke.sh` 6 项全过：web / admin / meta / healthz / world manifest 200，WS 路由 401；
  - 线上接口复核：passes（2 套票 / 4 商户券）、league/current（洪城冬季校园联赛）、suburban/routes（3 条）、creator/feed 均 200；
  - 线上浏览器复核：3D canvas 与 HUD 启动正常、Service Worker scope 为 `https://oldbird.run/nanchang330000/`、无页面错误与失败请求；
  - 补充 Nginx 对 `manifest.webmanifest` 的 MIME 为 `application/manifest+json`，SW 与 manifest 均 `Cache-Control: no-cache`。
- 说明：本地常驻 `localhost:8088` 容器栈未重建（自动模式曾拒绝），但服务器已完整迁移并运行新版本；本地产物与服务器版本、内容版本一致。


## 路径更正与内测邀请码（2026-12-22）

- 用户更正线上公网路径：`https://oldbird.run/nanchang333000/` → `https://oldbird.run/nanchang330000/`。
- 代码与部署：`VITE_PUBLIC_BASE=/nanchang330000/`；Nginx 配置更名为 `deploy/nginx/nanchang330000.conf` 并安装到 `extension/oldbird.run/nanchang330000.conf`，旧配置自动删除，旧前缀永久 301 到新前缀；静态目录换为 `/opt/nanchang333000/www/nanchang330000/`（远端 `/opt/nanchang333000` 与 Compose 项目名保持不变，避免动数据卷）。
- 中转页：`launch/index.html` 的「进入游戏」按钮与说明改为 `https://oldbird.run/nanchang330000/`，已执行 `make launch-publish` 推送 GitHub Pages 并同步本地 launch 仓库到 `1cbbd4e`。
- 内测开关：服务器 `feature_flags.invite_required=true`；创建可用邀请码（`max_uses=200`，当前已用 0，具体码见交付说明，不入库）；`AuthModal.vue` 仅在开关开启时显示邀请码输入框。
- 线上验证（发布提交 `ecd69b6`）：`/nanchang330000/`、`/admin/`、`/sw.js`、`/manifest.webmanifest`、`/api/v1/passes`、`/api/v1/league/current`、`/api/v1/suburban/routes` 均 200；旧 `/nanchang333000/` 与 `/nanchang333000/admin/` 301 到新路径；无邀请码注册 409 `invite_invalid`；线上 meta `invite_required=true`；Playwright 访问新路径 3D canvas/HUD 正常、SW scope 正确、0 页面错误 / 0 失败请求。
- 宣传片：片尾小字与发布文案改为 `oldbird.run/nanchang330000`，成片末尾片尾段已替换并重新验证解码与音量（42.64 秒，平均 -17.7 dB / 峰值 -1.1 dB）。


## 后台控制台视觉改版（2026-12-22）

- 重做 `admin/src/App.vue` 与新增 `admin/src/style.css`：夜墨侧栏分组导航（运营总览 / 社区治理 / 城市运营 / 增长与配置 / 系统）、纸色工作区、宋体标题、等宽数据、搜索/筛选胶囊、统一卡片和表格样式。
- 新增运营总览仪表盘：待办举报、有效注册、首进加载 P50、分享率、最近举报、快捷运营、城市开关与系统脉搏。
- 玩家详情改为右侧抽屉（档案概览、处置记录与新增处置、存档回滚、最近流水）；举报处理改为品牌化弹窗；全部页签卡片化。
- 注册登录页改为夜墨赣江 + 纸色登录卡的双栏布局；移动端导航改为横向滚动并修正输入框宽度。
- 验证：`npx vue-tsc --noEmit`、`npx vite build` 通过；Playwright mock 覆盖登录 + 12 个页签 + 举报弹窗 + 玩家抽屉 + 390px 移动端，13 项页签校验全部通过、0 页面错误、无横向溢出。
