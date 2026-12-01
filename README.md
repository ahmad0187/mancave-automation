# Acceltor Outreach — Man Cave

Customer communication and marketing automation by **Acceltor.net**, running for the **Man Cave** workspace at **https://outreach.acceltor.net**.

Import customer lists (CSV/Excel), record consent per channel, build segments, and send personalised **WhatsApp** (official Meta Cloud API) and **email** (Resend) campaigns through a MySQL-backed queue driven by Hostinger Cron Jobs. Delivery, read, bounce, complaint and opt-out events come back through signed webhooks.

---

## Contents

1. [What's included](#whats-included)
2. [Architecture](#architecture)
3. [Environment variables](#environment-variables)
4. [Hostinger deployment](#hostinger-deployment)
5. [Database and migrations](#database-and-migrations)
6. [First administrator](#first-administrator)
7. [Cron job (queue processor)](#cron-job-queue-processor)
8. [Meta WhatsApp Cloud API setup](#meta-whatsapp-cloud-api-setup)
9. [Resend email setup (DNS and domain)](#resend-email-setup-dns-and-domain)
10. [Sending your first campaigns](#sending-your-first-campaigns)
11. [Compliance rules built into the app](#compliance-rules-built-into-the-app)
12. [Security](#security)
13. [Local development and tests](#local-development-and-tests)
14. [Troubleshooting](#troubleshooting)

---

## What's included

| Area | Highlights |
| --- | --- |
| Authentication | bcrypt (cost 12) password hashing, database-backed sessions in `httpOnly`/`Secure`/`SameSite=Lax` cookies, login rate limiting (per account and per IP), CSRF protection, one-time `/setup` page, change password, profile, roles (owner, admin, campaign manager, viewer), no public registration |
| Dashboard | Live database figures: customers, consent counts, campaigns, accepted, delivered, failed, pending, simulated, delivery rate, campaign performance, recent imports, 14-day volume, cron health warning |
| Customers | Add, edit, delete (with confirmation), search, filters, sorting, pagination, detail page with tags, notes, consent records, message history and activity timeline |
| Imports | CSV/XLS/XLSX upload → preview of 20 rows → manual column mapping → validation (email, E.164 phone normalisation, consent values, statuses) → in-file and database duplicate detection → summary → skip or update duplicates → chunked import → results, history and a downloadable error report |
| Segments | Tags (any/all/exclude), country, city, status, WhatsApp/email consent, import source, date range and custom field rules, with live counts of eligible customers per channel |
| Templates | Email templates (subject, plain text, optional HTML, sandboxed preview) and WhatsApp templates with Meta name, language, category, `{{n}}` placeholder mapping and approval status synced from Meta |
| Campaigns | Drafts, segment / hand-picked / all-customer audiences, personalisation, previews, test sends, explicit confirmation screen (selected, eligible, excluded with reasons, time, preview), send now or schedule, pause, resume, cancel, duplicate, per-recipient status, CSV export |
| Queue | MySQL queue with atomic claiming, processing locks, stale-lock recovery, consent re-check at send time, exponential backoff retries, permanent-failure handling, automatic pause on credential errors, bounded work per run |
| Webhooks | Meta (verification challenge, `X-Hub-Signature-256`, statuses, inbound messages, STOP opt-out) and Resend (Svix signatures, delivered, bounced, complained, failed); stored for audit and processed idempotently |
| Analytics | Accepted vs delivered vs read, failures, bounces, unsubscribes, delivery rate, campaign comparison, date and channel filters, CSV export |
| AI assistant | Optional OpenAI drafts (WhatsApp copy, subject lines, email body, rewrite, shorten, tone, personalise, variations). It only fills the editor; it never sends |
| Settings | Workspace name, time zone, sender defaults, test recipients, AI on/off, integration status with masked values, connection tests, webhook and cron URLs, user management, audit log |

**Simulation mode.** When WhatsApp or Resend credentials are missing (or `PROVIDER_MOCK_MODE=true`), sends are **simulated**: nothing leaves the server, recipients get the status `Simulated`, campaigns are marked “SIMULATION”, and simulated messages are never counted as accepted or delivered.

## Architecture

```
Browser ──► Next.js 16 (App Router, React 19, Tailwind 4, shadcn-style UI)
              ├─ Server components read MySQL directly (lib/*)
              ├─ /api/* route handlers (Zod validation, RBAC, CSRF, audit)
              ├─ /api/webhooks/whatsapp, /api/webhooks/resend  (signed, idempotent)
              └─ /api/cron/process  ◄── Hostinger Cron Job every minute (Bearer CRON_SECRET)
                         │
                         ▼
                 MySQL / MariaDB (mysql2, UTC timestamps)
                         │
          Meta Graph API (WhatsApp Cloud)   Resend API   OpenAI API (optional)
```

There is no Redis, Docker, VPS or always-on worker. Each cron run claims a small batch (default 40 recipients, at most 40 seconds of work), sends, records results and exits. Runs may overlap safely.

Key folders: `app/` (pages and API routes), `lib/` (business logic), `components/` (UI), `migrations/` (schema), `scripts/` (migrate, create admin, cron trigger), `tests/integration/` (end-to-end suite).

## Environment variables

Copy `.env.example` and fill in the values. On Hostinger, enter them in the Node.js app's environment-variable settings in hPanel. Never commit `.env` (it is in `.gitignore`). Only `NEXT_PUBLIC_APP_URL` reaches the browser; no secret uses the `NEXT_PUBLIC_` prefix.

| Variable | Required | Where to get it |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | yes | `https://outreach.acceltor.net` |
| `APP_NAME`, `WORKSPACE_NAME` | no | Defaults: `Acceltor Outreach`, `Man Cave` |
| `APP_TIMEZONE` | no | IANA zone, e.g. `Asia/Karachi` (can be changed in Settings) |
| `DEFAULT_COUNTRY` | no | ISO code used for local phone numbers without `+`, e.g. `PK` |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD` | yes | hPanel → Databases → MySQL Databases (create a database and user) |
| `DATABASE_CONNECTION_LIMIT` | no | Default 5; keep low on shared hosting |
| `SESSION_SECRET` | yes | Random 48+ characters (see command below). Also signs unsubscribe links — don't change it casually |
| `SETUP_TOKEN` | for first setup | Any long random string; remove after creating the first admin |
| `CRON_SECRET` | yes, to send | Random string; used by the cron job |
| `META_APP_ID` | no | developers.facebook.com → your app → App settings → Basic |
| `META_APP_SECRET` | yes, for WhatsApp webhooks | Same page, **App secret** |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | yes, for WhatsApp | App → WhatsApp → API Setup |
| `WHATSAPP_PHONE_NUMBER_ID` | yes, for WhatsApp | App → WhatsApp → API Setup (the **Phone number ID**, not the phone number) |
| `WHATSAPP_ACCESS_TOKEN` | yes, for WhatsApp | Permanent **System User** token (see Meta setup) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | yes, for WhatsApp webhooks | Any random string you choose; enter the same in Meta |
| `WHATSAPP_GRAPH_API_VERSION` | no | Default `v23.0`; update when Meta deprecates it |
| `RESEND_API_KEY` | yes, for email | resend.com → API Keys |
| `EMAIL_FROM` | yes, for email | An address on a domain verified in Resend |
| `EMAIL_FROM_NAME`, `EMAIL_REPLY_TO` | no | Sender name and reply-to address |
| `RESEND_WEBHOOK_SECRET` | yes, for email webhooks | resend.com → Webhooks → your endpoint → Signing secret (`whsec_…`) |
| `EMAIL_POSTAL_ADDRESS` | recommended | Business postal address printed in marketing email footers |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | no | platform.openai.com → API keys. Model defaults to `gpt-4.1-mini` — set any chat model your account has |
| `QUEUE_BATCH_SIZE`, `QUEUE_TIME_BUDGET_SECONDS`, `QUEUE_MAX_ATTEMPTS` | no | Defaults 40, 40, 5 |
| `PROVIDER_MOCK_MODE` | no | `true` forces simulation even with credentials |

Generate secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Missing required database or session variables produce a clear setup error. Missing WhatsApp, Resend or OpenAI variables only disable that integration (simulation / AI off); everything else keeps working.

## Hostinger deployment

The app is a standard Node.js Next.js project, so it works with Hostinger's GitHub-based Node.js deployment on Business Web Hosting. Hostinger's hPanel layout changes from time to time, so the steps below describe *what* to set rather than exact menu paths.

1. **Database.** In hPanel → Databases → MySQL Databases, create a database and a user with full privileges on it. Note the host (often `localhost` from the app; check hPanel), name, user and password.
2. **Node.js app.** Add (or open) the Node.js application for the existing domain `outreach.acceltor.net` and connect the GitHub repository `ahmad0187/mancave-automation`, branch `main`.
3. **Runtime.** Choose Node.js **22** (or the newest supported ≥ 20.9).
4. **Build settings.**
   - Install: `npm ci` (or `npm install`)
   - Build command: `npm run build`
   - Start command: `npm start`
   - Output / framework preset: Next.js, if asked.
   `npm start` first applies pending database migrations, then starts Next.js on the `PORT` Hostinger provides.
5. **Environment variables.** Add every value from the table above. Set `NODE_ENV=production`.
6. **Deploy.** Trigger the deployment. Visit `https://outreach.acceltor.net/api/health` — it should return `{"ok":true,"database":"up"}`.
7. Continue with [First administrator](#first-administrator), then [Cron job](#cron-job-queue-processor).

Each push to `main` redeploys automatically (if auto-deploy is enabled in hPanel). Migrations run on every start and are idempotent.

## Database and migrations

The schema lives in `migrations/*.mjs` and is applied by a small runner that records versions in `schema_migrations` and uses a MySQL named lock so concurrent starts can't collide. You never need phpMyAdmin.

Migrations run automatically:

- on every `npm start` (failures are logged, and the app shows a setup error page instead of crashing), and
- when you submit the `/setup` page.

With SSH access you can also run:

```bash
npm run db:migrate   # apply pending migrations
npm run db:status    # list applied / pending migrations
```

Tables: `users`, `sessions`, `rate_limits`, `customers`, `customer_consents`, `customer_tags`, `tags`, `customer_notes`, `customer_activity`, `imports`, `import_errors`, `segments`, `message_templates`, `campaigns`, `campaign_recipients`, `messages`, `webhook_events`, `suppression_list`, `audit_logs`, `application_settings`, `cron_runs`. All timestamps are stored in UTC and shown in the workspace time zone.

Works with MySQL 8 and MariaDB 10.6+ (tested on MariaDB 10.11).

## First administrator

**Option A — web (no SSH needed):**

1. Set `SETUP_TOKEN` to a long random value and redeploy/restart.
2. Open `https://outreach.acceltor.net/setup`.
3. Enter the setup token, your name, email and a password (12+ characters, letters plus numbers/symbols).
4. You're signed in as **Owner**. The setup page is permanently disabled once any user exists. Remove `SETUP_TOKEN` afterwards.

**Option B — SSH:**

```bash
npm run admin:create -- --email you@acceltor.net --name "Your Name"
```

Run the same command for an existing email to reset its password (all of that user's sessions are signed out).

Additional users (administrator, campaign manager, viewer) can be added by the owner under **Settings → Users**.

## Cron job (queue processor)

Nothing is sent without the cron job. In hPanel → **Advanced → Cron Jobs**, create a job that runs **every minute**:

```bash
curl -fsS -m 110 -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://outreach.acceltor.net/api/cron/process > /dev/null
```

Replace `YOUR_CRON_SECRET` with the exact `CRON_SECRET` value. If hPanel only accepts a command to run in your account, use the same `curl` line; if it prefers a Node script, `node scripts/cron.mjs` (run from the deployed app folder shown in hPanel) does the same call using `NEXT_PUBLIC_APP_URL` and `CRON_SECRET` from the environment.

Each run:

1. recovers locks older than 10 minutes (email → retried with the same idempotency key; WhatsApp → marked failed for manual review, because WhatsApp has no idempotency key and a blind retry could send twice);
2. starts scheduled campaigns that are due;
3. claims up to `QUEUE_BATCH_SIZE` recipients with one atomic `UPDATE … LIMIT`, tagged with a unique run id;
4. re-checks consent, opt-out, suppression and “Do not contact” for each recipient immediately before sending;
5. sends, stores the provider message id, and updates status;
6. retries transient errors (rate limits, 5xx, timeouts) after ~2, 4, 8, 16… minutes, up to `QUEUE_MAX_ATTEMPTS`; permanent errors fail immediately; credential/configuration errors pause the campaign;
7. marks campaigns completed and exits within `QUEUE_TIME_BUDGET_SECONDS`.

Throughput is about `QUEUE_BATCH_SIZE` messages per minute (40 by default ≈ 2,400 per hour). Raise it carefully; respect your WhatsApp messaging tier. The dashboard and **Settings → Integrations** show the last run and warn when messages are waiting but cron hasn't run.

## Meta WhatsApp Cloud API setup

1. **Business and app.** In [Meta for Developers](https://developers.facebook.com/), create an app of type *Business*, add the **WhatsApp** product, and connect (or create) the WhatsApp Business Account for Man Cave. Verify the business in Meta Business Manager to raise messaging limits.
2. **Phone number.** Under WhatsApp → API Setup, add and verify the Man Cave business phone number. Copy the **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID` and the **WhatsApp Business Account ID** → `WHATSAPP_BUSINESS_ACCOUNT_ID`.
3. **Permanent token.** In Business Settings → Users → **System users**, create a system user (Admin), assign it the app and the WhatsApp account, and generate a token with `whatsapp_business_messaging` and `whatsapp_business_management` permissions. Put it in `WHATSAPP_ACCESS_TOKEN`. (The temporary token on the API Setup page expires in 24 hours.)
4. **App secret.** App settings → Basic → App secret → `META_APP_SECRET`.
5. **Webhook.** WhatsApp → Configuration → Webhook:
   - Callback URL: `https://outreach.acceltor.net/api/webhooks/whatsapp`
   - Verify token: the value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
   - Click **Verify and save**, then **subscribe to the `messages` field**.
6. **Templates.** Create marketing templates in WhatsApp Manager (e.g. `winter_offer`, language `en_US`, body `Hi {{1}}, our {{2}} branch has a new offer…`) and submit them. In the app, go to **Templates → Sync from Meta**. Imported templates show Meta's real status (PENDING, APPROVED, REJECTED…). Open each one and map every `{{n}}` to a customer field. Only **APPROVED** templates can be used in real campaigns.
7. **Test.** Settings → Integrations → WhatsApp → **Test connection** should show your number and verified name.

Policy reminders: business-initiated marketing messages outside the 24-hour customer-service window must use approved templates; only message customers who opted in to WhatsApp marketing from Man Cave; honour opt-outs (the app treats replies such as STOP/UNSUBSCRIBE as an opt-out automatically); respect your messaging limit tier and quality rating. Marketing template conversations are charged by Meta.

## Resend email setup (DNS and domain)

1. Create an account at [resend.com](https://resend.com).
2. **Domains → Add domain.** Use a domain or sub-domain you control for sending, e.g. `mail.mancave.pk` (a sub-domain keeps marketing reputation separate from your main mailbox).
3. Add the DNS records Resend shows (typically an **MX** and **TXT (SPF)** record on a `send` sub-domain and a **TXT DKIM** record such as `resend._domainkey`) at your DNS provider (Hostinger hPanel → Domains → DNS, if the domain's DNS is at Hostinger). Wait until Resend shows **Verified**.
4. Add a **DMARC** record if you don't have one, e.g. `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain`.
5. **API Keys → Create** (sending access is enough) → `RESEND_API_KEY`. Set `EMAIL_FROM` to an address on the verified domain (e.g. `offers@mail.mancave.pk`), plus `EMAIL_FROM_NAME` and `EMAIL_REPLY_TO`.
6. **Webhooks → Add endpoint:** `https://outreach.acceltor.net/api/webhooks/resend`, events `email.delivered`, `email.bounced`, `email.complained`, `email.failed` (others are stored but not needed). Copy the signing secret → `RESEND_WEBHOOK_SECRET`.
7. Set `EMAIL_POSTAL_ADDRESS` to Man Cave's business address.
8. Settings → Integrations → Email → **Check sender domain** and **Send test email**.

Every campaign email automatically gets a personal unsubscribe link in the footer and RFC 8058 one-click `List-Unsubscribe` headers. Hard bounces and spam complaints add the address to the suppression list.

## Sending your first campaigns

1. **Import customers** (Imports → New import). Map columns; choose how consent is recorded:
   - *Read from consent column* — values like yes/no, true/false, opted in/out;
   - *Everyone in this file consented* — only if that is genuinely true (you must confirm it);
   - *Don't record consent* — customers are imported but can't receive marketing yet.
   Always describe where consent was collected (e.g. “Loyalty form at Gulberg branch”).
2. **Create a segment** (e.g. Lahore customers with WhatsApp consent) and check the eligible count.
3. **WhatsApp:** make sure your template is APPROVED and mapped (Templates). **Email:** create an email template or write directly in the campaign.
4. **Create the campaign**, pick the segment, check the preview, then **Send a test** to your own number/inbox (set defaults in Settings → General and your profile).
5. **Review & launch.** The confirmation screen shows campaign name, channel, selected, eligible and excluded counts (with reasons), timing and a message preview. Tick the confirmation and send now or schedule.
6. Watch the campaign page: *Accepted* means the provider took the message; *Delivered*/*Read* appear as webhooks arrive. Pause, resume or cancel at any time. Export results as CSV.

## Compliance rules built into the app

- WhatsApp and email consent are stored **separately**, each with timestamp, source and optional evidence. A phone number or email address is never treated as consent.
- Customers with consent “unknown” or “revoked”, opt-outs, unsubscribes, suppressed addresses/numbers and customers marked **Do not contact** are excluded at launch **and re-checked right before each send**.
- Opt-outs take effect immediately: STOP replies on WhatsApp, unsubscribe links, spam complaints and manual opt-outs update the customer, revoke consent and add a channel-specific suppression entry.
- An opted-out customer can only be re-enabled with **Record new consent**, which requires a source and evidence and is logged.
- WhatsApp templates are never assumed approved; status only comes from Meta.
- AI never sends anything; drafts must be reviewed and saved by a person.

This software supports compliance but doesn't replace legal advice. Check the marketing and privacy laws that apply to Man Cave's customers (for example Pakistan's PECA, the UK/EU GDPR and PECR for overseas customers) and Meta's and Resend's policies.

## Security

- Passwords: bcrypt cost 12; 12-character minimum; constant-time login responses for unknown accounts.
- Sessions: random 256-bit tokens, stored only as HMAC hashes, `__Host-` cookie on HTTPS, `httpOnly`, `Secure`, `SameSite=Lax`, 7-day sliding expiry; password change signs out other sessions; disabled users are signed out.
- Rate limits (MySQL-backed): sign-in (5 per account / 30 per IP per 15 min), setup, password change, test sends, AI requests, unsubscribe.
- CSRF: every cookie-authenticated mutation requires a custom header and a same-origin `Origin`.
- Authorisation: role checks on every page and API route.
- SQL injection: parameterised queries only; filter fields come from whitelists.
- XSS: React escaping; email previews render in sandboxed iframes; personalisation values are HTML-escaped in emails.
- Webhooks: Meta HMAC-SHA256 and Resend/Svix signature verification (timing-safe, 5-minute replay window), idempotent event storage.
- Uploads: admin-only, 10 MB limit, file type checked by content, 20,000 rows / 100 columns, control characters stripped, CSV formula-injection neutralised in exports, uploaded rows deleted after import.
- Secrets live only in environment variables; the UI shows configured/not-configured status and masked IDs only. Security headers (HSTS, X-Frame-Options, nosniff, Referrer-Policy) are set globally.
- Audit log of sign-ins, failed sign-ins, data changes, imports, campaign actions, settings and user changes (Audit log page).

Spreadsheet parsing uses SheetJS 0.20.3 (installed from npm as `xlsx@npm:@e965/xlsx`, a re-publication of the official build, because the npm `xlsx` 0.18.5 package has known vulnerabilities). To install from SheetJS's own CDN instead, replace the dependency with `"xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"`.

## Local development and tests

```bash
npm install
cp .env.example .env      # point DATABASE_* at a local MySQL/MariaDB, fill SESSION_SECRET etc.
npm run db:migrate
npm run dev               # http://localhost:3000, then open /setup
```

Quality checks:

```bash
npm run typecheck
npm run lint
npm run build
```

End-to-end suite (needs a running instance and an **empty** test database; never point it at production):

```bash
npm run build && npm start &
npm run test:e2e
```

It covers setup, sign-in, rate limiting, CSRF and origin checks, RBAC, customer validation and normalisation, CSV and Excel imports (invalid rows, in-file and database duplicates, skip/update strategies, chunked commits, error report), segments, templates, consent enforcement at launch and at send time, simulated sends, concurrent cron runs without duplicate sends, pause/resume/cancel, scheduling with time-zone conversion, WhatsApp webhook verification/signatures/idempotency/out-of-order statuses/STOP opt-outs, Resend delivered/bounce/complaint handling, one-click unsubscribe, and that secrets don't appear in pages. Run with `PHASE=retry` against a server started with fake WhatsApp credentials to test retry/backoff and permanent failure.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login page says “Setup required” / database could not be reached | Check `DATABASE_HOST/NAME/USER/PASSWORD`. On Hostinger the host is shown next to the database in hPanel (often `localhost`). Then restart the app. |
| `/setup` says “Setup is locked” | Set `SETUP_TOKEN` and restart. |
| `/setup` redirects to login | A user already exists. Use `npm run admin:create` over SSH to reset a password. |
| Campaign stuck on “Queued” / dashboard warns cron hasn't run | Create the cron job; confirm the `Authorization` header matches `CRON_SECRET` exactly. Run the curl command manually to see the JSON result. |
| Campaign shows “SIMULATION” | WhatsApp or Resend variables are missing, or `PROVIDER_MOCK_MODE=true`. Settings → Integrations shows what's missing. Launched simulated campaigns stay simulated; duplicate and relaunch after configuring. |
| Campaign paused automatically | The provider rejected the credentials or configuration (expired token, unverified domain). See the recipient error, fix the variable, restart, then **Resume**. |
| WhatsApp error 131047 / “Re-engagement message” | Free-form messages need an open 24-hour window; campaigns must use approved templates (the app only sends templates). |
| WhatsApp error 132000/132001 | Template name/language or placeholder count doesn't match Meta. Sync from Meta and check the mapping. |
| WhatsApp error 131026 | The number isn't on WhatsApp or can't receive messages; permanent failure. |
| Meta webhook “verify” fails | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` must match exactly, and the app must be reachable over HTTPS. |
| Delivered/read never update | Subscribe to the `messages` webhook field; make sure `META_APP_SECRET` is set (unsigned or wrongly signed webhooks are rejected with 401). Settings shows the last webhook received. |
| Resend 403 “domain not verified” | Finish DNS verification in Resend and use an `EMAIL_FROM` on that domain. |
| Resend webhooks return 401 | `RESEND_WEBHOOK_SECRET` must be the signing secret of that specific endpoint. |
| Import rejects many phone numbers | Numbers without `+` need a country column or the import's *Default country*. Download the error report to see each reason. |
| “Too much data to import at once” | Remove unused columns or split the file (max 10 MB / 20,000 rows). |
| AI assistant says not configured | Set `OPENAI_API_KEY` (and optionally `OPENAI_MODEL`), restart, and enable AI in Settings → General. |
| Times look wrong | Change the workspace time zone in Settings → General. Database values are always UTC. |
| Migrations failed on start | Check the app logs for the `[migrate]` line; the database user needs CREATE/ALTER/INDEX/REFERENCES privileges. |
