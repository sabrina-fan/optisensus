/**
 * A file's sound as samples, by ffmpeg: one channel of 32-bit floats for the measurements (sound/measure.ts), the
 * integrated loudness ffmpeg's EBU R 128 meter reads, and PCM written as a WAV file (tests and cut effects).
 */
import type { Runtime } from '../../runtime';
/** The longest sound measured: a reference longer than this is read to here (20 min is 106 MB of samples). */
export declare const MAX_MEASURED_SECONDS: number;
/** What ffmpeg says of a file without an audio stream (a clip made without sound) when its sound is asked for. */
export declare const NO_AUDIO_STREAM: RegExp;
/**
 * One channel of a file's sound (a video's first audio stream, or a sound file) at `rate`, samples in -1..1; from/length
 * in seconds. A video without an audio stream is silence: no samples.
 */
export declare const decodeMono: (rt: Runtime, file: string, rate?: number, span?: {
    from?: number;
    seconds?: number;
}) => Promise<Float32Array>;
/** The integrated loudness of a file in LUFS (EBU R 128), or undefined when ffmpeg gives none (a sound shorter than its 0.4 s gate, or silence). */
export declare const integratedLoudness: (rt: Runtime, file: string) => Promise<number | undefined>;
/** Samples in -1..1 as a 16-bit, one-channel PCM WAV. */
export declare const wavOf: (pcm: Float32Array, rate: number) => Uint8Array;
