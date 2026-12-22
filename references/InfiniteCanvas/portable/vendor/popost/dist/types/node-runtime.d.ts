import { type CpuBudget } from './cpu-budget';
import type { FileSystem, LocalPrograms, Runtime } from './runtime';
export declare const nodeFileSystem: FileSystem;
/** This process's CPU budget (cpu-budget.ts), worked out once: its affinity and quota do not change while it runs. */
export declare const nodeCpuBudget: () => CpuBudget;
/** Local programs on the real machine: `popost video` runs ffmpeg and the user's own tools through these. */
export declare const nodePrograms: LocalPrograms;
export declare const createNodeRuntime: (profile?: string) => Runtime;
