import { type ReplicationEvent, type ReplicationEvidence } from './contract';
export declare const SCHEMA_FILES: readonly string[];
interface FileFormat {
    readonly fields: Readonly<Record<string, string>>;
    readonly otherFields: 'refused' | 'ignored';
}
/** A valid evidence entry: a stretch of the source's sound, heard. */
export declare const EXAMPLE_EVIDENCE: ReplicationEvidence;
/** A valid event: a line typed character by character, seen on a frame of the source. */
export declare const EXAMPLE_EVENT: ReplicationEvent;
/** What `popost video replication schema` prints; `only` limits it to one of SCHEMA_FILES. */
export declare const replicationSchema: (only?: string) => {
    note: string;
    files: {
        [k: string]: FileFormat;
    };
    shapes: {
        evidence: FileFormat;
        "replication.review.json": string;
    };
    examples: {
        event: {
            id: string;
            kind: "action" | "transition" | "camera" | "typing" | "digit-reveal" | "mark" | "visibility" | "prop-causality" | "text-reveal" | "comparison";
            span: [number, number];
            objects: string[];
            description: string;
            evidence: {
                kind: "unknown" | "measured" | "user" | "observed";
                detail: string;
                file?: string | undefined;
                sha256?: string | undefined;
                media?: "video" | "frame" | "data" | "audio" | undefined;
                frame?: number | undefined;
                at?: [number, number] | undefined;
            }[];
            text?: string | undefined;
            mechanism?: "words" | "characters" | "at-once" | "digit-roll" | undefined;
            owner?: "unknown" | "before" | "this" | undefined;
            states?: {
                before: string;
                after: string;
            } | undefined;
        };
        evidence: {
            kind: "unknown" | "measured" | "user" | "observed";
            detail: string;
            file?: string | undefined;
            sha256?: string | undefined;
            media?: "video" | "frame" | "data" | "audio" | undefined;
            frame?: number | undefined;
            at?: [number, number] | undefined;
        };
    };
};
export {};
