.PHONY: up down logs e2e chaos

up:
	docker compose up --wait

down:
	docker compose down

logs:
	docker compose logs -f

# Les comptes créés par les tests sont ensuite supprimés, avec leurs quiz et leurs parties, même après un échec.
e2e:
	docker compose --profile e2e run --rm e2e; status=$$?; \
	docker compose exec -T postgres psql -U quorum -c "delete from users where email like 'e2e-%@quorum.test'" && exit $$status

# Tue le coordinateur d'une partie en pleine question et vérifie qu'elle va jusqu'au podium (pile démarrée par make up).
# Le test vise PUBLIC_ORIGIN, comme la pile : il lit donc le même .env.
chaos:
	set -a; [ ! -f .env ] || . ./.env; set +a; pnpm -F @quorum/realtime exec vitest run --config chaos/vitest.config.ts
