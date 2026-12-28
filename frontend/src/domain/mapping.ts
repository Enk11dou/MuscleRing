export interface MapRegion {
  readonly id: string;
  readonly label: string;
  readonly viewPaths: readonly { readonly view: 'front' | 'back'; readonly path: string }[];
  readonly source: string;
  readonly license: string;
  readonly reviewStatus: 'reviewed';
}

export interface ExerciseMapping {
  readonly exerciseId: string;
  readonly regionIds: readonly string[];
  readonly reviewStatus: 'reviewed' | 'pending';
  readonly mappingGaps: readonly string[];
}

export interface MappingCatalog {
  readonly version: string;
  readonly synthetic: boolean;
  readonly regions: readonly MapRegion[];
  readonly mappings: readonly ExerciseMapping[];
}

export interface MappingState {
  readonly ready: boolean;
  readonly scope: 'production' | 'test';
  readonly version: string | null;
  readonly regions: readonly MapRegion[];
  readonly mappings: ReadonlyMap<string, ExerciseMapping>;
  readonly gaps: readonly string[];
}

const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);

/** Test catalogs require explicit opt-in and are always marked scope=test in results. */
export function resolveMapping(input: unknown, allowSyntheticForTests = false): MappingState {
  const blocked = (gap: string, scope: 'production' | 'test' = 'production'): MappingState => ({
    ready: false, scope, version: null, regions: [], mappings: new Map(), gaps: [gap],
  });
  if (!object(input) || !text(input.version) || typeof input.synthetic !== 'boolean'
    || !Array.isArray(input.regions) || !Array.isArray(input.mappings)) {
    return blocked('G03:catalog_missing_or_unresolved');
  }
  const scope = input.synthetic ? 'test' : 'production';
  if (input.synthetic && !allowSyntheticForTests) return blocked('synthetic_mapping_not_allowed', scope);
  if (!input.synthetic && input.regions.length !== 14) return blocked('G03:expected_14_verified_regions');
  if (input.regions.length === 0) return blocked('no_supported_regions', scope);
  const regionIds = new Set<string>();
  for (const r of input.regions as unknown[]) {
    if (!object(r) || !text(r.id) || !text(r.label) || !Array.isArray(r.viewPaths)
      || !text(r.source) || !text(r.license) || r.reviewStatus !== 'reviewed') {
      return blocked('invalid_or_unreviewed_region', scope);
    }
    if (regionIds.has(r.id)) return blocked('duplicate_region_id', scope);
    regionIds.add(r.id);
    if (!input.synthetic && r.viewPaths.length === 0) return blocked('missing_region_geometry', scope);
    for (const p of r.viewPaths as unknown[]) {
      if (!object(p) || !['front', 'back'].includes(p.view as string)
        || !text(p.path) || !/^[Mm]/.test(p.path.trim())) return blocked('invalid_region_geometry', scope);
    }
  }
  const mappings = new Map<string, ExerciseMapping>();
  for (const m of input.mappings as unknown[]) {
    if (!object(m) || !text(m.exerciseId) || !strings(m.regionIds) || !strings(m.mappingGaps)
      || !['reviewed', 'pending'].includes(m.reviewStatus as string)) {
      return blocked('invalid_exercise_mapping', scope);
    }
    if (mappings.has(m.exerciseId)) return blocked('duplicate_exercise_mapping', scope);
    mappings.set(m.exerciseId, structuredClone(m) as unknown as ExerciseMapping);
  }
  return {
    ready: true, scope, version: input.version,
    regions: structuredClone(input.regions) as MapRegion[], mappings, gaps: [],
  };
}
