/** Decoded presentation timestamps keep VFR analysis indices independent of an average contract rate. */
import type { Runtime } from '../../runtime';
import type { ReplicationSource } from './contract';
export interface SourceClockFrame {
    index: number;
    ptsSeconds: number;
    rawPtsSeconds: number;
    durationSeconds: number;
    normalizedFrame: number;
}
export interface SourceClockMap {
    version: 1;
    method: 'decoded-passthrough-framecrc';
    contractFPS: number;
    frames: SourceClockFrame[];
    originPTSSeconds: number;
    declaredDurationSeconds: number;
    nonUniform: boolean;
    note: string;
}
export declare const sourceClockOf: (crc: string, source: Pick<ReplicationSource, "fps" | "frames">) => SourceClockMap;
export declare const inspectSourceClock: (rt: Runtime, reference: string, source: ReplicationSource) => Promise<SourceClockMap & {
    sourceFingerprint: string;
}>;
