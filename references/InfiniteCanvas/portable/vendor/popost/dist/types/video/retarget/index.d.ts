/**
 * Retarget: the structure of a measured reference, filled with new content. The plan is what a model writes, and it
 * holds no times at all: lists that line up with the reference by position. "captions[3]" is the new line of the
 * reference's fourth beat (src/describe/beats.ts: what is said or shown, in time order); "shots[1]" says what fills the
 * reference's second shot. The program takes every time, length, transition and position from the measurement.
 * Copying an index is something a weak model does reliably; computing a frame number is not.
 */
import type { Box, Focus, Measure, Overlay, Problem, Project, Resample, Subject } from '../types';
import type { Transcript } from '../speech/types';
import type { TextTrack } from '../text/types';
import type { KindRange } from '../describe/speech-kind';
import { type ShotItem } from './items';
import { type Pace } from './pace';
import { type ClipSpeech, type FootageClock } from './runs';
import type { SaidClip } from '../timeline/follow';
/**
 * What fills one shot of the reference; items: clips and pictures drawn over it (retarget/items.ts); words: a line
 * for each place the reference laid words on in this shot, by position, drawn in its place (retarget/titles.ts).
 */
export type ShotFill = ShotBase & {
    items?: ShotItem[];
    words?: string[];
};
export type { ShotItem };
export type ShotBase = 
/**
 * fit: 'cover' (default) fills the canvas and crops; 'contain' shows the whole picture, with "ground" (a colour,
 * default black) around it: a 16:9 recording on a 9:16 canvas. in: the first frame shown, counted in the clip's own
 * frames (a generated clip is often 24 fps), never the canvas's; "continue": the shot before shows the same clip, and
 * this one plays it on from where that one stopped (runs.ts).
 */
({
    footage: string;
    in?: number | 'continue';
    speed?: number;
    audio?: false | number;
    fit?: 'cover' | 'contain';
    ground?: string;
    resample?: Resample;
} & ShotView)
/** zoom: how much the picture grows per second (0.04 = 4% a second, a slow push in; negative pulls out). Not a scale. */
 | ({
    picture: string;
    zoom?: number;
    fit?: 'cover' | 'contain';
    ground?: string;
} & ShotView) | {
    color: string;
}
/**
 * A card of text on a plain or gradient ground: a title card, an end card. The title is set large, the lines
 * below it smaller, and they enter one after another.
 */
 | {
    card: {
        title: string;
        lines?: string[];
        background?: string | [string, string];
        color?: string;
    };
}
/** Keep the reference's own footage for this shot (needs the reference video in the project as assets/reference.mp4). */
 | {
    keep: true;
}
/**
 * A scene: an HTML file in the project (scenes/hook.html) that draws the whole shot, written for this video (the rules
 * a scene keeps are in references/video-scenes.md). slots: new words or pictures for its data-slot places.
 */
 | {
    scene: string;
    slots?: Record<string, string>;
};
/**
 * What a footage or picture fill may also say of how it is shown: focus, the part of the picture a crop keeps
 * (types.ts Focus); overlay, a scene drawn over it that follows its picture (types.ts Overlay, video-scenes.md);
 * subject, what this use of it is about and where that is in the picture (types.ts Subject).
 */
