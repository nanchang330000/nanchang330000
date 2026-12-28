# 自治迭代 BACKLOG

## 待解决 (Open)

（本轮扫描后暂未发现新的高价值真实缺陷；后续可继续从缺失测试与边缘校验入手。）


## 已解决 (Done)

### 第 1 轮
- `GET /api/v1/daily` 已签到后的 `next_reward` 统一用 `dailyNextReward(streak)`（`streak+1` 档），修复差一档。
- 文件：`server/internal/server/daily.go`、`daily_unit_test.go`、`integration_daily_teleport_test.go`。
- 验证：`go vet ./...`、`go test -race ./internal/server`、`go test ./...`、Web 298 项通过。

### 第 2 轮
- 小游戏提交在统计当日轮次前对钱包行 `FOR UPDATE`，串行化同一居民并发提交，防止超出每日计奖轮次。
- 文件：`server/internal/server/minigame.go`，新增 `minigame_concurrency_integration_test.go`。
- 验证：`go vet`、`go vet -tags=integration`、`go test -race ./internal/server`、`go test ./...` 通过。

### 第 3 轮
- 游客喷泉打卡 `attendFountain` 结算后显式 `await deps.persistGuest()`，印章已拥有时也落盘。
- 文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit`；Web 299 项通过。

### 第 4 轮
- `handlePurchasePass` 在检查已拥有前锁钱包行，并发购买稳定返回一次新购 + 一次 duplicate 且只扣一次款。
- 文件：`server/internal/server/passes.go`，新增 `passes_concurrency_integration_test.go`。
- 验证：`go vet`、`go vet -tags=integration`、`go test -race ./internal/server` 通过。

### 第 5 轮
- `readPoem` 登录分支去掉重复 `applyWallet`，测试断言只应用一次。
- 文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit`；Web 300 项通过。

### 第 6 轮
- `handleCruiseComplete` 统计当日已完成航次前锁钱包行，防止并发双领每日首航奖励。
- 文件：`server/internal/server/cruise.go`，新增 `cruise_concurrency_integration_test.go`。
- 验证：`gofmt`、`go vet`、`go vet -tags=integration`、`go test -race ./internal/server` 通过。

### 第 7 轮
- `handleLogin` 用户名 `TrimSpace` 后同时用于查询与限流键（保持大小写敏感）。
- 文件：`server/internal/server/player.go`，新增 `login_integration_test.go`。
- 验证：`gofmt`、`go vet`、`go vet -tags=integration`、`go test -race ./internal/server` 通过。

### 第 8 轮
- 游客收齐 MVP 印章改用 `preferredTitle`，不再把 `title_city_atlas` 降级为 `title_new_nanchang`。
- 文件：`web/src/stores/session/quests.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit`；Web 302 项通过。

### 第 9 轮
- 敏感词过滤改为 rune 级大小写不敏感替换，修复 `İ` 等大小写变长/变短字符造成的乱码与错位。
- 文件：`server/internal/server/moderation.go`、`safety.go`、`moderation_unit_test.go`。
- 验证：`gofmt`、`go vet`、`go test -race ./internal/server`、`go test ./...` 通过。

### 第 10 轮
- `ttlCache` 记录 `loadingGen`：失效后等待者重试拉新，在途旧 fetcher 丢弃旧值返回 miss。
- 文件：`server/internal/server/cache.go`、`cache_test.go`。
- 验证：`gofmt`、`go vet`、`go test -race ./internal/server` 通过。

### 第 11 轮
- 活动窗口支持跨午夜：服务端 `eventActiveWindow` 定位前一日 occurrence；客户端 `eventWindow` 回看前一日尾段、`nextEventStart` 返回当前活动窗口。
- 文件：`server/internal/server/events.go`、`unit_test.go`、`web/src/game/events.ts`、`events.test.ts`。
- 验证：`gofmt`、`go vet`、`go test -race ./internal/server`；`vue-tsc`；Web 302 项通过。

### 第 12 轮
- 客户端手记重复收录返回 `discovered && !duplicate`，仍镜像本地 `profile.discoveries`。
- 文件：`web/src/stores/session/quests.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit`；Web 304 项通过。

### 第 13 轮
- 游客每日边界统一用 `cstDayString(deps.serverNow())`，不再用本地时钟。
- 文件：`web/src/stores/session/minigame.ts`、`economy.ts`、`transit.ts`、`session.test.ts`。
- 验证：`npx vue-tsc --noEmit`；Web 306 项通过。

