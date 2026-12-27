import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILL_MD = REPO_ROOT / "skills" / "dive-diary" / "SKILL.md"
INSTALL_SH = REPO_ROOT / "scripts" / "install.sh"
FIXTURE_PATH = REPO_ROOT / "tests" / "fixtures" / "mock_diary.json"


class MockDiaryClient:
    """Offline mock enforcing the dive-diary skill invariants."""

    def __init__(self, state):
        self.state = json.loads(json.dumps(state))
        self.overview_called = False

    def diary_overview(self):
        self.overview_called = True
        return {
            "last_ref": self.state["dives"][-1]["ref"] if self.state["dives"] else None,
            "sites": [s["name"] for s in self.state["sites"]],
            "buddies": list(self.state["buddies"]),
            "refs": [d["ref"] for d in self.state["dives"]],
        }

    def log_dive(self, entry):
        if not self.overview_called:
            raise RuntimeError("Must call diary_overview before writing")
        if "date" not in entry or not entry["date"]:
            raise ValueError("date is required")

        ref = str(entry["ref"])
        for existing in self.state["dives"]:
            if existing["ref"] == ref:
                if (
                    existing["date"] == entry["date"]
                    and existing.get("site") == entry.get("site")
                    and existing.get("max_depth_m") == entry.get("max_depth_m")
                ):
                    return {"status": "duplicate_skipped", "ref": ref}
                raise ValueError(f"Conflict on dive {ref}: refusing to overwrite")

        persisted = {
            "ref": ref,
            "date": entry["date"],
            "shared": False,
            "media": [],
        }
        for key in ("site", "max_depth_m", "duration_min", "buddy", "notes", "species_seen", "extra"):
            if key in entry and entry[key] is not None:
                persisted[key] = entry[key]

        self.state["dives"].append(persisted)
        return {"status": "created", "ref": ref}

    def attach_media(self, ref, *, role, sanitized, cover=False):
        document_roles = {"dive-computer", "card", "boat", "logbook"}
        if role in document_roles and not sanitized:
            raise ValueError("Document photos must be cropped/sanitized before upload")
        if role in document_roles and cover:
            raise ValueError("Document photos cannot be set as cover")
        for dive in self.state["dives"]:
            if dive["ref"] == str(ref):
                dive["media"].append({"role": role, "sanitized": sanitized, "cover": cover})
                return {"status": "attached"}
        raise KeyError(f"Dive {ref} not found")

    def get_dive(self, ref):
        for dive in self.state["dives"]:
            if dive["ref"] == str(ref):
                return dive
        raise KeyError(f"Dive {ref} not found")


class TestSkillDefinition(unittest.TestCase):
    def test_frontmatter_and_invariants(self):
        text = SKILL_MD.read_text(encoding="utf-8")
        self.assertTrue(text.startswith("---\n"))
        self.assertIn("name: dive-diary\n", text)
        self.assertRegex(text, r"description:\s+.+")

        required_phrases = [
            "diary_overview",
            "Exact original dive numbers",
            "Deduplicate",
            "No overwrite of conflicting entries",
            "No guessing uncertain fields",
            "Private by default",
            "crop out or redact",
            "Verify persisted writes and privacy",
            "DIVE_DIARY_URL",
            "DIVE_DIARY_TOKEN",
            "Setting Up a New Diary",
            "PUBLIC_READ",
            "SEED_SAMPLES",
            "explicit owner approval",
        ]
        for phrase in required_phrases:
            self.assertIn(phrase, text, f"Missing required invariant: {phrase}")

    def test_setup_explains_both_storage_places_and_defers_to_official_docs(self):
        for name in ("README.md", "docs/setup.md", "skills/dive-diary/SKILL.md"):
            text = (REPO_ROOT / name).read_text(encoding="utf-8").lower()
            for phrase in ("full, original videos", "short cut-out clips", "cloudflare", "official documentation", "google drive"):
                self.assertIn(phrase, text, f"{phrase!r} missing in {name}")

    def test_repo_hygiene_no_secrets_or_personal_data(self):
        forbidden_patterns = [
            r"/Users/[A-Za-z0-9._-]+",
            r"\.fritz\.box",
            r"gho_[A-Za-z0-9_]+",
            r"ghp_[A-Za-z0-9_]+",
            r"github_pat_[A-Za-z0-9_]+",
            r"Bearer\s+[A-Za-z0-9._-]{16,}",
            r"X-Amz-Signature=",
        ]
        skip_dirs = {".git", "node_modules", ".wrangler"}
        for path in REPO_ROOT.rglob("*"):
            if any(part in skip_dirs for part in path.parts) or path.is_dir() or path == Path(__file__).resolve():
                continue
            content = path.read_text(encoding="utf-8", errors="ignore")
            for pattern in forbidden_patterns:
                self.assertIsNone(
                    re.search(pattern, content),
                    f"Forbidden pattern {pattern!r} found in {path.relative_to(REPO_ROOT)}",
                )
        # Ensure wrangler.jsonc does not contain a real D1 UUID
        wrangler_text = (REPO_ROOT / "starter" / "wrangler.jsonc").read_text(encoding="utf-8")
        self.assertIsNone(
            re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", wrangler_text, re.I),
            "starter/wrangler.jsonc must not contain a real D1 database UUID",
        )

    def test_starter_defaults_are_private_blank_and_clean(self):
        starter = REPO_ROOT / "starter"
        self.assertTrue((starter / "package.json").is_file())
        self.assertTrue((starter / "wrangler.jsonc").is_file())
        self.assertTrue((starter / ".dev.vars.example").is_file())
        self.assertFalse((starter / ".dev.vars").exists())
        self.assertFalse((starter / ".dive-diary-key").exists())
        self.assertFalse((starter / ".git").exists())

        wrangler_text = (starter / "wrangler.jsonc").read_text(encoding="utf-8")
        self.assertIn('"PUBLIC_READ": "0"', wrangler_text)
        self.assertIn('"SEED_SAMPLES": "0"', wrangler_text)
        self.assertIn('"GOOGLE_CLIENT_ID": ""', wrangler_text)
        self.assertIn('"REPLACE_WITH_YOUR_D1_DATABASE_ID"', wrangler_text)

        service_text = (starter / "src" / "service.ts").read_text(encoding="utf-8")
        self.assertIn('env.SEED_SAMPLES === "1"', service_text)

    def test_authorization_recipe_documented(self):
        setup_doc = (REPO_ROOT / "docs" / "setup.md").read_text(encoding="utf-8")
        required_setup_phrases = [
            "Step-by-Step Authorization Recipe",
            "wrangler login",
            "wrangler whoami",
            "Authorized JavaScript origins",
            "OWNER_EMAILS",
            "VIEWER_EMAILS",
            "GOOGLE_CLIENT_ID",
            "openssl rand -hex 32",
            "chmod 600",
            "/api/admin/signin-link",
            "Secret Rotation",
        ]
        for phrase in required_setup_phrases:
            self.assertIn(phrase, setup_doc, f"Missing authorization recipe detail in docs/setup.md: {phrase}")

        skill_text = SKILL_MD.read_text(encoding="utf-8")
        for phrase in ("wrangler whoami", "GOOGLE_CLIENT_ID", "OWNER_EMAILS", "/api/admin/signin-link"):
            self.assertIn(phrase, skill_text, f"Missing authorization detail in SKILL.md: {phrase}")


