# Common local workflows. Run `make` or `make help` for the list.
#
# Prefer these over asking the agent to start servers — OTP codes print on
# the API console, so leave that terminal unfiltered.

.PHONY: help dev stop lint typecheck build test test-db test-e2e architecture-report bot

API_PORT ?= 3000
WEB_PORT ?= 5173
WEB_HOST ?= 127.0.0.1
TEST_DATABASE_URL ?= postgresql://finance:finance@localhost:5434/finance

help:
	@printf '%s\n' \
		'make dev                   Start API + web (Ctrl-C stops both)' \
		'make stop                  Free API/web ports' \
		'make test-db               Start ephemeral Postgres for tests' \
		'make lint                  Biome lint' \
		'make typecheck             Deno + web typecheck' \
		'make build                 Build all workspaces' \
		'make test                  Unit/integration suite (needs test-db)' \
		'make test-e2e              Playwright e2e (needs test-db)' \
		'make architecture-report   Rebuild architecture-report/' \
		'make bot                   Start Telegram bot' \
		'' \
		"Web: http://$(WEB_HOST):$(WEB_PORT)/  API: http://127.0.0.1:$(API_PORT)" \
		'Sign-in codes print on the API console unless Resend is configured.' \
		"Tests use TEST_DATABASE_URL (default $(TEST_DATABASE_URL))."

dev:
	@test -f .env || (echo "Missing .env — copy .env.example and set DATABASE_URL to keep books."; exit 1)
	@echo "API → http://127.0.0.1:$(API_PORT)  web → http://$(WEB_HOST):$(WEB_PORT)/"
	@echo "Sign-in codes print below (API). Ctrl-C stops both."
	@trap 'kill 0' EXIT INT TERM; \
		PORT=$(API_PORT) npm run dev:api & \
		npm run dev --workspace=@finance-tracker/web -- --host $(WEB_HOST) --port $(WEB_PORT) & \
		wait

stop:
	@-lsof -tiTCP:$(WEB_PORT) -sTCP:LISTEN | xargs kill 2>/dev/null || true
	@-lsof -tiTCP:$(API_PORT) -sTCP:LISTEN | xargs kill 2>/dev/null || true
	@echo "Stopped listeners on $(API_PORT) and $(WEB_PORT) (if any)."

test-db:
	docker compose up -d --wait db-test

lint:
	npm run lint

typecheck:
	npm run typecheck

build:
	npm run build

# Vitest/undici need Node >=22 (package.json engines). Prefer nvm 24 if present.
define with-node-22
	@bash -c ' \
	  if [ -s "$$HOME/.nvm/nvm.sh" ]; then \
	    . "$$HOME/.nvm/nvm.sh"; \
	    nvm use 24 >/dev/null 2>&1 || nvm use 22 >/dev/null 2>&1 || true; \
	  fi; \
	  maj=$$(node -p "process.versions.node.split(\".\")[0]"); \
	  if [ "$$maj" -lt 22 ]; then \
	    echo "Node >=22 required (got $$(node -v)). Run: nvm use 24"; \
	    exit 1; \
	  fi; \
	  echo "Using $$(node -v)"; \
	  $(1)'
endef

test: test-db
	$(call with-node-22,TEST_DATABASE_URL=$(TEST_DATABASE_URL) npm test)

test-e2e: test-db
	$(call with-node-22,TEST_DATABASE_URL=$(TEST_DATABASE_URL) DATABASE_URL=$(TEST_DATABASE_URL) npm run test:e2e)

architecture-report:
	npm run architecture-report

bot:
	npm run dev:bot