### 第 14 轮
- 游客 `attendEvent` 喷泉活动补齐 `stamp_qiushui`/任务链/称号返回，并与 `attendFountain` 共享当日去重。
- 文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit`；Web 307 项通过。

### 第 15 轮
- `flushBeacon` 在 `sendBeacon` 成功后出队并持久化，失败时保留重试。
- 文件：`web/src/analytics/track.ts`，新增 `web/src/analytics/track.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`track.test.ts` 与全量 Web 308 项通过。

### 第 16 轮
- 后台 `FLAG_META` 补充 `fireworks_enabled` 标题与说明。
- 文件：`admin/src/composables/useFlags.ts`。
- 验证：`admin npx vue-tsc --noEmit` 通过。

### 第 17 轮
- 后台 `TITLE_LABEL` 补齐 `title_city_walker`/`title_city_atlas`；`QUEST_LABELS` 补齐 `q_fishing`/`q_riddle` 并与 content 名称对齐。
- 文件：`admin/src/composables/useFormat.ts`。
- 验证：`admin npx vue-tsc --noEmit` 通过。

### 第 18 轮
- `content.ParseClockMinutes` 严格校验 5 位 `HH:MM` 数字与范围，与客户端正则一致。
- 文件：`server/internal/content/content.go`、`content_test.go`（新增 `TestParseClockMinutesStrict`）。
- 验证：`gofmt`、`go vet`、`go test ./internal/content ./internal/server` 通过。

### 第 19 轮
- `content.DailyFishingFish` 先去重再排序取前 5，与客户端 `dailyFishingPool` 对齐。
- 文件：`server/internal/content/content.go`、`server/internal/server/fishing_unit_test.go`。
- 验证：`gofmt`、`go vet`、`go test -race ./internal/server -run TestDailyFishing`、`go test ./...` 通过。

### 第 20 轮
- 新增 `mapModel.stationDisplayName()`，修复移动端 2D 导览与任务带路“南昌站站”。
- 文件：`web/src/game/mapModel.ts`、`mapModel.test.ts`、`web/src/components/MobileGuide.vue`、`web/src/App.vue`。
- 验证：`npx vue-tsc --noEmit`；`mapModel.test.ts` 10 项通过。

### 第 21 轮
- 抽出 `resolveSeasonWindow`，省略 `ends_at` 时默认 `startsAt + 30 天`，修复未来开始赛季误报。
- 文件：`server/internal/server/league.go`，新增 `league_unit_test.go`。
- 验证：`gofmt`、`go vet`、`go test -run TestResolveSeasonWindow`、`go test ./...` 通过。

### 第 22 轮
- `handleAdminRollback` 解析历史存档并同步 `residents.uniform_id`（损坏存档 400）。
- 文件：`server/internal/server/admin.go`，新增 `admin_rollback_integration_test.go`。
- 验证：`gofmt`、`go vet`、`go vet -tags=integration`、`go test -race ./internal/server` 通过。

### 第 23 轮
- `handleAdminUpdateAnnouncement` 在设置 `ends_at` 时校验其晚于该公告 `starts_at`，解析前先检查存在性并返回 404。
- 文件：`server/internal/server/admin.go`，新增 `admin_announcement_integration_test.go`。
- 验证：`gofmt`、`go vet`、`go vet -tags=integration`、`go test -race ./internal/server` 通过。

### 第 24 轮
- 修复 `localSave.idbSet` 在 IndexedDB 写入失败时留下旧 IDB 记录遮蔽新 localStorage 值：`put` 返回失败时删除该 key 再写 localStorage，使 `idbGet` 回退读取最新值；新增 `localSave.test.ts` 覆盖回退读写/覆盖与损坏值。
- 文件：`web/src/stores/localSave.ts`、新增 `web/src/stores/localSave.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/stores/localSave.test.ts` 2 项通过。

### 第 25 轮
- 修复 `formatEventSchedule` 在无 `days`/`dates` 规则时输出前导空格：无周期标签时直接输出 `HH:MM · 约 N 分钟`，补充单测。
- 文件：`web/src/game/events.ts`、`web/src/game/events.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/game/events.test.ts` 通过（随后全量回归）。

### 第 26 轮
- 修复 `nextTimeOfDay` 对未知输入返回 `day` 而非先归一化再前进的问题：先 `normalizeTimeOfDay` 再取下一时段；新增 `timeOfDay.test.ts` 覆盖归一化、循环与非法输入。
- 文件：`web/src/game/timeOfDay.ts`，新增 `web/src/game/timeOfDay.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/game/timeOfDay.test.ts` 通过。

