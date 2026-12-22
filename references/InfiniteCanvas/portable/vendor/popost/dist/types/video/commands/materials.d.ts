import type { Runtime } from '../../runtime';
import { type AnchorPicture } from '../generate/index';
/** --anchor-image: the caller's picture as a path in the project; a file from elsewhere is copied to assets/anchor-image.<ext>. */
export declare const givenAnchor: (rt: Runtime, dir: string, given: string) => Promise<AnchorPicture>;
/** --character: a character of the user's popost.ai library, its picture downloaded into the project. A key never reaches the message. */
export declare const characterOf: (rt: Runtime, dir: string, id: string) => Promise<AnchorPicture>;
export declare const materials: import("../../workflow/subcommands").Subcommand;
