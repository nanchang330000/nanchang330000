> **已归档（2026-12-23）**：本路线图记录 v2.0 视觉追赶阶段的快照（当时基线 `b500eab`），后续改动与当前发布状态见 [CHANGELOG-v2.md](../CHANGELOG-v2.md)。

# 视觉与体验追赶路线图（对比「柳州 ONLINE」）

本文件记录对标参考视频「柳州 ONLINE」的已落地基线与后续待办清单，方便中断后在新会话直接恢复推进。

## 当前基线（已上线）

- 线上地址：<https://oldbird.run/nanchang330000/>
- 线上与本地提交：线上 OldBird 为 `b500eab`，`origin/main` 已推至 `ee34e00`（第一批），本地 `main` 最新为 `2e2579c`（并行提交 `ffeb4a3` 已合入第二批代码，当前工作区含去 HUD 重录的 v2 宣传片与两处 UI 过渡修复）
- 世界包版本：`world_version=a1d3be7c42cb`、`content_version=b76dc6d12952`（89/89 瓦片含 `emissiveTexture`，GLB 总量 `6,684,312` 字节）
- 宣传片现状：`promo/output/nanchang-v1-promo.mp4` 仍为 `2026-12-22 09:21` 旧版画面

已完成并验证项：
- [x] `P0-1` 建筑夜景自发光亮窗 PNG 图集（[pipeline/glb_writer.py](../../pipeline/glb_writer.py)、[pipeline/test_world_model.py](../../pipeline/test_world_model.py)）
- [x] `P0-2` 日/黄昏/夜预设、原位天空色更新、西山梅岭低模远景山体与阴影锚点量化（[web/src/game/atmosphere.ts](../../web/src/game/atmosphere.ts)、[web/src/game/atmosphere.test.ts](../../web/src/game/atmosphere.test.ts)）
- [x] `P0-3` 按需动态加载的 Bloom 后处理 `postFx.ts`（`4.54 kB` gzip，非低画质且黄昏/夜晚启用）
- [x] `P0-4` 保留 12 处 Blender 地标 PBR 材质并由 `scene.environmentIntensity` 统一控光（[web/src/game/landmarkModels.ts](../../web/src/game/landmarkModels.ts)）
- [x] `P0-5` 跟随玩家的 `PCFSoftShadowMap`（1024×1024，±75 m，低画质与夜晚关闭）
- [x] `P0-6` 青石都市与贴岸绿带分区底图（[web/src/game/scenery.ts](../../web/src/game/scenery.ts)）
- [x] `P0-7` 三座大桥夜间 LED 灯带与桥面/索塔夜间调色（[web/src/game/bridges.ts](../../web/src/game/bridges.ts)）
- [x] `P0-8` 五处核心地标暖金低仰角无阴影泛光（滕王阁 3 盏、绳金塔、绿地 303、八一广场、万寿宫）
- [x] `P0-9` `1280px` 宽下隐藏 `.hud-keybar` 消除底栏「地图」按钮遮挡（[web/src/style.css](../../web/src/style.css)）
- [x] `P1-1` 主干道与三座跨江大桥确定性 NPC 双向车流（最多 92 辆，5 个 `InstancedMesh`，[web/src/game/traffic.ts](../../web/src/game/traffic.ts)）
- [x] `P1-2` 玩家载具渐隐透明车头灯锥、暖白 `SpotLight` 与红色尾灯（[web/src/game/engine.ts](../../web/src/game/engine.ts)）
- [x] `P1-3` `K` 键切换第一/第三人称视角与设置面板 `timeOfDay` 三档选择（[web/src/App.vue](../../web/src/App.vue)、[web/src/components/SettingsPanel.vue](../../web/src/components/SettingsPanel.vue)）

---

## 待办清单

### 第一批：高肉眼回报（建议优先完成）

