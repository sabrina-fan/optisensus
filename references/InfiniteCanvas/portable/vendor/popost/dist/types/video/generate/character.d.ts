/**
 * A character of the user's popost.ai character library as the anchor of a video's clips: GET /characters/{id} on the
 * Open API (the account and address every platform command uses) answers its name, its description and a short-lived
 * signed link to its picture. The picture is downloaded into the project, where the generator reads it as a reference
 * picture like any other file; nothing else of the character is kept.
 */
import { type PopostClient } from '../../providers/api';
import type { Runtime } from '../../runtime';
import type { AnchorPicture } from './index';
/**
 * Reads the character and puts its picture at <project>/assets/character-<id>.<ext>. A character that is still being
 * made, failed or has no picture is refused with what to do; so is an id that is not the user's (NOT_FOUND from the API).
 */
export declare const characterAnchor: (rt: Runtime, client: PopostClient, id: string, projectDir: string) => Promise<AnchorPicture>;
