import type { Runtime } from '../../runtime';
import type { Problem, Project, Resolved } from '../types';
import type { RetargetTiming } from '../retarget/index';
import type { ReplicationContract } from './contract';
export declare const RETIMING_FILE = "replication.timing.json";
/** Keep every integer input frame's mapped target frame, so serialization loses no rounding or beat boundary. */
export declare const writeRetimedClock: (rt: Runtime, dir: string, input: {
    fps: number;
    frames: number;
}, project: Project, timing?: RetargetTiming) => Promise<void>;
export interface EventClock {
    map?: (sourceFrame: number) => number;
    problems: Problem[];
}
/** An absent sidecar retains the original source clock; a stale or malformed one must never weaken validation. */
export declare const eventClock: (rt: Runtime, dir: string, c: ReplicationContract, r: Resolved) => Promise<EventClock>;
