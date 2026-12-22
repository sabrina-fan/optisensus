/**
 * ffmpeg arguments of a render: screenshots on stdin -> H.264 (yuv420p, BT.709 matrix, limited range, tagged as such),
 * and the audio mix.
 */
import type { Duck, ResolvedAudio } from '../types';
import type { ImageFormat } from './session';
export interface EncodeJob {
    outputFps?: number;
    bitrate?: number;
    audioEnabled?: boolean;
    out: string;
    fps: number;
    /** Rendered range: frames from .. to-1 of the video. */
    from: number;
    to: number;
    image: ImageFormat;
    crf: number;
    /** The audio of the timeline, each src the file's absolute path. */
    audio: readonly ResolvedAudio[];
    /**
     * Threads of every input and of the encoder; absent: the CPU budget's (runFfmpeg). x264 writes other bytes for
     * another count, so a run whose output is compared across machines (the round trip) fixes it.
     */
    threads?: number;
}
/**
 * The envelope of a sound that gives way to speech (timeline/mix.ts) as a volume filter, evaluated for every block of
 * samples: the gain in dB falls linearly from 0 to -db over the ramp before a span, holds through it and comes back
 * over the ramp after it. The gaps of its track (music breaks) multiply it by 1 - their depth: silence through a gap,
 * linear fades in amplitude before and after it; the gain is then taken every GAP_SAMPLES samples (asetnsamples), as
 * a fade of a few hundredths of a second taken once per block of a thousand samples would step and click. Times are
 * seconds of the rendered range (offset: its first frame). '' when no span is heard in the range.
 */
export declare const duckFilter: (duck: Duck | undefined, fps: number, offset?: number, duration?: number) => string;
/**
 * atempo filters that play a sound at a rate (pitch kept); one filter takes 0.5 to 2, so a rate outside that is two
 * in a row. '' for rate 1.
 */
export declare const tempoChain: (rate: number) => string;
/** Seconds of sound an item plays in the whole video, at the timeline's clock: from its start to its end, or the video's. */
export declare const heardSeconds: (a: ResolvedAudio, frames: number, fps: number) => number;
/**
 * A clip cut over several shots in a row sounds in one piece. Each shot starts the clip's sound anew at a whole source
 * frame, which is up to a frame away from where the shot before stopped when the clip's rate is not the canvas's
 * (24 fps footage on a 30 fps canvas): a few milliseconds heard twice or skipped at every cut, a stutter inside a
 * spoken sentence. Sounds that play one file on are joined here, so the file is read once, from the first one's start.
 */
export declare const joinedSounds: (audio: readonly ResolvedAudio[], fps: number) => ResolvedAudio[];
/**
 * Screenshot -> YUV with an explicit matrix and range on both sides. PNG screenshots are sRGB RGB: converted with the
 * BT.709 matrix to limited range (flat colours come back within 1 level when decoded the same way). JPEG screenshots
 * are full-range BT.601 YUV: left to ffmpeg, they were read as limited range (mid grey came back 3 levels off), so
 * they go to RGB with their own matrix first. ffmpeg's own default for RGB -> YUV would be BT.601.
 */
export declare const colourFilter: (image: ImageFormat) => string;
export declare const encodeArgs: (job: EncodeJob) => string[];
/**
 * ffmpeg arguments that put a picture encoded in chunks (list: a concat list of their files, render/chunks.ts) together
 * with the sound of the job. The picture is copied as it is; the sound is mixed as encodeArgs mixes it.
 */
export declare const muxArgs: (job: EncodeJob, list: string) => string[];
