# 自治迭代 BACKLOG

## 待解决 (Open)

1. **后台回滚存档未同步 `residents.uniform_id`**（`server/internal/server/admin.go` `handleAdminRollback`）：回滚玩家存档后校友榜/同屏校服仍显示回滚前校服，直到下次保存。
2. **后台更新公告未校验 `ends_at` 晚于 `starts_at`**（`server/internal/server/admin.go` `handleAdminUpdateAnnouncement`）：可把公告结束时间改到开始时间之前，列表/展示异常。
3. **本地存储 `idbSet` 失败时旧 IndexedDB 值遮蔽新 localStorage 值**（`web/src/stores/localSave.ts`）：IDB 写失败仍写 localStorage，但 `idbGet` 优先返回旧 IDB 值，丢最新游客进度。

## 已解决 (Done)

### 第 1 轮
- 修复 `GET /api/v1/daily` 已签到后的 `next_reward` 差一档：统一用 `dailyCheckinReward(streak + 1)` 计算下一次签到奖励，并补充单测与集成断言。
- 改动文件：`server/internal/server/daily.go`、`server/internal/server/daily_unit_test.go`、`server/internal/server/integration_daily_teleport_test.go`。
- 验证：`go vet ./...`、`go test -race ./internal/server`（含新增 `TestDailyNextReward`）、`go test ./...` 全部通过；`go vet -tags=integration ./internal/server` 编译通过；`web npm run test -- --run` 298 项通过。集成测试断言已补充（需 PostgreSQL 环境执行）。

### 第 2 轮
- 修复小游戏每日计奖轮次并发竞争：`handleMinigameSubmit` 在统计当日已提交轮次前，先对居民钱包行加 `FOR UPDATE` 锁，使同一居民的并发提交串行化，避免多个 session 读到相同 `roundsToday` 而超额领奖。
- 改动文件：`server/internal/server/minigame.go`、新增 `server/internal/server/minigame_concurrency_integration_test.go`（并发提交 8 局断言轮次 1..8 唯一、仅 5 局有奖励）。
- 验证：`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server`、`go test ./...` 通过；Web 单测 298 项通过（集成测试需 Docker/PostgreSQL 环境执行）。

### 第 3 轮
- 修复游客喷泉打卡未显式落盘：`attendFountain` 游客分支在结算后 `await deps.persistGuest()`，即使喷泉印章已拥有（`localGrantStamp` 提前返回不落盘）也能保存当日奖励与 `fountainDate`。
- 改动文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`（新增 guest fountain persistence 用例）。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run` 48 文件 299 项全部通过。

### 第 4 轮
- 修复购买套票并发/重复提交的 500：`handlePurchasePass` 在检查是否已拥有前先对居民钱包行加 `FOR UPDATE` 锁，使同居民的并发购买串行化，后到请求稳定返回 `duplicate: true` 且只扣款一次。
- 改动文件：`server/internal/server/passes.go`、新增 `server/internal/server/passes_concurrency_integration_test.go`（两个并发购买请求断言 1 个新购 + 1 个 duplicate 且余额只扣一次）。
- 验证：`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server` 通过（集成测试需 Docker/PostgreSQL 环境执行）。

### 第 5 轮
- 清理 `readPoem` 登录分支对 `res.wallet.balance` 的重复 `applyWallet` 调用，并新增测试断言只应用一次。
- 改动文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run` 48 文件 300 项全部通过。

### 第 6 轮
- 修复游船每日首航奖励并发重复领取：`handleCruiseComplete` 在统计当日已完成航次前对居民钱包行加 `FOR UPDATE` 锁，同一居民并发完成多条航程时只有一条能拿到 `daily_reward`。
- 改动文件：`server/internal/server/cruise.go`、新增 `server/internal/server/cruise_concurrency_integration_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server` 通过（集成测试需 Docker/PostgreSQL 环境执行）。

### 第 7 轮
- 修复登录用户名未 trim 且与限流键不一致：`handleLogin` 对用户名 `TrimSpace` 后同时用于数据库查询与限流键（小写化仅用于限流键，保持用户名大小写敏感语义不变）。
- 改动文件：`server/internal/server/player.go`、新增 `server/internal/server/login_integration_test.go`（带首尾空格登录成功、大小写不同仍 401）。
- 验证：`gofmt`、`go vet ./...`、`go vet -tags=integration ./internal/server`、`go test -race ./internal/server` 通过。

### 第 8 轮
- 修复游客收齐全部 MVP 印章时称号被降级：`localGrantStamp` 改用 `preferredTitle(guest.titleId, 'title_new_nanchang')`，不再把 `title_city_atlas` 覆盖为 rank 更低的 `title_new_nanchang`，与服务端 `titleRank` 逻辑一致。
- 改动文件：`web/src/stores/session/quests.ts`、`web/src/stores/session.test.ts`（新增游客印章称号升级/不降级两例）。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run` 48 文件 302 项全部通过。

