export type TablePreferences = {
  columns: string[]
  density: 'comfortable' | 'compact'
  sort?: { key: string; direction: 'asc' | 'desc' }
  pageSize?: number
  /** Bumped when the table's default page size changes; older stored sizes are ignored. */
  pageSizeVersion?: number
  version?: number
}
export type TablePreferenceSchema = {
  columnIds: readonly string[]
  defaultColumns: readonly string[]
  requiredColumns: readonly string[]
  storagePrefix: string
  sortKeys?: readonly string[]
  defaultSort?: { readonly key: string; readonly direction: 'asc' | 'desc' }
  pageSizes?: readonly number[]
  defaultPageSize?: number
  /** Bumped when the default page size changes, so sizes left on the old default yield to it. */
  defaultPageSizeVersion?: number
  /** Earlier defaults; a stored size matching one is indistinguishable from an unchosen default. */
  retiredPageSizes?: readonly number[]
  version?: number
  columnMigrations?: Readonly<Record<string, string>>
  addedDefaultColumns?: readonly string[]
  /** Columns introduced for a specific stored schema version. */
  addedDefaultColumnsByVersion?: Readonly<Record<number, readonly string[]>>
}

export function normalizeTablePreferences(value: unknown, schema: TablePreferenceSchema): TablePreferences {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const stored = input.columns
  const migratedColumns = Array.isArray(stored) ? [...stored] : null
  if (migratedColumns && schema.version && input.version !== schema.version) {
    const storedVersion = typeof input.version === 'number' ? input.version : 0
    const additions = schema.addedDefaultColumnsByVersion?.[storedVersion] ?? (schema.addedDefaultColumns || [])
    for (const added of additions) if (!migratedColumns.includes(added)) migratedColumns.push(added)
    for (const [existing, added] of Object.entries(schema.columnMigrations || {})) {
      if (migratedColumns.includes(existing) && !migratedColumns.includes(added)) migratedColumns.push(added)
    }
  }
  const sort = input.sort && typeof input.sort === 'object' ? input.sort as Record<string, unknown> : null
  const validSort = sort && typeof sort.key === 'string' && schema.sortKeys?.includes(sort.key) &&
    (sort.direction === 'asc' || sort.direction === 'desc')
  const storedPageSize = typeof input.pageSize === 'number' && schema.pageSizes?.includes(input.pageSize) ? input.pageSize as number : null
  const pageSizeVersion = schema.defaultPageSizeVersion ?? 0
  const storedPageSizeVersion = typeof input.pageSizeVersion === 'number' ? input.pageSizeVersion : 0
  // A size left on the old default is indistinguishable from that default, so it
  // yields to the new one once; any other saved size is a deliberate choice.
  const leftOnRetiredDefault = storedPageSizeVersion < pageSizeVersion && schema.retiredPageSizes?.includes(storedPageSize ?? -1)
  const validPageSize = storedPageSize !== null && !leftOnRetiredDefault ? storedPageSize : null
  return {
    columns: migratedColumns
      ? schema.columnIds.filter(id => schema.requiredColumns.includes(id) || migratedColumns.includes(id))
      : [...schema.defaultColumns],
    density: input.density === 'compact' ? 'compact' : 'comfortable',
    ...(schema.version ? { version: schema.version } : {}),
    ...(schema.defaultSort ? {
      sort: validSort ? { key: sort.key as string, direction: sort.direction as 'asc' | 'desc' } : { ...schema.defaultSort },
    } : {}),
    ...(schema.defaultPageSize ? { pageSize: validPageSize ?? schema.defaultPageSize } : {}),
    ...(pageSizeVersion ? { pageSizeVersion } : {}),
  }
}

export function tablePreferenceKey(schema: TablePreferenceSchema, tenantId: string, membershipId: string) {
  return `${schema.storagePrefix}:${encodeURIComponent(tenantId)}:${encodeURIComponent(membershipId)}`
}