# 部署说明：中转页与自建服务器

整体访问链路：

```
https://<your-domain>/              →  GitHub Pages（launch/ 静态中转页）
        │  点击「进入游戏」
        ▼
https://<your-domain>/<sub-path>/   →  自建服务器 Nginx（/<sub-path>/ 子路径）
        ├─ 静态：<remote-dir>/www/<sub-path>/ 与 <remote-dir>/world-build/
        └─ 反代：/<sub-path>/api/、/admin/api/、/ws/、/healthz → 127.0.0.1:18080
                                                        │
                         Docker Compose（nanchang333000-oldbird）：api → postgres:16 + redis:7.4.7 + migrate
```

## 1. `launch/` 中转页（GitHub Pages）

- 目录：[`launch/`](../launch/README.md)，纯静态页，主按钮「进入游戏」跳转 `https://<your-domain>/<sub-path>/`。
- 域名：在 DNS 服务商处把 `@` 与 `www` CNAME 指向 `<owner>.github.io`，仅 DNS；GitHub Pages 开启 Enforce HTTPS。
- 发布：

```bash
LAUNCH_REMOTE=git@github.com:<owner>/<pages-repo>.git \
LAUNCH_REPO_PATH=<owner>/<pages-repo> \
LAUNCH_CUSTOM_DOMAIN=<your-domain> \
bash scripts/publish-launch.sh
```

## 2. 游戏本体（自建服务器）

- 服务器信息不写入仓库。复制 `deploy/.env.deploy.example` 为 `deploy/.env.deploy`（已 gitignore），填写
  `OLDBIRD_HOST`、`OLDBIRD_PORT`、`OLDBIRD_USER`、`OLDBIRD_DIR`、`OLDBIRD_PUBLIC_BASE`、`PUBLIC_URL`、
  `OLDBIRD_NGINX_TARGET` 等变量；或通过环境变量/CI Secrets 注入。推荐使用 SSH 密钥登录，避免在命令行或文档里保存密码。
- 宿主机 Nginx 占用 80/443 并托管静态文件、反代 API/WS；可以复用宿主机已有的 `postgres:16-alpine` 与
  `redis:7.4.7-alpine` 基础镜像，数据卷独立；API 仅绑定 `127.0.0.1:18080`。Compose 项目名独立为
  `nanchang333000-oldbird`，只运行 postgres / redis / migrate / api，不影响宿主机上其他站点与容器。
- API 按单实例部署：Compose 只启动一个 api 容器，网关 `/ws/` 只指向该实例。presence 房间成员与 peer 位置、同账号连接顶替、全城 / 附近 150 米频道消息缓冲都在 API 进程内存；Redis Pub/Sub 仅同步全城聊天、世界事件、定向推送、敏感词与踢人。容量上限为 `PRESENCE_ROOM_CAPACITY × PRESENCE_MAX_ROOMS`（默认 300 × 8 = 2,400）；触发条件（持续 CCU 约 1,500+、实例峰值 CPU 60%+、广播 p95 50 ms+、出现 room_full 或丢帧、需要滚动发布）与按线分片方案见 [ADR 0001](adr/0001-presence-scale-out.md)。`/metrics` 已暴露 `nanchang_presence_room_clients{room}`、`room_full_total`、`send_dropped_total`、`broadcast_duration_seconds`，建议纳入监控；达到触发条件前不要增加 api 副本或把 `/ws/` 负载均衡到多实例（会静默分城）。
  - 子路径挂在 `https://<your-domain>/<sub-path>/`，Nginx 用 `rewrite ^/<sub-path>/(.*)$ /$1 break;`
    去前缀转发 API 与 WebSocket（WS 独立 location，带 Upgrade 头与 3600s 超时），并 `proxy_cache off`
    避开全局代理缓存。
- 前端支持子路径：构建时把 `OLDBIRD_PUBLIC_BASE` 设为 `/<sub-path>/`（Vite `base`），API / world / draco / 语音 /
  WebSocket / admin API 全部走 `import.meta.env.BASE_URL` 前缀；默认 `/` 时行为与原来完全一致
  （本地 `make up`、`make ui-smoke` 不受影响）。
- API 镜像：本机交叉编译 `GOOS=linux GOARCH=amd64 CGO_ENABLED=0` 的静态二进制，用
  `deploy/Dockerfile.api.scratch` 打成 `FROM scratch` 镜像，`docker save | ssh sudo docker load` 推到服务器。
- 服务端环境文件在服务器 `<OLDBIRD_DIR>/deploy/.env`（权限 600，首次部署由
  `deploy/scripts/oldbird-env-init.sh` 自动生成随机 `POSTGRES_PASSWORD` / `SESSION_SECRET` / `ADMIN_PASSWORD`，
  不入库）。城主后台账号为 `ADMIN_USERNAME`，密码可用以下命令查看：

```bash
ssh -p <OLDBIRD_PORT> <OLDBIRD_USER>@<OLDBIRD_HOST> \
  "sudo grep ^ADMIN_PASSWORD= <OLDBIRD_DIR>/deploy/.env"
```

- 一键部署（构建 web/admin 与 API 镜像、同步静态资源、加载镜像、迁移、`compose up -d --wait api`、
  安装 Nginx 路由并 reload、公网 smoke）：

```bash
cp deploy/.env.deploy.example deploy/.env.deploy   # 首次填写服务器与域名
SSHPASS='<服务器密码或使用 SSH 密钥>' make deploy-oldbird
```

只更新某一部分时可传 `SKIP_BUILD=1`（跳过前端与镜像构建）、`SKIP_IMAGES=1`（跳过镜像上传）、
`SKIP_NGINX=1`（跳过 Nginx 安装）给 [`deploy/scripts/deploy-oldbird.sh`](../deploy/scripts/deploy-oldbird.sh)。

### 服务器上的文件布局

```
<OLDBIRD_DIR>/
├── www/<sub-path>/                # web/dist（index.html、assets、draco、voices）
│   └── admin/                     # admin/dist（城主后台）
├── content/                       # 内容包（api 只读挂载）
├── world-build/                   # 世界瓦片与 manifest（Nginx 静态 + api 只读挂载）
└── deploy/
    ├── .env                       # 服务器唯一密钥文件（600）
    ├── compose.oldbird.yaml
    ├── nginx/nanchang330000.conf  # 安装到 OLDBIRD_NGINX_TARGET
    └── scripts/{oldbird-env-init.sh,smoke.sh}
```

部署脚本不会停止或修改宿主机上已有的其他容器与站点。

## 3. 路径与内测邀请码变更

- 若切换公网子路径，更新前端构建的 `OLDBIRD_PUBLIC_BASE`、Nginx 配置中的路径与服务器安装目标，并设置
  `OLDBIRD_STALE_PUBLIC_BASE` 在部署时检查 dist 是否残留旧前缀；旧前缀可在 Nginx 中永久 301 到新路径。
- 内测阶段可在服务器 `feature_flags` 将 `invite_required` 设为 `true`，并确保存在可用邀请码；客户端注册表单仅在
  `invite_required` 开启时显示邀请码输入框。
