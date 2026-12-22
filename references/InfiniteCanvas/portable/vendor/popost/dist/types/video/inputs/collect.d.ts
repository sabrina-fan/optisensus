import type { Runtime } from '../../runtime';
import { type AnchorPicture, type MaterialRequest } from '../generate/index';
import { type BeatTimes } from '../generate/dialogue';
import { type Sitting } from '../generate/sitting';
import { type PromptPolicy } from '../prompt-lang';
import type { Problem } from '../types';
/** A picture that goes to a model with a request, and what it is there. */
export interface SentPicture {
    file: string;
    role: 'product' | 'cast' | 'reference' | 'first frame' | 'last frame' | 'anchor' | 'sitting';
    name: string;
}
export interface ShownClip {
    key: string;
    kind: 'video' | 'image';
    file: string;
    /** The request's own words, and the whole prompt as it is sent (product block, cast and sound sentences included). */
    what: string;
    prompt: string;
    seconds?: number;
    aspect?: string;
    model?: string;
    resolution?: string;
    /** null: no price is known (a generator of the user's own, or the quote could not be read: priceNote says). */
    credits: number | null;
    priceNote?: string;
    pictures: SentPicture[];
    sounds: string[];
    clips: string[];
    products: string[];
    cast: string[];
    notes: string[];
}
export interface ShownVoice {
    key: string;
    speaker: string;
    voice: string;
    /** The voice on the platform, when it is one. */
    id?: string;
    name?: string;
    language?: string;
    speed: number;
    lines: string[];
    credits: number | null;
    priceNote?: string;
    /** A recording the user can hear, in the project, and where it comes from; none when there is none without paying. */
    sample?: {
        file: string;
        from: string;
    };
    /** No free sample: the cheapest paid one, one sentence, with its price, for the user to ask for. */
    paidSample?: {
        text: string;
        credits: number | null;
        command: string;
    };
    note?: string;
}
export interface Gathered {
    problems: Problem[];
    policy: PromptPolicy;
    model?: string;
    products: {
        key: string;
        id: string;
        what: string;
        pictures: {
            file: string;
            original?: string;
            crop?: string;
            face: string;
        }[];
        confirm?: string;
    }[];
    cast: {
        key: string;
        id: string;
        description: string;
        picture?: string;
        note?: string;
    }[];
    anchor?: {
        file: string;
        note: string;
    };
    /** The sittings of the list: what their clips share and the picture that carries it (generate/sitting.ts). */
    sittings: Sitting[];
    clips: ShownClip[];
    kept: string[];
    voices: ShownVoice[];
    balance?: number;
    notes: string[];
}
/** How the model in use takes prompts, from the platform's list; "user" when it does not say or cannot be read. */
export declare const promptPolicy: (rt: Runtime) => Promise<{
    policy: PromptPolicy;
    model?: string;
}>;
/** Everything a paid run of this list would send, and what it would cost; nothing is made or charged. */
export declare const gather: (rt: Runtime, dir: string, o: {
    requests: MaterialRequest[];
    picture?: AnchorPicture;
    anchor?: boolean;
    times?: BeatTimes;
    music?: boolean;
    lang?: string;
}) => Promise<Gathered>;