### 第 9 轮
- 修复敏感词过滤 `filterSensitive` / `replaceSensitive`：改为 rune 级大小写不敏感匹配与替换，避免 `strings.ToLower` 改变 UTF-8 字节长度导致的字符切坏、错位替换和非法 UTF-8 输出；`safety.go` 与服务端热更新词表共用同一实现。
- 改动文件：`server/internal/server/moderation.go`、`server/internal/server/safety.go`、`server/internal/server/moderation_unit_test.go`（新增 `İfuck`、`Kfuck` 等 Unicode 用例）。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server`、`go test ./...` 全部通过。

### 第 10 轮
- 修复 `ttlCache` 失效与在途加载竞态：记录 `loadingGen`，等待者被唤醒后若发现期间发生 `invalidate()` 会自动重新拉取新值；在途 fetcher 若代际已变化则丢弃旧快照返回 miss，不再把失效前数据当成功结果返回。
- 改动文件：`server/internal/server/cache.go`、`server/internal/server/cache_test.go`（新增 `TestTTLCacheInvalidateDuringInFlightReturnsFresh`，覆盖等待者重试与旧值丢弃）。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server` 全部通过（含全部 TTL/keyed cache 测试）。

### 第 11 轮
- 修复跨午夜活动窗口：服务端新增 `eventActiveWindow`（返回活动所属的起始 occurrence，`attendEvent` 据此写当日考勤键），客户端 `eventWindow` 在当天未激活时回看前一日 occurrence 的跨零点尾段，`nextEventStart` 在活动进行中直接返回当前窗口；恰好零点结束的原有语义保持不变。
- 改动文件：`server/internal/server/events.go`、`server/internal/server/unit_test.go`（新增 `TestEventWindowCrossMidnightContinuation`）、`web/src/game/events.ts`、`web/src/game/events.test.ts`。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server` 通过；`npx vue-tsc --noEmit`、`npm run test -- --run` 48 文件 302 项通过。

### 第 12 轮
- 修复客户端手记重复收录仍按新收录返回 `discovered: true`：`discoverSpot` 登录分支改为 `discovered: res.discovered && !res.duplicate`，仍同步写入本地 `profile.discoveries`，引擎不再对重复收录弹提示；新增重复/首次两条用例。
- 改动文件：`web/src/stores/session/quests.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run` 48 文件 304 项通过。

### 第 13 轮
- 修复游客每日边界使用本地时钟而非服务器同步时间：`minigame.ts` 结算、`economy.ts` 喷泉与活动到场、`transit.ts` 游船首航均改用 `cstDayString(deps.serverNow())`，与开局/活动窗口及服务端北京时间一致；新增两例跨日时钟偏移测试。
- 改动文件：`web/src/stores/session/minigame.ts`、`web/src/stores/session/economy.ts`、`web/src/stores/session/transit.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run` 48 文件 306 项通过。

### 第 14 轮
- 修复游客 `attendEvent` 对喷泉活动的服务端行为偏差：喷泉活动同时发放 `stamp_qiushui` 与首章任务链、返回 `title_id`/`quest_completed`，与 `attendFountain` 共享当日去重（`fountainDate`），避免两个入口双领；新增游客喷泉活动对等性测试。
- 改动文件：`web/src/stores/session/economy.ts`、`web/src/stores/session.test.ts`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run` 48 文件 307 项通过。

