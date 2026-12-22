/** Reference fidelity gates, separate from successful compilation, rendering and numeric similarity. */
import type { Problem } from '../types';
import { type ReplicationAudioUse, type ReplicationContract, type ReplicationSource } from './contract';
/** Caller probes and hashes the reference file itself, not its measurement JSON. */
export declare const checkReplicationSource: (contract: ReplicationContract, actual: ReplicationSource) => Problem[];
/** Call before paid generation/fill for new strict sidecars; legacy projects are skipped by the caller. */
export declare const checkReplicationReadiness: (c: ReplicationContract) => Problem[];
/** Check all audio entry routes. Merely choosing English, having TTS, or importing a WAV is not narration permission. */
export declare const checkReplicationAudio: (c: ReplicationContract, uses: readonly ReplicationAudioUse[], options?: {
    complete?: boolean;
}) => Problem[];
/**
 * How far the final may run from the retained reference interval, as a share of its length. A timeline that follows
 * the voice rarely lands on the reference's frame, and a viewer does not hear or see a few per cent: within near it
 * passes, within far it passes with a note for the delivery (a warning that does not hold acceptance back), and only
 * further off does it fail. It used to be one frame, which sent agents round after round of re-timing.
 */
export declare const LENGTH_SLACK: {
    readonly near: 0.03;
    readonly far: 0.1;
};
export interface ReplicationAssessment {
    artifactReady: boolean;
    requirementsMet: boolean | null;
    qualityStatus: 'not_rendered' | 'needs_review' | 'needs_iteration' | 'accepted' | 'failed';
    problems: Problem[];
}
/** No numeric similarity score can turn missing/failed requirements into acceptance. */
export declare const assessReplication: (c: ReplicationContract, input: unknown, actualArtifact?: ReplicationSource) => ReplicationAssessment;
