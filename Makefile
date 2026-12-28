SHELL := /bin/bash
COMPOSE := docker compose -f deploy/compose.yaml
TEST_COMPOSE := docker compose -f deploy/compose.test.yaml
TOOLS := $(COMPOSE) --profile tools run --rm -T tools

.PHONY: help env up down reset dev logs smoke smoke-api ui-smoke test test-integration lint api verify verify-content verify-models verify-world verify-pwa budget-check world blender-models images deploy backup e2e e2e-3d load-mvp load-build load-api load-auth load-saves load-room load-soak load-reconnect load-static launch-publish images-oldbird deploy-oldbird

help:
	@echo "网上南昌 · 常用命令"
	@echo "  make env              由 deploy/.env.example 生成本地 deploy/.env"
	@echo "  make up               构建并启动本地完整容器栈 (http://localhost:8088)"
	@echo "  make down             停止本地栈，保留数据卷"
	@echo "  make reset            停止本地栈并清空本地数据卷"
	@echo "  make dev              热重载开发：Vite (5173/5174) + Go 源码运行"
	@echo "  make logs             查看容器日志"
	@echo "  make smoke            对本地网关做健康与路由冒烟"
	@echo "  make smoke-api        在容器网络内跑完整 API 业务流"
	@echo "  make test             Go 单测 + Web 单测（容器内）"
	@echo "  make test-integration 临时 PostgreSQL/Redis 上跑集成测试"
	@echo "  make lint             容器内 gofmt/go vet/vue-tsc"
	@echo "  make api              校验 router.go 与 api/openapi.yaml 一致"
	@echo "  make verify           容器内一条龙校验（内容、契约、单测、构建、体积门禁）"
	@echo "  make verify-pwa       宿主机验证 PWA 离线壳（默认 base 与子路径构建，Playwright）"
	@echo "  make world            容器内重建世界包 world-build/ 并校验模型质量门禁"
	@echo "  make verify-world     宿主机校验 world-build/ 建筑建模质量（轮廓/屋型/细节/预算）"
	@echo "  make verify-models    校验 web/public/models 下 Blender 主角地标 GLB（Draco/预算/包络）"
	@echo "  make blender-models   用本机 Blender 无头重建 Blender 主角地标 GLB"
	@echo "  make images           构建 api / gateway 镜像 (dev 标签)"
	@echo "  make deploy ENV=beta TAG=<sha>  服务器部署并自动回滚"
	@echo "  make launch-publish   把 launch/ 中转页推到 GitHub Pages（需设置 LAUNCH_REMOTE）"
	@echo "  make images-oldbird   构建 linux/amd64 的 api / gateway 镜像（/nanchang330000/ 前缀）"
	@echo "  make deploy-oldbird   部署到自建服务器（Docker + 宿主机 Nginx，配置见 deploy/.env.deploy）"
	@echo "  make backup           服务器 PostgreSQL 备份（保留 14 天）"
	@echo "  make ui-smoke         宿主机 Playwright 浏览器冒烟（需本机 python playwright）"
	@echo "  make load-build       在 tools 容器内编译压测工具 server/bin/loadtest"
	@echo "  make load-api / load-auth / load-saves / load-room / load-reconnect / load-soak  压测并写 docs/load/"

env:
	@test -f deploy/.env || (cp deploy/.env.example deploy/.env && echo "created deploy/.env from deploy/.env.example")

up: env
	$(COMPOSE) up -d --build

down:
	$(COMPOSE) down

reset:
	$(COMPOSE) down -v

dev: env
	docker compose -f deploy/compose.yaml -f deploy/compose.dev.yaml up -d --build

logs:
	$(COMPOSE) logs -f --tail=100

smoke:
	bash deploy/scripts/smoke.sh http://localhost:8088

smoke-api:
	$(TOOLS) python3 scripts/api_flow.py http://gateway:8080

test:
	$(TOOLS) bash -lc 'cd server && go test -race ./... && cd ../web && npm install --no-audit --no-fund --silent && npm run test -- --run'

test-integration:
	bash scripts/test-integration.sh

