"""Assemble a bounded local full-settings candidate; no deploy or account writes."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[2]
BASELINE = '96d395e1c7eaaa85390da3ce8abc1dd6ee2f0b57'


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Candidate boundary changed: ' + old[:90])
    return text.replace(old, new, 1)


def selections():
    paths = [
        'beta-source/app/content-studio-prototype/school-setup/' + name for name in [
            'SchoolSetup.tsx', 'ServiceEditor.tsx', 'CurriculumSection.tsx',
            'DiscountsPanel.tsx', 'DiscountPolicyPanel.tsx',
            'AdministrativeTimeSettings.tsx', 'setup-content.ts',
        ]
    ] + [
        'beta-source/lib/academy-scheduling-policy.ts',
        'beta-source/lib/administrative-time-duties.ts',
        'lib/school-catalogue-settings.ts', 'lib/school-catalogue-backup.ts',
        'lib/school-catalogue-transfer-review.ts', 'lib/browser-school-review.ts',
        'lib/school-native-instructors.ts', 'lib/school-setup-recovery.ts',
        'lib/use-school-navigation-guard.ts', 'lib/school-navigation.ts',
    ]
    files = {path: (ROOT / path).read_text() for path in paths}
    # Keep baseline teacher/staff/calendar editors. Onboarding excludes Teachers;
    # copying their newer implementations would pull unrelated enrollment work.
    host = (ROOT / 'components/calendar/ConnectedSchoolOnboarding.tsx').read_text()
    for line in [
        "import { emptyCalendarPolicy } from '@/lib/operational-onboarding'\n",
        "import BandClassReview from '@/components/calendar/BandClassReview'\n",
        "import type { BandEnrollmentChoice } from '@/lib/band-class-draft'\n",
        "import ExistingCommitmentsReview from '@/components/calendar/ExistingCommitmentsReview'\n",
        "import type { CommitmentBinding } from '@/lib/dated-commitment-draft'\n",
    ]:
        host = replace_once(host, line, '')
    host = replace_once(host, 'type Setup =', "type CommitmentBinding = { location_id: string; room_id: string; calendar_location: string; calendar_room: string }\nconst emptyCalendarPolicy = () => ({ version: 1, capacity_unit: 'everyone', commitments_reviewed_from: '', commitments_reviewed_through: '', series: [], blocks: [] })\ntype Setup =")
    host = replace_once(host, 'scheduling = true', 'scheduling = false')
    host = replace_once(host, "  const [bandChoices, setBandChoices] = useState<BandEnrollmentChoice[] | null>(null), [bandDirty, setBandDirty] = useState(false)\n", '  const bandDirty = false\n')
    host = replace_once(host, '  const [commitmentDirty, setCommitmentDirty] = useState(false)\n', '  const commitmentDirty = false\n')
    start = host.index('      if (scheduling && result.band_enrollments !== undefined) {')
    end = host.index('      const bindings:', start)
    host = host[:start] + host[end:]
    for prefix in ['      {scheduling && currentSetup && <ExistingCommitmentsReview', '      {scheduling && currentSetup && bandChoices && <BandClassReview']:
        lines = [line for line in host.splitlines(keepends=True) if line.startswith(prefix)]
        if len(lines) != 1:
            raise ValueError('Scheduling render boundary changed')
        host = replace_once(host, lines[0], '')
    files['components/calendar/ConnectedSchoolOnboarding.tsx'] = host
    api = (ROOT / 'app/api/academy/operational-onboarding/route.ts').read_text()
    for line in ["import { bandNameFor, knownBandNames } from '@/lib/band-roster'\n", "import { currentBandEnrollments, type BandEnrollment } from '@/lib/band-enrollments'\n"]:
        api = replace_once(api, line, '')
    start = api.index('    const choices = []')
    end = api.index('\n  } catch', start)
    api = api[:start] + '    return reply(data)' + api[end:]
    files['app/api/academy/operational-onboarding/route.ts'] = api
    files['app/odeon-demo/school-setup/page.tsx'] = """import { Suspense } from 'react'
import ConnectedSchoolOnboarding from '@/components/calendar/ConnectedSchoolOnboarding'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

export const metadata = { title: 'Odeon · School settings', robots: { index: false, follow: false } }

export default function Page() {
  return <Suspense fallback={<LoadingSkeleton label="Loading school settings" />}><ConnectedSchoolOnboarding scheduling={false} /></Suspense>
}
"""
    return {path: content.encode() for path, content in files.items()}


def main():
    if len(sys.argv) != 2:
        raise ValueError('Usage: prepare-school-settings-candidate.py NEW_DIRECTORY')
    destination = Path(sys.argv[1]).resolve()
    if destination.exists() or destination == ROOT or ROOT in destination.parents:
        raise ValueError('Use a new directory outside the checkout')
    files = selections()
    archive = subprocess.check_output(['git', '-C', str(ROOT), 'archive', BASELINE])
    destination.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(archive)) as bundle:
        for member in bundle.getmembers():
            if destination not in (destination / member.name).resolve().parents or member.issym() or member.islnk():
                raise ValueError('Unsafe archive entry')
        bundle.extractall(destination)
    for relative, content in files.items():
        path = destination / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    manifest = {
        'kind': 'local-full-school-settings-candidate', 'baseline': BASELINE,
        'applicationSelections': [{'path': path, 'sha256': hashlib.sha256(content).hexdigest()} for path, content in sorted(files.items())],
        'deploymentAuthorized': False, 'productionWrites': False,
        'installSql': [], 'featureChanges': [],
        'requiredExistingServerFlag': 'ENABLE_CONNECTED_SCHOOL_ONBOARDING=true',
        'recoveryDeployment': 'dpl_63Bb4hPyZXB1SurfV6KStJcZCKEL',
        'excluded': ['Band scheduling', 'Enrollment', 'Staff edits', 'Calendar route changes', 'Automatic browser import'],
        'remaining': ['Artifact validation', 'Actual source and identity acceptance', 'Separate deployment and account-write approval', 'Signed-in save/reopen acceptance'],
    }
    target = destination / 'school-settings-candidate-manifest.json'
    target.write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({'directory': str(destination), 'applicationSelections': len(files), 'manifestSha256': hashlib.sha256(target.read_bytes()).hexdigest()}))


if __name__ == '__main__':
    main()