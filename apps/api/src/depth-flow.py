"""Stream two verified video tracks. Only fixed local file names cross the decoder boundary."""

from __future__ import annotations

import json
import subprocess
import sys
from collections.abc import Generator
from contextlib import AbstractContextManager, contextmanager
from typing import IO

import cv2
import numpy as np

cv2.setNumThreads(1)
if "--check" in sys.argv:
    sys.exit(0)
with open("job.json", encoding="utf8") as job:
    spec = json.load(job)
w, h, count = (spec[key] for key in ("width", "height", "frameCount"))
base = ["ffmpeg", "-v", "error", "-max_alloc", "67108864", "-nostdin", "-xerror", "-threads", "1"]


@contextmanager
def process(args: list[str], *, encode: bool = False) -> Generator[IO[bytes]]:
    child = subprocess.Popen(
        base + args,
        stdin=subprocess.PIPE if encode else subprocess.DEVNULL,
        stdout=subprocess.DEVNULL if encode else subprocess.PIPE,
    )
    pipe = child.stdin if encode else child.stdout
    try:
        if pipe is None:
            raise RuntimeError("missing pipe")
        with pipe:
            yield pipe
        if child.wait(timeout=15):
            raise RuntimeError("media")
    finally:
        if child.poll() is None:
            child.kill()
        child.wait()


def decoder(name: str, color: bool = False) -> AbstractContextManager[IO[bytes]]:
    return process(
        [
            "-protocol_whitelist",
            "file",
            "-f",
            "mov",
            "-noautorotate",
            "-i",
            name,
            "-map",
            "0:v:0",
            "-threads",
            "1",
            "-fps_mode",
            "passthrough",
            "-pix_fmt",
            "yuv420p" if color else "gray",
            "-f",
            "rawvideo",
            "pipe:1",
        ],
    )


def read_frame(stream: IO[bytes]) -> np.ndarray:
    data = stream.read(w * h)
    if len(data) != w * h:
        raise ValueError("truncated")
    return np.frombuffer(data, dtype=np.uint8).reshape(h, w)


