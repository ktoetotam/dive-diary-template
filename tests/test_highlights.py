import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "skills" / "dive-diary" / "scripts" / "highlights.py"
spec = importlib.util.spec_from_file_location("highlights", SCRIPT)
hl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hl)


class TestWindows(unittest.TestCase):
    def test_times(self):
        self.assertEqual(hl.seconds("1:02:03"), 3723)
        self.assertEqual(hl.seconds("1:23.5"), 83.5)
        self.assertEqual((hl.clock(83.9), hl.clock(3723)), ("1:23", "1:02:03"))

    def test_padding_stays_inside_the_video(self):
        w = hl.merge_windows([{"start": 1, "end": 9, "what": "Shark"}], 1.5, 10)
        self.assertEqual((w[0]["start"], w[0]["end"]), (0, 10))

    def test_same_subject_joins(self):
        w = hl.merge_windows([{"start": 5, "end": 8, "what": "Ray"}, {"start": 10, "end": 12, "what": "Ray"}], 1.5, 60)
        self.assertEqual([(x["start"], x["end"]) for x in w], [(3.5, 13.5)])

    def test_different_subjects_split_without_repeating_footage(self):
        w = hl.merge_windows([{"start": 49, "end": 54, "what": "Hammerhead"}, {"start": 40, "end": 47, "what": "Ray"}], 1.5, 60)
        self.assertEqual([(x["start"], x["end"]) for x in w], [(38.5, 48), (48, 55.5)])

    def test_overlapping_subjects_keep_both_names(self):
        w = hl.merge_windows([{"start": 5, "end": 12, "what": "Ray"}, {"start": 8, "end": 10, "what": "Diver"}], 1, 60)
        self.assertEqual([(x["start"], x["end"], x["what"]) for x in w], [(4, 13, ["Ray", "Diver"])])

    def test_rejects_times_outside_the_video(self):
        with self.assertRaises(SystemExit):
            hl.merge_windows([{"start": 70, "end": 72, "what": "Ray"}], 1, 60)


class TestLinks(unittest.TestCase):
    LINKS = [{"name": "A.MOV", "size": 100, "url": "https://x/a"}, {"name": "B.MOV", "size": 50, "url": "https://x/b"}]

    def test_only_a_complete_copy_is_linked(self):
        self.assertEqual(hl.match_link("a.mov", 100, self.LINKS)[0], "https://x/a")
        self.assertEqual(hl.match_link("renamed.mov", 100, self.LINKS)[0], "https://x/a")
        self.assertIsNone(hl.match_link("B.MOV", 999, self.LINKS)[0])
        self.assertIn("still uploading", hl.match_link("B.MOV", 999, self.LINKS)[1])
        self.assertIsNone(hl.match_link("C.MOV", 7, self.LINKS)[0])


class TestAudio(unittest.TestCase):
    def test_skips_spatial_audio_ffmpeg_cannot_decode(self):
        video = {"index": 0, "codec_type": "video", "codec_name": "hevc"}
        spatial = {"index": 1, "codec_type": "audio"}
        stereo = {"index": 2, "codec_type": "audio", "codec_name": "aac"}
        self.assertEqual(hl.usable_audio([video, spatial, stereo]), 2)
        self.assertEqual(hl.usable_audio([video, {**spatial, "codec_name": "unknown"}, stereo]), 2)
        self.assertIsNone(hl.usable_audio([video, spatial]))
        self.assertIsNone(hl.usable_audio([video]))


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg not installed")
class TestVideo(unittest.TestCase):
    def test_scan_cut_and_link(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            raw = tmp / "DIVE 1.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=25",
                            "-metadata", "location=+04.1755+073.5093/", "-pix_fmt", "yuv420p", str(raw)], check=True)
            before = raw.read_bytes()

            def tool(*args):
                return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True, check=True).stdout

            tool("scan", tmp, "--out", tmp / "scan")
            video = json.loads((tmp / "scan" / "index.json").read_text())["videos"][0]
            self.assertEqual((video["every"], len(video["sheets"])), (1.0, 2))

            (tmp / "plan.json").write_text(json.dumps({"clips": [{"source": str(raw), "start": "0:10", "end": "0:12", "what": "Turtle"}]}))
            (tmp / "none.json").write_text("[]")
            self.assertIn("NO FULL-VIDEO LINK", tool("cut", tmp / "plan.json", "--links", tmp / "none.json", "--out", tmp / "clips"))
            manifest = tmp / "clips" / "manifest.json"
            clip = json.loads(manifest.read_text())["clips"][0]
            self.assertEqual((clip["source_start"], clip["source_end"], clip["minute"]), (8.5, 13.5, "0:08-0:13"))
            meta = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:format_tags", "-of", "json", clip["file"]],
                                             capture_output=True, text=True, check=True).stdout)["format"]
            self.assertAlmostEqual(float(meta["duration"]), 5, delta=0.2)
            self.assertNotIn("location", meta["tags"])
            self.assertTrue(Path(clip["poster"]).is_file())

            (tmp / "links.json").write_text(json.dumps({"files": [{"title": "DIVE 1.mp4", "fileSize": str(raw.stat().st_size), "viewUrl": "https://x/full"}]}))
            tool("link", manifest, "--links", tmp / "links.json")
            self.assertEqual(json.loads(manifest.read_text())["clips"][0]["source_url"], "https://x/full")
            self.assertEqual(raw.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
