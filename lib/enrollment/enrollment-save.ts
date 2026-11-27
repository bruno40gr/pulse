/** Serialize submissions before React renders disabled controls. Rejections are
 * propagated; resolving the transport is the host's responsibility. */
export function createEnrollmentSaveGate() {
  let pending = false
  return {
    get pending() { return pending },
    async run(save: () => void | Promise<void>): Promise<boolean> {
      if (pending) return false
      pending = true
      try { await save(); return true }
      finally { pending = false }
    },
  }
}