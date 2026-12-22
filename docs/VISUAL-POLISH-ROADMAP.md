# 视觉与体验追赶路线图（对比「柳州 ONLINE」）

本文件记录对标参考视频「柳州 ONLINE」的已落地基线与后续待办清单，方便中断后在新会话直接恢复推进。

## 当前基线（已上线）

- 线上地址：<https://oldbird.run/nanchang330000/>
- 线上与本地提交：`b500eab`（本地 `main` 尚未推送到 GitHub `origin/main`）
- 世界包版本：`world_version=a1d3be7c42cb`、`content_version=b76dc6d12952`（89/89 瓦片含 `emissiveTexture`，GLB 总量 `6,684,312` 字节）
- 宣传片现状：`promo/output/nanchang-v1-promo.mp4` 仍为 `2026-12-22 09:21` 旧版画面

已完成并验证项：
- [x] `P0-1` 建筑夜景自发光亮窗 PNG 图集（[pipeline/glb_writer.py](../pipeline/glb_writer.py)、[pipeline/test_world_model.py](../pipeline/test_world_model.py)）
- [x] `P0-2` 日/黄昏/夜预设、原位天空色更新、西山梅岭低模远景山体与阴影锚点量化（[web/src/game/atmosphere.ts](../web/src/game/atmosphere.ts)、[web/src/game/atmosphere.test.ts](../web/src/game/atmosphere.test.ts)）
- [x] `P0-3` 按需动态加载的 Bloom 后处理 `postFx.ts`（`4.54 kB` gzip，非低画质且黄昏/夜晚启用）
- [x] `P0-4` 保留 12 处 Blender 地标 PBR 材质并由 `scene.environmentIntensity` 统一控光（[web/src/game/landmarkModels.ts](../web/src/game/landmarkModels.ts)）
- [x] `P0-5` 跟随玩家的 `PCFSoftShadowMap`（1024×1024，±75 m，低画质与夜晚关闭）
- [x] `P0-6` 青石都市与贴岸绿带分区底图（[web/src/game/scenery.ts](../web/src/game/scenery.ts)）
- [x] `P0-7` 三座大桥夜间 LED 灯带与桥面/索塔夜间调色（[web/src/game/bridges.ts](../web/src/game/bridges.ts)）
- [x] `P0-8` 五处核心地标暖金低仰角无阴影泛光（滕王阁 3 盏、绳金塔、绿地 303、八一广场、万寿宫）
- [x] `P0-9` `1280px` 宽下隐藏 `.hud-keybar` 消除底栏「地图」按钮遮挡（[web/src/style.css](../web/src/style.css)）
- [x] `P1-1` 主干道与三座跨江大桥确定性 NPC 双向车流（最多 92 辆，5 个 `InstancedMesh`，[web/src/game/traffic.ts](../web/src/game/traffic.ts)）
- [x] `P1-2` 玩家载具渐隐透明车头灯锥、暖白 `SpotLight` 与红色尾灯（[web/src/game/engine.ts](../web/src/game/engine.ts)）
- [x] `P1-3` `K` 键切换第一/第三人称视角与设置面板 `timeOfDay` 三档选择（[web/src/App.vue](../web/src/App.vue)、[web/src/components/SettingsPanel.vue](../web/src/components/SettingsPanel.vue)）

---

## 待办清单

### 第一批：高肉眼回报（建议优先完成）

