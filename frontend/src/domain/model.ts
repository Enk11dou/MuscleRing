import type { RegionMapping } from './regions.ts';
export type SetStatus = 'completed' | 'planned' | 'skipped';
export type SetKind = 'warmup' | 'working' | 'drop' | 'unknown';
export type LoadBasis =
  | 'total_external' | 'per_implement' | 'bodyweight' | 'assisted' | 'unknown';

export interface Load {
  readonly value: number | null;
  readonly unit: 'kg' | 'lb' | null;
  readonly basis: LoadBasis;
  readonly implementCount: number | null;
}

export interface SetRecord {
  readonly id: string;
  readonly exerciseEntryId: string;
  readonly position: number;
  readonly kind: SetKind;
  readonly status: SetStatus;
  readonly load: Load;
  readonly reps: number | null;
  readonly rpe?: number | null;
  readonly notes?: string;
  readonly sourceText?: string;
}

export interface ExerciseEntry {
  readonly id: string;
  readonly sessionId: string;
  readonly exerciseId: string | null;
  readonly rawName: string;
  readonly regionMapping?: RegionMapping;
  readonly position: number;
}

export interface Session {
  readonly id: string;
  readonly localDate: string;
  readonly effort?: number;
  readonly endTime?: string;
  readonly durationMinutes?: number;
  readonly timeZone: string;
  readonly revision: number;
  readonly notes?: string;
  readonly rawText?: string;
}

export interface WorkoutRecord {
  readonly schemaVersion: 1;
  readonly session: Session;
  readonly exercises: readonly ExerciseEntry[];
  readonly sets: readonly SetRecord[];
}

export interface ValidationIssue {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export type ValidationResult =
  | { readonly ok: true; readonly value: WorkoutRecord }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };
