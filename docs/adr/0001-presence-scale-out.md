# ADR 0001：presence 先保持单实例，可观测性先行

- 状态：已采纳
- 日期：2026-12-28
- 范围：`server/internal/server/presence.go`、`deploy/`、`docs/load/README.md`

## 背景

实时同在（presence）的房间表、peer 列表、在线表都在 API 进程内存里：

- **只在单实例内成立**：同屏 peer 广播与房间成员、同账号顶替（4002 replaced）、
  `OnlineSet` / `IsOnline` / `PeekResident`（影响好友在线标记、同乘邀请坐标）、
  `follow` 选房。
- **已经跨实例**：全城聊天、世界事件、定向推送、敏感词与踢人（4003 banned），
  走 `presence:bus` / `presence:kick` 的 Redis Pub/Sub。
- **容量是配置上限，不是已验证容量**：`PRESENCE_ROOM_CAPACITY`（默认 300）×
  `PRESENCE_MAX_ROOMS`（默认 8）= 2,400。房间在 WebSocket 握手后才分配，客户端
  URL 不带线路参数，网关当前只有一个 `api:8080` 上游。直接加副本会让居民被随机
  分到不同实例，互相不可见，而且没有任何报错。
- **压测只覆盖短时**（`docs/load/README.md`，2026-12-28 前记录）：
  - 1,000 CCU 60 秒：API 0.60 核、RSS 117.7 MB、消息间隔均值 99.5 ms / 最大 196 ms；
  - 2,000 CCU 30 秒：API 1.23 核、RSS 188.1 MB、消息间隔均值 100.3 ms / 最大 467 ms；
  - 50 CCU 30 分钟 soak：API 0.10 核、RSS 44–47 MB。
  - 目标机 4 核 8G 上按正式时长（1,000 CCU 60 分钟、2,000 CCU 30 分钟）尚未复跑。

## 决策

**现在保持单实例。** 不重写 presence，不做按线分片；先把边界变成可见、可触发：

1. `GET /metrics` 暴露四项 presence 指标（`presence_metrics.go`）：

   | 指标 | 含义 |
   |---|---|
   | `nanchang_presence_room_clients{room}` | 本实例每条线路当前 WebSocket 连接数 |
   | `nanchang_presence_room_full_total` | 所有线路满员而返回 `room_full` 的连接数 |
   | `nanchang_presence_send_dropped_total` | 单连接发送缓冲（64 帧）满而丢弃的帧数 |
   | `nanchang_presence_broadcast_duration_seconds` | 每次 10 Hz peer 广播的构建与入队耗时 |

2. **部署纪律**：在分片方案落地前，`api` 只能有一个副本；不要让网关把
   `/ws/*` 负载均衡到多个 `api`。需要发布时接受所有 WebSocket 断开重连，
   或安排低峰窗口。

3. **扩容触发条件**（满足任一即启动下面的分片方案）：

   - 持续 CCU 超过约 1,500，或 `sum(nanchang_presence_room_clients)` 持续超过 1,800；
   - presence 所在实例峰值 CPU 持续超过 60%，或广播耗时 p95 超过 50 ms；
   - `room_full_total` 或 `send_dropped_total` 在 5 分钟内持续增长；
   - 业务需要滚动发布 / 多副本高可用。

   这些阈值是初值，正式时长压测后按实测调整；触发条件本身不是容量承诺。

## 触发后的分片方案（P2，估算 1–2 周）

每个实例认领若干条线；**同屏 10 Hz 广播仍留在本地实例**，Redis 只存目录和在线索引：

- 客户端先调用 join 端点（任一实例），得到分配的 `line` 与拥有它的实例地址，
  再连接对应 WebSocket；或在网关按线路做一致性路由。现有客户端 URL 无线路参数，
  所以必须新增分配步骤，不能只加副本。
- Redis 目录：`presence:node:{instanceID}`（TTL 心跳）、`presence:owner:{line}`、
  `presence:where:{rid}`（居民所在实例/线路）、`presence:online`（在线集合）。
- 同账号顶替跨实例时复用现有 `presence:kick` 通道；`IsOnline` / `OnlineSet` /
  `PeekResident` / `follow` 改查目录。
- 先把 presence 从 `server` 包拆成独立包并定义目录接口，再迁在线表与查询，
  最后做双实例集成测试（同线可见、跨实例顶替、好友在线、同乘坐标、滚动发布）。

### 被否决的方案

**全量 peer 状态放 Redis**：每 tick 写 2,400×10 Hz 状态再互相同步，Redis 与网络
压力大、延迟高。只有规模远超当前上限且分片方案不够用时才重新评估，现在不做。

## 影响

- 单实例期间上限仍是 2,400，单点故障与发布断连是已知代价；运维可据此做告警。
- 指标是进程级的，多实例部署时需按实例汇总；在分片完成前多实例本身就是错误配置。
- 本 ADR 只记录决策与触发条件；presence 分片、Engine 与 store 解耦、server 拆包
  均不在此次范围。
