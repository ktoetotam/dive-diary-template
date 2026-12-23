#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SKILL_SRC="${REPO_ROOT}/skills/dive-diary"

TARGET=""
MODE="symlink"
DRY_RUN=0
CUSTOM_DEST=""

usage() {
  cat <<'EOF'
Usage: install.sh --target <openclaw|codex|claude-code|antigravity|all> [options]

Options:
  --target <name>   Harness to install into (required unless --dest is set)
  --dest <path>     Install directly into a custom skills parent directory
  --copy            Copy files instead of symlinking
  --dry-run         Print planned actions without modifying the filesystem
  -h, --help        Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target)
      TARGET="${2:-}"
      shift 2
      ;;
    --dest)
      CUSTOM_DEST="${2:-}"
      shift 2
      ;;
    --copy)
      MODE="copy"
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ ! -f "${SKILL_SRC}/SKILL.md" ]]; then
  echo "Error: canonical SKILL.md not found at ${SKILL_SRC}/SKILL.md" >&2
  exit 1
fi

install_one() {
  local label="$1"
  local parent_dir="$2"
  local dest="${parent_dir}/dive-diary"

  if [[ "${DRY_RUN}" -eq 1 ]]; then
    echo "[dry-run] (${label}) ${MODE}: ${SKILL_SRC} -> ${dest}"
    return 0
  fi

  mkdir -p "${parent_dir}"
  if [[ -e "${dest}" || -L "${dest}" ]]; then
    echo "Refusing to overwrite existing path: ${dest}" >&2
    return 1
  fi

  if [[ "${MODE}" == "symlink" ]]; then
    ln -s "${SKILL_SRC}" "${dest}"
  else
    cp -R "${SKILL_SRC}" "${dest}"
  fi
  echo "Installed (${label}) via ${MODE}: ${dest}"
}

if [[ -n "${CUSTOM_DEST}" ]]; then
  install_one "custom" "${CUSTOM_DEST}"
  exit 0
fi

if [[ -z "${TARGET}" ]]; then
  echo "Error: --target or --dest is required." >&2
  usage >&2
  exit 2
fi

case "${TARGET}" in
  openclaw)
    install_one "openclaw" "${HOME}/.openclaw/skills"
    ;;
  codex)
    install_one "codex" "${HOME}/.codex/skills"
    ;;
  claude-code)
    install_one "claude-code" "${HOME}/.claude/skills"
    ;;
  antigravity)
    install_one "antigravity" "${HOME}/.agents/skills"
    ;;
  all)
    install_one "openclaw" "${HOME}/.openclaw/skills"
    install_one "codex" "${HOME}/.codex/skills"
    install_one "claude-code" "${HOME}/.claude/skills"
    install_one "antigravity" "${HOME}/.agents/skills"
    ;;
  *)
    echo "Unknown target: ${TARGET}" >&2
    usage >&2
    exit 2
    ;;
esac
