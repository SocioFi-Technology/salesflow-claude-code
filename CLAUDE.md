# SalesFlow — CRM + Lead Management Platform

## Stack
- Frontend: React 18 + TypeScript + Tailwind CSS + Vite
- Backend: Node.js + Fastify + Prisma ORM
- Database: PostgreSQL 15 (Docker in dev, managed in prod)
- Cache/Queue: Redis 7
- Auth: JWT + bcrypt (swap to Auth0/Supabase in production)
- AI: Anthropic Claude API — model: claude-sonnet-4-6
- Package manager: pnpm (workspaces monorepo)
- Testing: Vitest (unit) + Playwright (e2e)

## Monorepo Structure
salesflow/
  apps/
    web/          # React frontend (Vite)
    api/          # Fastify backend
  packages/
    db/           # Prisma schema + migrations + seed
    shared/       # Shared TypeScript types + Zod schemas
  docker-compose.yml
  CLAUDE.md

## API Contract
- All responses: { data: T | null, error: string | null, meta?: object }
- Auth header: Authorization: Bearer <jwt>
- All list endpoints support: ?page=1&limit=20&sort=createdAt&order=desc

## Key Business Rules
- Lead score: 0–100 integer. Hot >= 75 (red), Warm 50–74 (amber), Cold < 50 (blue)
- AI drafts NEVER auto-send — human must click Send explicitly
- PII anonymized before any Anthropic API call (name→[NAME], email→[EMAIL])
- All deletes are soft-deletes using deletedAt timestamp
- Roles: Admin > Manager > Rep > Viewer

## Build Sequence (tick off as done)
[x] S1: Setup + monorepo + Docker + DB schema + migrations
[x] S2: Auth (API + frontend)
[x] S3: Lead Capture backend
[x] S4: Lead Capture frontend
[x] S5: Web form embed
[x] S6: Contact + Account management
[x] S7: Pipeline backend
[x] S8: Pipeline Kanban frontend
[x] S9: Deal records + deal detail page
[ ] S10: Notes + Activity timeline
[ ] S11: Tasks + Reminders
[ ] S12: Dashboard backend
[ ] S13: Dashboard frontend
[ ] S14: AI Lead Scoring
[ ] S15: AI Follow-up Drafting
[ ] S16: Settings + Admin panel
[ ] S17: QA + bug fixes
[ ] S18: Docker + Deploy
