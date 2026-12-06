"""Offline contracts for the bounded candidate selector; no credentials/network."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('candidate', Path(__file__).with_name('prepare-band-release-candidate.py'))
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)


class CandidateContracts(unittest.TestCase):
    def test_hunk_selection_refuses_missing_or_repeated_boundaries(self):
        self.assertEqual(candidate.replace_once('one two', 'two', 'three'), 'one three')
        for text in ['one', 'two two']:
            with self.assertRaises(ValueError):
                candidate.replace_once(text, 'two', 'three')

    def test_exact_band_sql_excludes_unrelated_migration_chain(self):
        self.assertEqual(len(candidate.MIGRATIONS), 4)
        self.assertTrue(candidate.MIGRATIONS[0].endswith('202611260001_band_calendar_removal.sql'))
        self.assertEqual([Path(p).name[:12] for p in candidate.MIGRATIONS[1:]],
                         ['202611270027', '202611270028', '202611270029'])

    def test_no_broad_shared_ui_or_freeze_overlay(self):
        self.assertNotIn('lib/permissions.ts', candidate.FULL)
        self.assertNotIn('components/ui/StatusBadge.tsx', candidate.FULL)
        self.assertNotIn('components/ui/FreezeIndicator.tsx', candidate.FULL)
        self.assertNotIn('beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx', candidate.FULL)
        self.assertIn('app/api/bands/route.ts', candidate.FULL)
        self.assertIn('components/calendar/OperationalOnboarding.tsx', candidate.FULL)

    def test_all_overlay_inputs_exist_with_no_duplicate_paths(self):
        paths = candidate.FULL + candidate.MIGRATIONS + candidate.EVIDENCE
        self.assertEqual(len(paths), len(set(paths)))
        for path in paths:
            self.assertTrue((candidate.ROOT / path).is_file(), path)

    def test_production_predecessors_are_explicit_and_isolated(self):
        self.assertNotEqual(candidate.PRODUCTION, candidate.DEVELOPMENT)
        paths = candidate.PRODUCTION_PREDECESSORS
        self.assertEqual(len(paths), len(set(paths)))
        self.assertFalse(set(paths) & set(candidate.FULL))
        for excluded in ['components/enrollment/InviteAccountHolder.tsx',
                         'app/api/academy/invitations/route.ts',
                         'lib/permissions.ts', 'lib/work-area-navigation.ts',
                         'components/contacts/LiveContactPanel.tsx']:
            self.assertNotIn(excluded, paths)
        self.assertIn('components/calendar/ConnectedSchoolOnboarding.tsx', candidate.PRODUCTION_EXCLUDED)

    def test_production_host_excludes_invitation_side_effect_surface(self):
        original = candidate.git('show', candidate.DEVELOPMENT + ':components/enrollment/NativeEnrollmentHost.tsx').decode()
        selected = candidate.production_host(original)
        self.assertNotIn('InviteAccountHolder', selected)
        self.assertIn('Create reviewed enrollment and schedule', selected)
        with self.assertRaises(ValueError):
            candidate.production_host(selected)

    def test_logout_predecessor_is_only_the_navigation_guard(self):
        for path in ['components/layout/LogoutButton.tsx', 'beta-source/components/layout/LogoutButton.tsx']:
            original = candidate.git('show', candidate.PRODUCTION + ':' + path).decode()
            selected = candidate.production_logout(original)
            self.assertEqual(selected, candidate.git('show', candidate.DEVELOPMENT + ':' + path).decode())
            with self.assertRaises(ValueError):
                candidate.production_logout(selected)

    def test_validation_predecessors_do_not_expand_install_scope(self):
        self.assertFalse(set(candidate.PRODUCTION_EVIDENCE) & set(candidate.MIGRATIONS))
        self.assertEqual(len(candidate.PRODUCTION_EVIDENCE), len(set(candidate.PRODUCTION_EVIDENCE)))
        for path in candidate.PRODUCTION_EVIDENCE:
            self.assertTrue((candidate.ROOT / path).is_file(), path)


if __name__ == '__main__':
    unittest.main()