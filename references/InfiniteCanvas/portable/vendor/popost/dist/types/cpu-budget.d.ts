/**
 * The CPU budget: how many processors the CLI's work may keep busy at once. Everything that decides how much runs at
 * once (ffmpeg's threads, Chrome pages, a tool's threads, parts that run side by side) derives from this one number,
 * and nothing asks the machine for its processor count: on a shared host or in a container limited by a CPU quota,
 * the machine's count is the host's, and work sized by it oversubscribes the processors the process really has.
 *
 * The rule, without the machine: POPOST_CPUS when it is a whole number from 1; else the smaller of the processor
 * affinity of the process and the CPU quota of its control group (cgroup v2 `cpu.max`, cgroup v1
 * `cpu.cfs_quota_us` / `cpu.cfs_period_us`, on its own group and every group above it), rounded up, at least 1.
 * The runtime reads the files (node-runtime.ts) and passes them in, so the rule is tested with made-up ones.
 */
export interface CpuBudget {
    /** Whole processors, at least 1. */
    readonly cpus: number;
    /** Where the number came from, as doctor prints it. */
    readonly source: string;
}
/** What the place the CLI runs in says about its processors. */
export interface CpuFacts {
    /** Processors this process may run on: its affinity, or the count the platform reports where there is no mask. */
    readonly affinity: number;
    /** The contents of /proc/self/cgroup; undefined where there is none (not Linux). */
    readonly cgroup?: string;
    /** A file under the cgroup mount (/sys/fs/cgroup), by its path below the mount; undefined when it cannot be read. */
    readonly readCgroupFile: (path: string) => string | undefined;
}
/** POPOST_CPUS as a whole number from 1, or undefined when it is unset or not one. */
export declare const askedCpus: (value: string | undefined) => number | undefined;
/** The number of processors in a Linux CPU list such as "0-3,8,10-11" (6); 0 when it is not one. */
export declare const countCpuList: (list: string) => number;
/** Processors a cgroup v2 cpu.max allows ("150000 100000" is 1.5); undefined for "max" or an unreadable value. */
export declare const cpuMaxQuota: (text: string | undefined) => number | undefined;
/** Processors a cgroup v1 quota and period allow; undefined for no quota (-1) or unreadable values. */
export declare const cfsQuota: (quotaText: string | undefined, periodText: string | undefined) => number | undefined;
interface Quota {
    readonly cpus: number;
    readonly from: string;
}
/** The CPU quota of the process's control groups, or undefined when there is none. */
export declare const cgroupQuota: (facts: CpuFacts) => Quota | undefined;
/** The budget, by the rule at the top of this file. */
export declare const cpuBudget: (asked: string | undefined, facts: CpuFacts) => CpuBudget;
export {};
