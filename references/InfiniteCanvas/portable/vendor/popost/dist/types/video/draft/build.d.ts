/**
 * The draft builder: a measurement becomes a first project, with no model involved.
 * - one segment per shot, with the measured transition into it;
 * - the shot's picture is a frame of the source, taken where the shot is clean (after the transition in, before the
 *   first element appears), with the measured camera move;
 * - every element that appears becomes a picture item cut out of the source once it has settled, with the entrance
 *   the measurement saw, and the exit when a matching disappearance was seen.
 * Everything approximated or left out is listed in the notes, so a model (or a person) knows what to look at.
 */
import type { Runtime } from '../../runtime';
import type { Measure, Project } from '../types';
export interface DraftNote {
    at: string;
    kind: 'approximate' | 'left-out' | 'inferred';
    message: string;
}
export interface DraftResult {
    project: Project;
    notes: DraftNote[];
}
export interface DraftOptions {
    video: string;
    measure: Measure;
    outDir: string;
    minConfidence?: number;
    /**
     * What fills each shot. 'still' (default): one clean frame of the reference with the measured camera move, and
     * every measured element as an item: everything is rebuilt, which is the hard case and the loop's floor.
     * 'video': the reference's own footage for that shot, frame for frame, with its sound: nothing is rebuilt, the
     * segments only mark where each shot is, ready to be replaced one by one.
     */
    footage?: 'still' | 'video';
}
export declare const buildDraft: (rt: Runtime, o: DraftOptions) => Promise<DraftResult>;
