/**
 * A voice for new lines: each line is spoken into its own clip, the clips' lengths give the timing, and the clips are
 * laid on one track at the frames the timing says. With a connected popost.ai account the lines are spoken there in a
 * platform voice (hosted.ts: `popost:default-male`, `popost:default-female`, `popost:<id>`), paid in credits that the
 * command prices first and spends only with --confirm --max-credits N. A speaker of the user's own goes first for any
 * other voice name: POPOST_TTS_CMD names a command, called as
 *   <command> <text.txt> <out.wav> [voice] [speed]
 * skills/popost/tools/video/tts-sherpa-kokoro is one such command for the development loop.
 */
import type { Runtime } from '../../runtime';
import { type Wallet } from '../wallet';
export interface Speaker {
    /** Speaks text into a WAV file at out. voice and speed are passed on as given. */
    speak(text: string, out: string, opts?: {
        voice?: string;
        speed?: number;
    }): Promise<void>;
    /** True when lines in `voice` are spoken elsewhere (popost.ai): speakLines then speaks several at once. */
    remote?(voice?: string): boolean;
    /**
     * True when the speaker times every word it says in `voice` (<out>.words.json): a narration is then spoken in takes,
     * several lines a call (retarget/takes.ts), and the lines are found in it by those times.
     */
    timed?(voice?: string): boolean;
}
/** Whether lines in `voice` are spoken by popost.ai: a `popost:` voice, or any voice without a speaker of the user's own. */
export declare const speaksHosted: (rt: Runtime, voice?: string) => boolean;
/**
 * The speaker of a command: popost.ai's for a `popost:` voice (or for every voice when POPOST_TTS_CMD is not set), paid
 * within `wallet` (nothing without one); the one behind POPOST_TTS_CMD for other voices; undefined with neither.
 */
export declare const commandSpeaker: (rt: Runtime, wallet?: Wallet) => Speaker | undefined;
/** Length of an audio file in seconds, by decoding it to nothing and reading the last time ffmpeg reports. */
export declare const audioSeconds: (rt: Runtime, file: string) => Promise<number>;
export interface VoiceLine {
    text: string;
    /** The clip of this line, or undefined for an empty line. */
    file?: string;
    /** Length of the clip in frames, silence at both ends removed; 0 for an empty line. */
    frames: number;
    /**
     * The words of the clip with their times in seconds from its first sound, when the speaker gave them (it wrote
     * <out.wav>.words.json: { "words": [{ "text", "start", "end" }] }, seconds from the start of the file it wrote).
     */
    words?: SpokenTime[];
}
export interface SpokenTime {
    text: string;
    start: number;
    end: number;
}
/**
 * Speaks every non-empty line into dir/line-NN.wav (48 kHz mono, trimmed) and measures it. popost.ai speaks VOICE_JOBS
 * lines at once (Speaker.remote); a speaker on this machine one at a time. The lines come back in their order.
 */
export declare const speakLines: (rt: Runtime, o: {
    lines: string[];
    dir: string;
    speaker: Speaker;
    fps: number;
    voice?: string;
    speed?: number;
    name?: string;
}) => Promise<VoiceLine[]>;
/** A stretch of a clip laid on the track: seconds from .. to of file (to: its end), heard from second at of the track. */
export interface VoicePiece {
    file: string;
    from: number;
    to?: number;
    at: number;
}
/** Lays pieces of clips on one track of `seconds`. Writes AAC (or WAV, by the extension of out). */
export declare const mixPieces: (rt: Runtime, o: {
    pieces: readonly VoicePiece[];
    seconds: number;
    out: string;
}) => Promise<void>;
/** Lays the clips on one track: clip i starts at frame starts[i]. Writes AAC (or WAV, by the extension of out). */
export declare const mixLines: (rt: Runtime, o: {
    lines: VoiceLine[];
    starts: number[];
    fps: number;
    totalFrames: number;
    out: string;
}) => Promise<void>;
