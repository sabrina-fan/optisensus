/**
 * Music breaks: the moments a reference's music stops on purpose (a drop before the last hook, a tape stop between
 * sections), read from what describe measured (sound/measure.ts: the level every half second and the silences) in a
 * reference a listener heard music in. The re-make's bed stops there too: its track gets "gaps" (timeline/mix.ts),
 * unless the music plan turns them off (references/video-sound.md, "Music breaks"). Pure.
 *
 * A break is a measured silence, or a dip: one to three level steps (0.5 to 1.5 s) that each lie BREAK_DEPTH_DB or
 * more under the median level of the BREAK_AROUND_SECONDS before and after them. Not a break: anything in the first or
 * last BREAK_EDGE_SECONDS (intro, outro), anything outside the music the listener heard (its sections, when it gave
 * them), a quiet stretch longer than DIP_MAX_SECONDS, and a kind of break that comes more often than once every
 * BREAK_RARE_SECONDS (the gaps between the notes of a sparse music, the pauses of a voice over a quiet bed). In a
 * reference with speech (the listener heard some, or a confirmed speech kind other than none) only silences count: a
 * pause of the voice over a quiet bed is a dip too, so dips are left out and counted (dipsUnderSpeech).
 */
import { type SoundMeasure } from './measure';
/**
 * silence: the sound stops altogether (a measured silence); dip: its level falls far under the music around it for a
 * moment. Seconds of the reference. depthDb: how far under the median level of the few seconds around it (for a
 * silence: at least that far, counted from the silence threshold).
 */
export interface MusicBreak {
    from: number;
    to: number;
    kind: 'silence' | 'dip';
    depthDb: number;
}
/** How far under the music around it a moment lies to be a break, in dB. */
export declare const BREAK_DEPTH_DB = 12;
/** The music around a moment: the level steps of this many seconds before it and after it. */
export declare const BREAK_AROUND_SECONDS = 3;
/** A dip lasts one level step at least and this long at most; a longer quiet stretch is a part without music. */
export declare const DIP_MAX_SECONDS = 1.5;
/** The first and last seconds of a video are its intro and outro: a quiet start or end is not a break. */
export declare const BREAK_EDGE_SECONDS = 0.5;
/** Breaks are rare: a kind of break that comes more often than once every this many seconds is the texture of the sound. */
export declare const BREAK_RARE_SECONDS = 3;
/**
 * What the reading says of the music: whether a listener heard it, its sections when the listener gave them, and
 * whether the reference has speech (then dips are not breaks).
 */
export interface HeardMusic {
    music: string;
    sections?: readonly {
        from: number;
        to: number;
    }[];
    speech?: boolean;
}
/** The breaks of a reading, and the dips left out of them because the reference has speech. */
export interface BreaksRead {
    breaks: MusicBreak[];
    dipsUnderSpeech: number;
}
/** Whether speech kinds say the reference has speech: any kind other than none (unknown is no answer). */
export declare const speaks: (kinds: readonly string[] | undefined) => boolean;
/**
 * The music breaks of a reference, in time order: none unless a listener heard music (music "yes"); only silences,
 * with the dips counted apart, when it has speech. measured may be partial (a reading written by hand): what is
 * missing gives no break.
 */
export declare const readMusicBreaks: (measured: Partial<SoundMeasure> | undefined, heard: HeardMusic) => BreaksRead;
export declare const musicBreaksOf: (measured: Partial<SoundMeasure> | undefined, heard: HeardMusic) => MusicBreak[];
/** The breaks in words: "39.3-40.0 s (silence), 12.0-12.5 s (dip, 15 dB)". */
export declare const breaksSaid: (breaks: readonly MusicBreak[]) => string;
/** The sentence of the default plan about the breaks. */
export declare const breaksSentence: (breaks: readonly MusicBreak[]) => string;
/** Why dips were left out: the reference has speech. */
export declare const speechNote: (dips: number) => string;
/** What the default plan says of the breaks and of the dips left out under speech; undefined when there is neither. */
export declare const breaksSays: (breaks: readonly MusicBreak[], dipsUnderSpeech?: number) => string | undefined;
/**
 * The gaps of the re-make's bed for these breaks (seconds of the reference), in seconds of the video. map: the re-flow
 * of a fill re-timed to its spoken lines (project frames of the reference to project frames of the video): each gap
 * keeps its length and ends where the reference's music comes back, moved with the shots. Without it the reference's
 * times stand. total: the video's length; a gap is cut there.
 */
export declare const gapsOf: (breaks: readonly {
    from: number;
    to: number;
}[], o: {
    fps: number;
    map?: (frame: number) => number;
    total?: number;
}) => [number, number][];
