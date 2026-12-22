import argparse
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
FPS = 30


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)


def run(args, **kwargs):
    return subprocess.run([str(arg) for arg in args], check=True, **kwargs)


def probe(config, media):
    raw = run([config["ffprobe"], "-v", "error", "-show_streams", "-show_format", "-of", "json", media], capture_output=True)
    return json.loads(raw.stdout)


def prepare(config, media, job, language):
    value = probe(config, media)
    video = next((s for s in value["streams"] if s["codec_type"] == "video" and not s["disposition"]["attached_pic"]), None)
    audio = next((s for s in value["streams"] if s["codec_type"] == "audio"), None)
    if video is None or audio is None:
        raise ValueError("Expected a video stream and an original speech track")
    with media.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    job.mkdir(parents=True, exist_ok=True)
    state_path = job / "source.json"
    if state_path.exists():
        previous = read(state_path)
        if previous["sha256"] != digest or previous["language"] != language:
            raise ValueError("Source or language changed: choose a new job directory")
        if previous["path"] != str(media):
            previous["path"] = str(media)
            write(state_path, previous)
        if (job / "transcript.json").exists() and (job / "plan.json").exists() and (job / "transcript.md").exists():
            print(f"Reusing transcript: {job / 'transcript.json'}")
            return
    duration = min(float(s.get("duration", value["format"]["duration"])) for s in (video, audio))
    rotation = next((round(s["rotation"]) for s in video.get("side_data_list", []) if "rotation" in s), 0)
    width, height = video["width"], video["height"]
    if rotation % 180:
        width, height = height, width
    sys.path.insert(0, config["asrDeps"])
    import numpy as np
    from faster_whisper import WhisperModel

    env_audio = run([config["ffmpeg"], "-hide_banner", "-loglevel", "error", "-i", media, "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-ac", 1, "-ar", 16000, "-f", "s16le", "-"], capture_output=True)
    samples = np.frombuffer(env_audio.stdout, dtype="<i2").astype("float32") / 32768
    model = WhisperModel(config["whisperModel"], device="cpu", compute_type="int8", local_files_only=True, cpu_threads=min(8, os.cpu_count() or 4))
    segments, info = model.transcribe(samples, language=None if language == "auto" else language, beam_size=5, vad_filter=True, word_timestamps=True)
    rows = []
    for segment in segments:
        if segment.start >= duration:
            break
        rows.append({"start": segment.start, "end": min(duration, segment.end), "text": segment.text.strip(),
                     "words": [{"text": w.word, "start": w.start, "end": min(duration, w.end), "probability": w.probability} for w in segment.words if w.start < duration]})
    if not rows:
        raise ValueError("No speech recognized; inspect the original audio before editing")
    write(state_path, {"path": str(media), "sha256": digest, "language": language, "duration": duration, "width": width, "height": height})
    write(job / "transcript.json", {"engine": "faster-whisper", "language": info.language, "segments": rows})
    (job / "transcript.md").write_text("\n".join(f"{r['start']:07.2f} - {r['end']:07.2f}  {r['text']}" for r in rows) + "\n", encoding="utf-8")
    if not (job / "plan.json").exists():
        write(job / "plan.json", {"title": media.stem, "keeps": [{"start": 0, "end": duration}], "scenes": []})
    print(f"{len(rows)} speech segments: {job / 'transcript.md'}")


def seconds(value):
    value = float(value)
    if not math.isfinite(value):
        raise ValueError("Times must be finite seconds")
    return value


def frames(value):
    return round(seconds(value) * FPS)


def srt_time(frame):
    ms = round(frame * 1000 / FPS)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def segment_captions(segment):
    words = segment["words"]
    if not words:
        return [{"start": segment["start"], "end": segment["end"], "text": segment["text"], "words": []}]
    chunks, chunk = [], []
    for word in words:
        if chunk:
            pause = word["start"] - chunk[-1]["end"]
            text = "".join(token["text"] for token in chunk)
            boundary = bool(re.search(r"[，。！？；：,.!?;:]$", text))
            if pause >= 0.38 or (len(chunk) >= 12 and boundary) or len(chunk) >= 16:
                chunks.append(chunk)
                chunk = []
        chunk.append(word)
    if chunk:
        chunks.append(chunk)
    result = []
    for i, words_in_chunk in enumerate(chunks):
        start = words_in_chunk[0]["start"]
        end = words_in_chunk[-1]["end"]
        next_start = chunks[i + 1][0]["start"] if i + 1 < len(chunks) else end
        text = "".join(word["text"] for word in words_in_chunk).strip()
        if text and end > start:
            result.append({"start": start, "end": max(end, min(next_start, end + .18)), "text": text, "words": words_in_chunk})
    return result


