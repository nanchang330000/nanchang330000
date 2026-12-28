# 网上南昌 · NANCHANG ONLINE

把一座 667 万人的城市做成能走进去的产品。首版 MVP：按 OpenStreetMap 与 GlobalBuildingAtlas LoD1 真实数据定稿约 8.8×7.2 公里核心区（11,355 栋建筑、1,997 条道路段，含 250 条高架/立交），一江两岸，12 个地标，过早摊、地铁过江与十桥护照、滕王阁诗词印章三个玩法，一条南昌一日线（8 站时间线行程面板，7 站必打卡进度、自动读取任务/印章/小游戏成绩、下一站一键带路）；洪城手记寻访收集（54 处地标、街区、美食、站点、码头、夜钓、灯谜与过江通道，走近或穿过自动收录，首访 +5 洪城币，20 处与全收集解锁「洪城漫步者」「洪城活地图」称号，地图标记已寻访并在任务完成后由 HUD 给出下一处带路）。后续阶段的功能已分批提前落地：夜市摆摊（蛤蟆街、羊子巷，20:00–23:00 热点收益 ×1.5）、赣江夜钓（滕王阁 / 秋水广场 / 南昌之星三处钓台、9 个钓位与 12 种赣江鱼图鉴，每日按钓位轮换 5 种鱼情，19:00–23:00 热点收益 ×1.5）、五个排行榜（十桥打卡 / 拌粉速度 / 赣江夜钓（含本周周榜） / 绳金塔灯谜 / 校友人气）、每日 7 天签到与每日委托、移动端 2D 导览页与触屏操控（窄屏默认 2D 导览，可切回 3D 使用虚拟摇杆与动作键）、赣江游船「滕王阁号」（滕王阁 / 秋水广场 / 南昌之星三座码头）、城市活动日历与秋水广场烟花（每周六 20:30 周末烟花，以及节庆烟花：八一 8 月 1 日、国庆 10 月 1–7 日、跨年 12 月 31 日）、29 所高校校服与母校打卡、好友 / 私信 / 同乘 / 全城与附近 150 米频道、校园联赛与赛季、文旅套票与商户券、近郊专线与创作者投稿、城主后台 v1（信箱 / 世界导演 / 经济倍率 / 赛季 / 创作审核 / 内容安全：禁言生效、敏感词热更新、频道巡查）、维护模式与新版本提示（后台特性开关 `maintenance_mode` 开启后玩家 API 与联机入口返回 503 维护提示并展示维护页，关闭后自动刷新恢复；`/api/v1/meta` 版本变化时顶栏提示立即刷新）、载具与软装阶梯（10 辆载具、7 件公寓软装，补齐拌粉外卖电驴与洪城熊猫 GT 的商店条目）、地图与迷你地图重绘（桥梁、POI 与已寻访样式）、地图付费传送（每次 10 洪城币，`POST /api/v1/teleport`）、OSM 高架/立交桥面与桥墩（`viaducts.ts`）、有向路网车流与路口红绿灯（`traffic.ts` / `trafficSignals.ts`）以及 PWA 离线壳。

产品方案见 [docs/product/README.md](docs/product/README.md)，实现状态、验证记录与已知偏差见 [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md)，v2.0 更新说明见 [docs/CHANGELOG-v2.md](docs/CHANGELOG-v2.md)，压测记录见 [docs/load/README.md](docs/load/README.md)。

## 快速开始

宿主机只需要 Docker Engine 或 Docker Desktop（Compose v2）。

```bash
make up        # 构建并启动 gateway / api / postgres / redis / migrate
make smoke     # 检查页面、/api/v1/meta、/healthz、/world/manifest.json 与 WSS 路由
make smoke-api # 在容器网络内跑完整 API 业务流（游客、注册、小游戏、地铁、印章、举报、封禁、后台）
```

- 游戏：<http://localhost:8088>（本机 8080 常被 Docker Desktop 占用，本地网关统一用 8088）
- 城主后台：<http://localhost:8088/admin/>，账号密码在 `deploy/.env` 的 `ADMIN_USERNAME` / `ADMIN_PASSWORD`
- 常用命令：`make help`（PWA 离线壳另见 `make verify-pwa`）

其他命令：