class TestMockDiaryWorkflow(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        self.client = MockDiaryClient(self.fixture)

    def test_requires_overview_first(self):
        with self.assertRaises(RuntimeError):
            self.client.log_dive({"ref": "43", "date": "2026-01-12"})

    def test_preserves_dive_numbers_dedupes_and_blocks_conflicts(self):
        overview = self.client.diary_overview()
        self.assertEqual(overview["refs"], ["41", "42"])

        # Duplicate is skipped cleanly
        dup = self.client.log_dive({
            "ref": "42",
            "date": "2026-01-11",
            "site": "Blue Coral Wall",
            "max_depth_m": 21.0,
        })
        self.assertEqual(dup["status"], "duplicate_skipped")

        # Conflicting entry on existing dive number is rejected
        with self.assertRaises(ValueError):
            self.client.log_dive({
                "ref": "42",
                "date": "2026-01-11",
                "site": "Different Reef",
                "max_depth_m": 15.0,
            })

        # New dive omits uncertain fields and verifies persistence + privacy
        created = self.client.log_dive({
            "ref": "43",
            "date": "2026-01-12",
            "site": "Blue Coral Wall",
        })
        self.assertEqual(created["status"], "created")

        persisted = self.client.get_dive("43")
        self.assertEqual(persisted["ref"], "43")
        self.assertNotIn("max_depth_m", persisted)
        self.assertFalse(persisted["shared"])
        self.assertEqual([d["ref"] for d in self.client.state["dives"]], ["41", "42", "43"])

    def test_sanitized_private_media_rules(self):
        self.client.diary_overview()
        with self.assertRaises(ValueError):
            self.client.attach_media("42", role="logbook", sanitized=False)
        with self.assertRaises(ValueError):
            self.client.attach_media("42", role="dive-computer", sanitized=True, cover=True)

        res = self.client.attach_media("42", role="logbook", sanitized=True, cover=False)
        self.assertEqual(res["status"], "attached")
        self.assertEqual(len(self.client.get_dive("42")["media"]), 1)


class TestInstaller(unittest.TestCase):
    def test_dry_run_all_harnesses(self):
        proc = subprocess.run(
            ["bash", str(INSTALL_SH), "--dry-run", "--target", "all"],
            capture_output=True,
            text=True,
            check=True,
        )
        for harness in ("openclaw", "codex", "claude-code", "antigravity"):
            self.assertIn(f"({harness})", proc.stdout)

    def test_install_symlink_and_copy_in_isolated_tempdir(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest_symlink = Path(tmp) / "symlink_skills"
            subprocess.run(
                ["bash", str(INSTALL_SH), "--dest", str(dest_symlink)],
                capture_output=True,
                text=True,
                check=True,
            )
            installed = dest_symlink / "dive-diary"
            self.assertTrue(installed.is_symlink())
            self.assertTrue((installed / "SKILL.md").is_file())

            # Refuses to overwrite existing install
            again = subprocess.run(
                ["bash", str(INSTALL_SH), "--dest", str(dest_symlink)],
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(again.returncode, 0)

            dest_copy = Path(tmp) / "copy_skills"
            subprocess.run(
                ["bash", str(INSTALL_SH), "--dest", str(dest_copy), "--copy"],
                capture_output=True,
                text=True,
                check=True,
            )
            copied = dest_copy / "dive-diary"
            self.assertFalse(copied.is_symlink())
            self.assertTrue((copied / "SKILL.md").is_file())


if __name__ == "__main__":
    unittest.main()
