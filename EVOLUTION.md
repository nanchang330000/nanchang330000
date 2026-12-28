# EVOLUTION

## Baseline

- 技术栈：Go 1.24 + Gin + pgx + PostgreSQL/Redis（`server/`）；Vue 3 + TypeScript + Vite + Pinia + three.js（`web/`）；Vue 3 + Element Plus 后台（`admin/`）；Python 数据管线（`pipeline/`）。
- 受保护既有未提交文件（严禁修改/回滚）：`code-self.md`（未跟踪，保留原状）。此前受保护文件已随 `781ab4c` 提交，工作区其余已干净。
- 非交互检查链（快→慢）：`go vet ./...` → `go test ./...` → `web: npx vue-tsc --noEmit` → `admin: npx vue-tsc --noEmit` → `web: npx vitest run`。
- 当前健康度：Go 测试 102 项通过；Web 349 项测试通过；web/admin `vue-tsc` 通过；无阻断错误。
- 本轮主题：建模与视觉效果优化（默认不改 Blender GLB 与碰撞契约，优先程序化 3D 模型/场景细节与测试护栏）。

## Invariants & Lessons

- `pipeline/glb_writer.py` 只依赖标准库；建筑分类/层高/风格映射集中在 `pipeline/world_model.py`。
- 不降低 `scripts/verify-world.py` 的 GATES 阈值；世界包与前端地标改动需同步 `content/landmark_colliders.json`。
- 视觉模型改动需保持确定性、无新增外部资产依赖，并受现有几何/预算单测约束。
- 不改动本轮基线受保护文件；每轮提交仅包含本轮文件与 `EVOLUTION.md`。

## Open

- [F022] [L6] `web/src/game/riverLife.ts` | 帆船与乌篷船细节偏少 | 增加帆船缆绳/舷窗/艉灯，乌篷船篷架/竹篮/灯串细节 | 中
- [F023] [L6] `web/src/game/streetscape/props.ts` | 街边分类垃圾桶造型偏方盒 | 补充压顶、分类标识、侧提手与底座层次，保持三角面预算 | 中
- [F024] [L6] `web/src/game/riverfront.ts` | 赣江堤岸栏杆仅单横杆，近景偏空 | 增加压顶石与中横杆实例化层，保持碰撞体不变 | 中
- [F025] [L6] `web/src/game/landmarks/leisure.ts` | 游船码头与停泊游船较简略 | 增加码头栏杆/救生圈/系缆桩/船窗与檐灯，同步场馆几何断言 | 中

## Done

- 历史总数：21 条；以下保留最近 10 条。
- [F021] `web/src/game/riverLife.ts` | vitest riverLife.test.ts + vue-tsc --noEmit 通过 | pending
- [F012] `web/src/stores/session/economy.ts` | vitest session.test.ts + vue-tsc | a149491
- [F013] `web/src/stores/session/transit.ts` | vitest session.test.ts + vue-tsc | 9711d2b
- [F014] `server/internal/server/chat.go` | go vet + go test | 733d3de
- [F015] `web/src/game/presence.ts` | vitest presence.test.ts + vue-tsc | 715a51e
- [F016] `server/internal/server/social.go` | go vet + go test | 82017d5
- [F017] `server/internal/server/platform.go` | go vet + go test | 585fa12
- [F018] `web/src/analytics/track.test.ts` | vitest track.test.ts + vue-tsc | 2bcb993
- [F019] `web/src/stores/session/persistence.test.ts` | vitest persistence.test.ts + vue-tsc | 9cc8f2d
- [F020] `web/src/api/client.ts` | vue-tsc + vitest 349 项 | 2f1b819

## Blocked & Proposals

- 无超限失败项。