### 第 27 轮
- 修复 `tengwanggeActivities` 边界健壮性：`drawFortuneSlip` 对 NaN/Infinity 种子回退随机且永不为 undefined；`loadTwgProgress` 用 `Number.isFinite` 清洗 1e999 之类非有限连签值，避免写入 Infinity；补充单测。
- 文件：`web/src/game/tengwanggeActivities.ts`、`web/src/game/tengwanggeActivities.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/game/tengwanggeActivities.test.ts` 通过。

### 第 28 轮
- 修复同乘接受时 `(0,0)` 兜底坐标被当作有效位置传送的问题：新增 `worldMath.usableRideStart()` 过滤 `(0,0)`、非有限值、水域/越界坐标，`engine.startRidingWith` 仅在坐标可用时传送，否则保留当前位置继续跟随；补充 `worldMath.test.ts` 用例。
- 文件：`web/src/game/worldMath.ts`、`web/src/game/engine.ts`、`web/src/game/worldMath.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/game/worldMath.test.ts` 通过。

### 第 29 轮
- 修复登录用户存档保存失败后不重试：`flushProfileSave` 记录错误后若无待执行定时器则按 `SAVE_RETRY_MS` 重新调度 flush，成功或冲突处理保持原逻辑；新增 `persistence.test.ts` 覆盖失败→重试成功、去重定时器、坐标取整/死区/非有限值忽略。
- 文件：`web/src/stores/session/persistence.ts`、新增 `web/src/stores/session/persistence.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`persistence.test.ts` 4 项通过。

### 第 30 轮
- 修复社交面板私信竞态与重复消息：`openChat`/`pollChat` 在 `await` 返回后校验当前会话好友 id，忽略过期响应并正确复位 loading；`sendMessage` 仅在会话仍匹配时清空草稿，并按消息 id 去重后追加，避免轮询与发送响应重复渲染。
- 文件：`web/src/components/SocialPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 31 轮
- 修复居民证自定义取色器初始值未反映预设颜色：新增 `appearance.pickerColorHex(id, options, fallback)`（自定义 hex 优先、预设 id 取自身色值、auto/未知回落 fallback），`ResidentCardPanel` 全量取色器改用该函数（右瞳为 same 时取左瞳色）；新增 `appearance.test.ts`。
- 文件：`web/src/game/appearance.ts`、新增 `web/src/game/appearance.test.ts`、`web/src/components/ResidentCardPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/game/appearance.test.ts` 2 项通过。

### 第 32 轮
- 修复创作投稿 `uniform` 配色校验缺口：逐个校验 `palette` 元素为非空字符串且不超过 32 字（拒绝数字/null/空白/超长），新增 `creator_unit_test.go` 覆盖三类合法投稿与 12 类非法输入。
- 文件：`server/internal/server/creator.go`、新增 `server/internal/server/creator_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test ./internal/server -run TestValidateCreatorPayload` 通过。

### 第 33 轮
- 修复后台更新公告标题/正文未 trim、纯空白可通过校验的问题：`handleAdminUpdateAnnouncement` 对传入 title/body 先 `TrimSpace` 再校验 1..30 / 1..200 字并回写 trimmed 值；扩展 `admin_announcement_integration_test.go` 覆盖空白拒绝与 trim 保存。
- 文件：`server/internal/server/admin.go`、`server/internal/server/admin_announcement_integration_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server` 通过。

