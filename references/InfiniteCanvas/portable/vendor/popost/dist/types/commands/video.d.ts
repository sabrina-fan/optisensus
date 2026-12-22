/**
 * `popost video <command>`: videos as editable projects. A project (video.json and its files) is drawn frame by frame in
 * Chromium and encoded with ffmpeg; a reference video is measured by programs into facts a model can read; a template
 * keeps a reference's structure and takes new content. Every command prints one JSON document: `{"ok": true, …}`, or
 * `{"ok": false, "error": …}` with exit code 2 for something the caller can fix; `generate`, the built-in generator,
 * speaks the generator contract instead (video/commands/generate.ts). The commands run local programs on real files,
 * so they need a desktop or a container (`popost video doctor` says what is missing).
 */
import type { CommandMain } from '../runtime';
export declare const main: CommandMain;
