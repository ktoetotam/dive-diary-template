# Dive Diary Agent Skill

A standalone, portable Agent Skill for logging, updating, and verifying dives in a private online dive diary across multiple AI coding harnesses (**OpenClaw**, **Codex**, **Claude Code**, and **Antigravity / Gemini**).

By Maria Sukhareva, [AI Realist](https://airealist.org) · [Newsletter on Substack](https://msukhareva.substack.com) · [LinkedIn](https://www.linkedin.com/in/msukhareva)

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

## Quick Start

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
