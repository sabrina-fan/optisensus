"""Detect frontal faces in bounded grayscale samples decoded by the render sandbox."""

import json
import sys
from pathlib import Path

import cv2
import cv2.data
import numpy as np


def main() -> None:
    width, height = map(int, sys.argv[1:])
    if not (0 < width <= 640 and 0 < height <= 1920):
        raise ValueError("Invalid detection dimensions")
    cv2.setNumThreads(1)
    cascade = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
    detector = cv2.CascadeClassifier(str(cascade))
    if detector.empty():
        raise RuntimeError("Face classifier unavailable")
    samples: list[list[list[int]]] = []
    for index in range(5):
        path = Path(f"sample-{index}.gray")
        if not path.exists() or not path.stat().st_size:
            samples.append([])
            continue
        with path.open("rb") as raw:
            pixels = raw.read(width * height + 1)
        if len(pixels) != width * height:
            raise ValueError("Invalid grayscale sample length")
        frame = np.ndarray((height, width), dtype=np.uint8, buffer=pixels)
        faces = detector.detectMultiScale(frame, scaleFactor=1.1, minNeighbors=5, minSize=(48, 48))
        largest = sorted(faces, key=lambda rect: int(rect[2]) * int(rect[3]), reverse=True)
        samples.append([list(map(int, rect)) for rect in largest[:2]])
    print(json.dumps(samples))


if __name__ == "__main__":
    main()
