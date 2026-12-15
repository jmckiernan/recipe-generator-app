// The generator's working files, all under one folder (default: recipe-bank/):
//   plan.json        the planned dishes (edit freely before generating)
//   batches.json     batches sent to Claude and whether their results are in
//   generated.jsonl  every result received, newest last (the latest per dish wins)
//   edits.json       hand corrections to written recipes, applied by build (see edits.ts)
//   bank.jsonl       rows that passed the checks, ready to load into Supabase
//   report.md        what was rejected or dropped and why, and the coverage
//   review.md        every recipe written out for a person to read

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SetOutcome } from './claude';
import { EditsFileSchema, type DishEdit } from './edits';
import type { Brief } from './schema';

export interface Plan {
  total: number;
  briefs: Brief[];
}

export interface BatchRecord {
  id: string;
  createdAt: string;
  slugs: string[];
  collected: boolean;
}

/** One received result, as stored. */
export type GeneratedLine = SetOutcome & { at: string; via: 'batch' | 'sample' };

export interface Store {
  readPlan(): Plan | undefined;
  writePlan(plan: Plan): void;
  readBatches(): BatchRecord[];
  writeBatches(b: BatchRecord[]): void;
  appendGenerated(lines: GeneratedLine[]): void;
  readGenerated(): GeneratedLine[];
  readEdits(): DishEdit[];
  writeText(name: 'bank.jsonl' | 'report.md' | 'review.md', text: string): void;
  readText(name: 'bank.jsonl'): string | undefined;
}

export function fileStore(dir: string): Store {
  mkdirSync(dir, { recursive: true });
  const path = (name: string) => join(dir, name);
  const readJson = <T>(name: string): T | undefined => (existsSync(path(name)) ? (JSON.parse(readFileSync(path(name), 'utf8')) as T) : undefined);
  const writeJson = (name: string, v: unknown) => writeFileSync(path(name), `${JSON.stringify(v, null, 2)}\n`);
  return {
    readPlan: () => readJson<Plan>('plan.json'),
    writePlan: (p) => writeJson('plan.json', p),
    readBatches: () => readJson<BatchRecord[]>('batches.json') ?? [],
    writeBatches: (b) => writeJson('batches.json', b),
    appendGenerated(lines) {
      if (lines.length) appendFileSync(path('generated.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    },
    readGenerated() {
      if (!existsSync(path('generated.jsonl'))) return [];
      return readFileSync(path('generated.jsonl'), 'utf8')
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as GeneratedLine);
    },
    readEdits() {
      const raw = readJson<unknown>('edits.json');
      if (raw === undefined) return [];
      const parsed = EditsFileSchema.safeParse(raw);
      if (!parsed.success) throw new Error(`edits.json isn't valid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return parsed.data;
    },
    writeText: (name, text) => writeFileSync(path(name), text),
    readText: (name) => (existsSync(path(name)) ? readFileSync(path(name), 'utf8') : undefined),
  };
}

/** In-memory store for tests. */
export function memoryStore(): Store & { files: Record<string, string>; edits: DishEdit[] } {
  let plan: Plan | undefined;
  let batches: BatchRecord[] = [];
  const generated: GeneratedLine[] = [];
  const files: Record<string, string> = {};
  const edits: DishEdit[] = [];
  return {
    files,
    edits,
    readPlan: () => (plan ? structuredClone(plan) : undefined),
    writePlan: (p) => {
      plan = structuredClone(p);
    },
    readBatches: () => structuredClone(batches),
    writeBatches: (b) => {
      batches = structuredClone(b);
    },
    appendGenerated: (lines) => {
      generated.push(...structuredClone(lines));
    },
    readGenerated: () => structuredClone(generated),
    readEdits: () => structuredClone(edits),
    writeText: (name, text) => {
      files[name] = text;
    },
    readText: (name) => files[name],
  };
}
