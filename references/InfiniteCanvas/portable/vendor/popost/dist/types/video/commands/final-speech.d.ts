/**
 * `popost video speech-check <project> --final <render>`: the finished video's sound track against the script
 * (sound/soundtrack.ts). The render is transcribed whole by the transcriber every command uses (the user's own, or
 * popost.ai's, priced first and paid only with --confirm --max-credits N); the transcript is kept by the hash of the
 * render's sound, so the same sound is never heard, or paid for, twice (readback uses the same one). The record goes
 * into the project (soundtrack.check.json), bound to the render's bytes.
 */
import type { ParsedArgs } from '../../args';
import type { Runtime } from '../../runtime';
export declare const finalSpeech: (args: ParsedArgs, rt: Runtime) => Promise<number>;
