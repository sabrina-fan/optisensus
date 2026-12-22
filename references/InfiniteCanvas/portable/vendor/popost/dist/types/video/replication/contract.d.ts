/** Portable reference constraints. Reading media and verifying evidence hashes belong to the caller. */
import { z } from 'zod';
import type { Problem } from '../types';
export declare const REPLICATION_FILE = "replication.json";
export declare const REVIEW_FILE = "replication.review.json";
/** Where a schema error's fix points: the command that prints every field of these files (replication/schema.ts). */
export declare const SCHEMA_HINT = "popost video replication schema lists every field with its type and allowed values, and a valid event and evidence entry.";
export declare const REPLICATION_FORMAT = "popost-video-replication";
export declare const PRESENCE: readonly ["present", "absent", "unknown"];
export declare const AUDIO_ROLES: readonly ["dialogue", "narration", "music", "effects", "ambient", "unknown"];
export declare const EVENT_KINDS: readonly ["typing", "digit-reveal", "mark", "camera", "transition", "visibility", "prop-causality", "action", "text-reveal", "comparison"];
export declare const REVIEW_STATUSES: readonly ["pending", "passed", "failed", "unknown"];
export declare const evidenceSchema: z.ZodObject<{
    kind: z.ZodEnum<{
        unknown: "unknown";
        measured: "measured";
        user: "user";
        observed: "observed";
    }>;
    detail: z.ZodString;
    file: z.ZodOptional<z.ZodString>;
    sha256: z.ZodOptional<z.ZodString>;
    media: z.ZodOptional<z.ZodEnum<{
        video: "video";
        frame: "frame";
        data: "data";
        audio: "audio";
    }>>;
    frame: z.ZodOptional<z.ZodNumber>;
    at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
}, z.core.$strict>;
export type ReplicationEvidence = z.infer<typeof evidenceSchema>;
declare const findingSchema: z.ZodObject<{
    status: z.ZodEnum<{
        pending: "pending";
        unknown: "unknown";
        failed: "failed";
        passed: "passed";
    }>;
    evidence: z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            unknown: "unknown";
            measured: "measured";
            user: "user";
            observed: "observed";
        }>;
        detail: z.ZodString;
        file: z.ZodOptional<z.ZodString>;
        sha256: z.ZodOptional<z.ZodString>;
        media: z.ZodOptional<z.ZodEnum<{
            video: "video";
            frame: "frame";
            data: "data";
            audio: "audio";
        }>>;
        frame: z.ZodOptional<z.ZodNumber>;
        at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type ReplicationFinding = z.infer<typeof findingSchema>;
declare const audioUseSchema: z.ZodObject<{
    kind: z.ZodEnum<{
        sound: "sound";
        bed: "bed";
        speak: "speak";
        native: "native";
    }>;
    role: z.ZodEnum<{
        music: "music";
        unknown: "unknown";
        dialogue: "dialogue";
        narration: "narration";
        effects: "effects";
        ambient: "ambient";
    }>;
    speech: z.ZodEnum<{
        unknown: "unknown";
        absent: "absent";
        present: "present";
    }>;
    evidence: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            unknown: "unknown";
            measured: "measured";
            user: "user";
            observed: "observed";
        }>;
        detail: z.ZodString;
        file: z.ZodOptional<z.ZodString>;
        sha256: z.ZodOptional<z.ZodString>;
        media: z.ZodOptional<z.ZodEnum<{
            video: "video";
            frame: "frame";
            data: "data";
            audio: "audio";
        }>>;
        frame: z.ZodOptional<z.ZodNumber>;
        at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export type ReplicationAudioUse = z.infer<typeof audioUseSchema>;