| 状态 | 编号 | 优先级 | 任务 | 涉及文件 | 做法要点 | 验收标准 |
|---|---|---|---|---|---|---|
| [x] | `B1-1` | P0 | HUD 昼夜与视角快捷胶囊 | `web/src/App.vue`、`web/src/style.css` | 在 HUD 顶栏或底栏旁增加两个轻量图标/短文案按钮（切换 白天/黄昏/夜晚 与 第一/第三人称），复用现有 `setTimeOfDay` / `toggleFirstPerson` 逻辑并同步 `settings.timeOfDay` | 不需打开 `Esc` 设置即可点击切换；`1280×720` 与 `1440×900` 下不与小地图/任务卡/停靠栏重叠；无控制台报错 |
| [x] | `B1-2` | P1 | 修复 NPC 轿车车窗并丰富车型 | `web/src/game/traffic.ts`、`web/src/game/traffic.test.ts` | 当前 `bodyGeo` 总宽 `1.72 + 2×0.08 = 1.88` 宽于 `cabinGeo`（`1.62`）把车窗包住。把 `cabinGeo` 宽度扩到 `1.92` 并微扩前后挡露出深色反光玻璃；可选增加出租车顶灯或简模公交（合并到少量 `InstancedMesh`） | 实拍 `bridge_traffic_day` 能清晰看到反光车窗与车身对比；`traffic.test.ts` 保持全绿且总 draw calls `<= 7` |
| [x] | `B1-3` | P0 | 天空薄云、夜空微星与弯月 | `web/src/game/atmosphere.ts`、`web/src/game/engine.ts`、`web/src/game/atmosphere.test.ts` | 给天空穹顶增加轻量程序化薄云层（白天淡白、黄昏染橘粉、夜晚隐藏或极暗）；夜晚显示实例化星空点阵与一轮弯月（`fog: false`、`depthWrite: false`），不引入额外大图资产 | `day`/`dusk`/`night` 三时段实拍天空有层次变化；entry JS gzip 增量 `< 5 kB`；不遮挡太阳/月光和远景山体 |
| [x] | `B1-4` | P0 | 夜景水面垂直光带倒影 Shader | `web/src/game/scenery.ts`、`web/src/game/engine.ts` | 避免全场景 `Reflector` 双重渲染吃帧率。用叠加在现有水面上的轻量动态波纹倒影带按昼夜调制，在夜间模拟桥拱光弧、沿岸亮窗的暖金/冷蓝纵向波纹反光 | 已在航拍黄昏图 `02_dusk_aerial` 实拍验证江面金色倒影带可见；远岸边缘条纹偏锐利，后续可做边缘柔化 |
| [x] | `B1-5` | P1 | 地图/任务传送自动朝向地标正门 | `web/src/game/engine.ts`、`web/src/App.vue`、`content/landmark_colliders.json` | 传送到 12 处地标或使用 `waypointTarget` 跳转时，根据 `approach -> landmark.pos` 计算 `camYaw`（记住 `camYaw = Math.PI` 才是朝 `-z` 北侧），让玩家落位第一帧直接看到地标正门 | 传送到滕王阁、绿地 303、八一广场后无需手动转视角即可看见地标主体 |

### 第二批：传播爆点与社交名场面

