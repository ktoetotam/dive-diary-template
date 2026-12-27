# Harness Discovery & Installation Matrix

The canonical skill lives at `skills/dive-diary/SKILL.md`. Each harness discovers Agent Skills from its own directory.

> **Agents:** these paths were checked when this file was written. Look up the current official documentation of your own harness first, and follow it if it differs.

## Coverage Status (Validated vs. Documented-Only)

| Harness | Discovery Path (User Scope) | Workspace Scope | Status | Notes |
|---|---|---|---|---|
| **OpenClaw** | `~/.openclaw/skills/dive-diary/SKILL.md` | `~/.openclaw/workspace/skills/dive-diary/SKILL.md` | **Validated (dir structure)** | Both `~/.openclaw/skills` and `~/.openclaw/workspace/skills` exist on the reference machine; live install intentionally skipped. |
| **Codex** | `~/.codex/skills/dive-diary/SKILL.md` | `.agents/skills/dive-diary/SKILL.md` | **Validated (dir structure)** | `~/.codex/skills` and `~/.agents/skills` exist on the reference machine; live install intentionally skipped. |
| **Claude Code** | `~/.claude/skills/dive-diary/SKILL.md` | `.claude/skills/dive-diary/SKILL.md` | **Validated (dir structure)** | `~/.claude/skills` exists on the reference machine; live install intentionally skipped. |
| **Antigravity / Gemini** | `~/.gemini/config/skills/dive-diary/SKILL.md` (global) and `~/.agents/skills/dive-diary/SKILL.md` (shared) | `.agents/skills/dive-diary/SKILL.md` | **Validated (docs + `~/.agents/skills`) / Documented-only (`~/.gemini/config/skills`)** | Confirmed via built-in `agy-customizations` guide; `~/.agents/skills` exists, while `~/.gemini/config/skills` is created on demand. |

> **Note**: "Validated (dir structure)" means the parent harness skill directory was verified on the local machine and `scripts/install.sh` was tested end-to-end against isolated temporary directories. No live harness configuration was modified during repo creation.

## Manual Installation

Symlink (recommended so `git pull` updates all harnesses):

```bash
ln -s /path/to/dive-diary-skill/skills/dive-diary ~/.openclaw/skills/dive-diary
ln -s /path/to/dive-diary-skill/skills/dive-diary ~/.codex/skills/dive-diary
ln -s /path/to/dive-diary-skill/skills/dive-diary ~/.claude/skills/dive-diary
ln -s /path/to/dive-diary-skill/skills/dive-diary ~/.agents/skills/dive-diary
```

Or use `./scripts/install.sh --dry-run --target all` to preview before applying.
