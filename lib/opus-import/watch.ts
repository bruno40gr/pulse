import { supabaseAdmin } from '@/lib/supabase/admin'
import { notifyImportAdministrators } from './notify'
import { previousImportRun, type ImportSchedule } from './schedule'

/** A run is late once this much time has passed since it was due. */
export const IMPORT_RUN_GRACE_MS = 45 * 60 * 1000

export type ImportSilence = {
  tenantId: string
  dueAt: string | null
  lastUploadAt: string | null
  late: boolean
  notified: number
}

/** One warning per day at most: the first late run of the day speaks for the rest. */
async function notifySilence(input: { tenantId: string; dueAt: string; lastUploadAt: string | null }): Promise<number> {
  const day = input.dueAt.slice(0, 10)
  return notifyImportAdministrators({
    tenantId: input.tenantId,
    reason: 'import.missed_run',
    entityType: 'opus_import_batch',
    entityId: day,
    title: 'Opus1 uploads have stopped',
    body: input.lastUploadAt
      ? `No export has arrived since ${input.lastUploadAt}, and a scheduled upload was due ${input.dueAt}.`
      : `No export has ever arrived, and a scheduled upload was due ${input.dueAt}.`,
    deduplicationKey: `import.missed_run:${day}`,
  })
}

/** Silence means an enabled schedule with nothing uploaded since its last due run.
 *  The runner warning you is not enough: a dead runner cannot report itself. */
export async function checkImportSilence(tenantId: string, schedule: ImportSchedule, now = new Date()): Promise<ImportSilence> {
  const dueAt = previousImportRun(schedule, now)
  if (!dueAt) return { tenantId, dueAt: null, lastUploadAt: null, late: false, notified: 0 }
  const gracePassed = now.getTime() - new Date(dueAt).getTime() > IMPORT_RUN_GRACE_MS
  const { data, error } = await supabaseAdmin
    .from('opus_import_batches')
    .select('created_at')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  const lastUploadAt = typeof data?.created_at === 'string' ? data.created_at : null
  const silent = gracePassed && (!lastUploadAt || new Date(lastUploadAt).getTime() < new Date(dueAt).getTime())
  if (!silent) return { tenantId, dueAt, lastUploadAt, late: false, notified: 0 }
  const notified = await notifySilence({ tenantId, dueAt, lastUploadAt })
  return { tenantId, dueAt, lastUploadAt, late: true, notified }
}
