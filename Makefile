SHELL := /bin/bash
COMPOSE := docker compose -f deploy/compose.yaml
TEST_COMPOSE := docker compose -f deploy/compose.test.yaml
TOOLS := $(COMPOSE) --profile tools run --rm -T tools

.PHONY: help env up down reset dev logs smoke smoke-api test test-integration lint api verify verify-content budget-check world images deploy backup e2e e2e-3d load-mvp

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
	@echo "  make world            容器内重建世界包 world-build/"
	@echo "  make images           构建 api / gateway 镜像 (dev 标签)"
	@echo "  make deploy ENV=beta TAG=<sha>  服务器部署并自动回滚"
	@echo "  make backup           服务器 PostgreSQL 备份（保留 14 天）"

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

budget-check:
	$(TOOLS) node scripts/budget-check.mjs

world:
	$(TOOLS) python3 pipeline/build_world.py

images:
	$(COMPOSE) build api gateway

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