export interface ShotView {
    focus?: Focus;
    overlay?: Overlay;
    subject?: Subject;
}
export interface RetargetPlan {
    /**
     * New lines, one per beat of the reference, in order. A beat the reference showed gets its line drawn as a caption;
     * a beat it only said gets its line spoken (with a voice) and not drawn. An empty string leaves a beat empty. Words
     * wrapped in asterisks, *like this*, are drawn in the highlight colour (marks.ts).
     */
    captions?: string[];
    /** One entry per shot of the reference, in order. */
    shots: ShotFill[];
    /**
     * true: every shot is a segment of its own, also the shots that play one clip on ("in": "continue"). Default: a clip
     * that plays on over shots in a row is ONE segment, a single block of the timeline: the cuts between those shots are
     * the reference's, and the clip has its own. A continued shot that carries items or words stays a segment.
     */
    keepCuts?: boolean;
    /**
     * An audio file for the whole video (music, a recording), relative to the project directory: from the start, at its
     * own level, cut at the video's end with a fade-out when it is longer, not repeated when it is shorter. With a
     * spoken voice (--speak) it lies under the voice, UNDER_VOICE_DB lower.
     */
    sound?: string;
    /**
     * The sound of a clip running on under the shots cut from it, instead of being cut and re-timed with each shot:
     * footage is the clip, shots the first and the last shot it lies under (from 1), in the source frame it starts at
     * (default: the "in" of the first of those shots when that shot shows the clip, else 0), audio its gain in dB.
     */
    beds?: SoundBed[];
    /** Words that are spoken differently from how they are written: a brand name, an abbreviation. */
    say?: {
        text: string;
        as: string;
    }[];
    /**
     * What the voice reads, apart from the captions that draw it: whole sentences with their own punctuation, the same
     * words as the caption lines the voice says (in their spoken form), in order. The captions then only break the
     * text for the picture; the voice reads on over their breaks and pauses where a sentence says so (takes.ts).
     */
    narration?: string[];
    /** The voice to speak the captions with (what the configured speaker understands), and its speed (1 is normal). */
    voice?: string;
    speed?: number;
    /**
     * With a voice: light up the word being spoken (true: a warm yellow; or a colour of your own, and optionally the
     * colour of the words already spoken). Needs the words of the voice, which "--speak" writes.
     */
    captionSpoken?: true | {
        color?: string;
        pastColor?: string;
    };
    /**
     * With a voice: 'words' shows each word of a caption when it is spoken; 'whole' shows every line whole at once.
     * Default: as the reference's lines came on screen when that was measured (text.json captionLook.reveal: built
     * word by word or character by character gives 'words'), else whole.
     */
    captionReveal?: 'words' | 'whole';
    /**
     * Which lines are drawn as captions. 'reference' (default): the lines of the beats the reference showed as captions,
     * in its band. 'all': every line, also of a beat the reference only said and of a reference whose captions were not
     * read: each lies where it is said (in the clip that says it, or in the voice-over), in the reference's band when it
     * had one, else in a band near the bottom.
     */
    captionShow?: 'reference' | 'all';
    /**
     * Caption colour and the colour of its outline. Defaults: as the reference's captions looked when that was measured
     * (text.json captionLook: on a plate, outlined, plain), else white on a dark outline.
     */
    captionColor?: string;
    captionOutline?: string;
    /** The words of the reference's bar (sections laid on through the video; retarget/titles.ts), from the left. */
    bar?: string[];
    note?: string;
}
export interface SoundBed {
    footage: string;
    shots: [number, number];
    in?: number;
    audio?: number;
}
/** What is wrong with the beds of a fill: each a clip and a range of shots, the ranges apart. */
export declare const bedProblems: (beds: unknown, shots: number) => Problem[];
export interface RetargetInput {
    measure: Measure;
    /** An explicit output rate; a filled template keeps its already chosen canvas rate. */
    fps?: number;
    text?: TextTrack;
    /** The reference's speech: roles follow it, and speech that no caption covers gets beats of its own. */
    transcript?: Transcript;
    /**
     * The beats when they are known already (a template keeps them), in source frames; shown: false for a beat that was
     * only said. Without them they come from text and transcript. The caption band is set from text's captions either way.
     */
    beats?: {
        start: number;
        end: number;
        shown?: boolean;
        speech?: 'on-camera';
    }[];
    /** The confirmed kinds of the reference's speech (describe/speech-kind.ts), for beats read from text and transcript here. */
    kinds?: readonly KindRange[];
    /**
     * The beats whose lines the person of a clip says (dialogue beats a clip's speech covers): the voice never speaks
     * them, their time is the reference's, and a note says so. Their captions are drawn as the beat's "shown" says.
     */
    dialogue?: readonly number[];
    /**
     * How far the beats a clip says were really said from their asked slots, in seconds (template/speech-rules.ts,
     * heardShifts: the clips' measured speech): the caption of such a beat follows what was said.
     */
    heard?: Readonly<Record<number, {
        start: number;
        end: number;
    }>>;
    /** How fast the reference's speaker spoke (default: from the transcript), for the warning about lines too long to say. */
    pace?: Pace;
    plan: RetargetPlan;
    /**
     * Speech timing. frames[i] is how long the new caption line i is spoken (0 for an empty line). When given, time is
     * re-flowed: each caption beat takes the length of its spoken line, the pauses between beats stay as the reference
     * has them, and every shot boundary moves with the beat it falls in. Without it, the reference's own timing is kept.
     */
    spoken?: {
        frames: number[];
        /**
         * true: a beat never gets shorter than it is in the reference; a line that is said faster leaves air after it.
         * The video is then as long as its reference unless a line runs over, and every cut stays on the reference's
         * rhythm. false (default): a beat takes the length of its spoken line, shorter or longer.
         */
        hold?: boolean;
        /**
         * next[i]: line i+1 follows line i in the same take of the voice (takes.ts), this many frames after line i starts.
         * Beat i then lasts exactly that long and the next beat begins where its line does: the pause between them is
         * the speaker's, not the reference's, and the picture follows the voice.
         */
        next?: readonly (number | undefined)[];
    };
    /** The words file of the plan's sound, relative to the project: the sound material names it and captions may follow it. */
    wordsFile?: string;
    /**
     * The plan's own sound file when a voice took its place as the plan's sound (--speak): music. It lies under the
     * voice for the whole video, lowered while a line is spoken (timeline/mix.ts), and fades out like any sound of a plan.
     */
    music?: string;
    /**
     * Where the reference's music stops for a moment (sound/breaks.ts; seconds of the reference), as the music plan
     * records them: the music track gets a gap on each, moved with the shots when time is re-flowed.
     */
    musicBreaks?: readonly {
        from: number;
        to: number;
    }[];
    /**
     * The frame rate and length of each footage file the plan names, by its path in the plan: "in": "continue" and the
     * speech of clips are counted on them. The caller reads them (retarget/clips.ts); retarget reads no files.
     */
    footage?: Readonly<Record<string, FootageClock>>;
    /**
     * What each clip made with speech says, by its path (retarget/clips.ts): the shots that play and sound it last until
     * its last word ends, lengthened when they are shorter (runs.ts), and the captions of the beats it says are laid
     * where it says them.
     */
    clipSpeech?: Readonly<Record<string, ClipSpeech>>;
    /**
     * The lines each clip with a speech receipt says, by its path (project/said.ts, as the build reads them): the shots
     * that sound a clip take their length from them ("follow", speech-lengths.ts).
     */
    said?: Readonly<Record<string, SaidClip>>;
    /** Paths (as written in the plan) of AI-generated clips whose spans separate narration must never overlap. */
    nativeClips?: readonly string[];
}
/** How far music lies under a spoken line, in dB (timeline/mix.ts, DUCK_DB); in the pauses and without speech it plays at its own level. */
export declare const UNDER_VOICE_DB: number;
/** Seconds over which a plan's sound fades out when it is longer than the video (AudioTrack.fadeOut). */
export declare const SOUND_FADE_SECONDS = 1;
/**
 * Where the spoken lines start in the re-flowed video, for laying the voice clips on a track. slots: each beat's length
 * in the reference (project frames); reference: the reference's length.
 */
