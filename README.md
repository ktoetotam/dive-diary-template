# Dive Diary Agent Skill

A standalone, portable Agent Skill for logging, updating, and verifying dives in a private online dive diary across multiple AI coding harnesses (**OpenClaw**, **Codex**, **Claude Code**, and **Antigravity / Gemini**).

By Maria Sukhareva, [AI Realist](https://airealist.org) · [Newsletter on Substack](https://msukhareva.substack.com) · [LinkedIn](https://www.linkedin.com/in/msukhareva)

## Installation Prompts

Copy a prompt, paste it into your coding agent, and let it do the work. You need `git`; setting up a diary also needs Node.js with `npm`.

### 1. Install the skill

**Claude Code**

```text
Install the dive-diary skill from https://github.com/ktoetotam/dive-diary-template.
Clone it to ~/dive-diary-template (if it is already there, run git pull instead).
Read skills/dive-diary/SKILL.md and scripts/install.sh, then tell me briefly what they do.
Run ./scripts/install.sh --dry-run --target claude-code and show me the result.
If I agree, run it again without --dry-run. Do not overwrite an existing dive-diary skill without asking me.
Then check that the skill is in place and tell me whether I need to restart.
```

**Codex**

```text
Install the dive-diary skill from https://github.com/ktoetotam/dive-diary-template.
Clone it to ~/dive-diary-template (if it is already there, run git pull instead).
Read skills/dive-diary/SKILL.md and scripts/install.sh, then tell me briefly what they do.
Run ./scripts/install.sh --dry-run --target codex and show me the result.
If I agree, run it again without --dry-run. Do not overwrite an existing dive-diary skill without asking me.
Then check that the skill is in place and tell me whether I need to restart.
```

**OpenClaw**

```text
Install the dive-diary skill from https://github.com/ktoetotam/dive-diary-template.
Clone it to ~/dive-diary-template (if it is already there, run git pull instead).
Read skills/dive-diary/SKILL.md and scripts/install.sh, then tell me briefly what they do.
Run ./scripts/install.sh --dry-run --target openclaw and show me the result.
If I agree, run it again without --dry-run. Do not overwrite an existing dive-diary skill without asking me.
Then check that the skill is in place and tell me whether I need to restart.
```

**Antigravity / Gemini**

```text
Install the dive-diary skill from https://github.com/ktoetotam/dive-diary-template.
Clone it to ~/dive-diary-template (if it is already there, run git pull instead).
Read skills/dive-diary/SKILL.md and scripts/install.sh, then tell me briefly what they do.
Run ./scripts/install.sh --dry-run --target antigravity and show me the result.
If I agree, run it again without --dry-run. Do not overwrite an existing dive-diary skill without asking me.
Then check that the skill is in place and tell me whether I need to restart.
```

### 2. Set up your own diary

Start on your own computer. No cloud account is needed:

```text
Use the dive-diary skill to set up a new, private dive diary for me on this computer.
Follow docs/setup.md in ~/dive-diary-template and copy the starter to ~/my-dive-diary.
Generate a fresh key, never show it in the chat, and ask me for the email address to use as the owner.
Keep the diary private and blank. Do not create anything in the cloud.
Start it, run the checks from the setup guide, connect yourself to it, and give me the address to open.
```

To open it from anywhere, put it on your own Cloudflare account:

```text
Use the dive-diary skill to deploy my diary in ~/my-dive-diary to my own Cloudflare account.
Follow docs/setup.md in ~/dive-diary-template. First show me which Cloudflare account is signed in and what you will create, and wait for my approval.
Keep the diary private, never show the key in the chat, and run the privacy checks at the end.
```

### 3. Log your first dive

Attach photos of your dive computer or logbook page if you have them:

```text
Log today's dive in my dive diary: <site>, <maximum depth>, <dive time>, <water temperature>, <visibility>.
I saw <animals>. Leave out anything you do not know, and ask me instead of guessing.
```

## Structure

- [skills/dive-diary/SKILL.md](skills/dive-diary/SKILL.md) — Single canonical portable skill definition (covers both setting up a fresh diary and logging/updating dives).
- [starter/](starter/) — Clean, private-by-default, blank-by-default Cloudflare Worker + D1 + R2 starter app for creating a new owner's own dive diary.
- [docs/setup.md](docs/setup.md) — Step-by-step guide for local startup, optional fresh Cloudflare deployment under the new owner's account, MCP/REST connection, and blank/private verification.
- [docs/harnesses.md](docs/harnesses.md) — Discovery paths, installation instructions, and **validated vs. documented-only** harness matrix.
- [scripts/install.sh](scripts/install.sh) — Safe installer supporting `--dry-run`, `--target <harness>`, and custom `--dest <dir>` (never modifies live configs unless you explicitly run it without `--dry-run`).
- [tests/](tests/) — Offline unit tests and mock fixtures verifying skill invariants, deduplication, conflict protection, privacy/sanitization, and installer behavior.

## Configuration (Runtime Only)

Set these in your local environment or harness MCP config—never commit them:

- **MCP (preferred)**: Configure the `dive-diary` MCP server pointing to `<your-diary-host>/mcp`.
- **REST fallback**:
  - `DIVE_DIARY_URL`: Base URL of your private dive diary.
  - `DIVE_DIARY_TOKEN` (or `DIVE_DIARY_KEY_FILE`): Bearer token for write endpoints.

## Manual Installation

Preview installation without changing any files:

```bash
./scripts/install.sh --dry-run --target all
```

Install into a specific harness (symlink by default, or pass `--copy`):

```bash
./scripts/install.sh --target openclaw
./scripts/install.sh --target codex
./scripts/install.sh --target claude-code
./scripts/install.sh --target antigravity
```

## Running Offline Tests

```bash
python3 -m unittest discover -s tests -v
```

## About AI Realist

This skill is made by Maria Sukhareva, who writes and teaches as AI Realist.

- **Website:** [airealist.org](https://airealist.org), for AI workshops and independent AI analysis
- **Substack:** [msukhareva.substack.com](https://msukhareva.substack.com), for articles and the newsletter
- **LinkedIn:** [Maria Sukhareva](https://www.linkedin.com/in/msukhareva)
