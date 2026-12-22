/**
 * What a program can measure of a sound without listening to it: its level over time, its silences, its onsets (the
 * moments something new begins: a hit, a note, a word), a tempo with a beat grid, and how the picture's events line up
 * with them. The input is one channel of PCM samples in -1..1 (sound/pcm.ts decodes a file to it with ffmpeg); every
 * result is rounded, so the same samples give the same JSON. No model: what kind of sound it is (music, a voice, an
 * effect) is not decided here; the hosted sound analysis says that (sound/analysis.ts). Pure.
 */
/** The rate the measurement works at: enough for onsets and tempo, and half the samples of a 44.1 kHz file. */
export declare const ANALYSIS_RATE = 22050;
/** The spectrum is taken over FRAME samples every HOP samples: 46 ms windows, one every 11.6 ms. */
export declare const FRAME = 1024;
export declare const HOP = 256;
/** A level below this is silence: -50 dBFS is under the noise of an ordinary recording and above digital silence. */
export declare const SILENCE_DB = -50;
/** A silence is at least this long: shorter gaps are the pauses inside speech and between notes. */
export declare const SILENCE_SECONDS = 0.3;
/** The lowest level written: digital silence has none. */
export declare const FLOOR_DB = -90;
/** The tempi looked for. Below 50 and above 210 beats a minute a pulse is heard as half or double of one inside. */
export declare const BPM_RANGE: readonly [50, 210];
/** How near an event lies to a beat or an onset to count as on it: two frames of a 30 fps video. */
export declare const ON_BEAT_SECONDS = 0.07;
/** The RMS level of samples from..to-1 in dBFS (a full-scale sine is -3), never below FLOOR_DB. */
export declare const rmsDb: (pcm: Float32Array, from?: number, to?: number) => number;
/** The level of each window of `step` seconds, in dBFS to a tenth. It is an RMS level, not a K-weighted loudness. */
export declare const levelCurve: (pcm: Float32Array, rate: number, step?: number) => number[];
/** The spans (seconds) in which the level stays under `db` for at least `least` seconds, read in 50 ms steps. */
export declare const silencesOf: (pcm: Float32Array, rate: number, db?: number, least?: number) => [number, number][];
/** Frames of the onset envelope a second, at `rate`. */
export declare const envelopeRate: (rate: number) => number;
/**
 * The onset envelope: for every hop, how much the spectrum grew since the hop before (spectral flux of
 * log-compressed magnitudes, the growth only). A hit, a new note and the start of a word each raise it; a held tone
 * does not. Value i belongs to the window that starts at sample i * HOP.
 */
export declare const onsetEnvelope: (pcm: Float32Array) => Float32Array;
export interface Onset {
    t: number;
    strength: number;
}
/** The onsets of an envelope: time in seconds, strength 0..1 against the strongest onsets of the sound (its 99.5th percentile). */
export declare const onsetsOf: (env: Float32Array, rate: number) => Onset[];
export interface Tempo {
    bpm: number;
    /** 0..1: how strongly the envelope repeats at this period (its autocorrelation there against lag 0). Under 0.2 there is no steady pulse to speak of. */
    confidence: number;
    /** Seconds between beats, and the time of the first beat. */
    period: number;
    first: number;
    /** Other periods that repeat nearly as well (often half or double), strongest first. */
    others: {
        bpm: number;
        confidence: number;
    }[];
}
/**
 * The tempo of an envelope by autocorrelation: the lag at which the envelope best matches itself, among the lags of
 * BPM_RANGE, weighted towards 120 beats a minute (one octave either way counts 0.6), since a pulse repeats at its half
 * and its double as well. The grid's first beat is the phase at which the beats collect the most envelope. undefined
 * for a sound too short (under four seconds) or without onsets. A low confidence is information: no default is put in
 * its place.
 */
export declare const tempoOf: (env: Float32Array, rate: number) => Tempo | undefined;
/** The beats of a grid from its first beat to `seconds`. */
export declare const beatsOf: (tempo: Pick<Tempo, "period" | "first">, seconds: number) => number[];
export interface Alignment {
    /** The events held against the sound. */
    events: number;
    /** The share of them within ON_BEAT_SECONDS of a beat, and what events placed without regard to the beat would give. */
    onBeat?: number;
    byChance?: number;
    /** The share within ON_BEAT_SECONDS of an onset. */
    onOnset: number;
}
/** How events of the picture (cuts, motion events; seconds) line up with the beat grid and with the onsets. */
export declare const alignmentOf: (events: readonly number[], onsets: readonly Onset[], tempo: Tempo | undefined, tolerance?: number) => Alignment;
export interface SoundMeasure {
    seconds: number;
    /** RMS level in dBFS of every `step` seconds, its highest value and the level of the whole sound. */
    level: {
        step: number;
        db: number[];
        peakDb: number;
        meanDb: number;
    };
    /** Integrated loudness (EBU R 128, LUFS) when ffmpeg measured it. */
    loudness?: number;
    silences: [number, number][];
    /** The share of the sound that is silence. */
    silentShare: number;
    onsets: Onset[];
    tempo?: Tempo;
    /** The picture against the sound: the cuts, and the motion events of the shots. */
    cuts?: Alignment;
    motion?: Alignment;
}
/** Everything above for one sound. cuts and motion: times in seconds of the picture's events, when a measurement of it is at hand. */
export declare const measureSound: (pcm: Float32Array, rate: number, picture?: {
    cuts?: readonly number[];
    motion?: readonly number[];
}) => SoundMeasure;
/**
 * The time of a one-shot sound's hit: the 5 ms window with the highest level, at its middle. An effect is placed so
 * that this moment meets the picture's event (sound/sfx-place.ts).
 */
export declare const peakTime: (pcm: Float32Array, rate: number) => number;
