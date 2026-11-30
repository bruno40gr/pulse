import { redirect } from 'next/navigation'

/** The editor has its own page; keep the earlier address working for bookmarks. */
export default function Page() {
  redirect('/school-setup')
}