lint:
	$(TOOLS) bash -lc 'cd server && test -z "$$(gofmt -l .)" && go vet ./... && cd ../web && npm install --no-audit --no-fund --silent && npx vue-tsc --noEmit && cd ../admin && npm install --no-audit --no-fund --silent && npx vue-tsc --noEmit'

api:
	$(TOOLS) python3 scripts/verify_openapi.py

verify:
	$(TOOLS) bash scripts/verify.sh

verify-content:
	$(TOOLS) python3 scripts/verify-content.py

verify-pwa:
	python3 scripts/verify_pwa.py

budget-check:
	$(TOOLS) node scripts/budget-check.mjs

world:
	$(TOOLS) python3 pipeline/build_world.py
	$(TOOLS) python3 scripts/verify-world.py

verify-world:
	python3 scripts/verify-world.py

verify-models:
	python3 scripts/verify-models.py

BLENDER ?= /Applications/Blender.app/Contents/MacOS/Blender
blender-models:
	$(BLENDER) --background --factory-startup --python scripts/blender/build_tengwangge.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_shengjinta.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_ncstar.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_qiushui.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_youmin.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_bayi.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_bayi_memorial.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_zhongshan.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_jx_art_museum.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_jx_museum.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_greenland.py
	$(BLENDER) --background --factory-startup --python scripts/blender/build_wanshougong.py
	python3 scripts/verify-models.py

images:
	$(COMPOSE) build api gateway

launch-publish:
	bash scripts/publish-launch.sh

images-oldbird:
	mkdir -p server/bin
	cd server && GOTOOLCHAIN=local CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o bin/server-linux-amd64 ./cmd/server
	docker buildx build --platform linux/amd64 --load -f deploy/Dockerfile.api.scratch -t nanchang333000/api:local server/bin

deploy-oldbird:
	bash deploy/scripts/deploy-oldbird.sh

deploy:
	@test -n "$(ENV)" -a -n "$(TAG)" || (echo "usage: make deploy ENV=beta TAG=<sha>"; exit 2)
	bash deploy/scripts/deploy.sh "$(ENV)" "$(TAG)"

backup:
	bash deploy/scripts/backup.sh

e2e: smoke-api

e2e-3d:
	@echo "3D headed smoke (make e2e-3d) runs on a macOS host with Chromium/Metal; Linux containers have no GPU."
	@echo "Run: cd web && npx playwright test (requires playwright browsers installed on the host)."

load-mvp:
	$(TEST_COMPOSE) up -d --wait
	@status=0; $(TEST_COMPOSE) run --rm -T tools bash -lc 'cd server && go test -race -tags=integration -run TestPresenceBots -v ./internal/server' || status=$$?; $(TEST_COMPOSE) down -v >/dev/null 2>&1 || true; exit $$status

ui-smoke:
	@test -f deploy/.env || (echo "run make env first"; exit 1)
	@ADMIN_PASSWORD="$$(grep '^ADMIN_PASSWORD=' deploy/.env | cut -d= -f2-)" python3 scripts/ui_smoke.py http://localhost:8088

load-build:
	$(TOOLS) bash -lc 'cd server && go build -o bin/loadtest ./cmd/loadtest'

load-api: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario api -base http://api:8080 -duration 60s -rate 200 -users 40 -output /src/docs/load/api-mixed-200rps.json'

load-auth: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario auth -base http://api:8080 -duration 60s -rate 20 -users 40 -output /src/docs/load/auth-argon2-20ps.json'

load-saves: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario saves -base http://api:8080 -duration 60s -rate 100 -output /src/docs/load/saves-100ups.json'

load-room: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario room -base http://api:8080 -duration 60s -ccu 1000 -hz 10 -output /src/docs/load/room-1000ccu-60s.json'

load-reconnect: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario reconnect -base http://api:8080 -ccu 1000 -output /src/docs/load/reconnect-1000ccu.json'

load-soak: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario soak -base http://api:8080 -duration 30m -ccu 50 -hz 10 -output /src/docs/load/soak-50ccu-30m.json'

load-static: load-build
	$(TOOLS) bash -lc './server/bin/loadtest -scenario static -base http://gateway:8080 -duration 20s -rate 500 -output /src/docs/load/static-500upm.json'