| 状态 | 编号 | 优先级 | 任务 | 涉及文件 | 做法要点 | 验收标准 |
|---|---|---|---|---|---|---|
| [x] | `B2-1` | P1 | 南昌特色梗载具/涂装 | `content/content.json`、`web/src/game/vehicleModels.ts`、`web/src/game/vehicleModels.test.ts` | 新增 `vh_banfen_delivery`（「拌粉外卖电驴」，300 HCC，28 km/h，橙黄保温箱）与 `vh_hongcheng_gt`（「洪城熊猫 GT」，1500 HCC，52 km/h，黑白双拼、翻灯与鸭尾翼），复用现有车库/展车厅与存档白名单 | `verify-content.py`（157 id）、`make world`、`verify-world.py`、Go 单测与展车厅截图验证通过 |
| [x] | `B2-2` | P1 | 同乘双人真挂后座渲染 | `web/src/game/engine.ts` | 将 `followPeerId` 乘客位置改为驾驶者载具本地偏移（二轮后座 `-0.62 m`、汽车副驾 `+0.42 m, +0.02 m`）并启用 `tandemRiding` 坐姿 | 代码与单测/构建已过，本地转弯与坐姿逻辑就绪（未做双真实账号联调抓拍） |
| [x] | `B2-3` | P1 | 第一人称车把/车头前景轮廓 | `web/src/game/engine.ts`、`web/src/game/vehicleModels.ts` | 新增 `buildFirstPersonCockpit(kind, vehicleId)` 挂载到相机节点，仅在 `firstPerson && riding` 显示，巡游与步行自动隐藏 | 实拍 `05_fp_night` 与 `r_05.png` 清晰显示车把与发光仪表且不遮挡桥面/天际线 |
| [x] | `B2-4` | P2 | 一键航拍「洪城巡游」自动运镜 | `web/src/game/engine.ts`、`web/src/App.vue`、`web/src/style.css`、`web/src/components/SettingsPanel.vue` | 沿「秋水广场 → 绿地 303 → 八一大桥 → 滕王阁 → 南昌之星」构建闭合 `CatmullRomCurve3`，绑定 `U` 键/`Esc` 退出与第 3 枚快捷胶囊；修复 `.quick-pill` 切换色差闪烁与巡游时隐藏 `.hud-prompt` | `02_dusk_aerial`、`04_greenland_night`、`06_outro_aerial` 实拍通过，可随时中断 |
| [x] | `B2-5` | P0 | 用新版线上画面重录 18 秒纯 3D 宣传片 | `promo/scripts/build_v2_promo.py`、`promo/output/nanchang-v2-promo.mp4`、`promo/output/nanchang-v2-storyboard.jpg` | 注入样式强制隐藏全部 HUD 与弹窗，以 6 组 1280×720 静帧做 Ken Burns 缓推/交叉淡入并升采样至 1080p，叠加角标与 v1 背景音轨 | 已输出 `17.77s` / `1920×1080` / `30 fps` / `h264+aac` / `8.9 MB`；抽帧验收 6 镜头无 HUD、字幕清晰（`04_greenland_night` 两塔视线略有重合，后续可微调方位角） |

### 工程与远端同步

| 状态 | 编号 | 优先级 | 任务 | 命令 / 位置 | 验收标准 |
|---|---|---|---|---|---|
| [ ] | `OPS-1` | P1 | 推送本地 `main` 到 GitHub | `git push origin main` | `origin/main` 当前停在 `ee34e00`，推送后与 `ffeb4a3`/`2e2579c` 及本轮修复提交对齐 |
| [x] | `OPS-2` | P2 | 文档同步本轮新特性 | `docs/IMPLEMENTATION.md`、`README.md` | 已补录 `emissiveTexture`、昼夜切换、Bloom、阴影、NPC 车流、车灯锥光、第一人称/巡游、特色载具与 v2 宣传片 |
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
- `2026-12-22`：完成第一批 `B1-1`–`B1-5`（提交 `ee34e00`，HUD 快捷胶囊、轿车反光车窗与出租车顶灯、天空薄云/星空弯月、江面波纹发光倒影带、传送自动朝向地标正门）；`typecheck`、28 个文件 121 项单测、构建、体积门禁与无头 Chrome 复拍通过。
- `2026-12-22`：完成第二批 `B2-1`–`B2-5`（功能代码已随并行提交 `ffeb4a3` 入库，工作区待提交去 HUD 版 v2 宣传片与两处 UI 修复）：`world_version=87fca71c74dc`、`content_version=63ef20d5e53f`；修复 `.quick-pill` 切换文字过渡色差与巡游时隐藏 `.hud-prompt`；重新输出去 HUD 纯 3D 宣传片 `promo/output/nanchang-v2-promo.mp4`（`17.77s`、`1920×1080`、`8.9 MB`）并通过分镜与抽帧复核。
