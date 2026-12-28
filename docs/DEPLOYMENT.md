# 部署说明：中转页与 OldBird 服务器

整体访问链路：

```
https://nanchang330000.com/          →  GitHub Pages（launch/ 静态中转页）
        │  点击「进入游戏」
        ▼
https://oldbird.run/nanchang330000/ →  OldBird 服务器宝塔 Nginx（/nanchang330000/ 子路径）
        ├─ 静态：/opt/nanchang333000/www/nanchang330000/ 与 /opt/nanchang333000/world-build/
        └─ 反代：/nanchang330000/api/、/admin/api/、/ws/、/healthz → 127.0.0.1:18080
                                                        │
                         Docker Compose（nanchang333000-oldbird）：api → postgres:16 + redis:7.4.7 + migrate
```

## 1. `launch/` 中转页（GitHub Pages）

- 目录：[`launch/`](../launch/README.md)，纯静态页，主按钮「进入游戏」跳转 `https://oldbird.run/nanchang330000/`。
- 域名：`nanchang330000.com`（Cloudflare DNS：`@` 与 `www` CNAME 到 `nanchang333000.github.io`，仅 DNS；GitHub Pages 已开启 Enforce HTTPS）。
- 发布：`make launch-publish`（推送到 `nanchang333000/nanchang333000.github.io` 的 `main`，并同步 Pages 自定义域名）。

## 2. 游戏本体（OldBird 服务器）

- 服务器：`ubuntu@106.52.236.186`，端口 `2002`（密码登录，`SSHPASS` 环境变量传入）。
- 宿主机已有宝塔 Nginx 占用 80/443，并在 `oldbird.run` vhost 里 include
  `/www/server/panel/vhost/nginx/extension/oldbird.run/*.conf`；宿主机上还运行着其他项目与 Docker 容器
  （`ayqichen-db`、`oldbird_server`、`mongo` 等）。因此：
  - 不用容器占 80/443，由宿主机 Nginx 直接托管静态文件并反代 API/WS；
  - Compose 项目名独立为 `nanchang333000-oldbird`，只运行 postgres / redis / migrate / api，复用服务器已有的
    `postgres:16-alpine` 与 `redis:7.4.7-alpine` 基础镜像，数据卷独立；API 仅绑定 `127.0.0.1:18080`；
- API 按单实例部署：Compose 只启动一个 api 容器，网关 `/ws/` 只指向该实例。presence 房间成员与 peer 位置、同账号连接顶替、全城 / 附近 150 米频道消息缓冲都在 API 进程内存；Redis Pub/Sub 仅同步全城聊天、世界事件、定向推送、敏感词与踢人。容量上限为 `PRESENCE_ROOM_CAPACITY × PRESENCE_MAX_ROOMS`（默认 300 × 8 = 2,400）；触发条件（持续 CCU 约 1,500+、实例峰值 CPU 60%+、广播 p95 50 ms+、出现 room_full 或丢帧、需要滚动发布）与按线分片方案见 [ADR 0001](adr/0001-presence-scale-out.md)。`/metrics` 已暴露 `nanchang_presence_room_clients{room}`、`room_full_total`、`send_dropped_total`、`broadcast_duration_seconds`，建议纳入监控；达到触发条件前不要增加 api 副本或把 `/ws/` 负载均衡到多实例（会静默分城）。
  - 子路径挂在 `https://oldbird.run/nanchang330000/`，Nginx 用 `rewrite ^/nanchang330000/(.*)$ /$1 break;`
    去前缀转发 API 与 WebSocket（WS 独立 location，带 Upgrade 头与 3600s 超时），并 `proxy_cache off`
    避开宝塔全局 `proxy.conf` 的默认缓存。
- 前端支持子路径：`VITE_PUBLIC_BASE=/nanchang330000/` 构建时写入 Vite `base`，API / world / draco / 语音 /
  WebSocket / admin API 全部走 `import.meta.env.BASE_URL` 前缀；默认 `/` 时行为与原来完全一致
  （本地 `make up`、`make ui-smoke` 不受影响）。
- API 镜像：本机交叉编译 `GOOS=linux GOARCH=amd64 CGO_ENABLED=0` 的静态二进制，用
  `deploy/Dockerfile.api.scratch` 打成 `FROM scratch` 镜像，`docker save | ssh sudo docker load` 推到服务器
  （服务器无法直连 gcr.io / Docker Hub，因此不复用 `compose.prod.yaml` 的拉镜像流程）。
- 服务端环境文件在服务器 `/opt/nanchang333000/deploy/.env`（权限 600，首次部署自动生成随机
  `POSTGRES_PASSWORD` / `SESSION_SECRET` / `ADMIN_PASSWORD`，不入库）。城主后台账号为 `admin`，密码用以下命令查看：

```bash
ssh -p 2002 ubuntu@106.52.236.186 'sudo grep ^ADMIN_PASSWORD= /opt/nanchang333000/deploy/.env'
```

- 一键部署（构建 web/admin 与 API 镜像、同步静态资源、加载镜像、迁移、`compose up -d --wait api`、
  安装 Nginx 路由并 reload、公网 smoke）：

```bash
SSHPASS='<服务器密码>' make deploy-oldbird
```

只更新某一部分时可传 `SKIP_BUILD=1`（跳过前端与镜像构建）、`SKIP_IMAGES=1`（跳过镜像上传）、
`SKIP_NGINX=1`（跳过 Nginx 安装）给 [`deploy/scripts/deploy-oldbird.sh`](../deploy/scripts/deploy-oldbird.sh)。

### 服务器上的文件布局

```
/opt/nanchang333000/
├── www/nanchang330000/            # web/dist（index.html、assets、draco、voices）
│   └── admin/                     # admin/dist（城主后台）
├── content/                       # 内容包（api 只读挂载）
├── world-build/                   # 世界瓦片与 manifest（Nginx 静态 + api 只读挂载）
└── deploy/
    ├── .env                       # 服务器唯一密钥文件（600）
    ├── compose.oldbird.yaml
    ├── nginx/nanchang330000.conf  # 已安装到 extension/oldbird.run/nanchang330000.conf
    └── scripts/{oldbird-env-init.sh,smoke.sh}
```

部署脚本不会停止或修改宿主机已有的 `ayqichen-db`、`oldbird_server`、`mongo` 容器与 `oldbird.run` 其他子站点。


## 3. 路径与内测邀请码变更（2026-12-22）

- 线上公网路径由误用的 `https://oldbird.run/nanchang333000/` 改为 `https://oldbird.run/nanchang330000/`；旧前缀在 Nginx 中永久 301 到新路径，旧链接与旧中转页仍可用。
- 前端以 `VITE_PUBLIC_BASE=/nanchang330000/` 构建；Nginx 配置源文件与服务器安装目标统一为 `nanchang330000.conf`，部署脚本自动清理旧 `nanchang333000.conf`。
- 内测阶段在服务器 `feature_flags` 将 `invite_required` 设为 `true`，并确保存在可用邀请码；客户端注册表单仅在 `invite_required` 开启时显示邀请码输入框。
