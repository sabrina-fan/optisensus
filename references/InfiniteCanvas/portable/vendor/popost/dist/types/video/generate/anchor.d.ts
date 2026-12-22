/**
 * The anchor picture of a list (generate/index.ts, makeMaterials): one picture that carries what the clips share from
 * one clip to the others when the agent declared nothing finer. A frame of one of the requested clips (the first that
 * is not a close-up), or a picture of the caller's (--anchor-image, --character). Clips with a cast, clips made from
 * frames and clips that say "anchor": false take none; a clip of a sitting takes its sitting's picture instead of the
 * frame of the anchor clip (sitting.ts).
 */
import type { Runtime } from '../../runtime';
import type { MaterialRequest } from './index';
/** The picture that carries what the clips share (a person, a product, a place) from one clip to the others, beside the clips. */
export declare const ANCHOR_FILE = "anchor.jpg";
/**
 * A clip that may give or take the anchor picture: any clip whose request does not say "anchor": false and that is not
 * made from frames (a model starts from a frame or follows references, not both).
 */
export declare const takesAnchor: (r: MaterialRequest) => boolean;
/** A clip that gives or takes the frame of the anchor clip: one of its sitting takes its sitting's picture instead. */
export declare const takesClipAnchor: (r: MaterialRequest) => boolean;
/**
 * Which clip the others should look like: the first one that is not a close-up (a close-up shows a hand or a
 * fabric, not who is in the video), else the first clip. Clips that opted out are passed over.
 */
export declare const anchorIndex: (requests: MaterialRequest[]) => number;
/** A frame from the middle of a clip, as a picture a generator can take as a reference. */
export declare const grabAnchor: (rt: Runtime, clip: string, out: string) => Promise<void>;
/**
 * A picture the caller gives as the anchor of every clip (a path in the project): no clip is made first for it.
 * person: the picture is one person (a character of the user's library), with what is known of them.
 */
export interface AnchorPicture {
    file: string;
    person?: {
        name?: string;
        description?: string;
    };
}
/** Where the anchor picture of a run came from. */
export type AnchorSource = 'clip' | 'image' | 'character';
/**
 * The sentence that points a clip at the anchor picture. It asks only for what the clip shares with the picture to
 * look the same, so it holds for a clip of a product alone as for one of a person: it never asks for a person.
 */
export declare const anchorSentence: (n: number, source: AnchorSource, person?: AnchorPicture["person"]) => string;
/** A request with the anchor picture as its last reference, and the sentence that points at it. */
export declare const anchored: (r: MaterialRequest, picture: string, source: AnchorSource, person?: AnchorPicture["person"], product?: boolean) => MaterialRequest;