```bash
make dev               # 本地热重载：Vite 5173 / 后台 5174 + Go 源码容器
make down              # 停止本地栈，保留数据卷
make test              # 容器内 Go 单测 + Web 单测
make test-integration  # 临时 PostgreSQL/Redis 上跑集成测试（含 50 并发 presence 测试）
make verify            # 容器内一条龙：内容校验、OpenAPI、gofmt、vet、单测、构建、体积门禁
make world             # 容器内重建世界包 world-build/
make images            # 构建 api / gateway 镜像
make deploy ENV=beta TAG=<sha>   # 服务器部署：拉镜像、迁移、启动、冒烟、失败回滚
make backup            # 服务器 PostgreSQL 备份（保留 14 天）
make ui-smoke          # 宿主机 Playwright 浏览器冒烟（51 项检查；需要本机 python playwright）
make load-api          # 压测：200 RPS 混合读写（load-auth / load-saves / load-room / load-reconnect / load-soak / load-static 同理）
```

## 中转页与线上部署

- 中转页：[`launch/`](launch/README.md) → <https://nanchang330000.com>，主按钮跳转游戏；发布用 `make launch-publish`。
- 游戏本体：`make deploy-oldbird` 调用 `deploy/scripts/deploy-oldbird.sh`，按 `deploy/.env.deploy`（由 `deploy/.env.deploy.example` 复制，已 gitignore）中的 `OLDBIRD_PUBLIC_BASE` 构建 web/admin，交叉编译 linux/amd64 的 Go API 为 scratch 镜像推到自建服务器；宿主机 Nginx 托管静态并反代 API/WS/healthz，Docker Compose 只运行 postgres / redis / migrate / api。服务器密钥首次部署自动生成于远程 `<OLDBIRD_DIR>/deploy/.env`。完整步骤与文件布局见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

## 环境变量与密钥

- 本地开发：`make env` 从 `deploy/.env.example` 生成 `deploy/.env`；所有真实环境文件（`deploy/.env`、`deploy/.env.deploy`、`.env.*`）均已 gitignore，禁止提交。
- 服务端机密只放 `deploy/.env`：`POSTGRES_PASSWORD`、`DATABASE_URL`（含库密码）、`REDIS_PASSWORD`、`SESSION_SECRET`、`ADMIN_PASSWORD`；生产环境必须替换为随机值（`deploy/scripts/oldbird-env-init.sh` 会自动生成）。
- 部署目标与域名等非机密配置也走环境变量或 `deploy/.env.deploy`：`OLDBIRD_HOST`、`OLDBIRD_PORT`、`OLDBIRD_USER`、`OLDBIRD_DIR`、`OLDBIRD_NGINX_TARGET`、`PUBLIC_URL`、`LAUNCH_REMOTE`、`LAUNCH_REPO_PATH`、`LAUNCH_CUSTOM_DOMAIN`、`DOMAIN`、`ACME_EMAIL`、`ALLOWED_ORIGINS`。
- 前端 `VITE_*`（`VITE_PUBLIC_BASE`、`VITE_PROXY_TARGET`）会被编译进公开 JS，只能放构建配置，绝不能放密钥。

## 仓库结构

