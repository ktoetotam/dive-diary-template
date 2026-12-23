# Setting Up Your Own Fresh Dive Diary

This guide walks a new owner through creating their own **private, blank, separate** dive diary from the clean app template in [`starter/`](../starter/), including a complete step-by-step authorization recipe.

> **Privacy & isolation defaults**
> - `PUBLIC_READ` is `"0"` by default: unauthenticated reads return `401`.
> - `SEED_SAMPLES` is `"0"` by default: a fresh diary starts completely blank (`0` dives, `0` sites).
> - Never reuse someone else's `database_id`, `DIARY_API_KEY`, `OWNER_EMAILS`, `GOOGLE_CLIENT_ID`, or Worker URL.

---

## 1. Copy the Starter to Your Own Directory

Copy `starter/` into a new working directory outside iCloud-synced folders (such as `~/Documents` or `~/Desktop`, where `wrangler` and `git` can stall):

```bash
cp -R starter ~/my-dive-diary
cd ~/my-dive-diary
npm ci
```

## 2. Local Startup (No Cloud Account Required)

Create your local secrets file `.dev.vars` (gitignored) from `.dev.vars.example` and lock down its file permissions:

```bash
cp .dev.vars.example .dev.vars
chmod 600 .dev.vars
```

Generate a fresh random `DIARY_API_KEY`:

```bash
openssl rand -hex 32
```

Put that freshly generated secret and your own email into `.dev.vars`:

```dotenv
DIARY_API_KEY=<your-fresh-64-hex-char-secret>
OWNER_EMAILS=you@example.com
VIEWER_EMAILS=
```

Apply the local D1 migrations and start the local server:

```bash
npm run db:migrate:local
npm run dev
```

The diary will run at `http://localhost:8790`.

---

## 3. Step-by-Step Authorization Recipe

There are three separate authorization layers: **Cloudflare account login** (for deployment), **Browser sign-in** (Google OAuth or optional one-time bootstrap link), and **Agent access** (`DIARY_API_KEY` for MCP and REST).

### A. Separate Cloudflare Deployment Login (Optional Cloud Deploy)

> **Approval gate**: Agents must ask for explicit owner approval before creating Cloudflare resources or running `wrangler deploy`.