| 状态 | 编号 | 优先级 | 任务 | 涉及文件 | 做法要点 | 验收标准 |
|---|---|---|---|---|---|---|
| [x] | `B1-1` | P0 | HUD 昼夜与视角快捷胶囊 | `web/src/App.vue`、`web/src/style.css` | 在 HUD 顶栏或底栏旁增加两个轻量图标/短文案按钮（切换 白天/黄昏/夜晚 与 第一/第三人称），复用现有 `setTimeOfDay` / `toggleFirstPerson` 逻辑并同步 `settings.timeOfDay` | 不需打开 `Esc` 设置即可点击切换；`1280×720` 与 `1440×900` 下不与小地图/任务卡/停靠栏重叠；无控制台报错 |
| [x] | `B1-2` | P1 | 修复 NPC 轿车车窗并丰富车型 | `web/src/game/traffic.ts`、`web/src/game/traffic.test.ts` | 当前 `bodyGeo` 总宽 `1.72 + 2×0.08 = 1.88` 宽于 `cabinGeo`（`1.62`）把车窗包住。把 `cabinGeo` 宽度扩到 `1.92` 并微扩前后挡露出深色反光玻璃；可选增加出租车顶灯或简模公交（合并到少量 `InstancedMesh`） | 实拍 `bridge_traffic_day` 能清晰看到反光车窗与车身对比；`traffic.test.ts` 保持全绿且总 draw calls `<= 7` |
| [x] | `B1-3` | P0 | 天空薄云、夜空微星与弯月 | `web/src/game/atmosphere.ts`、`web/src/game/engine.ts`、`web/src/game/atmosphere.test.ts` | 给天空穹顶增加轻量程序化薄云层（白天淡白、黄昏染橘粉、夜晚隐藏或极暗）；夜晚显示实例化星空点阵与一轮弯月（`fog: false`、`depthWrite: false`），不引入额外大图资产 | `day`/`dusk`/`night` 三时段实拍天空有层次变化；entry JS gzip 增量 `< 5 kB`；不遮挡太阳/月光和远景山体 |
| [x] | `B1-4` | P0 | 夜景水面垂直光带倒影 Shader | `web/src/game/scenery.ts`、`web/src/game/engine.ts` | 避免全场景 `Reflector` 双重渲染吃帧率。用叠加在现有水面上的轻量动态波纹倒影带按昼夜调制，在夜间模拟桥拱光弧、沿岸亮窗的暖金/冷蓝纵向波纹反光 | 代码与单测/构建已过；桥面角度护栏遮挡近江，待第二批顺手拍一张江岸/航拍俯视图复核倒影带观感 |
| [x] | `B1-5` | P1 | 地图/任务传送自动朝向地标正门 | `web/src/game/engine.ts`、`web/src/App.vue`、`content/landmark_colliders.json` | 传送到 12 处地标或使用 `waypointTarget` 跳转时，根据 `approach -> landmark.pos` 计算 `camYaw`（记住 `camYaw = Math.PI` 才是朝 `-z` 北侧），让玩家落位第一帧直接看到地标正门 | 传送到滕王阁、绿地 303、八一广场后无需手动转视角即可看见地标主体 |

### 第二批：传播爆点与社交名场面