```
web/          Vue 3 + TypeScript + Vite + Pinia + three.js 客户端（3D 城市场景、HUD、小游戏、分享图、Web Audio 语音；支持 VITE_PUBLIC_BASE 子路径构建）
web/public/voices/  24 条普通话 TTS 语音（见 docs/IMPLEMENTATION.md）
admin/        Vue 3 + Element Plus 城主后台
launch/       中转页静态子项目（GitHub Pages → https://nanchang330000.com）
server/       Go 1.24 全栈单体（Gin、coder/websocket、pgx、PostgreSQL 15+、Redis 7）
              cmd/server（serve / migrate up / healthcheck）、cmd/loadtest（压测工具）、internal/{config,content,server}、migrations
api/          OpenAPI 3.1 契约；scripts/verify_openapi.py 校验与 router.go 一致
pipeline/     Python 城市数据管线：fetch_osm.py 抓取并紧凑化 OSM（含功能面域 osm_functional.json，pipeline/data/，ODbL）→ apply_places.py 对齐内容坐标 →
              fetch_gba.py 拉取 GlobalBuildingAtlas LoD1（CC BY-NC 4.0），world_data_merge.py 合并 GBA 高度与补齐轮廓 →
              world_model.py 做建筑分类/高度/轮廓建模，glb_writer.py 生成真实轮廓挤出、立面图集、屋型与屋顶细节的 GLB 瓦片并做 Draco 压缩；build_world.py 生成 world-build/（manifest + 11×9 瓦片 + 带版本的内容包）；make_voice_audio.py 生成普通话 TTS 语音；scripts/verify-world.py 为建模质量门禁
content/      content.json（地标、街区、美食、29 套高校校服、普通话语音与字幕、任务、活动、游船航线、庄重区、经济数值；坐标基于 OSM 锚点）
deploy/       docker compose（本地 / 开发 / 测试 / 生产 / oldbird 宿主机 Nginx 方案）、Dockerfile、Caddyfile、Nginx 子路径配置、部署与备份脚本
scripts/      verify-content、verify_openapi、budget-check、api_flow、verify.sh、test-integration.sh、ui_smoke.py、publish-launch.sh
docs/         实现状态、v2.0 更新说明、部署说明、压测报告（docs/load/）；product/ 产品方案、research/ 调研 HTML、archive/ 历史流水与路线图
world-build/  管线产物（gitignore，由 make world 生成）
.github/workflows/ci.yml  CI：verify（含类型检查）+ 集成测试（ubuntu），原生栈 PWA 校验与浏览器冒烟（macOS，scripts/ci-ui-stack.sh + scripts/verify_pwa.py + scripts/ui_smoke.py）
```

## 数据来源与许可

- **OpenStreetMap**（`pipeline/data/osm_*.json`，含 `osm_functional.json`）：地图数据 © OpenStreetMap 贡献者，按 ODbL-1.0 使用与署名。
- **GlobalBuildingAtlas LoD1**（`pipeline/data/gba_buildings.json`，由 `pipeline/fetch_gba.py` 获取）：部分建筑高度与补齐轮廓来自 GlobalBuildingAtlas LoD1；其中 `GBA.Height` / `GBA.LoD1` 采用 **CC BY-NC 4.0**，需署名 Technical University of Munich, zhu-xlab，且**限制商业使用**。任何商业化部署前必须重新评估许可并取得授权。
- 合并后共 11,355 栋建筑：OSM 保留 9,202 栋原始轮廓，叠加 GBA 补齐 3,410 栋（其余候选因重叠或面积被跳过），高度来源为 gba 8,111 / estimate 2,931 / height 112 / levels 190 / override 11；数据细节与历史对比见 [docs/DATA-COVERAGE.md](docs/DATA-COVERAGE.md)。
- `content/content.json` 的 `attribution` 与 `world-build/manifest.json` 的 `attribution` 同步携带 `osm`、`gba`、`disclaimer` 三段署名；游戏内设置/居民证/护照/分享图与探索地图均展示；`scripts/verify-content.py` 会在任一段缺失时失败。

## 技术要点

