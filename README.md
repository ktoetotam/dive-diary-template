# Dive Diary Agent Skill

A standalone, portable Agent Skill for logging, updating, and verifying dives in a private online dive diary across multiple AI coding harnesses (**OpenClaw**, **Codex**, **Claude Code**, and **Antigravity / Gemini**).

By Maria Sukhareva, [AI Realist](https://airealist.org) · [Newsletter on Substack](https://msukhareva.substack.com) · [LinkedIn](https://www.linkedin.com/in/msukhareva)

## What You Need

A diary with video uses **two storage places**, each on your own account:

| What | Where it is kept |
|---|---|
| **Full, original videos** | Your own file storage, such as Google Drive, Dropbox, or OneDrive |
| **Short cut-out clips, photos, and the diary itself** | Your own Cloudflare account |

Every clip shows its minute and links to the full video. If you do not have one of these accounts, the setup prompt below makes your agent guide you through it. Without video, Cloudflare is enough, and you can try the diary on your own computer without either.

You also need `git`, Node.js with `npm`, and, for cutting videos, `ffmpeg` and Python 3.

## Installation Prompts

Copy a prompt and paste it into your coding agent. The prompts do not prescribe the steps: every agent installs skills and connects services in its own way, so yours checks the current official documentation and guides you.

### 1. Install the skill

```text
Install the dive-diary skill from https://github.com/ktoetotam/dive-diary-template for me.
Check your own current official documentation for how you install skills, and choose the way that suits you best.
Read the skill first and tell me briefly what it does and how you will install it. Wait for my OK, and do not overwrite anything without asking.
Afterwards, check that you can use the skill and tell me if I need to restart.
```

### 2. Set up your diary and both storage places

```text
Use the dive-diary skill to set up my own private dive diary.
First explain the two storage places I need: my own file storage for the full videos, and Cloudflare for the short cut-out clips and the diary. Ask me which of them I already have.
For each one I am missing, guide me through creating it. For each one I have, guide me through connecting it to you.
Look up the current official documentation for you, for Cloudflare, and for my video storage. Do not rely on memory. Choose the simplest way that works with you, and give me the links.
Go one step at a time, tell me about costs and limits before I sign up, and ask before you create anything in the cloud.
Keep the diary private and never show keys or passwords in the chat.
At the end, check that both places work and tell me what is stored where.
```

### 3. Try it on your own computer first (optional)

```text
Use the dive-diary skill to set up a private, blank dive diary on this computer only. Do not create anything in the cloud.
Follow the setup guide in the skill's repository, run its checks, and give me the address to open.
```

### 4. Log your first dive

Attach photos of your dive computer or logbook page if you have them:

```text
Log today's dive in my dive diary: <site>, <maximum depth>, <dive time>, <water temperature>, <visibility>.
I saw <animals>. Leave out anything you do not know, and ask me instead of guessing.
```

### 5. Turn your raw videos into clips

```text
Use the dive-diary skill to go through my dive videos in <folder>. Cut out the animals and people, and leave out the empty sand.
Upload only the short clips to my diary, each with its minute and a link to the full video in my storage. Show me the clips before you upload them.
```

## Structure

- [skills/dive-diary/SKILL.md](skills/dive-diary/SKILL.md) — Single canonical portable skill definition (covers both setting up a fresh diary and logging/updating dives).
- [skills/dive-diary/scripts/highlights.py](skills/dive-diary/scripts/highlights.py) — Turns raw dive videos into short clips of the animals and people, tagged with their minute and linked to the full video (needs `ffmpeg`). The diary app accepts videos up to 25 MB.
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

If you prefer to install it by hand, the included script covers four harnesses.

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