1. Log in to **your own** Cloudflare account (never reuse another person's Wrangler session):
   ```bash
   npx wrangler logout   # optional: clear any previous session
   npx wrangler login
   npx wrangler whoami   # confirm the account name & ID belong to you
   ```
2. Create fresh, separate D1 and R2 resources under your account:
   ```bash
   npx wrangler d1 create dive-diary
   npx wrangler r2 bucket create dive-diary-media
   ```
   Copy your new `database_id` into `wrangler.jsonc` (replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`). If you chose a different R2 bucket name, update `r2_buckets[0].bucket_name` in `wrangler.jsonc`.
3. Confirm `wrangler.jsonc` keeps private, blank defaults:
   - `"PUBLIC_READ": "0"`
   - `"SEED_SAMPLES": "0"`

### B. Agent Access: Fresh Secret, Safe Storage, and MCP/REST

1. **Generate a fresh secret** (separate from local dev if you run both):
   ```bash
   umask 077
   openssl rand -hex 32 > .dive-diary-key
   chmod 600 .dive-diary-key
   ```
   Keep `.dive-diary-key` and `.dev.vars` out of git (both are in `starter/.gitignore`) and out of cloud-synced folders. Never paste the raw secret into chat logs, issues, or committed files.
2. **Upload the secret to your Worker** (if deploying to Cloudflare):
   ```bash
   npx wrangler secret put DIARY_API_KEY < .dive-diary-key
   ```
3. **Connect MCP (preferred)** using your diary host and key file:
   ```bash
   claude mcp add --transport http dive-diary "${DIVE_DIARY_URL}/mcp" \
     --header "Authorization: Bearer $(cat /path/to/my-dive-diary/.dive-diary-key)"
   ```
4. **Connect REST fallback** via runtime environment variables (never commit them):
   ```bash
   export DIVE_DIARY_URL="http://localhost:8790"   # or https://dive-diary.<your-subdomain>.workers.dev
   export DIVE_DIARY_TOKEN="$(cat /path/to/my-dive-diary/.dive-diary-key)"
   # Alternatively, set DIVE_DIARY_KEY_FILE="/path/to/my-dive-diary/.dive-diary-key"
   ```

### C. Browser Sign-In: Google OAuth + Owner/Viewer Allowlists

1. **Set the allowlists** (comma-separated email addresses; checked on every request):
   - `OWNER_EMAILS`: can read, edit, and create/revoke per-dive share links.
   - `VIEWER_EMAILS`: read-only access (optional; leave empty if only you should view the diary).
   - For local dev: set both in `.dev.vars`.
   - For Cloudflare:
     ```bash
     npx wrangler secret put OWNER_EMAILS
     npx wrangler secret put VIEWER_EMAILS
     ```
2. **Create a Google OAuth Web Client** in your own Google Cloud Console:
   - Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
   - Under **Authorized JavaScript origins**, add the **exact** origin of your diary (exact scheme, host, and port — **no trailing slash**):
     - Deployed Worker: `https://dive-diary.<your-subdomain>.workers.dev`
     - Local testing (optional): `http://localhost:8790`
   - Copy the generated Client ID (`*.apps.googleusercontent.com`).
3. **Configure `GOOGLE_CLIENT_ID` and deploy**:
   - Put the Client ID in `wrangler.jsonc` under `vars.GOOGLE_CLIENT_ID` (this is a public OAuth client ID, not a secret).
   - Apply remote migrations and deploy:
     ```bash
     npm run db:migrate:remote
     npm run deploy
     ```

### D. Optional One-Time Bootstrap Sign-In (Before Google OAuth Is Configured)

If you want to open the diary in a browser **before** setting up Google OAuth, the Worker supports a one-time 24-hour owner sign-in link while `GOOGLE_CLIENT_ID` is empty (`""`):

```bash
curl -sS -X POST "${DIVE_DIARY_URL}/api/admin/signin-link" \
  -H "Authorization: Bearer ${DIVE_DIARY_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com"}'
```

- The email **must** be listed in `OWNER_EMAILS` (non-owner emails are rejected with `400`).
- Open the returned `/signin/<token>` URL once to set your browser session cookie (`__Host-dive_session`). The token is single-use and expires after 24 hours.
- Once you set `GOOGLE_CLIENT_ID`, `/api/admin/signin-link` automatically disables itself (`409`).

### E. Secret Rotation & Access Revocation

- **Rotate `DIARY_API_KEY`**:
  1. Generate a new key (`umask 077 && openssl rand -hex 32 > .dive-diary-key`).
  2. Update `.dev.vars` (local) and/or run `npx wrangler secret put DIARY_API_KEY < .dive-diary-key` (Cloudflare).
  3. Update your MCP server header / `DIVE_DIARY_TOKEN` environment variable.
  4. Because `DIARY_API_KEY` also signs session cookies, upload URLs, and bootstrap sign-in links, rotating it **immediately invalidates** all previous bearer tokens, active browser sessions, and pending upload/sign-in tokens.
- **Revoke a browser user**:
  - Remove their email from `VIEWER_EMAILS` or `OWNER_EMAILS` and re-run `npx wrangler secret put VIEWER_EMAILS` (or `OWNER_EMAILS`). Allowlists are checked on every request, so removal locks them out immediately.

---

## 4. Verify Authorization, Blank State, and Isolation

Run these checks against your new `DIVE_DIARY_URL` (local `http://localhost:8790` or your own deployed Worker URL):

1. **Private by default (unauthenticated REST → `401`)**:
   ```bash
   curl -i -sS "${DIVE_DIARY_URL}/api/overview" | head -n 5
   ```
2. **Private by default (unauthenticated MCP → `401`)**:
   ```bash
   curl -i -sS -X POST "${DIVE_DIARY_URL}/mcp" \
     -H "Content-Type: application/json" \
     -d '{"jsonrpc":"2.0","id":1,"method":"ping"}' | head -n 5
   ```
3. **Invalid Bearer token rejected (`401`)**:
   ```bash
   curl -i -sS -H "Authorization: Bearer wrong-token" "${DIVE_DIARY_URL}/api/overview" | head -n 5
   ```
4. **Authenticated REST & blank state (`200`, `0` dives, `0` sites)**:
   ```bash
   curl -sS -H "Authorization: Bearer ${DIVE_DIARY_TOKEN}" "${DIVE_DIARY_URL}/api/overview"
   ```
5. **Authenticated MCP & blank state (`200`, `0` dives, `0` sites)**:
   ```bash
   curl -sS -X POST "${DIVE_DIARY_URL}/mcp" \
     -H "Authorization: Bearer ${DIVE_DIARY_TOKEN}" \
     -H "Content-Type: application/json" \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"diary_overview","arguments":{}}}'
   ```
6. **Separate host**: confirm `DIVE_DIARY_URL` is your own local server or your own Cloudflare Worker URL, not another person's diary.