export interface RetargetTiming {
    starts: number[];
    total: number;
    map: (frame: number) => number;
    slots: number[];
    reference: number;
}
/** lengths: each segment's frames when some follow speech (video.json then writes "follow" in place of them). */
export interface RetargetOutput extends RetargetResult {
    timing?: RetargetTiming;
    lengths?: number[];
}
export interface RetargetResult {
    project?: Project;
    problems: Problem[];
    notes: string[];
}
export declare const FILL_KINDS: readonly ["footage", "picture", "color", "card", "keep", "scene"];
/** The largest zoom rate a fill may ask for: at 0.3 a picture is a third larger after one second. */
export declare const MAX_ZOOM_RATE = 0.3;
/** Reject malformed caption overrides before a fill writes a project or requests speech. */
export declare const captionOptionProblems: (plan: RetargetPlan) => Problem[];
/** Problems of the values of a footage or picture fill that every caller checks the same way: zoom, fit, ground. */
export declare const fillValueProblems: (s: Record<string, unknown>, at: string) => Problem[];
/** [x, y, width, height] in fractions of the canvas or a picture, inside it. */
export declare const isFractionBox: (v: unknown) => v is Box;
/** A caption line as it is to be spoken: every "say" entry applied. */
export declare const spokenForm: (line: string, say: RetargetPlan["say"]) => string;
/** Frames of air after a spoken line before its caption may give way to the next. */
export declare const LINE_TAIL = 4;
/**
 * The re-flow: a piecewise linear map from the reference's time to the new time. Its knots are the start and the
 * end of every caption beat; before the first beat and after the last, time passes as in the reference. With hold,
 * a beat is at least as long as it was.
 */
export declare const reflow: (beats: {
    start: number;
    end: number;
}[], spoken: number[], total: number, hold?: boolean, next?: readonly (number | undefined)[]) => {
    map: (frame: number) => number;
    starts: number[];
    ends: number[];
    total: number;
};
/**
 * The reference's measurement on the re-flowed clock: every boundary, shot and event moved by the same map as the
 * project was. A re-flowed remake is scored against this, not against the reference's own clock, or every cut that
 * moved with its spoken line would count as wrong. Rhythm and the picture signature are tied to the old clock and
 * are left empty.
 */
export declare const reflowMeasure: (m: Measure, map: (frame: number) => number, total: number, requestedFps?: number) => Measure;
export declare const retarget: (input: RetargetInput) => RetargetOutput;