declare const clockSchema: z.ZodObject<{
    fps: z.ZodNumber;
    frames: z.ZodNumber;
}, z.core.$strict>;
export type ReplicationClock = z.infer<typeof clockSchema>;
declare const sourceSchema: z.ZodObject<{
    fps: z.ZodNumber;
    frames: z.ZodNumber;
    fingerprint: z.ZodString;
}, z.core.$strict>;
export type ReplicationSource = z.infer<typeof sourceSchema>;
export declare const reviewSchema: z.ZodObject<{
    sourceFingerprint: z.ZodString;
    sourceRevision: z.ZodOptional<z.ZodString>;
    production: z.ZodEnum<{
        failed: "failed";
        rendered: "rendered";
        planned: "planned";
        generating: "generating";
    }>;
    artifactFingerprint: z.ZodOptional<z.ZodString>;
    target: z.ZodOptional<z.ZodObject<{
        fps: z.ZodNumber;
        frames: z.ZodNumber;
    }, z.core.$strict>>;
    audio: z.ZodOptional<z.ZodObject<{
        status: z.ZodEnum<{
            pending: "pending";
            unknown: "unknown";
            failed: "failed";
            passed: "passed";
        }>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
    visual: z.ZodOptional<z.ZodObject<{
        status: z.ZodEnum<{
            pending: "pending";
            unknown: "unknown";
            failed: "failed";
            passed: "passed";
        }>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
    events: z.ZodOptional<z.ZodArray<z.ZodObject<{
        status: z.ZodEnum<{
            pending: "pending";
            unknown: "unknown";
            failed: "failed";
            passed: "passed";
        }>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
        id: z.ZodString;
    }, z.core.$strict>>>;
    joins: z.ZodOptional<z.ZodArray<z.ZodObject<{
        status: z.ZodEnum<{
            pending: "pending";
            unknown: "unknown";
            failed: "failed";
            passed: "passed";
        }>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
        at: z.ZodNumber;
    }, z.core.$strict>>>;
    audioUses: z.ZodOptional<z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            sound: "sound";
            bed: "bed";
            speak: "speak";
            native: "native";
        }>;
        role: z.ZodEnum<{
            music: "music";
            unknown: "unknown";
            dialogue: "dialogue";
            narration: "narration";
            effects: "effects";
            ambient: "ambient";
        }>;
        speech: z.ZodEnum<{
            unknown: "unknown";
            absent: "absent";
            present: "present";
        }>;
        evidence: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>>;
    }, z.core.$strict>>>;
}, z.core.$strict>;
export type ReplicationReview = z.infer<typeof reviewSchema>;
export declare const eventSchema: z.ZodObject<{
    id: z.ZodString;
    kind: z.ZodEnum<{
        action: "action";
        transition: "transition";
        camera: "camera";
        typing: "typing";
        "digit-reveal": "digit-reveal";
        mark: "mark";
        visibility: "visibility";
        "prop-causality": "prop-causality";
        "text-reveal": "text-reveal";
        comparison: "comparison";
    }>;
    span: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
    objects: z.ZodArray<z.ZodString>;
    description: z.ZodString;
    text: z.ZodOptional<z.ZodString>;
    mechanism: z.ZodOptional<z.ZodEnum<{
        words: "words";
        characters: "characters";
        "at-once": "at-once";
        "digit-roll": "digit-roll";
    }>>;
    owner: z.ZodOptional<z.ZodEnum<{
        unknown: "unknown";
        before: "before";
        this: "this";
    }>>;
    states: z.ZodOptional<z.ZodObject<{
        before: z.ZodString;
        after: z.ZodString;
    }, z.core.$strict>>;
    evidence: z.ZodArray<z.ZodObject<{
        kind: z.ZodEnum<{
            unknown: "unknown";
            measured: "measured";
            user: "user";
            observed: "observed";
        }>;
        detail: z.ZodString;
        file: z.ZodOptional<z.ZodString>;
        sha256: z.ZodOptional<z.ZodString>;
        media: z.ZodOptional<z.ZodEnum<{
            video: "video";
            frame: "frame";
            data: "data";
            audio: "audio";
        }>>;
        frame: z.ZodOptional<z.ZodNumber>;
        at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type ReplicationEvent = z.infer<typeof eventSchema>;
export declare const contractSchema: z.ZodObject<{
    format: z.ZodLiteral<"popost-video-replication">;
    version: z.ZodLiteral<1>;
    source: z.ZodObject<{
        fps: z.ZodNumber;
        frames: z.ZodNumber;
        fingerprint: z.ZodString;
    }, z.core.$strict>;
    audio: z.ZodObject<{
        sourceSpeech: z.ZodEnum<{
            unknown: "unknown";
            absent: "absent";
            present: "present";
        }>;
        sourceRoles: z.ZodArray<z.ZodEnum<{
            music: "music";
            unknown: "unknown";
            dialogue: "dialogue";
            narration: "narration";
            effects: "effects";
            ambient: "ambient";
        }>>;
        targetSpeech: z.ZodOptional<z.ZodEnum<{
            unknown: "unknown";
            absent: "absent";
            present: "present";
        }>>;
        music: z.ZodOptional<z.ZodEnum<{
            none: "none";
            preserve: "preserve";
            requested: "requested";
        }>>;
        musicEvidence: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>>;
        narration: z.ZodEnum<{
            preserve: "preserve";
            requested: "requested";
            forbid: "forbid";
        }>;
        userOverride: z.ZodOptional<z.ZodObject<{
            instruction: z.ZodString;
            evidence: z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    unknown: "unknown";
                    measured: "measured";
                    user: "user";
                    observed: "observed";
                }>;
                detail: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                sha256: z.ZodOptional<z.ZodString>;
                media: z.ZodOptional<z.ZodEnum<{
                    video: "video";
                    frame: "frame";
                    data: "data";
                    audio: "audio";
                }>>;
                frame: z.ZodOptional<z.ZodNumber>;
                at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>;
    visual: z.ZodObject<{
        medium: z.ZodString;
        style: z.ZodArray<z.ZodString>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>;
    inventory: z.ZodOptional<z.ZodObject<{
        status: z.ZodEnum<{
            unknown: "unknown";
            complete: "complete";
        }>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
    events: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        kind: z.ZodEnum<{
            action: "action";
            transition: "transition";
            camera: "camera";
            typing: "typing";
            "digit-reveal": "digit-reveal";
            mark: "mark";
            visibility: "visibility";
            "prop-causality": "prop-causality";
            "text-reveal": "text-reveal";
            comparison: "comparison";
        }>;
        span: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
        objects: z.ZodArray<z.ZodString>;
        description: z.ZodString;
        text: z.ZodOptional<z.ZodString>;
        mechanism: z.ZodOptional<z.ZodEnum<{
            words: "words";
            characters: "characters";
            "at-once": "at-once";
            "digit-roll": "digit-roll";
        }>>;
        owner: z.ZodOptional<z.ZodEnum<{
            unknown: "unknown";
            before: "before";
            this: "this";
        }>>;
        states: z.ZodOptional<z.ZodObject<{
            before: z.ZodString;
            after: z.ZodString;
        }, z.core.$strict>>;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
    scope: z.ZodOptional<z.ZodObject<{
        span: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
        reason: z.ZodString;
        evidence: z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                unknown: "unknown";
                measured: "measured";
                user: "user";
                observed: "observed";
            }>;
            detail: z.ZodString;
            file: z.ZodOptional<z.ZodString>;
            sha256: z.ZodOptional<z.ZodString>;
            media: z.ZodOptional<z.ZodEnum<{
                video: "video";
                frame: "frame";
                data: "data";
                audio: "audio";
            }>>;
            frame: z.ZodOptional<z.ZodNumber>;
            at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
    review: z.ZodOptional<z.ZodObject<{
        sourceFingerprint: z.ZodString;
        sourceRevision: z.ZodOptional<z.ZodString>;
        production: z.ZodEnum<{
            failed: "failed";
            rendered: "rendered";
            planned: "planned";
            generating: "generating";
        }>;
        artifactFingerprint: z.ZodOptional<z.ZodString>;
        target: z.ZodOptional<z.ZodObject<{
            fps: z.ZodNumber;
            frames: z.ZodNumber;
        }, z.core.$strict>>;
        audio: z.ZodOptional<z.ZodObject<{
            status: z.ZodEnum<{
                pending: "pending";
                unknown: "unknown";
                failed: "failed";
                passed: "passed";
            }>;
            evidence: z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    unknown: "unknown";
                    measured: "measured";
                    user: "user";
                    observed: "observed";
                }>;
                detail: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                sha256: z.ZodOptional<z.ZodString>;
                media: z.ZodOptional<z.ZodEnum<{
                    video: "video";
                    frame: "frame";
                    data: "data";
                    audio: "audio";
                }>>;
                frame: z.ZodOptional<z.ZodNumber>;
                at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
        visual: z.ZodOptional<z.ZodObject<{
            status: z.ZodEnum<{
                pending: "pending";
                unknown: "unknown";
                failed: "failed";
                passed: "passed";
            }>;
            evidence: z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    unknown: "unknown";
                    measured: "measured";
                    user: "user";
                    observed: "observed";
                }>;
                detail: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                sha256: z.ZodOptional<z.ZodString>;
                media: z.ZodOptional<z.ZodEnum<{
                    video: "video";
                    frame: "frame";
                    data: "data";
                    audio: "audio";
                }>>;
                frame: z.ZodOptional<z.ZodNumber>;
                at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
        events: z.ZodOptional<z.ZodArray<z.ZodObject<{
            status: z.ZodEnum<{
                pending: "pending";
                unknown: "unknown";
                failed: "failed";
                passed: "passed";
            }>;
            evidence: z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    unknown: "unknown";
                    measured: "measured";
                    user: "user";
                    observed: "observed";
                }>;
                detail: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                sha256: z.ZodOptional<z.ZodString>;
                media: z.ZodOptional<z.ZodEnum<{
                    video: "video";
                    frame: "frame";
                    data: "data";
                    audio: "audio";
                }>>;
                frame: z.ZodOptional<z.ZodNumber>;
                at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strict>>;
            id: z.ZodString;
        }, z.core.$strict>>>;
        joins: z.ZodOptional<z.ZodArray<z.ZodObject<{
            status: z.ZodEnum<{
                pending: "pending";
                unknown: "unknown";
                failed: "failed";
                passed: "passed";
            }>;
            evidence: z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    unknown: "unknown";
                    measured: "measured";
                    user: "user";
                    observed: "observed";
                }>;
                detail: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                sha256: z.ZodOptional<z.ZodString>;
                media: z.ZodOptional<z.ZodEnum<{
                    video: "video";
                    frame: "frame";
                    data: "data";
                    audio: "audio";
                }>>;
                frame: z.ZodOptional<z.ZodNumber>;
                at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strict>>;
            at: z.ZodNumber;
        }, z.core.$strict>>>;
        audioUses: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                sound: "sound";
                bed: "bed";
                speak: "speak";
                native: "native";
            }>;
            role: z.ZodEnum<{
                music: "music";
                unknown: "unknown";
                dialogue: "dialogue";
                narration: "narration";
                effects: "effects";
                ambient: "ambient";
            }>;
            speech: z.ZodEnum<{
                unknown: "unknown";
                absent: "absent";
                present: "present";
            }>;
            evidence: z.ZodOptional<z.ZodArray<z.ZodObject<{
                kind: z.ZodEnum<{
                    unknown: "unknown";
                    measured: "measured";
                    user: "user";
                    observed: "observed";
                }>;
                detail: z.ZodString;
                file: z.ZodOptional<z.ZodString>;
                sha256: z.ZodOptional<z.ZodString>;
                media: z.ZodOptional<z.ZodEnum<{
                    video: "video";
                    frame: "frame";
                    data: "data";
                    audio: "audio";
                }>>;
                frame: z.ZodOptional<z.ZodNumber>;
                at: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strict>>>;
        }, z.core.$strict>>>;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type ReplicationContract = z.infer<typeof contractSchema>;
/** Unknown evidence never establishes a source fact, even when its prose says "pass". */
export declare const knownEvidence: (evidence: readonly ReplicationEvidence[]) => boolean;
export declare const explicitSpeechOverride: (override: {
    instruction: string;
    evidence: ReplicationEvidence[];
} | undefined) => boolean;
/** Lyrics do not require new spoken lines when no source soundtrack is preserved. */
export declare const effectiveTargetSpeech: (c: ReplicationContract) => (typeof PRESENCE)[number];
/** Absence of a sidecar is handled by the caller; malformed or unsupported sidecars are never silently ignored. */
export declare const parseReplicationContract: (value: unknown) => {
    contract?: ReplicationContract;
    problems: Problem[];
};
export declare const parseReplicationReview: (value: unknown) => {
    review?: ReplicationReview;
    problems: Problem[];
};
export {};
