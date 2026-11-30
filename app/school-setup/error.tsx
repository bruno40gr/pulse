'use client'

/** Temporary diagnostic: shows what actually failed instead of the generic client error. */
export default function SchoolSetupError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" style={{ maxWidth: 720, margin: '48px auto', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>School settings could not load</h2>
      <p style={{ margin: '0 0 4px', fontSize: 14 }}>{error.message || 'Unknown error'}</p>
      {error.digest && <p style={{ margin: '0 0 12px', fontSize: 12, opacity: 0.7 }}>Reference: {error.digest}</p>}
      <button type="button" onClick={reset} style={{ fontSize: 14, padding: '8px 14px' }}>Try again</button>
    </div>
  )
}
