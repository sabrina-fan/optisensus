/**
 * The closest named easing of a measured move. The move's progress (0 at its first frame, 1 where it comes to rest)
 * is held against a named set by least squares: linear, power1-4 in / out / inOut, sine, expo, circ, back.out with
 * its overshoot amount, elastic.out, bounce.out, and a spring with its damping ratio and stiffness. A spring is a
 * closed form of the time, so any frame can be drawn on its own.
 *
 * The idea and the set of power, back and elastic curves follow the `measure curve` command of HyperFrames
 * (https://github.com/heygen-com/hyperframes, packages/cli/src/measure/curve.ts, Copyright HeyGen, Apache-2.0),
 * adapted to this engine's Runtime; bounce, expo.in / inOut and the spring family with its fitted damping are added
 * here, with the names of the Skill's motion helper (assets/video/motion.js) beside GSAP's.
 */
export type EaseFn = (u: number) => number;
export interface NamedEase {
    /** The name the Skill's motion helper takes: popostMotion.ease(name). */
    name: string;
    /** The nearest GSAP ease string. exact: GSAP has this curve; false: the nearest built-in. */
    gsap: string;
    exact: boolean;
    f: EaseFn;
}
/**
 * A spring from rest at 0 to rest at 1, mass 1, time in units of the move's length: damping is the damping ratio
 * (1 never overshoots, 0.5 overshoots by 16%, 0.2 rings), stiffness the spring constant (the natural frequency is
 * its square root, in radians per move length: 100 gives about one and a half swings).
 */
export declare const spring: (damping: number, stiffness: number) => EaseFn;
export declare const bounceOut: EaseFn;
export declare const backOut: (s: number) => EaseFn;
export declare const elasticOut: (p: number) => EaseFn;
/** The named set, in the order ties are broken: the plain curves first. */
export declare const EASES: readonly NamedEase[];
/** The ease of a name of the set (also any spring(damping,stiffness) and back.out(s)); undefined for a name it does not know. */
export declare const easeNamed: (name: string) => EaseFn | undefined;
export interface EaseFit {
    /** The helper's name of the closest ease, and the GSAP string to paste (gsapExact: false when it is only the nearest built-in). */
    ease: string;
    gsap: string;
    gsapExact: boolean;
    /** Root mean square error of the fit, in units of the move (0.02 is a close fit, 0.1 a loose one). */
    error: number;
    /** The next two, with their errors, to see how clear the choice is. */
    next: {
        ease: string;
        error: number;
    }[];
}
/**
 * The closest ease of a move's progress, sampled evenly over its length (first value 0, last 1). A family is
 * preferred to a neighbour only when it fits clearly better: a spring must beat the best plain curve by a tenth of
 * its error, so that an ordinary ease-out is not called a spring.
 */
export declare const fitEase: (progress: readonly number[]) => EaseFit;
