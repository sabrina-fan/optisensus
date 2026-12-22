/**
 * A TextReader that runs an external command. The command is given by POPOST_OCR_CMD, for example
 *   POPOST_OCR_CMD="/path/to/python /path/to/skills/popost/tools/video/ocr-rapidocr/ocr.py"
 * and is called as: <command> <list.json> <out.json>
 *   list.json  [{ "frame": 120, "file": "/abs/000120.jpg" }, ...]
 *   out.json   [{ "frame": 120, "lines": [{ "text": "...", "confidence": 0.97, "box": [x, y, w, h] }] }, ...]
 * with boxes as fractions of the frame. Nothing about the model is known here; in the product the same interface is
 * implemented by a server task.
 */
import type { Runtime } from '../../runtime';
import type { TextReader } from './types';
export declare const textReaderCommand: (rt: Runtime) => string | undefined;
/**
 * The reader processes for `frames` frames and the threads of each, so that processes times threads stays within the
 * CPU budget: POPOST_OCR_JOBS processes at most, one per 8 frames at most, and no more than the budget allows at the
 * threads each one gets (the user's POPOST_TOOL_THREADS, else an equal share of the budget, at most TOOL_THREADS).
 */
export declare const readerSplit: (rt: Runtime, frames: number) => {
    processes: number;
    threads: number;
};
/**
 * The reader behind POPOST_OCR_CMD, or undefined when it is not set (text is then simply not read). The reader runs
 * its command through `rt`, the runtime of the command that asked for it.
 */
export declare const commandTextReader: (rt: Runtime) => TextReader | undefined;
