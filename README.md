# PhonePhotography.in

Next.js (App Router, TypeScript, Tailwind, ESLint) + dedicated PostgreSQL 16 in Docker.

## Prerequisites
Node 20+, npm, Docker Desktop.

## Install
```bash
npm install
cp .env.example .env.local   # then set a real POSTGRES_PASSWORD and matching DATABASE_URL
```

## Database
Container `phonephotography-db`, volume `phonephotography_pgdata`, host port 5433 (localhost only).
```bash
docker compose --env-file .env.local up -d     # start
docker compose --env-file .env.local ps        # status / health
docker compose --env-file .env.local stop      # stop (data kept)
docker compose --env-file .env.local restart   # restart
docker compose --env-file .env.local down      # remove container (volume kept)
docker exec phonephotography-db psql -U phonephotography -d phonephotography -c "select 1"
```
Never use `down -v` unless you want to delete all data.

## App
```bash
npm run dev      # http://localhost:3000 ; Ctrl+C to stop, rerun to restart
npm run build && npm start
```

## Layout
`src/{app,components,services,hooks,lib,types,database}`

## Deployment: reverse proxy requirements

- `TRUSTED_PROXY_HOPS`: the exact number of trusted proxies that append to `X-Forwarded-For` (one proxy = 1, CDN plus load balancer = 2). Unset, 0 or not a number trusts no forwarded header, and all visitors then share one per-IP rate limit.
- Never set it higher than the real number: a client can then choose its own address and bypass the per-IP limit.
- The app must not be reachable around those proxies.
- The proxies must pass the public `Host` header through unchanged. Otherwise `/api/auth/*` and uploads answer 403.
- Verify the hosting provider's behaviour before launch. `X-Real-IP` is not used.

## Secrets in diagnostics

Never print `.env*` files, even through a redaction filter. To see which variables are set, list names only: `grep -oE '^[A-Z0-9_]+=' .env.local`.

## Operations

Environment variables, build, deployment, health checks, logs, backup and recovery: `docs/OPERATIONS.md`.
