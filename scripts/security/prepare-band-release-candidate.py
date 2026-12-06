"""Build a local-only, bounded Band candidate; never deploy or load credentials."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
PRODUCTION = '96d395e1c7eaaa85390da3ce8abc1dd6ee2f0b57'
DEVELOPMENT = '08550de70dd269d7e16baf53ac1be9c14abc838e'
# Explicit predecessor selection, never a transitive-import auto-approval.
# Existing shared/demo/contact/auth/navigation files remain at production.
PRODUCTION_EXCLUDED = {
    'components/calendar/ConnectedSchoolOnboarding.tsx',
    'components/calendar/OperationalOnboarding.tsx',
}
PRODUCTION_PREDECESSORS = [
    'app/dashboard/enrollment/page.tsx',
    'components/enrollment/BookableSlot.tsx',
    'components/enrollment/CalendarBookingBlock.tsx',
    'components/enrollment/CalendarTimeGrid.tsx',
    'components/enrollment/CalendarWeekToolbar.tsx',
    'components/enrollment/EnrollmentCardPreview.tsx',
    'components/enrollment/LessonSchedule.tsx',
    'components/enrollment/NativeEnrollmentHost.tsx',
    'components/enrollment/StaffEnrollment.tsx',
    'components/enrollment/enrollment.module.css',
    'lib/contact-subscription-schedule.ts',
    'lib/enrollment/academy-calendar-layout.ts',
    'lib/enrollment/academy-enrollment-drafts.ts',
    'lib/enrollment/academy-enrollment-pricing.ts',
    'lib/enrollment/academy-enrollment-schedule.ts',
    'lib/enrollment/academy-staff-enrollment.ts',
    'lib/enrollment/enrollment-errors.ts',
    'lib/enrollment/enrollment-save.ts',
    'lib/operational-calendar-correction.ts',
    'lib/operational-calendar-view.ts',
    'lib/school-catalogue-settings.ts',
    'lib/school-native-instructors.ts',
    'lib/school-navigation.ts',
    'lib/school-setup-recovery.ts',
    'lib/use-school-navigation-guard.ts',
    'beta-source/lib/owner-room-capacities.ts',
]
PRODUCTION_EVIDENCE = [
    # Installed hosted foundation, disposable database construction ONLY.
    'supabase/migrations/202611240002_operational_calendar_corrections.sql',
    'supabase/migrations/202611240003_operational_calendar_preview.sql',
    'supabase/migrations/202611240004_operational_calendar_gateway.sql',
    'supabase/migrations/202611260002_operational_calendar_settings_gate.sql',
    'supabase/migrations/202611260003_operational_onboarding_policy.sql',
    'supabase/migrations/202611260004_operational_calendar_provisioning.sql',
    'supabase/migrations/202611260005_native_enrollment.sql',
    'supabase/migrations/202611260007_native_lesson_traits.sql',
    'scripts/security/synthetic-harness.cjs',
    'scripts/security/school-native-instructors.test.cjs',
    'scripts/security/school-navigation-guard.test.cjs',
    'scripts/security/school-setup-recovery.test.cjs',
    'scripts/security/operational-calendar-view.test.cjs',
]
FULL = [
    'app/api/academy/operational-onboarding/route.ts',
    'app/api/bands/route.ts', 'app/api/bands/members/route.ts',
    'app/api/bands/profile/route.ts', 'app/api/bands/status/route.ts',
    'components/bands/ProductionBandsWorkspace.tsx', 'components/bands/BandSchedule.tsx',
    'components/bands/BandSchoolInitialization.tsx', 'lib/band-school-initialization.ts',
    'components/calendar/BandClassReview.tsx', 'components/calendar/ExistingCommitmentsReview.tsx',
    'components/calendar/ConnectedSchoolOnboarding.tsx',
    # Remove the obsolete teacher-hours writer from the alternate onboarding host.
    'components/calendar/OperationalOnboarding.tsx',
    'lib/band-class-draft.ts', 'lib/band-class-reservations.ts', 'lib/band-enrollments.ts',
    'lib/band-lesson.ts', 'lib/dated-commitment-draft.ts', 'lib/weekly-commitments.ts',
    # Existing Staff/Admin is already installed; retain its input validation,
    # but do not ship the unrelated Staff/Admin editing surfaces.
    'beta-source/lib/administrative-time-duties.ts',
]
MIGRATIONS = [
    'supabase/migrations/202611260001_band_calendar_removal.sql',
    'supabase/migrations/202611270027_weekly_shared_commitments.sql',
    'supabase/migrations/202611270028_band_class_memberships.sql',
    'supabase/migrations/202611270029_band_roster_schedule_guards.sql',
]
EVIDENCE = [
    # Already installed hosted predecessors, needed only to create the synthetic
    # database. They are NOT part of the proposed production migration install.
    'supabase/migrations/202611260008_staff_work_settings.sql',
    'supabase/migrations/202611260009_operational_admin_assignments.sql',
    'scripts/security/check-native-enrollment-postgres.cjs',
    'scripts/security/band-release-preflight.sql',
    'scripts/security/check-band-schedule-browser.cjs',
    'scripts/security/band-class-draft.test.cjs',
    'scripts/security/band-school-initialization.test.cjs',
    'scripts/security/band-enrollments.test.cjs',
    'scripts/security/band-members-route.test.cjs',
    'scripts/security/bands-route.test.cjs',
    'scripts/security/band-create-wizard.test.cjs',
    'scripts/security/operational-onboarding.test.cjs',
]


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Reviewed candidate hunk boundary changed: ' + old[:100])
    return text.replace(old, new, 1)


def production_host(text):
    text = replace_once(text, "import { InviteAccountHolder } from './InviteAccountHolder'\n", '')
    text = replace_once(text, ", [contactEmail, setContactEmail] = useState('')", '')
    text = replace_once(text, "setContactEmail(value.draft.contact?.email || ''); ", '')
    return replace_once(text,
        '    <InviteAccountHolder tenantId={tenantId} accountId={saved.account_id} personId={saved.contact_person_id} email={contactEmail} />\n',
        '')


def production_logout(text):
    text = replace_once(text, "import { useIdentity } from './IdentityProvider'",
        "import { useIdentity } from './IdentityProvider'\nimport { requestSchoolNavigation } from '@/lib/school-navigation'")
    return replace_once(text, '    if (loading) return',
        '    if (loading || !requestSchoolNavigation()) return')


def main():
    if len(sys.argv) not in (2, 3) or (len(sys.argv) == 3 and sys.argv[2] != '--production-baseline'):
        raise ValueError('Usage: prepare-band-release-candidate.py NEW_DIRECTORY [--production-baseline]')
    production = len(sys.argv) == 3
    destination = Path(sys.argv[1]).resolve()
    if destination.exists() or destination == ROOT or ROOT in destination.parents:
        raise ValueError('Use a new directory outside the working checkout')
    head = git('rev-parse', 'HEAD').decode().strip()
    if head != DEVELOPMENT:
        raise ValueError('Baseline changed; review candidate again')
    baseline = PRODUCTION if production else head
    if git('rev-parse', baseline).decode().strip() != baseline:
        raise ValueError('Exact extraction commit is unavailable')
    destination.mkdir(parents=True, mode=0o700)
    # Tracked baseline only: no .env, ignored files or customer artifacts.
    with tarfile.open(fileobj=io.BytesIO(git('archive', baseline))) as archive:
        for member in archive.getmembers():
            target = (destination / member.name).resolve()
            if destination not in target.parents or not (member.isdir() or member.isfile()):
                raise ValueError('Unsafe or linked archive entry: ' + member.name)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.extractfile(member).read())
    files = {}
    application = [p for p in FULL if not production or p not in PRODUCTION_EXCLUDED]
    for relative in application + MIGRATIONS + EVIDENCE:
        files[relative] = (ROOT / relative).read_text()
    if production:
        for relative in PRODUCTION_PREDECESSORS:
            files[relative] = git('show', head + ':' + relative).decode()
        for relative in PRODUCTION_EVIDENCE:
            files[relative] = (ROOT / relative).read_text()
        # This regression version exercises the pre-Freeze native gateway.
        files['scripts/security/native-enrollment-api.test.cjs'] = git(
            'show', head + ':scripts/security/native-enrollment-api.test.cjs').decode()
        files['components/enrollment/NativeEnrollmentHost.tsx'] = production_host(
            files['components/enrollment/NativeEnrollmentHost.tsx'])
        for relative in ['components/layout/LogoutButton.tsx', 'beta-source/components/layout/LogoutButton.tsx']:
            files[relative] = production_logout(git('show', PRODUCTION + ':' + relative).decode())
        workspace = 'components/bands/ProductionBandsWorkspace.tsx'
        files[workspace] = replace_once(files[workspace],
            '        {calendarReviews.map(series => <p key={series.id}><a href={`/dashboard/calendar?series_id=${encodeURIComponent(series.id)}&view=lifecycle&tenant=${encodeURIComponent(getActiveTenantId())}`}>Review calendar cancellation ({series.timezone})</a></p>)}',
            '        {calendarReviews.map(series => <p key={series.id}>Calendar-linked removal requires a separate owner cancellation review ({series.timezone}). That review is not available in this Band-only release. No membership or enrollment was changed.</p>)}')
    # Keep Band student conflict projection, exclude migration-026 held slots.
    route = git('show', head + ':app/api/academy/enrollments/route.ts').decode()
    route = replace_once(route, "import { NextResponse } from 'next/server'", "import { NextResponse } from 'next/server'\nimport { bandClassReservations } from '@/lib/band-class-reservations'")
    route = replace_once(route, 'blocks: policy.blocks,', 'blocks: bandClassReservations(policy),')
    files['app/api/academy/enrollments/route.ts'] = route
    native = git('show', head + ':lib/enrollment/native-enrollment.ts').decode()
    native = replace_once(native, 'room_id?: string }[]', 'room_id?: string; person_ids?: string[] }[]')
    native = replace_once(native,
        'b.location_id === room.location_id && b.room_id === room.room_id)',
        'b.location_id === room.location_id && b.room_id === room.room_id || Boolean(lesson.studentId && b.person_ids?.includes(lesson.studentId)))')
    files['lib/enrollment/native-enrollment.ts'] = native
    policy = git('show', head + ':lib/operational-onboarding.ts').decode()
    policy = "import type { WeeklyCommitment } from '@/lib/weekly-commitments'\n" + policy
    policy = replace_once(policy, 'export type CalendarPolicy = {', 'export type CalendarPolicy = {\n  weekly_commitments?: WeeklyCommitment[]')
    files['lib/operational-onboarding.ts'] = policy
    manifest = {'kind': 'local-band-candidate-not-release-authorization', 'baseline': baseline,
        'predecessorSourceCommit': head,
        'productionWrites': False, 'deployableCertified': False, 'files': [],
        'lastRecordedProductionCommit': PRODUCTION,
        'productionBaselineReviewRequired': True,
        'scope': 'Band enrollment selection, weekly scheduling and roster guards only; no 010–026, worker or Freeze enablement.',
        'limits': ['Exact candidate still requires its own tests/typecheck/build and release approval.',
            'HEAD is the extraction baseline, not certification of the current production application.',
            'Customer records, secrets, production backup and repair SQL are excluded.']}
    if production:
        manifest['limits'][1] = 'Recorded production commit is the extraction baseline; current deployment and database compatibility still require verification.'
        manifest['excludedSurfaces'] = sorted(PRODUCTION_EXCLUDED) + ['account invitations', 'contact panel replacement', 'shared/demo editor changes']
    for relative, content in files.items():
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
        manifest['files'].append({'file': relative, 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(),
            'selection': 'validation-only' if relative in PRODUCTION_EVIDENCE or relative == 'scripts/security/native-enrollment-api.test.cjs' else 'selected-band-hunks' if production and relative in ['components/enrollment/NativeEnrollmentHost.tsx', 'components/bands/ProductionBandsWorkspace.tsx'] else 'explicit-development-predecessor' if relative in PRODUCTION_PREDECESSORS else 'complete-reviewed-file' if relative in FULL else 'exact-migration' if relative in MIGRATIONS else 'validation-only' if relative in EVIDENCE else 'selected-band-hunks'})
    (destination / 'band-candidate-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    (destination / 'development-baseline-vs-recorded-production.patch').write_bytes(
        git('diff', '--binary', manifest['lastRecordedProductionCommit'], head))
    print('Prepared local candidate:', destination)
    print('Application files:', len(application) + 3 + (len(PRODUCTION_PREDECESSORS) + 2 if production else 0), 'Exact SQL files:', len(MIGRATIONS))


if __name__ == '__main__':
    main()