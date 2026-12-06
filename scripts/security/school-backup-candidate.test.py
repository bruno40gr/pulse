"""Offline contracts for ODE-5's separately reviewed backup-only artifact."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('school_backup', Path(__file__).with_name('prepare-school-backup-candidate.py'))
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)


class BackupCandidateContracts(unittest.TestCase):
    def test_exact_application_scope_excludes_connected_and_booking_release(self):
        files = candidate.selections()
        self.assertEqual(len(files), 5)
        self.assertFalse(any(path.startswith(('app/api/', 'supabase/')) for path in files))
        self.assertNotIn('lib/work-area-navigation.ts', files)
        self.assertNotIn('app/odeon-demo/school-setup/page.tsx', files)
        self.assertFalse(any('Band' in path or 'ConnectedSchoolOnboarding' in path for path in files))

    def test_original_browser_source_is_preserved_before_owner_download(self):
        host = candidate.selections()['beta-source/app/odeon-demo/DemoWorkspace.tsx']
        self.assertIn('loadLocalAcademyWorkspace(localStorage, sessionStorage, onboarding)', host)
        self.assertIn('JSON.stringify({ snapshot: parsed.snapshot, setup: parsed.setup })', host)
        self.assertLess(host.index('if (onboarding) {'), host.index('const upgraded = upgradeDemoDensity'))
        self.assertIn('if (onboarding && JSON.stringify(state) === savedState.current) return', host)
        self.assertIn('readBrowserCatalogueSource(localStorage, sessionStorage)', host)

    def test_original_editor_only_gains_the_backup_action(self):
        editor = candidate.selections()['beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx']
        self.assertIn('Download catalogue backup', editor)
        self.assertIn('disabled={dirty || curriculumDirty}', editor)
        self.assertNotIn('persistCatalogue', editor)
        self.assertNotIn('nativeInstructors', editor)
        self.assertNotIn('AdministrativeTimeSettings', editor)
        self.assertNotIn('catalogueDownloadBlocked', editor)

    def test_hunk_selection_rejects_missing_or_ambiguous_boundaries(self):
        self.assertEqual(candidate.replace_once('a b', 'b', 'c'), 'a c')
        for text in ['a', 'b b']:
            with self.assertRaises(ValueError):
                candidate.replace_once(text, 'b', 'c')


if __name__ == '__main__':
    unittest.main()