### 第 15 轮
- 修复客户端分析队列 `flushBeacon` 未出队：`sendBeacon` 成功后从内存队列与 `localStorage` 移除该批事件，返回 `false` 时保留待下次重试，避免页面卸载后重启重复上报；新增 `track.test.ts` 覆盖失败保留与成功出队。
- 改动文件：`web/src/analytics/track.ts`、新增 `web/src/analytics/track.test.ts`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run src/analytics/track.test.ts` 通过（随后全量回归）。

### 第 16 轮
- 修复后台特性开关页缺少 `fireworks_enabled` 文案：在 `FLAG_META` 补齐标题与说明，不再显示原始 key 和空描述。
- 改动文件：`admin/src/composables/useFlags.ts`。
- 验证：`admin npx vue-tsc --noEmit` 通过。

### 第 18 轮
- 修复服务端 `content.ParseClockMinutes` 宽松解析（`fmt.Sscanf` 接受 `" 9:00"`/`"+1:00"` 等，与客户端 `hotspot.parseClockMinutes` 正则不一致）：改为严格校验 5 位 `HH:MM` 数字与范围，并新增 `TestParseClockMinutesStrict`。
- 改动文件：`server/internal/content/content.go`、`server/internal/content/content_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test ./internal/content ./internal/server` 通过。

### 第 19 轮
- 修复服务端每日鱼情未去重导致与客户端 `dailyFishingPool`（`new Set(pool)`）不一致：`content.DailyFishingFish` 先按首次出现去重再按哈希排序取前 5；新增 `TestDailyFishingFishDedupesPool` 验证重复鱼种池输出 5 条唯一鱼种且与去重后结果一致。
- 改动文件：`server/internal/content/content.go`、`server/internal/server/fishing_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server -run TestDailyFishing`、`go test ./...` 通过。

### 第 20 轮
- 修复地铁站名在移动端 2D 导览与任务带路中重复拼接“站”：新增 `mapModel.stationDisplayName()`（已以“站”结尾不重复追加），`collectMapPois`、`MobileGuide.vue`、`App.vue` 任务带路统一复用，避免“南昌站站”；补充单测。
- 改动文件：`web/src/game/mapModel.ts`、`web/src/game/mapModel.test.ts`、`web/src/components/MobileGuide.vue`、`web/src/App.vue`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run src/game/mapModel.test.ts` 10 项通过。

### 第 21 轮
- 修复新建赛季只填未来 `starts_at` 时默认 `ends_at` 基于 now 导致误报“结束时间必须晚于开始时间”：抽出 `resolveSeasonWindow(now, startsRaw, endsRaw)`，省略 `ends_at` 时改为 `startsAt + 30 天`；新增 `TestResolveSeasonWindow` 覆盖默认/未来开始/显式结束/错误格式/倒序。
- 改动文件：`server/internal/server/league.go`、新增 `server/internal/server/league_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test -run TestResolveSeasonWindow`、`go test ./...` 通过。

### 第 17 轮
- 修复后台标签映射：`TITLE_LABEL` 补齐 `title_city_walker`（洪城漫步者）/`title_city_atlas`（洪城活地图）；`QUEST_LABELS` 补齐 `q_fishing`、`q_riddle` 并把已有任务名与 `content.json` 对齐（巷口过早 / 坐地铁过江 / 盖第一枚章）。
- 改动文件：`admin/src/composables/useFormat.ts`。
- 验证：`admin npx vue-tsc --noEmit` 通过。

### 第 18 轮
- 修复服务端 `content.ParseClockMinutes` 宽松解析（`fmt.Sscanf` 接受 `" 9:00"`/`"+1:00"` 等，与客户端 `hotspot.parseClockMinutes` 正则不一致）：改为严格校验 5 位 `HH:MM` 数字与范围，并新增 `TestParseClockMinutesStrict`。
- 改动文件：`server/internal/content/content.go`、`server/internal/content/content_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test ./internal/content ./internal/server` 通过。

### 第 19 轮
- 修复服务端每日鱼情未去重导致与客户端 `dailyFishingPool`（`new Set(pool)`）不一致：`content.DailyFishingFish` 先按首次出现去重再按哈希排序取前 5；新增 `TestDailyFishingFishDedupesPool` 验证重复鱼种池输出 5 条唯一鱼种且与去重后结果一致。
- 改动文件：`server/internal/content/content.go`、`server/internal/server/fishing_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test -race ./internal/server -run TestDailyFishing`、`go test ./...` 通过。

### 第 20 轮
- 修复地铁站名在移动端 2D 导览与任务带路中重复拼接“站”：新增 `mapModel.stationDisplayName()`（已以“站”结尾不重复追加），`collectMapPois`、`MobileGuide.vue`、`App.vue` 任务带路统一复用，避免“南昌站站”；补充单测。
- 改动文件：`web/src/game/mapModel.ts`、`web/src/game/mapModel.test.ts`、`web/src/components/MobileGuide.vue`、`web/src/App.vue`。
- 验证：`npx vue-tsc --noEmit` 通过；`npm run test -- --run src/game/mapModel.test.ts` 10 项通过。

### 第 21 轮
- 修复新建赛季只填未来 `starts_at` 时默认 `ends_at` 基于 now 导致误报“结束时间必须晚于开始时间”：抽出 `resolveSeasonWindow(now, startsRaw, endsRaw)`，省略 `ends_at` 时改为 `startsAt + 30 天`；新增 `TestResolveSeasonWindow` 覆盖默认/未来开始/显式结束/错误格式/倒序。
- 改动文件：`server/internal/server/league.go`、新增 `server/internal/server/league_unit_test.go`。
- 验证：`gofmt`、`go vet ./...`、`go test -run TestResolveSeasonWindow`、`go test ./...` 通过。

## 已放弃/阻塞 (Blocked)

（暂无）
