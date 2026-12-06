import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('candidate', Path(__file__).with_name('prepare-school-settings-candidate.py'))
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)


class SchoolSettingsCandidateTests(unittest.TestCase):
    def test_exact_scope_excludes_unfinished_scheduling(self):
        files = candidate.selections()
        self.assertEqual(len(files), 20)
        self.assertFalse(any(path.startswith('supabase/') for path in files))
        self.assertNotIn('lib/permissions.ts', files)
        self.assertFalse(any('enrollment/' in path or 'TeacherEditor' in path for path in files))
        host = files['components/calendar/ConnectedSchoolOnboarding.tsx'].decode()
        self.assertNotIn('BandClassReview', host)
        self.assertNotIn('ExistingCommitmentsReview', host)
        self.assertNotIn('band_enrollments', host)
        self.assertIn('scheduling = false', host)
        self.assertIn('schoolCatalogueTransferReview', host)
        self.assertIn('Save to school account', host)

    def test_route_and_owner_api_keep_explicit_writes_and_authentication(self):
        files = candidate.selections()
        page = files['app/odeon-demo/school-setup/page.tsx'].decode()
        api = files['app/api/academy/operational-onboarding/route.ts'].decode()
        self.assertIn('scheduling={false}', page)
        self.assertIn('LoadingSkeleton', page)
        self.assertIn('authorizeTenantRequest', api)
        self.assertIn("roleKey !== 'owner'", api)
        self.assertIn("p_action: 'save'", api)
        self.assertIn('body.revision + 1', api)
        self.assertIn("request.headers.get('origin')", api)
        self.assertNotIn('band-enrollments', api)
        self.assertNotIn(".from('students')", api)

    def test_boundaries_fail_closed(self):
        self.assertEqual(candidate.replace_once('ab', 'b', 'c'), 'ac')
        for text in ['a', 'bb']:
            with self.assertRaises(ValueError):
                candidate.replace_once(text, 'b', 'c')


if __name__ == '__main__':
    unittest.main()