def polarity() -> bool:
    anchors = {a["frame"]: a for a in spec["calibration"]}
    signs = set()
    with decoder("depth.mp4", True) as stream:
        for i in range(count):
            image = read_frame(stream)
            chroma = np.frombuffer(stream.read(w * h // 2), dtype=np.uint8)
            if chroma.size != w * h // 2 or chroma.min() < 122 or chroma.max() > 134:
                raise ValueError("color depth")
            if i in anchors:
                anchor = anchors[i]
                near, far = (anchor[key] for key in ("near", "far"))
                gap = int(image[near[1], near[0]]) - int(image[far[1], far[0]])
                if abs(gap) < 20:
                    raise ValueError("ambiguous")
                signs.add(gap < 0)
        if stream.read(1) or len(signs) != 1:
            raise ValueError("direction")
    return signs.pop()


def matches(a: np.ndarray, b: np.ndarray, mask: np.ndarray) -> tuple[np.ndarray, np.ndarray] | None:
    features = cv2.goodFeaturesToTrack(a, 140, 0.012, 6, mask=mask)
    if features is None or len(features) < 5:
        return None
    dest, state, errors = cv2.calcOpticalFlowPyrLK(
        a, b, features, np.empty_like(features), winSize=(19, 19), maxLevel=3
    )
    keep = (state.ravel() == 1) & (errors.ravel() < 20)
    if keep.sum() < 5:
        return None
    return features[keep].reshape(-1, 2), dest[keep].reshape(-1, 2)


def displacement(
    prev: np.ndarray,
    image: np.ndarray,
    mask: np.ndarray,
    movement: np.ndarray | None,
    current_mask: np.ndarray,
) -> tuple[np.ndarray | None, bool]:
    pair = matches(prev, image, mask)
    if pair is None:
        return None, False
    before, after = pair
    previous = cv2.moments(mask, binaryImage=True)
    current = cv2.moments(current_mask, binaryImage=True)
    if previous["m00"] and abs(current["m00"] / previous["m00"] - 1) < 0.03:

        def center(m: dict[str, float]) -> np.ndarray:
            return np.array([m["m10"], m["m01"]]) / m["m00"]

        observed = center(current) - center(previous)
        predicted = np.median(after - before, axis=0)
        if np.linalg.norm((observed - predicted) / [w, h]) > 0.025:
            raise ValueError("motion mismatch")
    prediction = before.copy()
    compensated = False
    if movement is not None:
        prediction += movement * [w, h]
        compensated = True
    else:
        bg = matches(prev, image, cv2.bitwise_not(cv2.dilate(mask, np.ones((23, 23), np.uint8))))
        if bg is not None:
            matrix, inliers = cv2.estimateAffinePartial2D(*bg, ransacReprojThreshold=2)
            if matrix is not None and inliers.sum() >= 5 and inliers.mean() >= 0.5:
                prediction = cv2.transform(before[None], matrix)[0]
                compensated = True
    shifts = (after - prediction) / [w, h]
    step = np.median(shifts, axis=0)
    if not np.isfinite(step).all() or np.linalg.norm(step) > 0.08:
        return None, compensated
    if (np.linalg.norm(shifts - step, axis=1) < 0.018).mean() < 0.4:
        return None, compensated
    return step, compensated


def record_shot(
    start: int, path: list[np.ndarray], tracked: int, keys: list[dict[str, float]]
) -> dict[str, int]:
    length = len(path)
    if tracked >= max(2, int((length - 1) * 0.2)):
        smooth = cv2.GaussianBlur(np.array(path), (1, 7), 1.3, borderType=cv2.BORDER_REPLICATE)
        offsets = np.clip(smooth - smooth[0], -0.35, 0.35)
        for local in [*range(0, length - 1, 2), length - 1]:
            x, y = offsets[local].round(5)
            keys.append({"frameIndex": start + local, "dx": x, "dy": y, "weight": 1, "angle": 0})
    return {"start": start, "end": start + length, "tracked": tracked}


def check_alignment(image: np.ndarray, mask: np.ndarray, old_image: np.ndarray, old_mask: np.ndarray) -> None:
    # Edges from changing depth regions need corresponding visual evidence.
    change = cv2.absdiff(mask, old_mask)
    pixels = cv2.countNonZero(change)
    if pixels > max(20, w * h * 0.0003):
        motion = cv2.threshold(cv2.absdiff(image, old_image), 8, 255, cv2.THRESH_BINARY)[1]
        support = cv2.dilate(motion, np.ones((5, 5), np.uint8))
        if cv2.countNonZero(cv2.bitwise_and(support, change)) < pixels * 0.25:
            raise ValueError("temporal mismatch")
    contours = cv2.Canny(mask, 50, 100)
    edges = cv2.countNonZero(contours)
    if edges > 30:
        visual = cv2.dilate(cv2.Canny(image, 25, 70), np.ones((7, 7), np.uint8))
        if cv2.countNonZero(cv2.bitwise_and(contours, visual)) < edges * 0.35:
            raise ValueError("spatial mismatch")


def preview_encoder() -> list[str]:
    return [
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-s",
        f"{w}x{h}",
        "-r",
        "30",
        "-i",
        "pipe:0",
        "-c:v",
        "ffv1",
        "-threads",
        "1",
        "-fs",
        str(spec["maxBytes"]),
        "preview.avi",
    ]


def camera_positions() -> np.ndarray | None:
    camera = spec["camera"]
    if not camera:
        return None
    frames = [p["frame"] for p in camera]
    return np.stack(
        [np.interp(np.arange(count), frames, [p[k] for p in camera]) for k in ("dx", "dy")],
        axis=1,
    )


def next_position(previous: np.ndarray, delta: np.ndarray | None) -> np.ndarray:
    if delta is None or np.linalg.norm(delta) <= 0.0008:
        return previous.copy()
    return previous + delta


def run() -> dict[str, object]:
    prev = previous_depth = previous_mask = np.empty((0, 0), dtype=np.uint8)
    inverted = polarity()
    motion = camera_positions()
    shots, keys, path = [], [], []
    tracked = start = 0
    compensated = False
    cuts = set(spec.get("cuts", []))
    with (
        decoder("work.mp4") as work,
        decoder("depth.mp4") as depth,
        process(preview_encoder(), encode=True) as out,
    ):
        for frame in range(count):
            image = read_frame(work)
            plane = read_frame(depth)
            if inverted:
                plane = 255 - plane
            mask = cv2.threshold(
                plane, max(46.0, float(np.percentile(plane[::4, ::4], 68))), 255, cv2.THRESH_BINARY
            )[1]
            if frame and (frame in cuts or ("cuts" not in spec and cv2.absdiff(prev, image).mean() > 45)):
                shots.append(record_shot(start, path, tracked, keys))
                tracked, start, path = 0, frame, []
            if path:
                check_alignment(image, mask, prev, previous_mask)
                if cv2.absdiff(plane, previous_depth).max() == 0 and cv2.absdiff(prev, image).mean() > 1:
                    raise ValueError("duplicate")
                move = None if motion is None else motion[frame] - motion[frame - 1]
                delta, corrected = displacement(prev, image, previous_mask, move, mask)
                compensated |= corrected
                tracked += int(delta is not None)
                path.append(next_position(path[-1], delta))
            else:
                path.append(np.zeros(2))
            prev, previous_mask, previous_depth = image, mask, plane
            out.write(plane.tobytes())
        if work.read(1) or depth.read(1):
            raise ValueError("extra")
    shots.append(record_shot(start, path, tracked, keys))
    return {
        "inverted": inverted,
        "shots": shots,
        "trajectory": {
            "algorithm": "depth-lk-v1",
            "sourceFrameCount": count,
            "trackedFrames": sum(s["tracked"] for s in shots),
            "cameraCompensated": compensated,
            "frameIntervalMs": 1000 / 30,
            "keys": keys,
        },
    }


try:
    print(json.dumps(run(), allow_nan=False))
except ValueError:
    print("{}")
