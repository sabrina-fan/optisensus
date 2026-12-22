/**
 * The zod schema of video.json (types.ts Project). parseProject turns schema errors into Problems; unknown fields
 * become warnings (they are ignored), so a project written for a later version still parses.
 */
import { z } from 'zod';
import type { CameraSpec, Problem, Project } from '../types';
export declare const isColor: (s: string) => boolean;
export declare const GradientSchema: z.ZodObject<{
    type: z.ZodEnum<{
        linear: "linear";
        radial: "radial";
    }>;
    angle: z.ZodOptional<z.ZodNumber>;
    stops: z.ZodArray<z.ZodObject<{
        at: z.ZodNumber;
        color: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const CanvasSchema: z.ZodObject<{
    width: z.ZodNumber;
    height: z.ZodNumber;
    fps: z.ZodNumber;
}, z.core.$strip>;
export declare const MaterialSchema: z.ZodObject<{
    id: z.ZodString;
    kind: z.ZodEnum<{
        video: "video";
        image: "image";
        audio: "audio";
        font: "font";
        voice: "voice";
        speech: "speech";
    }>;
    file: z.ZodOptional<z.ZodString>;
    prompt: z.ZodOptional<z.ZodString>;
    note: z.ZodOptional<z.ZodString>;
    words: z.ZodOptional<z.ZodString>;
    effect: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const TransitionSchema: z.ZodObject<{
    transition: z.ZodEnum<{
        cut: "cut";
        fade: "fade";
        flash: "flash";
        dissolve: "dissolve";
        wipe: "wipe";
        slide: "slide";
        zoom: "zoom";
        spin: "spin";
        blur: "blur";
        glitch: "glitch";
        shake: "shake";
        whip: "whip";
    }>;
    frames: z.ZodOptional<z.ZodNumber>;
    direction: z.ZodOptional<z.ZodEnum<{
        left: "left";
        right: "right";
        up: "up";
        down: "down";
        "center-out": "center-out";
        "edges-in": "edges-in";
    }>>;
    mode: z.ZodOptional<z.ZodEnum<{
        push: "push";
        cover: "cover";
        reveal: "reveal";
    }>>;
    via: z.ZodOptional<z.ZodEnum<{
        black: "black";
        white: "white";
    }>>;
    ease: z.ZodOptional<z.ZodEnum<{
        out: "out";
        in: "in";
        linear: "linear";
        "in-out": "in-out";
    }>>;
    side: z.ZodOptional<z.ZodEnum<{
        both: "both";
        after: "after";
        before: "before";
    }>>;
    strength: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
/** Scales below 1 parse; check refuses them with a fix (an edge would show). */
export declare const CameraMoveSchema: z.ZodObject<{
    from: z.ZodNumber;
    to: z.ZodNumber;
    scale: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
    focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    shift: z.ZodOptional<z.ZodTuple<[z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>, z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>], null>>;
    ease: z.ZodOptional<z.ZodEnum<{
        out: "out";
        in: "in";
        linear: "linear";
        "in-out": "in-out";
    }>>;
}, z.core.$strip>;
/** Both camera forms in one object, so that unknown fields are found; the refine keeps them apart. */
export declare const CameraObjectSchema: z.ZodObject<{
    zoom: z.ZodOptional<z.ZodNumber>;
    pan: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
        from: z.ZodNumber;
        to: z.ZodNumber;
        scale: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
        focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        shift: z.ZodOptional<z.ZodTuple<[z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>, z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>], null>>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
    }, z.core.$strip>>>;
}, z.core.$strip>;
/** What a use of a picture or clip is about (types.ts Subject): a label, and its box or its keys. */
export declare const SubjectKeySchema: z.ZodObject<{
    at: z.ZodNumber;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
}, z.core.$strip>;
export declare const SubjectSchema: z.ZodObject<{
    what: z.ZodString;
    person: z.ZodOptional<z.ZodBoolean>;
    box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
    keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
        at: z.ZodNumber;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    }, z.core.$strip>>>;
}, z.core.$strip>;
/** A scene over a picture or footage base (types.ts Overlay). */
export declare const OverlaySchema: z.ZodObject<{
    scene: z.ZodString;
    slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    offset: z.ZodOptional<z.ZodNumber>;
    planned: z.ZodOptional<z.ZodNumber>;
    opening: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
}, z.core.$strip>;
/** One flat object with exactly one of material / color / scene, turned into the Base union. */
export declare const BaseObjectSchema: z.ZodObject<{
    in: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodLiteral<"continue">]>>;
    color: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        type: z.ZodEnum<{
            linear: "linear";
            radial: "radial";
        }>;
        angle: z.ZodOptional<z.ZodNumber>;
        stops: z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            color: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>]>>;
    scene: z.ZodOptional<z.ZodString>;
    slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    offset: z.ZodOptional<z.ZodNumber>;
    planned: z.ZodOptional<z.ZodNumber>;
    soundMode: z.ZodOptional<z.ZodEnum<{
        speech: "speech";
        exhibit: "exhibit";
        ambience: "ambience";
        silent: "silent";
    }>>;
    resample: z.ZodOptional<z.ZodEnum<{
        nearest: "nearest";
        interpolate: "interpolate";
    }>>;
    speed: z.ZodOptional<z.ZodNumber>;
    audio: z.ZodOptional<z.ZodCustom<number | false, number | false>>;
    material: z.ZodOptional<z.ZodString>;
    fit: z.ZodOptional<z.ZodEnum<{
        cover: "cover";
        contain: "contain";
    }>>;
    ground: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        type: z.ZodEnum<{
            linear: "linear";
            radial: "radial";
        }>;
        angle: z.ZodOptional<z.ZodNumber>;
        stops: z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            color: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>]>>;
    camera: z.ZodOptional<z.ZodPipe<z.ZodObject<{
        zoom: z.ZodOptional<z.ZodNumber>;
        pan: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
            from: z.ZodNumber;
            to: z.ZodNumber;
            scale: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
            focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            shift: z.ZodOptional<z.ZodTuple<[z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>, z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>], null>>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
        }, z.core.$strip>>>;
    }, z.core.$strip>, z.ZodTransform<import("../types").CameraRate | {
        moves: import("../types").CameraMove[];
    }, {
        zoom?: number | undefined;
        pan?: [number, number] | undefined;
        moves?: {
            from: number;
            to: number;
            scale: [number, number];
            focus?: [number, number] | undefined;
            shift?: [[number, number], [number, number]] | undefined;
            ease?: "out" | "in" | "linear" | "in-out" | undefined;
        }[] | undefined;
    }>>>;
    focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    overlay: z.ZodOptional<z.ZodObject<{
        scene: z.ZodString;
        slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
        offset: z.ZodOptional<z.ZodNumber>;
        planned: z.ZodOptional<z.ZodNumber>;
        opening: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
    }, z.core.$strip>>;
    subject: z.ZodOptional<z.ZodObject<{
        what: z.ZodString;
        person: z.ZodOptional<z.ZodBoolean>;
        box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
        keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
/** A length that follows the speech of a clip (types.ts Follow); check reports a clip it cannot follow. */
export declare const FollowSchema: z.ZodObject<{
    clip: z.ZodOptional<z.ZodString>;
    from: z.ZodOptional<z.ZodNumber>;
    until: z.ZodOptional<z.ZodNumber>;
    tail: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const SegmentSchema: z.ZodObject<{
    id: z.ZodString;
    frames: z.ZodOptional<z.ZodNumber>;
    follow: z.ZodOptional<z.ZodObject<{
        clip: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        until: z.ZodOptional<z.ZodNumber>;
        tail: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    base: z.ZodPipe<z.ZodObject<{
        in: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodLiteral<"continue">]>>;
        color: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            type: z.ZodEnum<{
                linear: "linear";
                radial: "radial";
            }>;
            angle: z.ZodOptional<z.ZodNumber>;
            stops: z.ZodArray<z.ZodObject<{
                at: z.ZodNumber;
                color: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>]>>;
        scene: z.ZodOptional<z.ZodString>;
        slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
        offset: z.ZodOptional<z.ZodNumber>;
        planned: z.ZodOptional<z.ZodNumber>;
        soundMode: z.ZodOptional<z.ZodEnum<{
            speech: "speech";
            exhibit: "exhibit";
            ambience: "ambience";
            silent: "silent";
        }>>;
        resample: z.ZodOptional<z.ZodEnum<{
            nearest: "nearest";
            interpolate: "interpolate";
        }>>;
        speed: z.ZodOptional<z.ZodNumber>;
        audio: z.ZodOptional<z.ZodCustom<number | false, number | false>>;
        material: z.ZodOptional<z.ZodString>;
        fit: z.ZodOptional<z.ZodEnum<{
            cover: "cover";
            contain: "contain";
        }>>;
        ground: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            type: z.ZodEnum<{
                linear: "linear";
                radial: "radial";
            }>;
            angle: z.ZodOptional<z.ZodNumber>;
            stops: z.ZodArray<z.ZodObject<{
                at: z.ZodNumber;
                color: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>]>>;
        camera: z.ZodOptional<z.ZodPipe<z.ZodObject<{
            zoom: z.ZodOptional<z.ZodNumber>;
            pan: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
                from: z.ZodNumber;
                to: z.ZodNumber;
                scale: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
                focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
                shift: z.ZodOptional<z.ZodTuple<[z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>, z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>], null>>;
                ease: z.ZodOptional<z.ZodEnum<{
                    out: "out";
                    in: "in";
                    linear: "linear";
                    "in-out": "in-out";
                }>>;
            }, z.core.$strip>>>;
        }, z.core.$strip>, z.ZodTransform<import("../types").CameraRate | {
            moves: import("../types").CameraMove[];
        }, {
            zoom?: number | undefined;
            pan?: [number, number] | undefined;
            moves?: {
                from: number;
                to: number;
                scale: [number, number];
                focus?: [number, number] | undefined;
                shift?: [[number, number], [number, number]] | undefined;
                ease?: "out" | "in" | "linear" | "in-out" | undefined;
            }[] | undefined;
        }>>>;
        focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        overlay: z.ZodOptional<z.ZodObject<{
            scene: z.ZodString;
            slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
            offset: z.ZodOptional<z.ZodNumber>;
            planned: z.ZodOptional<z.ZodNumber>;
            opening: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
        }, z.core.$strip>>;
        subject: z.ZodOptional<z.ZodObject<{
            what: z.ZodString;
            person: z.ZodOptional<z.ZodBoolean>;
            box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
            keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
                at: z.ZodNumber;
                box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
            }, z.core.$strip>>>;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodTransform<({
        material: string;
        fit?: "cover" | "contain";
        ground?: import("../types").Fill;
        camera?: CameraSpec;
        focus?: import("../types").Focus;
        overlay?: import("../types").Overlay;
        subject?: import("../types").Subject;
        continues?: true;
    } & import("../types").FootageSpec) | {
        color: import("../types").Fill;
    } | {
        scene: string;
        slots?: Record<string, string>;
        offset?: number;
        planned?: number;
    }, {
        in?: number | "continue" | undefined;
        color?: string | {
            type: "linear" | "radial";
            stops: {
                at: number;
                color: string;
            }[];
            angle?: number | undefined;
        } | undefined;
        scene?: string | undefined;
        slots?: Record<string, string> | undefined;
        offset?: number | undefined;
        planned?: number | undefined;
        soundMode?: "speech" | "exhibit" | "ambience" | "silent" | undefined;
        resample?: "nearest" | "interpolate" | undefined;
        speed?: number | undefined;
        audio?: number | false | undefined;
        material?: string | undefined;
        fit?: "cover" | "contain" | undefined;
        ground?: string | {
            type: "linear" | "radial";
            stops: {
                at: number;
                color: string;
            }[];
            angle?: number | undefined;
        } | undefined;
        camera?: import("../types").CameraRate | {
            moves: import("../types").CameraMove[];
        } | undefined;
        focus?: [number, number] | undefined;
        overlay?: {
            scene: string;
            slots?: Record<string, string> | undefined;
            offset?: number | undefined;
            planned?: number | undefined;
            opening?: [number, number, number, number] | undefined;
        } | undefined;
        subject?: {
            what: string;
            person?: boolean | undefined;
            box?: [number, number, number, number] | undefined;
            keys?: {
                at: number;
                box: [number, number, number, number];
            }[] | undefined;
        } | undefined;
    }>>;
    in: z.ZodOptional<z.ZodObject<{
        transition: z.ZodEnum<{
            cut: "cut";
            fade: "fade";
            flash: "flash";
            dissolve: "dissolve";
            wipe: "wipe";
            slide: "slide";
            zoom: "zoom";
            spin: "spin";
            blur: "blur";
            glitch: "glitch";
            shake: "shake";
            whip: "whip";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
            "center-out": "center-out";
            "edges-in": "edges-in";
        }>>;
        mode: z.ZodOptional<z.ZodEnum<{
            push: "push";
            cover: "cover";
            reveal: "reveal";
        }>>;
        via: z.ZodOptional<z.ZodEnum<{
            black: "black";
            white: "white";
        }>>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        side: z.ZodOptional<z.ZodEnum<{
            both: "both";
            after: "after";
            before: "before";
        }>>;
        strength: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const MotionSchema: z.ZodObject<{
    preset: z.ZodEnum<{
        pop: "pop";
        none: "none";
        type: "type";
        fade: "fade";
        wipe: "wipe";
        slide: "slide";
        blur: "blur";
        "scale-in": "scale-in";
    }>;
    frames: z.ZodOptional<z.ZodNumber>;
    ease: z.ZodOptional<z.ZodEnum<{
        out: "out";
        in: "in";
        linear: "linear";
        "in-out": "in-out";
    }>>;
    overshoot: z.ZodOptional<z.ZodNumber>;
    direction: z.ZodOptional<z.ZodEnum<{
        left: "left";
        right: "right";
        up: "up";
        down: "down";
    }>>;
    distance: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const SpanObjectSchema: z.ZodObject<{
    segment: z.ZodOptional<z.ZodString>;
    from: z.ZodOptional<z.ZodNumber>;
    to: z.ZodOptional<z.ZodNumber>;
    through: z.ZodOptional<z.ZodString>;
    phrase: z.ZodOptional<z.ZodString>;
    beat: z.ZodOptional<z.ZodNumber>;
    line: z.ZodOptional<z.ZodNumber>;
    occurrence: z.ZodOptional<z.ZodNumber>;
    of: z.ZodOptional<z.ZodString>;
    lead: z.ZodOptional<z.ZodNumber>;
    hold: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
/**
 * A span is placed by a segment, by a phrase or by a line a clip says; check reports the rest (from / to on a phrase
 * span, a missing words file), and the build a line it cannot place.
 */
export declare const SpanSchema: z.ZodObject<{
    segment: z.ZodOptional<z.ZodString>;
    from: z.ZodOptional<z.ZodNumber>;
    to: z.ZodOptional<z.ZodNumber>;
    through: z.ZodOptional<z.ZodString>;
    phrase: z.ZodOptional<z.ZodString>;
    beat: z.ZodOptional<z.ZodNumber>;
    line: z.ZodOptional<z.ZodNumber>;
    occurrence: z.ZodOptional<z.ZodNumber>;
    of: z.ZodOptional<z.ZodString>;
    lead: z.ZodOptional<z.ZodNumber>;
    hold: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const StrokeSchema: z.ZodObject<{
    color: z.ZodString;
    width: z.ZodNumber;
}, z.core.$strip>;
export declare const BackgroundSchema: z.ZodObject<{
    color: z.ZodString;
    padding: z.ZodOptional<z.ZodNumber>;
    radius: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const TextShadowSchema: z.ZodObject<{
    color: z.ZodString;
    blur: z.ZodOptional<z.ZodNumber>;
    x: z.ZodOptional<z.ZodNumber>;
    y: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const TextSpanSchema: z.ZodObject<{
    from: z.ZodNumber;
    to: z.ZodNumber;
    color: z.ZodOptional<z.ZodString>;
    weight: z.ZodOptional<z.ZodNumber>;
    background: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        padding: z.ZodOptional<z.ZodNumber>;
        radius: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    italic: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export declare const SpokenPastSchema: z.ZodObject<{
    color: z.ZodOptional<z.ZodString>;
    opacity: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
/** The look of the token being spoken (types.ts SpokenStyle); scale is a small pop, at most 1.3. */
export declare const SpokenSchema: z.ZodObject<{
    color: z.ZodOptional<z.ZodString>;
    background: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        padding: z.ZodOptional<z.ZodNumber>;
        radius: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    weight: z.ZodOptional<z.ZodNumber>;
    scale: z.ZodOptional<z.ZodNumber>;
    past: z.ZodOptional<z.ZodObject<{
        color: z.ZodOptional<z.ZodString>;
        opacity: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const TextStyleSchema: z.ZodObject<{
    font: z.ZodOptional<z.ZodString>;
    size: z.ZodOptional<z.ZodNumber>;
    weight: z.ZodOptional<z.ZodNumber>;
    color: z.ZodOptional<z.ZodString>;
    align: z.ZodOptional<z.ZodEnum<{
        left: "left";
        right: "right";
        center: "center";
    }>>;
    stroke: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        width: z.ZodNumber;
    }, z.core.$strip>>;
    background: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        padding: z.ZodOptional<z.ZodNumber>;
        radius: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    italic: z.ZodOptional<z.ZodBoolean>;
    shadow: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        blur: z.ZodOptional<z.ZodNumber>;
        x: z.ZodOptional<z.ZodNumber>;
        y: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    letterSpacing: z.ZodOptional<z.ZodNumber>;
    lineHeight: z.ZodOptional<z.ZodNumber>;
    opacity: z.ZodOptional<z.ZodNumber>;
    spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
        from: z.ZodNumber;
        to: z.ZodNumber;
        color: z.ZodOptional<z.ZodString>;
        weight: z.ZodOptional<z.ZodNumber>;
        background: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            padding: z.ZodOptional<z.ZodNumber>;
            radius: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        italic: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>>>;
    spoken: z.ZodOptional<z.ZodObject<{
        color: z.ZodOptional<z.ZodString>;
        background: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            padding: z.ZodOptional<z.ZodNumber>;
            radius: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        weight: z.ZodOptional<z.ZodNumber>;
        scale: z.ZodOptional<z.ZodNumber>;
        past: z.ZodOptional<z.ZodObject<{
            color: z.ZodOptional<z.ZodString>;
            opacity: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const BorderSchema: z.ZodObject<{
    color: z.ZodString;
    width: z.ZodNumber;
}, z.core.$strip>;
export declare const ItemShadowSchema: z.ZodObject<{
    color: z.ZodString;
    blur: z.ZodOptional<z.ZodNumber>;
    x: z.ZodOptional<z.ZodNumber>;
    y: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
/** amount's range depends on the preset; check reports it. */
export declare const LoopSchema: z.ZodObject<{
    preset: z.ZodEnum<{
        blink: "blink";
        spin: "spin";
        pulse: "pulse";
        float: "float";
        sway: "sway";
    }>;
    period: z.ZodNumber;
    amount: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
/** One move of a window (types.ts WindowMove); check holds the moves to their order, their item and the canvas. */
export declare const WindowMoveSchema: z.ZodObject<{
    from: z.ZodNumber;
    to: z.ZodNumber;
    segment: z.ZodOptional<z.ZodString>;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    radius: z.ZodOptional<z.ZodNumber>;
    mask: z.ZodOptional<z.ZodEnum<{
        none: "none";
        ellipse: "ellipse";
    }>>;
    ease: z.ZodOptional<z.ZodEnum<{
        out: "out";
        in: "in";
        linear: "linear";
        "in-out": "in-out";
    }>>;
}, z.core.$strip>;
export declare const TextTrackSchema: z.ZodObject<{
    type: z.ZodLiteral<"text">;
    text: z.ZodString;
    style: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
        label: "label";
        caption: "caption";
        headline: "headline";
        subtitle: "subtitle";
    }>, z.ZodObject<{
        font: z.ZodOptional<z.ZodString>;
        size: z.ZodOptional<z.ZodNumber>;
        weight: z.ZodOptional<z.ZodNumber>;
        color: z.ZodOptional<z.ZodString>;
        align: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            center: "center";
        }>>;
        stroke: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            width: z.ZodNumber;
        }, z.core.$strip>>;
        background: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            padding: z.ZodOptional<z.ZodNumber>;
            radius: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        italic: z.ZodOptional<z.ZodBoolean>;
        shadow: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            blur: z.ZodOptional<z.ZodNumber>;
            x: z.ZodOptional<z.ZodNumber>;
            y: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        letterSpacing: z.ZodOptional<z.ZodNumber>;
        lineHeight: z.ZodOptional<z.ZodNumber>;
        opacity: z.ZodOptional<z.ZodNumber>;
        spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
            from: z.ZodNumber;
            to: z.ZodNumber;
            color: z.ZodOptional<z.ZodString>;
            weight: z.ZodOptional<z.ZodNumber>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            italic: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$strip>>>;
        spoken: z.ZodOptional<z.ZodObject<{
            color: z.ZodOptional<z.ZodString>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            weight: z.ZodOptional<z.ZodNumber>;
            scale: z.ZodOptional<z.ZodNumber>;
            past: z.ZodOptional<z.ZodObject<{
                color: z.ZodOptional<z.ZodString>;
                opacity: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
    }, z.core.$strip>]>>;
    id: z.ZodString;
    during: z.ZodObject<{
        segment: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        to: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodString>;
        phrase: z.ZodOptional<z.ZodString>;
        beat: z.ZodOptional<z.ZodNumber>;
        line: z.ZodOptional<z.ZodNumber>;
        occurrence: z.ZodOptional<z.ZodNumber>;
        of: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodNumber>;
        hold: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    enter: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    exit: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    sound: z.ZodOptional<z.ZodString>;
    z: z.ZodOptional<z.ZodNumber>;
    note: z.ZodOptional<z.ZodString>;
    rotate: z.ZodOptional<z.ZodNumber>;
    opacity: z.ZodOptional<z.ZodNumber>;
    border: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        width: z.ZodNumber;
    }, z.core.$strip>>;
    shadow: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        blur: z.ZodOptional<z.ZodNumber>;
        x: z.ZodOptional<z.ZodNumber>;
        y: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    loop: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            blink: "blink";
            spin: "spin";
            pulse: "pulse";
            float: "float";
            sway: "sway";
        }>;
        period: z.ZodNumber;
        amount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const ImageTrackSchema: z.ZodObject<{
    type: z.ZodLiteral<"image">;
    material: z.ZodString;
    fit: z.ZodOptional<z.ZodEnum<{
        cover: "cover";
        contain: "contain";
    }>>;
    focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    radius: z.ZodOptional<z.ZodNumber>;
    mask: z.ZodOptional<z.ZodEnum<{
        ellipse: "ellipse";
    }>>;
    subject: z.ZodOptional<z.ZodObject<{
        what: z.ZodString;
        person: z.ZodOptional<z.ZodBoolean>;
        box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
        keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
        from: z.ZodNumber;
        to: z.ZodNumber;
        segment: z.ZodOptional<z.ZodString>;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        radius: z.ZodOptional<z.ZodNumber>;
        mask: z.ZodOptional<z.ZodEnum<{
            none: "none";
            ellipse: "ellipse";
        }>>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
    }, z.core.$strip>>>;
    id: z.ZodString;
    during: z.ZodObject<{
        segment: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        to: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodString>;
        phrase: z.ZodOptional<z.ZodString>;
        beat: z.ZodOptional<z.ZodNumber>;
        line: z.ZodOptional<z.ZodNumber>;
        occurrence: z.ZodOptional<z.ZodNumber>;
        of: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodNumber>;
        hold: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    enter: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    exit: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    sound: z.ZodOptional<z.ZodString>;
    z: z.ZodOptional<z.ZodNumber>;
    note: z.ZodOptional<z.ZodString>;
    rotate: z.ZodOptional<z.ZodNumber>;
    opacity: z.ZodOptional<z.ZodNumber>;
    border: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        width: z.ZodNumber;
    }, z.core.$strip>>;
    shadow: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        blur: z.ZodOptional<z.ZodNumber>;
        x: z.ZodOptional<z.ZodNumber>;
        y: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    loop: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            blink: "blink";
            spin: "spin";
            pulse: "pulse";
            float: "float";
            sway: "sway";
        }>;
        period: z.ZodNumber;
        amount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const ShapeTrackSchema: z.ZodObject<{
    type: z.ZodLiteral<"shape">;
    shape: z.ZodEnum<{
        ellipse: "ellipse";
        rect: "rect";
    }>;
    color: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        type: z.ZodEnum<{
            linear: "linear";
            radial: "radial";
        }>;
        angle: z.ZodOptional<z.ZodNumber>;
        stops: z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            color: z.ZodString;
        }, z.core.$strip>>;
    }, z.core.$strip>]>;
    radius: z.ZodOptional<z.ZodNumber>;
    id: z.ZodString;
    during: z.ZodObject<{
        segment: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        to: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodString>;
        phrase: z.ZodOptional<z.ZodString>;
        beat: z.ZodOptional<z.ZodNumber>;
        line: z.ZodOptional<z.ZodNumber>;
        occurrence: z.ZodOptional<z.ZodNumber>;
        of: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodNumber>;
        hold: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    enter: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    exit: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    sound: z.ZodOptional<z.ZodString>;
    z: z.ZodOptional<z.ZodNumber>;
    note: z.ZodOptional<z.ZodString>;
    rotate: z.ZodOptional<z.ZodNumber>;
    opacity: z.ZodOptional<z.ZodNumber>;
    border: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        width: z.ZodNumber;
    }, z.core.$strip>>;
    shadow: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        blur: z.ZodOptional<z.ZodNumber>;
        x: z.ZodOptional<z.ZodNumber>;
        y: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    loop: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            blink: "blink";
            spin: "spin";
            pulse: "pulse";
            float: "float";
            sway: "sway";
        }>;
        period: z.ZodNumber;
        amount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const VideoTrackSchema: z.ZodObject<{
    radius: z.ZodOptional<z.ZodNumber>;
    mask: z.ZodOptional<z.ZodEnum<{
        ellipse: "ellipse";
    }>>;
    subject: z.ZodOptional<z.ZodObject<{
        what: z.ZodString;
        person: z.ZodOptional<z.ZodBoolean>;
        box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
        keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
            at: z.ZodNumber;
            box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
        from: z.ZodNumber;
        to: z.ZodNumber;
        segment: z.ZodOptional<z.ZodString>;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        radius: z.ZodOptional<z.ZodNumber>;
        mask: z.ZodOptional<z.ZodEnum<{
            none: "none";
            ellipse: "ellipse";
        }>>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
    }, z.core.$strip>>>;
    continues: z.ZodOptional<z.ZodLiteral<true>>;
    soundMode: z.ZodOptional<z.ZodEnum<{
        speech: "speech";
        exhibit: "exhibit";
        ambience: "ambience";
        silent: "silent";
    }>>;
    resample: z.ZodOptional<z.ZodEnum<{
        nearest: "nearest";
        interpolate: "interpolate";
    }>>;
    in: z.ZodOptional<z.ZodNumber>;
    speed: z.ZodOptional<z.ZodNumber>;
    audio: z.ZodOptional<z.ZodCustom<number | false, number | false>>;
    type: z.ZodLiteral<"video">;
    material: z.ZodString;
    fit: z.ZodOptional<z.ZodEnum<{
        cover: "cover";
        contain: "contain";
    }>>;
    focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
    id: z.ZodString;
    during: z.ZodObject<{
        segment: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        to: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodString>;
        phrase: z.ZodOptional<z.ZodString>;
        beat: z.ZodOptional<z.ZodNumber>;
        line: z.ZodOptional<z.ZodNumber>;
        occurrence: z.ZodOptional<z.ZodNumber>;
        of: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodNumber>;
        hold: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    enter: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    exit: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    sound: z.ZodOptional<z.ZodString>;
    z: z.ZodOptional<z.ZodNumber>;
    note: z.ZodOptional<z.ZodString>;
    rotate: z.ZodOptional<z.ZodNumber>;
    opacity: z.ZodOptional<z.ZodNumber>;
    border: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        width: z.ZodNumber;
    }, z.core.$strip>>;
    shadow: z.ZodOptional<z.ZodObject<{
        color: z.ZodString;
        blur: z.ZodOptional<z.ZodNumber>;
        x: z.ZodOptional<z.ZodNumber>;
        y: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    loop: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            blink: "blink";
            spin: "spin";
            pulse: "pulse";
            float: "float";
            sway: "sway";
        }>;
        period: z.ZodNumber;
        amount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export declare const AudioTrackSchema: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodLiteral<"audio">;
    material: z.ZodString;
    gain: z.ZodOptional<z.ZodNumber>;
    during: z.ZodOptional<z.ZodObject<{
        segment: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        to: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodString>;
        phrase: z.ZodOptional<z.ZodString>;
        beat: z.ZodOptional<z.ZodNumber>;
        line: z.ZodOptional<z.ZodNumber>;
        occurrence: z.ZodOptional<z.ZodNumber>;
        of: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodNumber>;
        hold: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    note: z.ZodOptional<z.ZodString>;
    bed: z.ZodOptional<z.ZodLiteral<true>>;
    in: z.ZodOptional<z.ZodNumber>;
    fadeOut: z.ZodOptional<z.ZodNumber>;
    role: z.ZodOptional<z.ZodEnum<{
        music: "music";
        voice: "voice";
        sfx: "sfx";
    }>>;
    lines: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>>;
    at: z.ZodOptional<z.ZodNumber>;
    lead: z.ZodOptional<z.ZodLiteral<true>>;
    cue: z.ZodOptional<z.ZodString>;
    gaps: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>>;
}, z.core.$strip>;
/** Empty cue text parses; check reports it with the cue's place. */
export declare const CueSchema: z.ZodObject<{
    text: z.ZodString;
    during: z.ZodObject<{
        segment: z.ZodOptional<z.ZodString>;
        from: z.ZodOptional<z.ZodNumber>;
        to: z.ZodOptional<z.ZodNumber>;
        through: z.ZodOptional<z.ZodString>;
        phrase: z.ZodOptional<z.ZodString>;
        beat: z.ZodOptional<z.ZodNumber>;
        line: z.ZodOptional<z.ZodNumber>;
        occurrence: z.ZodOptional<z.ZodNumber>;
        of: z.ZodOptional<z.ZodString>;
        lead: z.ZodOptional<z.ZodNumber>;
        hold: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>;
    spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
        from: z.ZodNumber;
        to: z.ZodNumber;
        color: z.ZodOptional<z.ZodString>;
        weight: z.ZodOptional<z.ZodNumber>;
        background: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            padding: z.ZodOptional<z.ZodNumber>;
            radius: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        italic: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>>>;
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const CaptionTrackSchema: z.ZodObject<{
    id: z.ZodString;
    type: z.ZodLiteral<"caption">;
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    style: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
        label: "label";
        caption: "caption";
        headline: "headline";
        subtitle: "subtitle";
    }>, z.ZodObject<{
        font: z.ZodOptional<z.ZodString>;
        size: z.ZodOptional<z.ZodNumber>;
        weight: z.ZodOptional<z.ZodNumber>;
        color: z.ZodOptional<z.ZodString>;
        align: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            center: "center";
        }>>;
        stroke: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            width: z.ZodNumber;
        }, z.core.$strip>>;
        background: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            padding: z.ZodOptional<z.ZodNumber>;
            radius: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        italic: z.ZodOptional<z.ZodBoolean>;
        shadow: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            blur: z.ZodOptional<z.ZodNumber>;
            x: z.ZodOptional<z.ZodNumber>;
            y: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        letterSpacing: z.ZodOptional<z.ZodNumber>;
        lineHeight: z.ZodOptional<z.ZodNumber>;
        opacity: z.ZodOptional<z.ZodNumber>;
        spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
            from: z.ZodNumber;
            to: z.ZodNumber;
            color: z.ZodOptional<z.ZodString>;
            weight: z.ZodOptional<z.ZodNumber>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            italic: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$strip>>>;
        spoken: z.ZodOptional<z.ZodObject<{
            color: z.ZodOptional<z.ZodString>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            weight: z.ZodOptional<z.ZodNumber>;
            scale: z.ZodOptional<z.ZodNumber>;
            past: z.ZodOptional<z.ZodObject<{
                color: z.ZodOptional<z.ZodString>;
                opacity: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
    }, z.core.$strip>]>>;
    enter: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    exit: z.ZodOptional<z.ZodObject<{
        preset: z.ZodEnum<{
            pop: "pop";
            none: "none";
            type: "type";
            fade: "fade";
            wipe: "wipe";
            slide: "slide";
            blur: "blur";
            "scale-in": "scale-in";
        }>;
        frames: z.ZodOptional<z.ZodNumber>;
        ease: z.ZodOptional<z.ZodEnum<{
            out: "out";
            in: "in";
            linear: "linear";
            "in-out": "in-out";
        }>>;
        overshoot: z.ZodOptional<z.ZodNumber>;
        direction: z.ZodOptional<z.ZodEnum<{
            left: "left";
            right: "right";
            up: "up";
            down: "down";
        }>>;
        distance: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    z: z.ZodOptional<z.ZodNumber>;
    cues: z.ZodArray<z.ZodObject<{
        text: z.ZodString;
        during: z.ZodObject<{
            segment: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            to: z.ZodOptional<z.ZodNumber>;
            through: z.ZodOptional<z.ZodString>;
            phrase: z.ZodOptional<z.ZodString>;
            beat: z.ZodOptional<z.ZodNumber>;
            line: z.ZodOptional<z.ZodNumber>;
            occurrence: z.ZodOptional<z.ZodNumber>;
            of: z.ZodOptional<z.ZodString>;
            lead: z.ZodOptional<z.ZodNumber>;
            hold: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>;
        spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
            from: z.ZodNumber;
            to: z.ZodNumber;
            color: z.ZodOptional<z.ZodString>;
            weight: z.ZodOptional<z.ZodNumber>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            italic: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$strip>>>;
        note: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    words: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
    reveal: z.ZodOptional<z.ZodEnum<{
        words: "words";
    }>>;
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const ProjectSchema: z.ZodObject<{
    version: z.ZodLiteral<1>;
    canvas: z.ZodObject<{
        width: z.ZodNumber;
        height: z.ZodNumber;
        fps: z.ZodNumber;
    }, z.core.$strip>;
    language: z.ZodOptional<z.ZodString>;
    materials: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        kind: z.ZodEnum<{
            video: "video";
            image: "image";
            audio: "audio";
            font: "font";
            voice: "voice";
            speech: "speech";
        }>;
        file: z.ZodOptional<z.ZodString>;
        prompt: z.ZodOptional<z.ZodString>;
        note: z.ZodOptional<z.ZodString>;
        words: z.ZodOptional<z.ZodString>;
        effect: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    segments: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        frames: z.ZodOptional<z.ZodNumber>;
        follow: z.ZodOptional<z.ZodObject<{
            clip: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            until: z.ZodOptional<z.ZodNumber>;
            tail: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        base: z.ZodPipe<z.ZodObject<{
            in: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodLiteral<"continue">]>>;
            color: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
                type: z.ZodEnum<{
                    linear: "linear";
                    radial: "radial";
                }>;
                angle: z.ZodOptional<z.ZodNumber>;
                stops: z.ZodArray<z.ZodObject<{
                    at: z.ZodNumber;
                    color: z.ZodString;
                }, z.core.$strip>>;
            }, z.core.$strip>]>>;
            scene: z.ZodOptional<z.ZodString>;
            slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
            offset: z.ZodOptional<z.ZodNumber>;
            planned: z.ZodOptional<z.ZodNumber>;
            soundMode: z.ZodOptional<z.ZodEnum<{
                speech: "speech";
                exhibit: "exhibit";
                ambience: "ambience";
                silent: "silent";
            }>>;
            resample: z.ZodOptional<z.ZodEnum<{
                nearest: "nearest";
                interpolate: "interpolate";
            }>>;
            speed: z.ZodOptional<z.ZodNumber>;
            audio: z.ZodOptional<z.ZodCustom<number | false, number | false>>;
            material: z.ZodOptional<z.ZodString>;
            fit: z.ZodOptional<z.ZodEnum<{
                cover: "cover";
                contain: "contain";
            }>>;
            ground: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
                type: z.ZodEnum<{
                    linear: "linear";
                    radial: "radial";
                }>;
                angle: z.ZodOptional<z.ZodNumber>;
                stops: z.ZodArray<z.ZodObject<{
                    at: z.ZodNumber;
                    color: z.ZodString;
                }, z.core.$strip>>;
            }, z.core.$strip>]>>;
            camera: z.ZodOptional<z.ZodPipe<z.ZodObject<{
                zoom: z.ZodOptional<z.ZodNumber>;
                pan: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
                moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    from: z.ZodNumber;
                    to: z.ZodNumber;
                    scale: z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>;
                    focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
                    shift: z.ZodOptional<z.ZodTuple<[z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>, z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>], null>>;
                    ease: z.ZodOptional<z.ZodEnum<{
                        out: "out";
                        in: "in";
                        linear: "linear";
                        "in-out": "in-out";
                    }>>;
                }, z.core.$strip>>>;
            }, z.core.$strip>, z.ZodTransform<import("../types").CameraRate | {
                moves: import("../types").CameraMove[];
            }, {
                zoom?: number | undefined;
                pan?: [number, number] | undefined;
                moves?: {
                    from: number;
                    to: number;
                    scale: [number, number];
                    focus?: [number, number] | undefined;
                    shift?: [[number, number], [number, number]] | undefined;
                    ease?: "out" | "in" | "linear" | "in-out" | undefined;
                }[] | undefined;
            }>>>;
            focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
            overlay: z.ZodOptional<z.ZodObject<{
                scene: z.ZodString;
                slots: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
                offset: z.ZodOptional<z.ZodNumber>;
                planned: z.ZodOptional<z.ZodNumber>;
                opening: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
            }, z.core.$strip>>;
            subject: z.ZodOptional<z.ZodObject<{
                what: z.ZodString;
                person: z.ZodOptional<z.ZodBoolean>;
                box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
                keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    at: z.ZodNumber;
                    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
                }, z.core.$strip>>>;
            }, z.core.$strip>>;
        }, z.core.$strip>, z.ZodTransform<({
            material: string;
            fit?: "cover" | "contain";
            ground?: import("../types").Fill;
            camera?: CameraSpec;
            focus?: import("../types").Focus;
            overlay?: import("../types").Overlay;
            subject?: import("../types").Subject;
            continues?: true;
        } & import("../types").FootageSpec) | {
            color: import("../types").Fill;
        } | {
            scene: string;
            slots?: Record<string, string>;
            offset?: number;
            planned?: number;
        }, {
            in?: number | "continue" | undefined;
            color?: string | {
                type: "linear" | "radial";
                stops: {
                    at: number;
                    color: string;
                }[];
                angle?: number | undefined;
            } | undefined;
            scene?: string | undefined;
            slots?: Record<string, string> | undefined;
            offset?: number | undefined;
            planned?: number | undefined;
            soundMode?: "speech" | "exhibit" | "ambience" | "silent" | undefined;
            resample?: "nearest" | "interpolate" | undefined;
            speed?: number | undefined;
            audio?: number | false | undefined;
            material?: string | undefined;
            fit?: "cover" | "contain" | undefined;
            ground?: string | {
                type: "linear" | "radial";
                stops: {
                    at: number;
                    color: string;
                }[];
                angle?: number | undefined;
            } | undefined;
            camera?: import("../types").CameraRate | {
                moves: import("../types").CameraMove[];
            } | undefined;
            focus?: [number, number] | undefined;
            overlay?: {
                scene: string;
                slots?: Record<string, string> | undefined;
                offset?: number | undefined;
                planned?: number | undefined;
                opening?: [number, number, number, number] | undefined;
            } | undefined;
            subject?: {
                what: string;
                person?: boolean | undefined;
                box?: [number, number, number, number] | undefined;
                keys?: {
                    at: number;
                    box: [number, number, number, number];
                }[] | undefined;
            } | undefined;
        }>>;
        in: z.ZodOptional<z.ZodObject<{
            transition: z.ZodEnum<{
                cut: "cut";
                fade: "fade";
                flash: "flash";
                dissolve: "dissolve";
                wipe: "wipe";
                slide: "slide";
                zoom: "zoom";
                spin: "spin";
                blur: "blur";
                glitch: "glitch";
                shake: "shake";
                whip: "whip";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
                "center-out": "center-out";
                "edges-in": "edges-in";
            }>>;
            mode: z.ZodOptional<z.ZodEnum<{
                push: "push";
                cover: "cover";
                reveal: "reveal";
            }>>;
            via: z.ZodOptional<z.ZodEnum<{
                black: "black";
                white: "white";
            }>>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            side: z.ZodOptional<z.ZodEnum<{
                both: "both";
                after: "after";
                before: "before";
            }>>;
            strength: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        note: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
    tracks: z.ZodDefault<z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"text">;
        text: z.ZodString;
        style: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
            label: "label";
            caption: "caption";
            headline: "headline";
            subtitle: "subtitle";
        }>, z.ZodObject<{
            font: z.ZodOptional<z.ZodString>;
            size: z.ZodOptional<z.ZodNumber>;
            weight: z.ZodOptional<z.ZodNumber>;
            color: z.ZodOptional<z.ZodString>;
            align: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                center: "center";
            }>>;
            stroke: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                width: z.ZodNumber;
            }, z.core.$strip>>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            italic: z.ZodOptional<z.ZodBoolean>;
            shadow: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                blur: z.ZodOptional<z.ZodNumber>;
                x: z.ZodOptional<z.ZodNumber>;
                y: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            letterSpacing: z.ZodOptional<z.ZodNumber>;
            lineHeight: z.ZodOptional<z.ZodNumber>;
            opacity: z.ZodOptional<z.ZodNumber>;
            spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
                from: z.ZodNumber;
                to: z.ZodNumber;
                color: z.ZodOptional<z.ZodString>;
                weight: z.ZodOptional<z.ZodNumber>;
                background: z.ZodOptional<z.ZodObject<{
                    color: z.ZodString;
                    padding: z.ZodOptional<z.ZodNumber>;
                    radius: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
                italic: z.ZodOptional<z.ZodBoolean>;
            }, z.core.$strip>>>;
            spoken: z.ZodOptional<z.ZodObject<{
                color: z.ZodOptional<z.ZodString>;
                background: z.ZodOptional<z.ZodObject<{
                    color: z.ZodString;
                    padding: z.ZodOptional<z.ZodNumber>;
                    radius: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
                weight: z.ZodOptional<z.ZodNumber>;
                scale: z.ZodOptional<z.ZodNumber>;
                past: z.ZodOptional<z.ZodObject<{
                    color: z.ZodOptional<z.ZodString>;
                    opacity: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
            }, z.core.$strip>>;
        }, z.core.$strip>]>>;
        id: z.ZodString;
        during: z.ZodObject<{
            segment: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            to: z.ZodOptional<z.ZodNumber>;
            through: z.ZodOptional<z.ZodString>;
            phrase: z.ZodOptional<z.ZodString>;
            beat: z.ZodOptional<z.ZodNumber>;
            line: z.ZodOptional<z.ZodNumber>;
            occurrence: z.ZodOptional<z.ZodNumber>;
            of: z.ZodOptional<z.ZodString>;
            lead: z.ZodOptional<z.ZodNumber>;
            hold: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        enter: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        exit: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        sound: z.ZodOptional<z.ZodString>;
        z: z.ZodOptional<z.ZodNumber>;
        note: z.ZodOptional<z.ZodString>;
        rotate: z.ZodOptional<z.ZodNumber>;
        opacity: z.ZodOptional<z.ZodNumber>;
        border: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            width: z.ZodNumber;
        }, z.core.$strip>>;
        shadow: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            blur: z.ZodOptional<z.ZodNumber>;
            x: z.ZodOptional<z.ZodNumber>;
            y: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        loop: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                blink: "blink";
                spin: "spin";
                pulse: "pulse";
                float: "float";
                sway: "sway";
            }>;
            period: z.ZodNumber;
            amount: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"image">;
        material: z.ZodString;
        fit: z.ZodOptional<z.ZodEnum<{
            cover: "cover";
            contain: "contain";
        }>>;
        focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        radius: z.ZodOptional<z.ZodNumber>;
        mask: z.ZodOptional<z.ZodEnum<{
            ellipse: "ellipse";
        }>>;
        subject: z.ZodOptional<z.ZodObject<{
            what: z.ZodString;
            person: z.ZodOptional<z.ZodBoolean>;
            box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
            keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
                at: z.ZodNumber;
                box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
            }, z.core.$strip>>>;
        }, z.core.$strip>>;
        moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
            from: z.ZodNumber;
            to: z.ZodNumber;
            segment: z.ZodOptional<z.ZodString>;
            box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
            radius: z.ZodOptional<z.ZodNumber>;
            mask: z.ZodOptional<z.ZodEnum<{
                none: "none";
                ellipse: "ellipse";
            }>>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
        }, z.core.$strip>>>;
        id: z.ZodString;
        during: z.ZodObject<{
            segment: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            to: z.ZodOptional<z.ZodNumber>;
            through: z.ZodOptional<z.ZodString>;
            phrase: z.ZodOptional<z.ZodString>;
            beat: z.ZodOptional<z.ZodNumber>;
            line: z.ZodOptional<z.ZodNumber>;
            occurrence: z.ZodOptional<z.ZodNumber>;
            of: z.ZodOptional<z.ZodString>;
            lead: z.ZodOptional<z.ZodNumber>;
            hold: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        enter: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        exit: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        sound: z.ZodOptional<z.ZodString>;
        z: z.ZodOptional<z.ZodNumber>;
        note: z.ZodOptional<z.ZodString>;
        rotate: z.ZodOptional<z.ZodNumber>;
        opacity: z.ZodOptional<z.ZodNumber>;
        border: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            width: z.ZodNumber;
        }, z.core.$strip>>;
        shadow: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            blur: z.ZodOptional<z.ZodNumber>;
            x: z.ZodOptional<z.ZodNumber>;
            y: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        loop: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                blink: "blink";
                spin: "spin";
                pulse: "pulse";
                float: "float";
                sway: "sway";
            }>;
            period: z.ZodNumber;
            amount: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"shape">;
        shape: z.ZodEnum<{
            ellipse: "ellipse";
            rect: "rect";
        }>;
        color: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            type: z.ZodEnum<{
                linear: "linear";
                radial: "radial";
            }>;
            angle: z.ZodOptional<z.ZodNumber>;
            stops: z.ZodArray<z.ZodObject<{
                at: z.ZodNumber;
                color: z.ZodString;
            }, z.core.$strip>>;
        }, z.core.$strip>]>;
        radius: z.ZodOptional<z.ZodNumber>;
        id: z.ZodString;
        during: z.ZodObject<{
            segment: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            to: z.ZodOptional<z.ZodNumber>;
            through: z.ZodOptional<z.ZodString>;
            phrase: z.ZodOptional<z.ZodString>;
            beat: z.ZodOptional<z.ZodNumber>;
            line: z.ZodOptional<z.ZodNumber>;
            occurrence: z.ZodOptional<z.ZodNumber>;
            of: z.ZodOptional<z.ZodString>;
            lead: z.ZodOptional<z.ZodNumber>;
            hold: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        enter: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        exit: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        sound: z.ZodOptional<z.ZodString>;
        z: z.ZodOptional<z.ZodNumber>;
        note: z.ZodOptional<z.ZodString>;
        rotate: z.ZodOptional<z.ZodNumber>;
        opacity: z.ZodOptional<z.ZodNumber>;
        border: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            width: z.ZodNumber;
        }, z.core.$strip>>;
        shadow: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            blur: z.ZodOptional<z.ZodNumber>;
            x: z.ZodOptional<z.ZodNumber>;
            y: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        loop: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                blink: "blink";
                spin: "spin";
                pulse: "pulse";
                float: "float";
                sway: "sway";
            }>;
            period: z.ZodNumber;
            amount: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodObject<{
        radius: z.ZodOptional<z.ZodNumber>;
        mask: z.ZodOptional<z.ZodEnum<{
            ellipse: "ellipse";
        }>>;
        subject: z.ZodOptional<z.ZodObject<{
            what: z.ZodString;
            person: z.ZodOptional<z.ZodBoolean>;
            box: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>>;
            keys: z.ZodOptional<z.ZodArray<z.ZodObject<{
                at: z.ZodNumber;
                box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
            }, z.core.$strip>>>;
        }, z.core.$strip>>;
        moves: z.ZodOptional<z.ZodArray<z.ZodObject<{
            from: z.ZodNumber;
            to: z.ZodNumber;
            segment: z.ZodOptional<z.ZodString>;
            box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
            radius: z.ZodOptional<z.ZodNumber>;
            mask: z.ZodOptional<z.ZodEnum<{
                none: "none";
                ellipse: "ellipse";
            }>>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
        }, z.core.$strip>>>;
        continues: z.ZodOptional<z.ZodLiteral<true>>;
        soundMode: z.ZodOptional<z.ZodEnum<{
            speech: "speech";
            exhibit: "exhibit";
            ambience: "ambience";
            silent: "silent";
        }>>;
        resample: z.ZodOptional<z.ZodEnum<{
            nearest: "nearest";
            interpolate: "interpolate";
        }>>;
        in: z.ZodOptional<z.ZodNumber>;
        speed: z.ZodOptional<z.ZodNumber>;
        audio: z.ZodOptional<z.ZodCustom<number | false, number | false>>;
        type: z.ZodLiteral<"video">;
        material: z.ZodString;
        fit: z.ZodOptional<z.ZodEnum<{
            cover: "cover";
            contain: "contain";
        }>>;
        focus: z.ZodOptional<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>;
        id: z.ZodString;
        during: z.ZodObject<{
            segment: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            to: z.ZodOptional<z.ZodNumber>;
            through: z.ZodOptional<z.ZodString>;
            phrase: z.ZodOptional<z.ZodString>;
            beat: z.ZodOptional<z.ZodNumber>;
            line: z.ZodOptional<z.ZodNumber>;
            occurrence: z.ZodOptional<z.ZodNumber>;
            of: z.ZodOptional<z.ZodString>;
            lead: z.ZodOptional<z.ZodNumber>;
            hold: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        enter: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        exit: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        sound: z.ZodOptional<z.ZodString>;
        z: z.ZodOptional<z.ZodNumber>;
        note: z.ZodOptional<z.ZodString>;
        rotate: z.ZodOptional<z.ZodNumber>;
        opacity: z.ZodOptional<z.ZodNumber>;
        border: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            width: z.ZodNumber;
        }, z.core.$strip>>;
        shadow: z.ZodOptional<z.ZodObject<{
            color: z.ZodString;
            blur: z.ZodOptional<z.ZodNumber>;
            x: z.ZodOptional<z.ZodNumber>;
            y: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        loop: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                blink: "blink";
                spin: "spin";
                pulse: "pulse";
                float: "float";
                sway: "sway";
            }>;
            period: z.ZodNumber;
            amount: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
    }, z.core.$strip>, z.ZodObject<{
        id: z.ZodString;
        type: z.ZodLiteral<"audio">;
        material: z.ZodString;
        gain: z.ZodOptional<z.ZodNumber>;
        during: z.ZodOptional<z.ZodObject<{
            segment: z.ZodOptional<z.ZodString>;
            from: z.ZodOptional<z.ZodNumber>;
            to: z.ZodOptional<z.ZodNumber>;
            through: z.ZodOptional<z.ZodString>;
            phrase: z.ZodOptional<z.ZodString>;
            beat: z.ZodOptional<z.ZodNumber>;
            line: z.ZodOptional<z.ZodNumber>;
            occurrence: z.ZodOptional<z.ZodNumber>;
            of: z.ZodOptional<z.ZodString>;
            lead: z.ZodOptional<z.ZodNumber>;
            hold: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        note: z.ZodOptional<z.ZodString>;
        bed: z.ZodOptional<z.ZodLiteral<true>>;
        in: z.ZodOptional<z.ZodNumber>;
        fadeOut: z.ZodOptional<z.ZodNumber>;
        role: z.ZodOptional<z.ZodEnum<{
            music: "music";
            voice: "voice";
            sfx: "sfx";
        }>>;
        lines: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>>;
        at: z.ZodOptional<z.ZodNumber>;
        lead: z.ZodOptional<z.ZodLiteral<true>>;
        cue: z.ZodOptional<z.ZodString>;
        gaps: z.ZodOptional<z.ZodArray<z.ZodTuple<[z.ZodNumber, z.ZodNumber], null>>>;
    }, z.core.$strip>, z.ZodObject<{
        id: z.ZodString;
        type: z.ZodLiteral<"caption">;
        box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
        style: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
            label: "label";
            caption: "caption";
            headline: "headline";
            subtitle: "subtitle";
        }>, z.ZodObject<{
            font: z.ZodOptional<z.ZodString>;
            size: z.ZodOptional<z.ZodNumber>;
            weight: z.ZodOptional<z.ZodNumber>;
            color: z.ZodOptional<z.ZodString>;
            align: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                center: "center";
            }>>;
            stroke: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                width: z.ZodNumber;
            }, z.core.$strip>>;
            background: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                padding: z.ZodOptional<z.ZodNumber>;
                radius: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            italic: z.ZodOptional<z.ZodBoolean>;
            shadow: z.ZodOptional<z.ZodObject<{
                color: z.ZodString;
                blur: z.ZodOptional<z.ZodNumber>;
                x: z.ZodOptional<z.ZodNumber>;
                y: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            letterSpacing: z.ZodOptional<z.ZodNumber>;
            lineHeight: z.ZodOptional<z.ZodNumber>;
            opacity: z.ZodOptional<z.ZodNumber>;
            spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
                from: z.ZodNumber;
                to: z.ZodNumber;
                color: z.ZodOptional<z.ZodString>;
                weight: z.ZodOptional<z.ZodNumber>;
                background: z.ZodOptional<z.ZodObject<{
                    color: z.ZodString;
                    padding: z.ZodOptional<z.ZodNumber>;
                    radius: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
                italic: z.ZodOptional<z.ZodBoolean>;
            }, z.core.$strip>>>;
            spoken: z.ZodOptional<z.ZodObject<{
                color: z.ZodOptional<z.ZodString>;
                background: z.ZodOptional<z.ZodObject<{
                    color: z.ZodString;
                    padding: z.ZodOptional<z.ZodNumber>;
                    radius: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
                weight: z.ZodOptional<z.ZodNumber>;
                scale: z.ZodOptional<z.ZodNumber>;
                past: z.ZodOptional<z.ZodObject<{
                    color: z.ZodOptional<z.ZodString>;
                    opacity: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
            }, z.core.$strip>>;
        }, z.core.$strip>]>>;
        enter: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        exit: z.ZodOptional<z.ZodObject<{
            preset: z.ZodEnum<{
                pop: "pop";
                none: "none";
                type: "type";
                fade: "fade";
                wipe: "wipe";
                slide: "slide";
                blur: "blur";
                "scale-in": "scale-in";
            }>;
            frames: z.ZodOptional<z.ZodNumber>;
            ease: z.ZodOptional<z.ZodEnum<{
                out: "out";
                in: "in";
                linear: "linear";
                "in-out": "in-out";
            }>>;
            overshoot: z.ZodOptional<z.ZodNumber>;
            direction: z.ZodOptional<z.ZodEnum<{
                left: "left";
                right: "right";
                up: "up";
                down: "down";
            }>>;
            distance: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>>;
        z: z.ZodOptional<z.ZodNumber>;
        cues: z.ZodArray<z.ZodObject<{
            text: z.ZodString;
            during: z.ZodObject<{
                segment: z.ZodOptional<z.ZodString>;
                from: z.ZodOptional<z.ZodNumber>;
                to: z.ZodOptional<z.ZodNumber>;
                through: z.ZodOptional<z.ZodString>;
                phrase: z.ZodOptional<z.ZodString>;
                beat: z.ZodOptional<z.ZodNumber>;
                line: z.ZodOptional<z.ZodNumber>;
                occurrence: z.ZodOptional<z.ZodNumber>;
                of: z.ZodOptional<z.ZodString>;
                lead: z.ZodOptional<z.ZodNumber>;
                hold: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>;
            spans: z.ZodOptional<z.ZodArray<z.ZodObject<{
                from: z.ZodNumber;
                to: z.ZodNumber;
                color: z.ZodOptional<z.ZodString>;
                weight: z.ZodOptional<z.ZodNumber>;
                background: z.ZodOptional<z.ZodObject<{
                    color: z.ZodString;
                    padding: z.ZodOptional<z.ZodNumber>;
                    radius: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strip>>;
                italic: z.ZodOptional<z.ZodBoolean>;
            }, z.core.$strip>>>;
            note: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        words: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodBoolean]>>;
        reveal: z.ZodOptional<z.ZodEnum<{
            words: "words";
        }>>;
        note: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>], "type">>>;
    note: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
/**
 * Parses a video.json value. Errors mean no project; warnings (unknown fields, which are ignored) come with it.
 */
export declare const parseProject: (json: unknown) => {
    project?: Project;
    problems: Problem[];
};