def project_data(job, state, plan):
    limit = math.floor(state["duration"] * FPS + 1e-6)
    if not plan["keeps"]:
        raise ValueError("The plan must keep at least one range")
    clips, captions, scenes = [], [], []
    last, offset = 0, 0
    transcript = [cue for segment in read(job / "transcript.json")["segments"] for cue in segment_captions(segment)]
    for idx, keep in enumerate(plan["keeps"]):
        left, right = frames(keep["start"]), min(limit, frames(keep["end"]))
        if left < last or right - left < 8 or seconds(keep["end"]) > state["duration"] + 0.001:
            raise ValueError(f"Keep {idx+1}: ranges must be ordered, in bounds and at least 0.25s")
        clips.append({"file": f"clip-{idx+1:03}.mp4", "from": offset, "length": right-left, "sourceFrame": left})
        for caption in plan.get("captions", transcript):
            start, end = max(left, frames(caption["start"])), min(right, frames(caption["end"]))
            if end <= start:
                continue
            if "captions" in plan or (start == frames(caption["start"]) and end == frames(caption["end"])):
                text = caption["text"].strip()
            else:
                text = "".join(w["text"] for w in caption["words"] if start <= (frames(w["start"]) + frames(w["end"]))/2 < end).strip()
            if text:
                captions.append({"from": start-left+offset, "to": end-left+offset, "text": text})
        last, offset = right, offset + right-left
    for scene in sorted(plan.get("scenes", []), key=lambda row: seconds(row["start"])):
        start, end = frames(scene["start"]), frames(scene["end"])
        clip = next((c for c in clips if c["sourceFrame"] <= start < end <= c["sourceFrame"] + c["length"]), None)
        if not clip or scene["mode"] not in ("presenter", "diagram") or not scene.get("title"):
            raise ValueError("Scene needs a title, supported mode, and a start/end inside one keep")
        out_from = clip["from"] + start - clip["sourceFrame"]
        if scenes and out_from < scenes[-1]["to"]:
            raise ValueError("Scene ranges cannot overlap")
        asset = scene.get("asset")
        if asset and (not re.fullmatch(r"[\w .-]+\.(jpg|jpeg|png|webp)", asset, re.I) or not (job / "assets" / asset).is_file()):
            raise ValueError(f"Missing local image in assets/: {asset}")
        items = []
        for item in scene.get("items", []):
            beat = frames(item["at"])
            if not start <= beat < end or (items and beat-start < items[-1]["at"]):
                raise ValueError("Diagram beats must be ordered and inside their scene")
            items.append({"at": beat-start, "title": item["title"], "body": item.get("body", "")})
        if len(items) > 4 or (scene["mode"] == "diagram" and not (asset or items)):
            raise ValueError("A diagram needs an image or 1-4 steps")
        scenes.append({"mode": scene["mode"], "title": scene["title"], "label": scene.get("label", ""), "side": scene.get("side", "left"),
                       "focus": max(0, min(100, seconds(scene.get("focus", 50)))), "from": out_from, "to": out_from+end-start,
                       "items": items, "asset": asset})
    captions.sort(key=lambda cue: cue["from"])
    for previous, current in zip(captions, captions[1:]):
        previous["to"] = min(previous["to"], current["from"])
    return {"title": plan.get("title", ""), "fps": FPS, "frames": offset, "clips": clips, "scenes": scenes,
            "captions": [c for c in captions if c["to"] > c["from"]]}


