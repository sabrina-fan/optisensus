import type { Runtime } from '../../runtime';
export interface CastVisualEvidence {
    kind: 'observed' | 'measured' | 'user' | 'unknown';
    detail: string;
    source?: string;
    file?: string;
    sha256?: string;
    media?: 'frame' | 'audio' | 'video' | 'data';
    frame?: number;
    /** Seconds on the evidence file, consistent with the replication contract. */
    at?: [number, number];
}
export interface CastVisual {
    /** Open vocabulary: live action, cel animation, ink illustration, clay 3D, and other media are all valid. */
    medium?: string;
    style?: string[];
    /** Select for photographic humans; leave deliberately stylized characters unchanged. */
    realism?: 'natural-human';
    framing?: 'portrait' | 'full-body';
    /** Observed presentation traits, kept separately from a real person's identity. */
    archetype?: {
        ageFeel?: string;
        build?: string;
        wardrobe?: string;
        presence?: string;
        facialStyle?: string;
    };
    evidence?: CastVisualEvidence[];
}
export interface CastRole {
    id: string;
    description: string;
    identity?: 'new' | 'user' | 'reference';
    /** Required only when the user explicitly requests the reference person's identity. */
    permission?: string;
    /** A layout/presenter instruction alone never selects the reference person's face. */
    referenceSelection?: 'same-person';
    image?: string;
    sha256?: string;
    provenance?: string;
    /** Shot ids when one generated file contains several shots of this role. */
    shots?: string[];
    /** Omitted in legacy manifests; their photographic reference preparation remains unchanged. */
    visual?: CastVisual;
    /**
     * The look the identity picture is made in (clothes, what the person wears or carries, hair), in plain words, when
     * the role has one main look through the video: identity and look are then one picture. Left out, the picture is
     * neutral, for a role with several looks, each carried by a look picture of its own sitting (sitting.ts). Used only
     * for the identity picture's prompt; the clips' cast sentence is unchanged by it.
     */
    look?: string;
}
export interface CastManifest {
    version: 1;
    roles: CastRole[];
}
export declare const CAST_FILE = "cast.json";
export declare const personPrompt: RegExp;
export declare const castVisualInstruction: (role: CastRole) => string;
export declare const castPrompt: (role: CastRole) => string;
export declare const readCast: (rt: Runtime, dir: string) => Promise<CastManifest>;
export declare const castImages: (rt: Runtime, dir: string, ids: string[], uses?: ReadonlyMap<string, number>) => Promise<{
    images: string[];
    instruction: string;
    legacyInstructions?: string[];
}>;
export declare const completeCast: (rt: Runtime, dir: string, id: string, from: string, provenance: string) => Promise<CastRole>;