### 第 34 轮
- 修复护照盖章页导出缺少异常处理与重复点击保护：`exportPassport` 增加 `exporting` 状态与 `try/catch/finally`，失败 toast 提示，按钮导出中禁用。
- 文件：`web/src/components/PassportPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 35 轮
- 修复 presence 房间容量分配竞态：把统计人数、选房与入房合并到 `Hub.reserveRoom` 单次 `h.mu` 临界区，并发握手不会同时抢占最后名额；新增 `presence_room_test.go` 验证 12 并发抢 2 个名额只准入 2 个、偏好线路满后回落。
- 文件：`server/internal/server/presence.go`、新增 `server/internal/server/presence_room_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server -run TestHubReserveRoom|TestAssignRoom`、`go test -race ./internal/server` 通过。

### 第 36 轮
- 补全引擎 `dispose()` 资源释放：移除并释放天空 `sky`、远山 `hills`、烟花组 `fireworksGroup`，释放 `viaductBuild` 的 deck/structure/markings 几何体，释放 `roadMats` 及共享沥青贴图，避免维护模式或重复创建引擎时 GPU 资源泄漏。
- 文件：`web/src/game/engineParts/disposal.ts`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测 53 文件 321 项通过。

### 第 37 轮
- 修复管线 `clean_ring` 接受零面积共线环：定向后校验 `abs(signed_area(pts)) < 1e-6` 返回 `[]`，避免退化轮廓进入挤出/屋顶建模；`test_world_model.py` 新增共线三点与非相邻点退化用例。
- 文件：`pipeline/world_model.py`、`pipeline/test_world_model.py`。
- 验证：`python3 -m unittest discover -s pipeline -p 'test_*.py'` 60 项通过。

### 第 38 轮
- 修复居民证自定义取色末次改动可能丢失：抽出 `flushPendingColor()`，`onCustomColorDone`（取色器 change 松开）和 `onBeforeUnmount` 都会立即应用防抖中的颜色补丁并清理定时器，不再丢弃最后一次选择。
- 文件：`web/src/components/ResidentCardPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 39 轮
- 补全烟花资源释放：`disposal.ts` 显式遍历 `fireworksBursts` 释放每个 `Points` 的 geometry 与材质，并对共享贴图用 Set 去重释放一次（`disposeObject` 的 Mesh 遍历不覆盖 `THREE.Points`）。
- 文件：`web/src/game/engineParts/disposal.ts`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 40 轮
- 修复引擎销毁时仅释放当前 `envTex`、其余时段缓存的 PMREM 环境贴图泄漏：`engineParts/atmosphere.ts` 新增 `disposeEnvironments(eng)` 遍历并释放 `envTexCache` 内全部贴图，`disposal.ts` 调用它替代单张释放。
- 文件：`web/src/game/engineParts/atmosphere.ts`、`web/src/game/engineParts/disposal.ts`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 41 轮
- 补齐游客存档 shaping 关键路径单测：新增 `guest.test.ts` 覆盖默认库存/设置/发现、空存档回退、旧存档缺失字段回填与 `bestScore`/`fountainDate` 迁移、注册合并载荷默认配饰与位置/渔获字段。
- 文件：新增 `web/src/stores/session/guest.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/stores/session/guest.test.ts` 4 项通过。

### 第 42 轮
- 补齐聊天/举报模块单测：新增 `social.test.ts` 覆盖 `appendChatMessage` 按 id 去重、忽略空 id、仅保留最新 80 条，以及 `reportPlayer` 成功 toast 与失败透传不误报成功。
- 文件：新增 `web/src/stores/session/social.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/stores/session/social.test.ts` 4 项通过。

### 第 44 轮
- 修复居民证“随机形象”从不随机发型的问题：引入 `HAIR_STYLE_OPTIONS`，`randomLook()` 的 `hairStyle` 改为随机选择（4 种发型）。
- 文件：`web/src/components/ResidentCardPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 45 轮
- 修复过早摊玩法说明与计分规则不一致：桌面端与触屏端文案改为“命中得 12 分，按错得 6 分，超时不得分”，与 `loop`/`pressStep` 的 hit/partial/miss 计分一致。
- 文件：`web/src/components/MinigamePanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 46 轮
- 修复注册邀请码大小写/空格匹配问题：`handleRegister` 对 `req.InviteCode` 做 `ToUpper(TrimSpace(...))` 后再走邀请码校验与查询，与后台创建时的规范化一致；新增 `register_invite_integration_test.go` 覆盖小写带空格成功与用尽后 `invite_invalid`。
- 文件：`server/internal/server/player.go`、新增 `server/internal/server/register_invite_integration_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server` 通过。

### 第 47 轮
- 加固印章来源字段：新增 `normalizeStampSource`（`TrimSpace`、空值回落 `crossing`、rune 截断 32 字），`handleStampGrant` 统一使用；新增 `stamp_unit_test.go` 覆盖空/空白/trim/超长多字节字符。
- 文件：`server/internal/server/gameplay.go`、新增 `server/internal/server/stamp_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test ./internal/server -run TestNormalizeStampSource` 通过。

### 第 48 轮
- 补齐元信息轮询关键路径单测：新增 `bootstrap.test.ts` 覆盖 `pollMeta` 无基线时维护/初始状态与服务器时钟偏移、build 变化触发更新、维护模式抑制更新横幅、请求失败保留旧状态。
- 文件：新增 `web/src/stores/session/bootstrap.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/stores/session/bootstrap.test.ts` 4 项通过。

