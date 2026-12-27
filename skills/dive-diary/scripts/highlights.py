#!/usr/bin/env python3
"""Turn raw dive videos into short highlight clips for the dive diary.

  scan    raw videos -> contact sheets with the video time stamped on every frame
  cut     plan.json  -> small MP4 clips + posters + manifest.json
  link    fill in full-video links in a manifest (for videos still uploading at cut time)
  upload  put the clips (never the raw videos) on a dive

Needs ffmpeg/ffprobe and the Python standard library. Raw videos are only read.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".mts", ".insv"}
COLS, ROWS = 4, 5
PAD_MIN, PAD_MAX, PAD_DEFAULT = 1.0, 2.0, 1.5
MAX_MB = 20
FONTS = [
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "C:/Windows/Fonts/arial.ttf",
]


def run(cmd):
    p = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, stdin=subprocess.DEVNULL)
    if p.returncode:
        raise RuntimeError(f"{cmd[0]} failed: {p.stderr.strip()[-600:]}")
    return p.stdout


def seconds(value):
    """12.5, "12.5", "1:23" or "1:02:03" -> seconds."""
    if isinstance(value, (int, float)):
        return float(value)
    total = 0.0
    for part in str(value).split(":"):
        total = total * 60 + float(part)
    return total


def clock(sec):
    s = int(sec)
    return f"{s // 3600}:{s // 60 % 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def probe(path):
    d = json.loads(run(["ffprobe", "-v", "error", "-show_entries",
                        "format=duration:stream=index,codec_type,codec_name,color_transfer", "-of", "json", path]))
    video = [s for s in d.get("streams", []) if s.get("codec_type") == "video"]
    if not video:
        raise RuntimeError("no video stream")
    return {"duration": float(d["format"]["duration"]), "transfer": video[0].get("color_transfer", ""),
            "audio": usable_audio(d["streams"])}


def usable_audio(streams):
    """iPhones may store a spatial audio track that ffmpeg cannot decode before the normal stereo one."""
    return next((s["index"] for s in streams if s.get("codec_type") == "audio"
                 and s.get("codec_name", "unknown") not in ("unknown", "none", "apac")), None)


def color_filters(transfer):
    """Phones record HDR; without tone mapping the clips look washed out."""
    if transfer not in ("arib-std-b67", "smpte2084"):
        return ["format=yuv420p"]
    if " zscale " not in run(["ffmpeg", "-hide_banner", "-filters"]):
        print("warning: this ffmpeg has no zscale filter; HDR colours may look flat", file=sys.stderr)
        return ["format=yuv420p"]
    return ["zscale=t=linear:npl=203", "format=gbrpf32le", "zscale=p=bt709", "tonemap=hable:desat=0",
            "zscale=t=bt709:m=bt709:r=tv", "format=yuv420p"]


def find_videos(paths):
    out = []
    for p in map(Path, paths):
        if p.is_dir():
            out += [f for f in sorted(p.rglob("*")) if f.suffix.lower() in VIDEO_EXT and not f.name.startswith("._")]
        elif p.is_file():
            out.append(p)
        else:
            raise SystemExit(f"not found: {p}")
    return list(dict.fromkeys(f.resolve() for f in out))


# ---------------------------------------------------------------- scan

def scan_one(i, src, out, every):
    info = probe(src)
    step = every or (1.0 if info["duration"] <= 600 else 2.0)
    font = next((f for f in FONTS if Path(f).exists()), None)
    stamp = (f"fontfile={font}:" if font else "") + (
        r"text='%{pts\:hms}':x=6:y=6:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.7")
    folder = out / f"{i:03d}-{re.sub(r'[^A-Za-z0-9_-]+', '-', src.stem)}"
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("sheet-*.jpg"):
        old.unlink()
    # select keeps the real timestamp of each frame; the fps filter would shift it.
    pick = f"select='isnan(prev_selected_t)+gte(t-prev_selected_t,{step}-0.001)'"
    vf = [pick, "scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2",
          f"drawtext={stamp}", "format=yuvj420p", f"tile={COLS}x{ROWS}"]
    run(["ffmpeg", "-v", "error", "-y", "-i", src, "-an", "-sn", "-dn", "-vf", ",".join(vf),
         "-fps_mode", "passthrough", "-q:v", "4", folder / "sheet-%03d.jpg"])
    return {"source": str(src), "size": src.stat().st_size, "duration": round(info["duration"], 2),
            "every": step, "sheets": [str(f) for f in sorted(folder.glob("sheet-*.jpg"))]}


def cmd_scan(a):
    out = Path(a.out)
    videos = find_videos(a.paths)
    if not videos:
        raise SystemExit("no videos found")
    index, failed = [], []

    def job(item):
        try:
            return scan_one(item[0], item[1], out, a.every)
        except Exception as e:  # one unreadable file must not hide the rest
            return {"source": str(item[1]), "error": str(e)}

    with ThreadPoolExecutor(a.jobs) as pool:
        for r in pool.map(job, enumerate(videos, 1)):
            (failed if "error" in r else index).append(r)
            print(f"{Path(r['source']).name}: " + (r.get("error") or f"{clock(r['duration'])}, {len(r['sheets'])} sheet(s)"), flush=True)
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.json").write_text(json.dumps({"videos": index, "failed": failed}, indent=2))
    print(f"index: {out / 'index.json'}")
    return 1 if failed else 0


# ---------------------------------------------------------------- full-video links

def load_links(path):
    """Accepts [{name,size,url}] or a Google Drive listing ({files:[{title,fileSize,viewUrl}]})."""
    if not path:
        return []
    d = json.loads(Path(path).read_text())
    return [{"name": f.get("name") or f.get("title") or "", "size": int(f.get("size") or f.get("fileSize") or 0),
             "url": f.get("url") or f.get("viewUrl") or f.get("webViewLink")}
            for f in (d.get("files", []) if isinstance(d, dict) else d)]


def match_link(name, size, links):
    """Same byte size is the proof that the online copy is the full, finished original."""
    same = [x for x in links if x["size"] == size and x["url"]]
    named = [x for x in same if x["name"].lower() == name.lower()]
    if named or len(same) == 1:
        return (named or same)[0]["url"], "ok"
    if any(x["name"].lower() == name.lower() for x in links):
        return None, "online copy has a different size (still uploading, or another version)"
    return None, "not online yet"


def apply_links(clips, links):
    for c in clips:
        if not c.get("source_url"):
            c["source_url"], c["link_status"] = match_link(c["source_name"], c["source_size"], links)


def report_links(clips):
    for name, status in sorted({(c["source_name"], c["link_status"]) for c in clips if not c.get("source_url")}):
        print(f"NO FULL-VIDEO LINK for {name}: {status}")


# ---------------------------------------------------------------- cut

def merge_windows(items, pad, duration):
    """Pad each moment. Overlapping moments, or the same subject coming straight back, become one clip;
    different subjects close together stay separate and share the gap, so no footage repeats."""
    out = []
    for it in sorted(items, key=lambda x: seconds(x["start"])):
        start, end = seconds(it["start"]), seconds(it.get("end", it["start"]))
        if end < start or start > duration:
            raise SystemExit(f"bad times {it['start']}-{it.get('end')} (video is {clock(duration)} long)")
        lo, hi = max(0.0, start - pad), min(duration, end + pad)
        last = out[-1] if out else None
        same = last and (it["what"] in last["what"] or (it.get("species") and it["species"] == last["species"]))
        if last and lo <= last["end"] and (same or start <= last["raw_end"]):
            last["end"], last["raw_end"] = max(last["end"], hi), max(last["raw_end"], end)
            if it["what"] not in last["what"]:
                last["what"].append(it["what"])
            last["species"] = last["species"] or it.get("species")
        else:
            if last and lo < last["end"]:
                last["end"] = lo = (last["raw_end"] + start) / 2
            out.append({"start": lo, "end": hi, "raw_end": end, "what": [it["what"]], "species": it.get("species")})
    return out


def encode(src, w, info, dest, max_mb, height):
    length = w["end"] - w["start"]
    # Cap the bitrate so that even the longest clip fits the size limit.
    rate = min(5000, int(max_mb * 8000 * 0.9 / length) - 128)
    if rate < 600:
        raise SystemExit(f"{src.name} {clock(w['start'])}-{clock(w['end'])} is too long for a {max_mb} MB clip; split it")
    scale = f"scale='if(gte(iw,ih),-2,min({height},iw))':'if(gte(iw,ih),min({height},ih),-2)'"
    vf = ",".join([scale, *color_filters(info["transfer"])])
    sound = ["-map", f"0:{info['audio']}"] if info["audio"] is not None else []
    # -map_metadata -1 drops GPS position and device details.
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{w['start']:.3f}", "-i", src, "-t", f"{length:.3f}",
         "-map", "0:v:0", *sound, "-map_metadata", "-1", "-map_chapters", "-1", "-vf", vf, "-fpsmax", "30",
         "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-maxrate", f"{rate}k", "-bufsize", f"{rate * 2}k",
         "-c:a", "aac", "-ac", "2", "-b:a", "96k", "-movflags", "+faststart", dest])
    poster = dest.with_suffix(".jpg")
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{length / 2:.3f}", "-i", dest, "-frames:v", "1",
         "-vf", "scale=640:-2", "-q:v", "4", poster])
    size = dest.stat().st_size
    if size > max_mb * 1_000_000:
        dest.unlink()
        raise SystemExit(f"{dest.name} came out over {max_mb} MB; use a lower --height or split it")
    return poster, size


def cmd_cut(a):
    if not PAD_MIN <= a.pad <= PAD_MAX:
        raise SystemExit("--pad must be between 1 and 2 seconds")
    plan, out = json.loads(Path(a.plan).read_text()), Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    by_src = {}
    for c in plan["clips"]:
        by_src.setdefault(Path(c["source"]).resolve(), []).append(c)
    clips, used = [], set()
    for src, items in by_src.items():
        info = probe(src)
        for w in merge_windows(items, a.pad, info["duration"]):
            base = f"{re.sub(r'[^a-z0-9]+', '-', src.stem.lower()).strip('-')}-at-{clock(w['start']).replace(':', 'm', 1).replace(':', '-')}s"
            name, n = base, 2
            while name in used:
                name, n = f"{base}-{n}", n + 1
            used.add(name)
            dest = out / f"{name}.mp4"
            poster, size = encode(src, w, info, dest, a.max_mb, a.height)
            clips.append({"file": str(dest.resolve()), "poster": str(poster.resolve()), "size": size,
                          "caption": ", ".join(w["what"]), "species": w["species"],
                          "source_name": src.name, "source_size": src.stat().st_size,
                          "source_start": round(w["start"], 1), "source_end": round(w["end"], 1),
                          "minute": f"{clock(w['start'])}-{clock(w['end'])}", "source_url": None})
            print(f"{dest.name}  {clips[-1]['minute']}  {size / 1e6:.1f} MB  {clips[-1]['caption']}", flush=True)
    apply_links(clips, load_links(a.links))
    report_links(clips)
    (out / "manifest.json").write_text(json.dumps({"clips": clips}, indent=2, ensure_ascii=False))
    print(f"manifest: {out / 'manifest.json'}")


def cmd_link(a):
    m = json.loads(Path(a.manifest).read_text())
    apply_links(m["clips"], load_links(a.links))
    report_links(m["clips"])
    Path(a.manifest).write_text(json.dumps(m, indent=2, ensure_ascii=False))
    print(f"{sum(bool(c['source_url']) for c in m['clips'])}/{len(m['clips'])} clips linked to their full video")


# ---------------------------------------------------------------- upload

def api(method, path, body=None, ctype="application/json"):
    base = os.environ.get("DIVE_DIARY_URL", "").rstrip("/")
    token = os.environ.get("DIVE_DIARY_TOKEN", "")
    key_file = os.environ.get("DIVE_DIARY_KEY_FILE")
    if not token and key_file:
        token = Path(key_file).expanduser().read_text().strip()
    if not base or not token:
        raise SystemExit("set DIVE_DIARY_URL and DIVE_DIARY_TOKEN (or DIVE_DIARY_KEY_FILE)")
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=body, method=method, headers={
        "Authorization": f"Bearer {token}", "Content-Type": ctype, "User-Agent": "dive-diary-skill"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path.split('?')[0]} -> {e.code}: {e.read().decode(errors='replace')[:300]}")


def text_caption(c):
    """For diaries whose app predates source links: keep minute and link readable in the caption."""
    return f"{c['caption']} · {c['minute']} of {c['source_name']}" + (f" · Full video: {c['source_url']}" if c["source_url"] else "")


def cmd_upload(a):
    clips = json.loads(Path(a.manifest).read_text())["clips"]
    for c in clips:
        if Path(c["file"]).stat().st_size > a.max_mb * 1_000_000:
            raise SystemExit(f"{c['file']} is over {a.max_mb} MB; only small clips go to the diary")
    ref = urllib.parse.quote(a.dive, safe="")
    have = api("GET", f"/api/dives/{ref}").get("media", [])
    for c in clips:
        name = Path(c["file"]).name
        old = next((m for m in have if (m.get("download") or "").split("?")[0].endswith("-" + name)), None)
        source = {k: c[k] for k in ("source_url", "source_start", "source_end") if c[k] is not None}
        if old:
            m, verb = old, "already there"
            if c["source_url"] and old.get("source_url") != c["source_url"]:
                m, verb = api("PATCH", f"/api/media/{old['id']}", source), "link updated"
        else:
            q = {"filename": name, "caption": c["caption"], "kind": "video", **source}
            if c["species"]:
                q["species"] = c["species"]
            m = api("PUT", f"/api/dives/{ref}/media?{urllib.parse.urlencode(q)}", Path(c["file"]).read_bytes(), "video/mp4")
            api("PUT", f"/api/media/{m['id']}/thumb", Path(c["poster"]).read_bytes(), "image/jpeg")
            verb = "uploaded"
            saved = (m.get("species") or {}).get("common")
            if c["species"] and saved and saved.lower() != c["species"].lower():
                verb += f"; CHECK SPECIES: the diary filed \"{c['species']}\" as \"{saved}\""
        if "source_start" not in m and m.get("caption") != text_caption(c):
            api("PATCH", f"/api/media/{m['id']}", {"caption": text_caption(c)})
            verb += " (older diary app: minute and link written in the caption)"
        print(f"{name}: {verb}, media {m['id']}", flush=True)
    report_links(clips)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan")
    s.add_argument("paths", nargs="+")
    s.add_argument("--out", required=True)
    s.add_argument("--every", type=float, help="seconds between frames (default 1; 2 for videos over 10 minutes)")
    s.add_argument("--jobs", type=int, default=2)
    s.set_defaults(fn=cmd_scan)
    c = sub.add_parser("cut")
    c.add_argument("plan")
    c.add_argument("--out", required=True)
    c.add_argument("--links")
    c.add_argument("--pad", type=float, default=PAD_DEFAULT, help="seconds kept before and after each moment, 1-2")
    c.add_argument("--max-mb", type=float, default=MAX_MB)
    c.add_argument("--height", type=int, default=720)
    c.set_defaults(fn=cmd_cut)
    k = sub.add_parser("link")
    k.add_argument("manifest")
    k.add_argument("--links", required=True)
    k.set_defaults(fn=cmd_link)
    u = sub.add_parser("upload")
    u.add_argument("manifest")
    u.add_argument("--dive", required=True)
    u.add_argument("--max-mb", type=float, default=MAX_MB)
    u.set_defaults(fn=cmd_upload)
    a = p.parse_args()
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
