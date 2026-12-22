/** File-bound evidence and portable replication sidecars. Legacy projects have no sidecar. */
import type { Runtime } from '../../runtime';
import type { Problem } from '../types';
import { type ReplicationContract } from './contract';
export interface EvidenceFile {
    file: string;
    sha256: string;
}
/** Keep project choices separate from the immutable reference reading when a template is filled again. */
export declare const replicationWithIntent: (source: ReplicationContract, project: ReplicationContract | undefined) => ReplicationContract;
/** Collect only typed file evidence, never interpret a URL or prose as an inspected media file. */
export declare const evidenceFiles: (value: unknown) => EvidenceFile[];
export declare const evidenceProblems: (rt: Runtime, root: string, value: unknown) => Promise<Problem[]>;
export declare const readReplication: (rt: Runtime, root: string) => Promise<{
    contract?: ReplicationContract;
    problems: Problem[];
}>;
/** A copied template remains verifiable when the source directory moves or disappears. */
export declare const copyReplication: (rt: Runtime, from: string, to: string, options?: {
    preserveIntent?: boolean;
    intentFrom?: string;
}) => Promise<Problem[]>;
