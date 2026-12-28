# EVOLUTION

## Baseline

- 技术栈：Go 1.24 + Gin + pgx + PostgreSQL/Redis（`server/`）；Vue 3 + TypeScript + Vite + Pinia + three.js（`web/`）；Vue 3 + Element Plus 后台（`admin/`）；Python 数据管线（`pipeline/`）。
- 受保护既有未提交文件（严禁修改/回滚）：
  - `admin/src/composables/useFormat.ts`
  - `server/internal/server/alumni.go`、`analytics.go`、`cruise.go`、`events.go`、`gameplay.go`、`journal.go`、`minigame.go`、`presence.go`、`server.go`、`teleport.go`、`transit.go`
  - `web/src/App.vue`、`web/src/components/LeaderboardPanel.vue`
  - `code-self.md`（未跟踪）
- 非交互检查链（快→慢）：`go vet ./...` → `go test ./...` → `web: npx vue-tsc --noEmit` → `admin: npx vue-tsc --noEmit` → `web: npx vitest run`。
- 当前健康度：Go 测试 102 项通过；Web 338 项测试通过；web/admin `vue-tsc` 通过；无阻断错误。已知 `server/internal/server/presence_sanitize_test.go` 未 gofmt（历史遗留）。

## Invariants & Lessons

- `pipeline/glb_writer.py` 只依赖标准库；建筑分类/层高/风格映射集中在 `pipeline/world_model.py`。
- 不降低 `scripts/verify-world.py` 的 GATES 阈值；世界包与前端地标改动需同步 `content/landmark_colliders.json`。
- 服务端权威结算：钱包/印章/小游戏/活动/游船等奖励均由 Go 事务幂等结算，前端游客逻辑仅为镜像。
- 公共接口以 `api/openapi.yaml` 为契约，路由变更需同步 `scripts/verify_openapi.py`。
- 不改动本轮基线受保护文件；每轮提交仅包含本轮文件与 `EVOLUTION.md`。

## Open

- [F020] [L5] `web/src/api/client.ts` | `meta` 使用内联 `import()` 类型，契约类型不直观 | 提升为顶层类型导入 | 低

## Done

- [F001] `server/internal/server/platform.go` | `go vet ./...` + `go test ./internal/server` 通过 | f6df240

## Blocked & Proposals

- 无超限失败项；本轮未提出新功能/架构 RFC。
- [F002] `server/internal/server/player.go` | `go vet ./...` + `go test ./internal/server` 通过 | 110a16a
- [F003] `server/internal/server/creator.go` | `go vet ./...` + `go test ./internal/server` 通过 | a7fb951
- [F004] `server/internal/server/fishing.go` | `go vet ./...` + `go test ./internal/server` 通过 | 2e3dd8c
- [F005] `server/internal/server/admin.go` | `go vet ./...` + `go test ./internal/server` 通过 | 7c827fc
- [F006] `web/src/stores/session/quests.ts` | `vitest session.test.ts` + `vue-tsc --noEmit` 通过 | 4478d84
- [F007] `web/src/stores/session/transit.ts` | `vitest session.test.ts` + `vue-tsc --noEmit` 通过 | 95e2e71
- [F008] `web/src/stores/session/minigame.ts` | `vitest session.test.ts` + `vue-tsc --noEmit` 通过 | 1a1a279
- [F009] `web/src/stores/session/economy.ts` | `vitest session.test.ts` + `vue-tsc --noEmit` 通过 | 0708e29
- [F010] `server/internal/server/platform.go` + `platform_unit_test.go` | `go vet ./...` + `go test ./...` + `vue-tsc` + `vitest` 全绿 | 本轮提交
- [F011] `web/src/stores/session/bootstrap.ts` | `vitest bootstrap.test.ts` + `vue-tsc --noEmit` 通过 | afb651b
- [F012] `web/src/stores/session/economy.ts` | `vitest session.test.ts` + `vue-tsc --noEmit` 通过 | a149491
- [F013] `web/src/stores/session/transit.ts` | `vitest session.test.ts` + `vue-tsc --noEmit` 通过 | 9711d2b
- [F014] `server/internal/server/chat.go` | `go vet ./...` + `go test ./internal/server` 通过 | 733d3de
- [F015] `web/src/game/presence.ts` | `vitest presence.test.ts` + `vue-tsc --noEmit` 通过 | 715a51e
- [F016] `server/internal/server/social.go` | `go vet ./...` + `go test ./internal/server` 通过 | 82017d5
- [F017] `server/internal/server/platform.go` | `go vet ./...` + `go test ./internal/server` 通过 | 585fa12
- [F018] `web/src/analytics/track.test.ts` | `vitest track.test.ts` + `vue-tsc --noEmit` 通过 | 2bcb993
- [F019] `web/src/stores/session/persistence.test.ts` | `vitest persistence.test.ts` + `vue-tsc --noEmit` 通过 | pending-commit
