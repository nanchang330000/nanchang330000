export interface BuildMeta {
  app_build: string;
  world_version: string;
  content_version?: string;
  maintenance?: boolean;
}

export interface MetaEvaluation {
  maintenance: boolean;
  updateAvailable: boolean;
  changed: string[];
}

const BUILD_FIELDS = ['app_build', 'world_version', 'content_version'] as const;

/** Compare the build identity of the running client against a freshly polled /meta. */
export function evaluateMeta(current: BuildMeta, next: BuildMeta): MetaEvaluation {
  const changed: string[] = [];
  for (const field of BUILD_FIELDS) {
    if ((current[field] ?? '') !== (next[field] ?? '')) changed.push(field);
  }
  return {
    maintenance: !!next.maintenance,
    updateAvailable: changed.length > 0,
    changed,
  };
}
