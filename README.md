# LARPFY Store (website + Telegram bot)

Full-stack store for Instagram/TikTok "Insights Editor" apps: users buy a plan
(Daily $1 / Weekly $5 / Monthly $10 / Lifetime $25) on the website or in the
Telegram bot, pay with crypto via OxaPay, and instantly receive an access key
+ APK. Keys are minted in real time by an external key backend (the authority
for key generation/validation) and shown in the user's Purchases & Access page.

> Educational snapshot of the production codebase (larpfy.store +
> @Insightseditorall_bot). Secrets, database data and binary media are
> intentionally excluded — see below.

## What's inside
```
website/        TanStack Start website: landing, dashboard, plans, checkout,
                Purchases & Access (welcome card, copy key, APK download)
telegram-bot/   Telegram sales bot (@Insightseditorall_bot): /start /buy /demo
                /mykey /help /free, OxaPay checkout, APK + key delivery.
                "🆓 Free Instagram APK" bottom-menu button (also inside the
                Instagram product section and via /free) sends the free
                Instagram APK instantly — no key/payment, ads included,
                fewer features; full version via Buy access. Delivery uses
                the INSTAGRAM_FREE_APK_FILE_ID Telegram file id from bot.env
                (upload the APK once with bot-vps/upload-apk.ts pattern).
backend/        Self-hosted Supabase backend compose (Postgres, GoTrue auth,
                PostgREST, Storage) — secrets replaced with ${VARS}
compose.yaml    Website container compose (build args + runtime env file)
Dockerfile      Website image build (Bun build -> Node runtime)
```

## How the money/key flow works
1. User picks product (Instagram/TikTok) + plan on website or bot.
2. Server creates an OxaPay invoice with a **server-fixed amount** (client
   cannot change price) and a unique order UUID.
3. On payment callback, the server verifies amount, USD currency, order ID,
   track ID and paid status with OxaPay. Any paid crypto asset is accepted
   (USDT/USDC/BTC...) — do not hard-restrict to one asset or real payments
   will stick in "pending".
4. Server mints the key from the external key backend using the same order
   UUID (idempotent: duplicate callbacks return the same key, no double mint,
   no duplicate admin notification).
5. Key + plan + expiry + APK download appear in Purchases & Access (website)
   or are sent as APK + key in one Telegram message (bot). `/mykey` re-delivers.
6. Admin gets Telegram notifications for new signups/purchases/keys — never
   containing the full access key, and never sent to ordinary users.

## Tech stack
- Website: TypeScript, React, TanStack Start/Router, Vite, Tailwind, Radix UI
- Bot: Deno server hosting Supabase Edge Functions (webhook, OxaPay callback)
- Backend: self-hosted Supabase (Postgres, GoTrue, PostgREST, Storage)
- Payments: OxaPay crypto invoices + server-side verification
- Deploy: Docker containers behind Caddy (path routing: /auth/v1, /rest/v1,
  /storage/v1, /functions/v1 -> bot, everything else -> website)

## Local setup
```bash
cd website && bun install
cp ../.env.example .env   # fill your own values, never commit .env
bun run dev               # website dev server
bun run test              # Vitest tests
# Bot: see telegram-bot/DEPLOYMENT.md and telegram-bot/bot-vps/
# Backend: fill backend env vars, then docker compose -f backend/compose.yaml up -d
# Database schema: website/database-setup.sql
```
Note: the website client bundle needs `VITE_SUPABASE_URL` +
`VITE_SUPABASE_PUBLISHABLE_KEY` at **build time** (Docker build args), runtime
env alone is not enough. Before deploying, replace the placeholder admin email
`admin@example.com` in `website/database-setup.sql` and the placeholder admin
chat id `0000000000` in code/tests with your own.

## Environment variables
See `.env.example` (names only): Supabase URL/keys, OxaPay merchant key,
Telegram bot token/webhook secret/admin chat id, key-backend endpoints +
internal secret, APK file ids. **Never commit real secrets** — all `.env*`
files are gitignored. If a secret is ever pasted in chat/screenshot, rotate it.

## Deployment notes / hard-learned rules
- Unique Docker service/alias names on shared networks (never reuse `website`
  beside another site) — alias collisions silently serve the wrong site.
  Verify every domain by page **title/content** in a loop, never HTTP 200 only.
- Back up source + database before production changes; no restarts/deletes
  without a backup.
- Key authority stays on the external key backend; this stack only mints via
  its API and stores the delivered key against the order.
- Password-reset email needs SMTP configured in GoTrue (not included).

## Excluded from this snapshot
- All `.env*` / `runtime.env` / `bot.env` / `backend.env` and secret values
  (backend compose secrets replaced with `${VAR}` placeholders)
- Binary assets: images, videos, fonts, icons, APK files — code references
  them; restore your own under `website/src/assets/`, `public/` and storage.
  The free Instagram APK binary is excluded from this GitHub snapshot; it is
  included in the Drive `larpfy-code.zip` backup under
  `telegram-bot/free-apk/Instagram_Free.apk` (replaced 2026-12-29 with a new
  free build, 330,441 bytes; paid Instagram/TikTok APKs unchanged)
- `node_modules`, build output, database data, backups, user data

## License / purpose
Shared for educational purposes. All rights reserved by the owner; do not
redeploy as a competing commercial service without permission.