def build(config, job):
    state, plan = read(job / "source.json"), read(job / "plan.json")
    data = project_data(job, state, plan)
    # Keep the source aspect and cap the long side at 1920.
    scale = 1920 / max(state["width"], state["height"])
    for dimension in ("width", "height"):
        data[dimension] = max(2, round(state[dimension] * scale / 2) * 2)
    project = job / "remotion"
    public = project / "public"
    public.mkdir(parents=True, exist_ok=True)
    for name in ("Film.tsx", "index.tsx"):
        if not (project / name).exists():
            shutil.copyfile(ROOT / "assets" / name, project / name)
    for scene in data["scenes"]:
        if scene["asset"]:
            shutil.copyfile(job / "assets" / scene["asset"], public / ("extra-" + scene["asset"]))
    source = Path(state["path"])
    os.environ["PATH"] = str(Path(config["ffmpeg"]).parent) + os.pathsep + os.environ["PATH"]
    helper = Path(config["videoUse"]) / "helpers" / "render.py"
    spec = importlib.util.spec_from_file_location("video_use_render", helper)
    renderer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(renderer)
    with tempfile.TemporaryDirectory(prefix="extract-", dir=project) as scratch:
        for c in data["clips"]:
            staged = Path(scratch) / c["file"]
            try:
                renderer.extract_segment(source, c["sourceFrame"]/FPS, c["length"]/FPS, "", staged, rate=str(FPS))
            except subprocess.CalledProcessError as error:
                raise ValueError(error.stderr.decode("utf-8", errors="replace")) from error
            result = next(s for s in probe(config, staged)["streams"] if s["codec_type"] == "video")
            if int(result["nb_frames"]) < c["length"]:
                raise ValueError(f"Short extraction at source frame {c['sourceFrame']}; trim the keep or inspect the source")
        for c in data["clips"]:
            (Path(scratch) / c["file"]).replace(public / c["file"])
    write(project / "data.json", data)
    write(job / "edl.json", {"version": 1, "sources": {"source": state["path"]}, "ranges": [
        {"source": "source", "start": c["sourceFrame"]/FPS, "end": (c["sourceFrame"]+c["length"])/FPS, "outputStart": c["from"]/FPS} for c in data["clips"]], "total_duration_s": data["frames"]/FPS})
    srt = "\n\n".join(f"{i}\n{srt_time(c['from'])} --> {srt_time(c['to'])}\n{c['text']}" for i, c in enumerate(data["captions"], 1))
    (job / "master.srt").write_text(srt + "\n" if srt else "", encoding="utf-8")
    print(f"Remotion project: {project} ({data['frames']} frames)")


def render(config, job, output, test):
    project = job / "remotion"
    output.parent.mkdir(parents=True, exist_ok=True)
    if output.exists():
        raise ValueError(f"Output already exists: {output}")
    runtime = Path(config["projectRuntime"])
    modules = runtime / "node_modules"
    cli = modules / "@remotion" / "cli" / "remotion-cli.js"
    env = dict(os.environ, NODE_PATH=str(modules))
    env["REMOTION_DISABLE_TELEMETRY"] = "1"
    flags = ["--is-production=false", "--scale=0.5"] if test else []
    with tempfile.TemporaryDirectory(prefix="render-", dir=output.parent) as scratch:
        staged = Path(scratch) / "composition.mp4"
        run([config["node"], cli, "render", project / "index.tsx", "TalkingHead", staged,
             f"--public-dir={project / 'public'}", "--concurrency=2", "--log=warn", *flags], cwd=runtime, env=env)
        result = probe(config, staged)
        if not {"video", "audio"}.issubset(s["codec_type"] for s in result["streams"]):
            raise ValueError("Rendered file is missing picture or original audio")
        if output.exists():
            raise ValueError(f"Output already exists: {output}")
        staged.rename(output)
    print(output)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=ROOT / "runtime.json")
    commands = parser.add_subparsers(dest="command", required=True)
    prepare_args = commands.add_parser("prepare")
    prepare_args.add_argument("media", type=Path)
    prepare_args.add_argument("job", type=Path)
    prepare_args.add_argument("--language", default="zh")
    commands.add_parser("build").add_argument("job", type=Path)
    render_args = commands.add_parser("render")
    render_args.add_argument("job", type=Path)
    render_args.add_argument("output", type=Path)
    render_args.add_argument("--test", action="store_true")
    args = parser.parse_args()
    config = read(args.config)
    for key in ('python', 'node', 'ffmpeg', 'ffprobe', 'asrDeps', 'whisperModel', 'projectRuntime', 'videoUse'):
        if key in config and not Path(config[key]).is_absolute():
            config[key] = str((args.config.resolve().parent / config[key]).resolve())
    job = args.job.resolve()
    if args.command == "prepare":
        prepare(config, args.media.resolve(strict=True), job, args.language)
    elif args.command == "build":
        build(config, job)
    else:
        render(config, job, args.output.resolve(), args.test)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error)) from error