- 后端按业务域分文件（platform、player、gameplay、minigame、leaderboard、transit、events、safety、admin、analytics、presence），编译为一个 distroless 二进制（约 20 MB）。小游戏按 `game_id` 读取内容包配置（`mg_breakfast` 过早摊、`mg_stall` 夜市摆摊、`mg_fishing` 赣江夜钓、`mg_riddle` 绳金塔灯谜会），热点时段倍率由服务端按北京时间判定并向下取整；游船、活动到场、母校打卡与洪城手记收录均为幂等服务端结算。
- 存档 `player_saves.state` 为 JSONB，带 revision 乐观锁；所有权字段由服务端写入，外观/配饰/上次位置由服务端清洗校验后持久化；游客注册合并会在余额上限内迁移任务/印章/各小游戏最高分（白名单与 0–100 校验）、洪城手记收录以及外观、配饰与上次位置；钱包流水按幂等键去重；15 位居民号 = 6 位区划码 + 2 位年份 + 3 位年内天数 + 3 位当日序号 + Luhn 校验位（每区每日 1,000 个，9 个区县码合计 9,000）。
- 前端 800 米瓦片流式加载（11×9 瓦片）、OSM 真实建筑按真实轮廓挤出并生成坡/四坡/女儿墙/塔楼冠部等屋型、屋顶水箱与太阳能板等细节、底层商铺带与每瓦片立面图集及 `emissiveTexture` 夜景亮窗图集（GLB + Draco 经 GLTFLoader 渲染；JSON 瓦片保留作 OBB 碰撞与回退）、OSM 土地利用分区底图与稀疏街区确定性低矮填充（`landuse.json` + `infill.ts`）、程序化沥青纹理路面（修正朝上绕序）、错缝铺装人行道与抬升路缘、双黄线/分道线/斑马线与停止线、路口沥青补面与铺装角、弯臂红旗路灯（308 三角面）与暖光光晕、沿人行道确定性布置的长椅/石槽花箱/双投口垃圾桶（盒碰撞）与行道树树池、临街商铺程序化招牌/雨棚/灯笼/竖招、出生点高层江景公寓塔楼与铺装前场、昼夜三档光影预设（`O` 键切换，含西山梅岭远景、薄云/星空弯月、动态 Bloom、跟随阴影与江面夜景波纹倒影带）、主干道与三座跨江大桥最多 420 辆 NPC 双向车流（有向路网图、车道跟驰、路口转向与红绿灯信号，`traffic.ts` + `trafficSignals.ts`）、OSM 中 250 条 `bridge=yes` 且 `layer>=1` 的道路抬升为高架/立交（桥面、护栏、桥墩与接地匝道，总长 62.1 km，`viaducts.ts`）、车头渐隐灯锥与尾灯、第一人称视角与骑行车把/仪表前景轮廓（`K` 键切换）、一键航拍「洪城巡游」（`U` 键启动、`Esc` 退出）、HUD 左上角昼夜/视角/巡游快捷胶囊、第三人称相机防穿墙（近墙切换肩后视角）、画质低/中/高/自动四档按像素比、雾距与行道树调节并在自动档按帧率升降、参考真实建筑的地标（全部 12 处已改为 Blender 建模的 Draco 压缩 GLB 主角资产，按 1400 米半径随玩家位置按需加载并保留 PBR 材质与五处地标暖金夜景泛光：滕王阁含曲线琉璃瓦、斗拱、格扇窗、抱厦、厢房角亭与台座细部，绳金塔含八角七层曲线飞檐、瓦垄垂脊、红柱白墙、金色塔刹、前院门楼、香炉、石灯、花池与旗杆，南昌之星含 160 m 轮体、60 个彩色轿厢、A 字钢支架与轮辐灯珠并通过命名节点 wheel 驱动旋转，秋水广场含 116 m 广场、29.2 m 音乐喷泉池、同心铺装/花池/长廊石灯/赭瓦双亭与门楼并通过命名节点 fountainJets/mainJet 驱动 73 股喷泉，佑民寺含黄墙青瓦院落、重檐山门与石狮、铜香炉、钟鼓楼、重檐大雄宝殿、绿瓦铜佛殿与东西回廊，八一广场含 230×190 m 广场与 53.6 m 纪念塔、浮雕基座/纹带、花岗岩塔身、金星徽与红色旗帜雕塑、四片草坪与 24 棵树、旗阵、地铁口与南门石碑，八一起义纪念馆含灰砖四层江西大旅社、三排拱券窗与连续石栏阳台、中央拱门与彩色扇形窗、屋顶机房旗杆、现代玻璃展翼与广场铜雕群，中山路骑楼含五栋 3–4 层骑楼、连续拱券外廊与暖灯、内凹店面/雨棚/招牌、阳台与凸窗、空调机/落水管、吊挂与屋顶霓虹招牌、瓦顶与平屋顶设备、西端牌楼及街道行道树/路灯/花箱/长椅/摊车/公交站/斑马线，江西省美术馆含暖黄石材主楼、七柱巨门廊与藻井天花、两侧玻璃高窗展翼、双钟楼灯亭（暖光灯笼）、屋顶红旗浮雕/金色云带/光芒圆盘与红色五角星、石栏台阶与花坛旗杆，江西省博物馆含 62×38 m 米白竖向格栅“赣地宝盒”、上部两块深色玻璃盒、深色抬升基座与青铜门廊、双倒影池、三组前阶与后部服务阶、屋顶回字玻璃中庭/机房/倾角光伏板、青铜鼎与浮雕柱，绿地 303 双子塔含 303 m 双塔玻璃幕墙、逐层横向分缝与竖向格栅、空中大堂腰线、三级退台冠部与暖光边条、桅杆与航标灯、裙楼商场入口金雨棚/招牌/倒影池/旗杆/花箱与屋顶花园，万寿宫街区含 22 栋赣派马头墙商铺、曲檐灰瓦、内凹店面/雨棚/招牌/花箱窗/红灯笼、灯串布幡、铁柱万寿宫重檐大殿/侧殿/石狮/铜鼎、三间牌坊、古井与老街铺装；全部保留程序化回退）、四座过江通道（八一大桥 H 型双塔斜拉桥、朝阳大桥 A 字斜拉桥、南昌大桥连续梁桥与石栏桥墩、红谷隧道双洞口门架与引道，三座大桥含夜间 LED 灯带）、12 处地标旁公园草坪与花境（程序化草地贴图、石质路缘、灌木/花丛/草丛）、香樟/水杉/桂花三树种行道树与公园树（多团树冠、枝干与花团，顶点色实例化）与夜市摊位灯笼模型、三处赣江夜钓台（木栈台、双竿、遮阳伞、暖灯）与夜钓看漂提竿小游戏、绳金塔灯谜台（木构灯架、黛瓦檐口、红灯笼与纸签灯谜）与 45 秒五题灯谜小游戏、游船码头与游船模型、周末烟花粒子、OBB 碰撞（高度感知：马路牙子与低障碍 0.12 m 需跳过、车辆 1.5 m 以上不可跳过；NPC 车流与停放载具均为实体定向盒，路口与斑马线处路缘留缺口）、20 组键位、四种离线 PNG 分享图（居民证、护照盖章页、滕王阁明信片、赣江夜钓战报）、Web Audio 语音播放（地铁报站、游船讲解、过早摊与夜市摆摊结算、滕王阁答对、喷泉预告、升旗观礼、设置页 24 条试听）与程序化声音（五声音阶古筝感背景旋律 + 江风/鸟鸣/车流环境声，设置页音乐、环境声开关实时生效）、赣江动态水面细节（帆船、乌篷船与江鸥编队沿水域航线游弋）、16 位街坊行人（出生点广场 / 秋水广场 / 滕王阁 / 万寿宫 / 南昌之星 / 八一广场慢行，带动态碰撞与玩家礼让）、3D 载具模型（共享电单车、小电驴、拌粉外卖电驴、敞篷洪城小卡、洪城熊猫 GT 与赣江公路车）与骑行坐姿（前倾握把、双脚踩踏板、车头与朝向对齐、同乘二轮后座/汽车副驾挂载）及车库展车厅（可拖动旋转）、两套可第一人称环视的公寓室内（1802 原木暖调客厅 / 2802 天际江景套房，楼下按 E 或车库「进入住所」进入，可购买留声机、青花瓷瓶、赣江烟雨挂画软装同步摆进两套客厅，室内可切换灯光明亮/氛围/关灯与电视开关）；六条新手任务（含赣江夜钓与绳金塔猜灯谜首局各 +10 洪城币与任务带路）；洪城手记（按 B、停靠栏或设置打开：54 处寻访点按名胜 / 街巷 / 烟火 / 通达 / 江畔分章，走近或穿过自动收录，未寻访隐藏介绍并支持下一处带路，地图未寻访标记减淡、已收录加金点）；南昌一日线面板（任务面板 / 设置 / 手机导览可打开，完成进度实时更新）。
- 宣传片：[`promo/`](promo/README.md) → [`promo/output/nanchang-v2-promo.mp4`](promo/output/nanchang-v2-promo.mp4)（1920×1080、30 fps、37.27 秒、17.4 MB，`promo/scripts/build_v2_promo.py` 生成）。
- 界面视觉：加载页为纸色落霞天际线入城页（滕王阁、绿地双子塔、南昌之星、八一大桥与赣江小船 SVG 场景，左侧大标题与进度面板、真实加载进度与轮播小贴士，支持错误重试与 reduced-motion）；`session.init` 上报城市档案 / 一江两岸 / 居民档案阶段进度，引擎启动时等待并上报出生点周围 3×3 共 9 块核心瓦片的真实就绪数（55% → 100%，面板显示「已就绪 n / 9」），首屏 JS 到达前由 `index.html` 内联静态预启动页承接，loading → booting 无闪烁并隐藏 HUD；HUD 为品牌锁定区、进度段任务卡、图标停靠栏与纸张/朱金/青绿设计系统，面板与 toast 使用 160–240 ms 缓出过渡并尊重 reduced-motion；3D 场景为黄昏天空穹顶、暖光、带窗格与屋顶的立面、三树种行道树与公园草坪花境、动态赣江水面与人物投影。
- PWA 离线壳：`web/public/manifest.webmanifest`、`web/public/sw.js` 与 `web/public/icons/`；生产构建注册 service worker，导航请求网络优先回退缓存 `index.html`，同源静态资源 stale-while-revalidate，不缓存 `/api/` 与 `/ws/`；支持默认 `/` 与 `VITE_PUBLIC_BASE` 子路径；`make verify-pwa` 用 Playwright 对两种构建做离线重载、深链接回退与缓存隔离校验。
- 社交与运营扩展：信箱（`mail`、`mail_claims`）、世界导演指令（烟花 / 全城横幅，经 presence WebSocket 实时下发）、经济倍率（`ops_settings`，只放大玩法正向收益）；好友申请 / 私信 / 同乘邀请（`social.go`，同乘为跟随好友移动，可随时结束）；全城与附近 150 米频道消息仅保存在 API 进程内存（最近 200 条，重启清空，不落库），私信持久化在 `direct_messages`；校园联赛赛季（`seasons`、`season_scores`，收益自动累积个人与母校战队积分）；文旅套票与商户券（用洪城币购买，无真实支付）；近郊专线定点传送讲解答题与创作者投稿审核（`creator_submissions`）。
- 可用性：进入城市时从上次所在位置与朝向继续（每约 1.2 秒上报位置并写入游客本地存档或登录用户云端存档，水域、越界或缺失时回退公寓出生点）；任务卡「带路」与地图 POI「导航」在街面升起金色光柱、小地图画虚线并在底部显示随镜头旋转的方向胶囊，8 米内自动到达；探索地图（M）为双栏交互地图，支持滚轮缩放、拖动平移、全城/定位我、分类筛选与标注避让、悬停提示、点选联动按距离排序的列表，并可在 POI 上花费洪城币传送直达（每次 10 币，服务端 `POST /api/v1/teleport` 结算）；左上角小地图与探索地图共用同一套渲染器（`mapRender.ts`，含桥梁、POI 与已寻访标记），点击即可打开地图；居民证面板提供 3D 形象试穿（拖动旋转、29 所高校校服实时换装、4 档肤色、4 种发型、5 种发色、4 种头型、3 种性别轮廓、3 档身高、4 种裤装、6 种配饰（棒球帽/墨镜/双肩包/口罩/耳机/围巾）与随机搭配，同步世界内角色、骑行坐姿与存档）；触屏窄屏自动进入 2D 导览页（不启动 3D 引擎，可查地标、街区、美食、地铁、夜市、游船、夜钓、灯谜与过江通道等九类 POI 及距公寓距离、居民证、护照、排行榜）；选择继续 3D 或 URL 带 `?touch=1` 时启用触屏操控（虚拟摇杆、动作键与紧凑停靠栏）；1024 宽隐藏键位条避免重叠。
- presence 为按线自动分房的 WebSocket：`line_core_0` 至 `line_core_7`，每线 300 人（总容量 2,400），10 Hz 状态、100 米兴趣半径、单客户端同屏上限 50 人；状态携带校服、外观七项、配饰与载具/骑行信息，服务端按白名单清洗后广播，远端玩家按真实外观、配饰与所骑车辆渲染；同账号新连接会顶替旧连接（4002 replaced），广播排除自身并按居民 ID 去重，客户端同时过滤自身 ID，避免移动后旧位置残影；1,000 与 2,000 CCU 短时压测通过（正式时长复跑见 `docs/IMPLEMENTATION.md` 偏差 14）。presence 仍为单实例内存态：`/metrics` 暴露各线连接数、`room_full` 拒绝数、发送缓冲满丢帧数与 10 Hz 广播耗时，部署边界、扩容触发条件与按线分片方案见 [ADR 0001](docs/adr/0001-presence-scale-out.md)。
- 埋点直接写 `analytics_events`，后台「Gate 指标」页按方案口径复算注册、次日留存、首进加载 P50/P90、分享率。
