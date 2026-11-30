.PHONY: up down logs dev test setup

# Avvio con Docker (un comando). Richiede un .env locale.
up:
	docker compose up --build

down:
	docker compose down

logs:
	docker compose logs -f ads-engine

# Avvio locale senza Docker.
setup:
	python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt

dev:
	. .venv/bin/activate && uvicorn main:app --reload --port 8000

test:
	. .venv/bin/activate && python -m pytest tests/ -q
