/**
 * PCM WAV files as the hosted voice and transcription services take them: the format and length read from the header
 * (chunks ffmpeg adds before the sound, such as LIST, are skipped), the same sound behind a plain 44-byte header, and
 * the sound of a video as the transcribers hear it.
 */
import type { Runtime } from '../../runtime';
export interface Wav {
    /** 1 for integer PCM. */
    format: number;
    channels: number;
    sampleRate: number;
    bitsPerSample: number;
    /** Bytes of sound a second (sampleRate × channels × bytes a sample). */
    byteRate: number;
    /** The sound: the bytes of the data chunk. */
    data: Uint8Array;
    seconds: number;
}
/** The format and the sound of a WAV file; throws when the bytes are not one. */
export declare const readWav: (bytes: Uint8Array) => Wav;
/** Integer PCM, one channel, 16 bits: what the hosted services take (each checks its own sample rates). */
export declare const isMono16: (w: Wav) => boolean;
/** The same sound behind a plain 44-byte header (RIFF, fmt, data), with no other chunk. */
export declare const plainWav: (w: Wav) => Uint8Array;
/** The sound of a video as the transcribers hear it: 16 kHz, one channel, 16-bit PCM WAV at `out`. */
export declare const speechWav: (rt: Runtime, video: string, out: string) => Promise<unknown>;