| 状态 | 编号 | 优先级 | 任务 | 涉及文件 | 做法要点 | 验收标准 |
|---|---|---|---|---|---|---|
| [ ] | `B2-1` | P1 | 南昌特色梗载具/涂装 | `content/content.json`、`web/src/game/vehicleModels.ts`、`web/src/components/VehicleShowroom.vue`、`server/internal/content/` | 新增 1–2 款高辨识度载具或皮肤（如「拌粉外卖电驴」带橙黄保温箱、「洪城复古翻灯跑车」），复用现有车库/展车厅/存档白名单校验；改动 `content.json` 后须同步 `verify-content.py` 与 `make world` | 展车厅可旋转预览、街头骑行可切换、夜间车灯位置正确；`verify-content.py` 与 Go 单测全绿 |
| [ ] | `B2-2` | P1 | 同乘双人真挂后座渲染 | `web/src/game/engine.ts`、`web/src/game/presence.ts`、`server/internal/server/social.go` | 当前同乘仅靠 `followPeerId` 跟随坐标。改为把同乘乘客 Avatar 直接挂到驾驶者车辆后座本地偏移（支持二轮后座/汽车副驾），保留随时结束同乘 | 双账号/模拟 peer 同乘时两人都稳定坐在同一辆车上，转弯不脱节、不穿模 |
| [ ] | `B2-3` | P1 | 第一人称车把/车头前景轮廓 | `web/src/game/engine.ts`、`web/src/game/vehicleModels.ts` | 在 `firstPerson && riding` 时，在相机前景下方挂载简洁的对应车型车把（电单车/公路车）或引擎盖/仪表盘轮廓（汽车），提升夜过发光大桥的驾驶舱代入感 | `K` 键切第一人称骑行可见前景且不挡中心视野；步行第一人称保持干净无前景 |
| [ ] | `B2-4` | P2 | 一键航拍「洪城巡游」自动运镜 | `web/src/game/engine.ts`、`web/src/App.vue` | 添加一条沿「秋水广场 → 绿地 303 → 八一大桥 → 滕王阁 → 南昌之星」平滑插值的自动巡游镜头（按按键或按钮启动，任意移动/Esc 立即退出），方便玩家一键截壁纸或录短视频 | 巡游过程无穿模/卡顿，可随时中断回到玩家位置 |
| [ ] | `B2-5` | P0 | 用新版线上画面重录 18 秒纯 3D 宣传片 | `promo/scripts/`、`promo/output/` | 替换 `2026-12-22 09:21` 的旧版米色空地宣传片；以纯 3D 大片节奏剪辑（白天八一大桥车流 → 滕王阁日转夜泛光 → 绿地双子塔夜景 → 第一人称夜过发光大桥 → 航拍烟花收尾），移出大段扁平 UI 弹窗，配角标文案 | 新片输出到 `promo/output/nanchang-v2-promo.mp4`（1080p、16–20 秒），人工或抽帧验收无旧画面、无报错 |

### 工程与远端同步

| 状态 | 编号 | 优先级 | 任务 | 命令 / 位置 | 验收标准 |
|---|---|---|---|---|---|
| [ ] | `OPS-1` | P1 | 推送本地 `main` 到 GitHub | `git push origin main` | `origin/main` 与线上部署版本 `b500eab`（及后续提交）对齐 |
| [ ] | `OPS-2` | P2 | 文档同步本轮新特性 | `docs/IMPLEMENTATION.md`、`README.md` | 补录 `emissiveTexture`、昼夜切换、阴影、NPC 车流、车灯锥光和第一人称视角（及后续 B1/B2 项） |
| [ ] | `OPS-3` | P2 | 第一批/第二批上线后部署复核 | `bash deploy/scripts/deploy-oldbird.sh` | `smoke.sh` 6/6 全过、线上 `meta` 与 `manifest` 版本一致、无头 Chrome 复拍 0 页面错误 |

---

## 中断恢复说明

下次继续时，按下面顺序快速对齐状态：

```bash
git status -s && git log -n 5 --oneline
cd web && npm run typecheck && npm run test -- --run
```

改动涉及前端或世界包后，按顺序验收：

```bash
# 仅前端改动
cd web && npm run typecheck && npm run test -- --run && npm run build && cd .. && node scripts/budget-check.mjs
docker compose -f deploy/compose.yaml up -d --build gateway

# 若改动了 content.json 或 pipeline/
python3 scripts/verify-content.py
python3 -m unittest discover -s pipeline -p 'test_*.py'
make world && make verify-world

# 部署到 OldBird 服务器
bash deploy/scripts/deploy-oldbird.sh
```

每完成一项请直接勾选本表中的 `[x]`，并在下方补充提交号与截图路径。

## 进度记录

- `2026-12-22`：建立路线图文档；基线提交 `b500eab` 已部署至 `https://oldbird.run/nanchang330000/`（`world_version=a1d3be7c42cb`、`content_version=b76dc6d12952`）。
- `2026-12-22`：完成第一批 `B1-1`–`B1-5`（HUD 快捷胶囊、轿车反光车窗与出租车顶灯、天空薄云/星空弯月、江面波纹发光倒影带、传送自动朝向地标正门）；`typecheck`、28 个文件 121 项单测、构建、体积门禁与无头 Chrome 复拍通过（待提交与部署）。