### 第 49 轮
- 修复后台登录响应返回未 trim 用户名：`handleAdminLogin` 提取 `username := strings.TrimSpace(req.Username)` 同时用于查询与响应 `admin.username`。
- 文件：`server/internal/server/admin.go`。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server` 通过。

### 第 50 轮
- 修复游客背诗 `poemAttempts` 在失败或已拥有 `stamp_tengwangge` 时未落盘：`readPoem` 游客分支在失败与 `localGrantStamp` 返回后都显式 `await deps.persistGuest()`；`session.test.ts` 新增游客背诗尝试持久化用例。
- 修复 `bootstrap.test.ts` 时钟偏移断言的毫秒抖动（改为容差比较）。
- 文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`、`web/src/stores/session/bootstrap.test.ts`。
- 第 50 轮最终验证：`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./...` 通过；`web npx vue-tsc --noEmit`、`npm run test -- --run`（56 文件 / 334 项）、`npm run build` 通过；`admin npx vue-tsc --noEmit`、`npm run build` 通过；`python3 -m unittest discover -s pipeline -p 'test_*.py'`（60 项）、`verify-content.py`、`verify_openapi.py` 通过。

### 第 51 轮
- 修复 `handlePurchase` 与 `handleAdminRollback` 写入 `save_revisions` 后未裁剪历史导致表无限增长：抽取 `keepRecentSaveRevisions(ctx, tx, rid)` 统一保留最新 20 条，`handleSave`、`handlePurchase`、`handleAdminRollback` 全部复用；新增 `save_revisions_integration_test.go` 验证购买与连续回滚后版本数 ≤ 20。
- 文件：`server/internal/server/player.go`、`gameplay.go`、`admin.go`，新增 `server/internal/server/save_revisions_integration_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server` 通过。

### 第 52 轮
- 修复注册弹窗密码框 `autocomplete`：根据当前页签在 `register` 时输出 `new-password`、登录时输出 `current-password`。
- 文件：`web/src/components/AuthModal.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 53 轮
- 加固邀请码创建：新增 `validInviteCode` 仅允许 4–24 位大写字母、数字、下划线或中划线，`handleAdminCreateInvite` 使用新校验与提示；新增 `admin_invite_unit_test.go` 覆盖合法与非法字符集/长度。
- 文件：`server/internal/server/admin.go`、新增 `server/internal/server/admin_invite_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test ./internal/server -run TestValidInviteCode` 通过。

### 第 54 轮
- 加固后台特性开关写入：新增 `isKnownFlag` 校验 key 必须属于 `defaultFlags()` 已知开关集合，未知 key 返回 400；新增 `admin_flag_unit_test.go` 验证 9 个已知开关与未知/大小写错误 key。
- 文件：`server/internal/server/admin.go`、新增 `server/internal/server/admin_flag_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test ./internal/server -run TestIsKnownFlag` 通过。

### 第 55 轮
- 修复居民证自定义颜色防抖覆盖不同槽位的问题：`pendingColorPatch` 单值改为 `pendingColorPatches` Map（按 appearance key 累积），`flushPendingColor` 一次性合并写入所有待应用补丁，120ms 内连续修改多个颜色槽位不再丢失前一次。
- 文件：`web/src/components/ResidentCardPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。

### 第 56 轮
- 修复 `nextEventStart` 扫描窗口不足：`MAX_SCAN_DAYS` 由 370 提升到 1462（覆盖 4 年闰周期及余量），使 `dates: ['02-29']` 等活动能找到下一次出现；新增跨闰周期测试（2028-03-01 → 2032-02-29 20:00）。
- 文件：`web/src/game/events.ts`、`web/src/game/events.test.ts`。
- 验证：`npx vue-tsc --noEmit`；`npm run test -- --run src/game/events.test.ts` 通过。

### 第 57 轮
- 修复夜市摆摊玩法说明硬编码“6 位客人 / 数字键 1–6 / 6 单全中”：改为读取 `foods.length` 动态展示，与 `mg_stall.foods` 配置保持一致。
- 文件：`web/src/components/StallPanel.vue`。
- 验证：`npx vue-tsc --noEmit`；全量 Web 单测回归。
- 第 51–57 轮最终验证：`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./...` 通过；`web npx vue-tsc --noEmit`、`npm run test -- --run`（56 文件 / 334 项）、`npm run build` 通过；`admin npx vue-tsc --noEmit`、`npm run build` 通过；`python3 -m unittest discover -s pipeline -p 'test_*.py'`（60 项）、`verify-content.py`、`verify_openapi.py` 通过。

## 已放弃/阻塞 (Blocked)

（暂无）
