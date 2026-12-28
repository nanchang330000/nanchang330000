# 自治迭代 BACKLOG

## 待解决 (Open)

1. **每日签到 `next_reward` 差一档**（`server/internal/server/daily.go` `handleDailyStatus`）：今日已签到后返回 `dailyCheckinReward(streak)`，但下一次签到将按 `streak+1` 发奖（连续第 1 天签到后 `next_reward` 显示 10，实际明天发 12）。
2. **小游戏每日计奖轮次并发竞争**（`server/internal/server/minigame.go` `handleMinigameSubmit`）：`roundsToday` 统计未按居民串行化，同一居民并发提交不同 session 可能同时读到相同轮次，导致超过 `daily_rewarded_rounds` 仍领到奖励。
3. **游客喷泉打卡未显式落盘**（`web/src/stores/session/economy.ts` `attendFountain`）：游客分支依赖 `localGrantStamp` 内部持久化；印章已拥有时提前返回不会写存储，当日 `fountainDate` 与余额在下次位置落盘前刷新页面会丢失。
4. **`readPoem` 重复调用 `applyWallet`**（`web/src/stores/session/economy.ts`）：登录分支对 `res.wallet.balance` 连续应用了两次（幂等但冗余，建议清理）。
5. **购买套票并发/重复提交的 500**（`server/internal/server/passes.go` `handlePurchasePass`）：`pass_purchases` 插入未处理唯一键冲突，同套票并发购买可能以 500 结束而非返回 duplicate。

## 已解决 (Done)

### 第 1 轮
- 修复 `GET /api/v1/daily` 已签到后的 `next_reward` 差一档：统一用 `dailyCheckinReward(streak + 1)` 计算下一次签到奖励，并补充单测与集成断言。
- 改动文件：`server/internal/server/daily.go`、`server/internal/server/daily_unit_test.go`、`server/internal/server/integration_daily_teleport_test.go`。
- 验证：`go vet ./...`、`go test -race ./internal/server`（含新增 `TestDailyNextReward`）、`go test ./...` 全部通过；`go vet -tags=integration ./internal/server` 编译通过；`web npm run test -- --run` 298 项通过。集成测试断言已补充（需 PostgreSQL 环境执行）。

## 已放弃/阻塞 (Blocked)

（暂无）
