import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

/**
 * Files that still use a non-null assertion (`value!`). The owner's rule, 6 December 2026: never.
 * A `!` silences the compiler instead of handling the case, so a missing value becomes a runtime
 * crash in production rather than a compile error. Write the guard instead.
 *
 * This list is a ledger, not an approval. It may only shrink: when you remove the last `!` from a
 * file, delete its line. New code has no allowance at all.
 */
const NON_NULL_LEGACY = [
  "app/api/academy/enrollments/route.ts",
  "app/api/academy/teacher-day/route.ts",
  "app/api/academy/teacher-day/student/route.ts",
  "app/api/academy/workspace/route.ts",
  "app/api/access/login/route.ts",
  "app/api/account/claim/route.ts",
  "app/api/account/me/route.ts",
  "app/api/ai-filter/route.ts",
  "app/api/bands/drafts/route.ts",
  "app/api/bands/members/route.ts",
  "app/api/bands/route.ts",
  "app/api/contacts/[id]/follow-ups/route.ts",
  "app/api/contacts/[id]/route.ts",
  "app/api/contacts/accounts/[id]/follow-ups/route.ts",
  "app/api/contacts/family/route.ts",
  "app/api/contacts/opportunities/route.ts",
  "app/api/contacts/route.ts",
  "app/api/conversations/email/route.ts",
  "app/api/gmail/connect/route.ts",
  "app/api/notes/[id]/route.ts",
  "app/api/notes/directory/route.ts",
  "app/api/register/accept/route.ts",
  "app/api/staff/admin-duties/route.ts",
  "app/api/staff/backfill/route.ts",
  "app/api/website-content/assets/route.ts",
  "app/api/website-content/public/assets/route.ts",
  "app/content-studio-prototype/enrollment/StaffEnrollment.tsx",
  "app/dashboard/community/page.tsx",
  "app/dashboard/contacts/page.tsx",
  "beta-source/app/content-studio-prototype/enrollment/LessonSchedule.tsx",
  "beta-source/app/content-studio-prototype/enrollment/StaffEnrollment.tsx",
  "beta-source/app/content-studio-prototype/event-explorer/BandEnrollment.tsx",
  "beta-source/app/content-studio-prototype/event-explorer/EventExplorer.tsx",
  "beta-source/app/content-studio-prototype/event-explorer/WorkflowEditor.tsx",
  "beta-source/app/content-studio-prototype/school-setup/DiscountsPanel.tsx",
  "beta-source/app/content-studio-prototype/school-setup/SchoolSetup.tsx",
  "beta-source/app/content-studio-prototype/students/AccountEditor.tsx",
  "beta-source/app/content-studio-prototype/students/IssueInvoice.tsx",
  "beta-source/app/content-studio-prototype/students/LessonPreview.tsx",
  "beta-source/app/content-studio-prototype/students/MakeupWorkspace.tsx",
  "beta-source/app/content-studio-prototype/students/MoveLesson.tsx",
  "beta-source/app/content-studio-prototype/students/ParentEnrollmentQueue.tsx",
  "beta-source/app/content-studio-prototype/students/ParentPortal.tsx",
  "beta-source/app/content-studio-prototype/students/StudentCommunication.tsx",
  "beta-source/app/content-studio-prototype/students/StudentWorkspaceV2.tsx",
  "beta-source/app/content-studio-prototype/students/WorkspaceManagement.tsx",
  "beta-source/app/content-studio-prototype/students/WorkspaceSections.tsx",
  "beta-source/app/odeon-demo/AcademyCalendar.tsx",
  "beta-source/app/odeon-demo/DemoWorkspace.tsx",
  "beta-source/components/campaigns/ComposePanel.tsx",
  "beta-source/components/contacts/ContactDetailsPanel.tsx",
  "beta-source/components/inbox/Conversations.tsx",
  "beta-source/components/inbox/PrototypeEmailComposer.tsx",
  "beta-source/components/ui/NotesSection.tsx",
  "beta-source/components/ui/ProfileIdentity.tsx",
  "beta-source/lib/academy-band-enrollment.ts",
  "beta-source/lib/academy-billing.ts",
  "beta-source/lib/academy-calendar-booking.ts",
  "beta-source/lib/academy-calendar-enrollment.ts",
  "beta-source/lib/academy-calendar-options.ts",
  "beta-source/lib/academy-explorer-contacts.ts",
  "beta-source/lib/academy-family-preview.ts",
  "beta-source/lib/academy-invoice-document.ts",
  "beta-source/lib/academy-makeup-preview.ts",
  "beta-source/lib/academy-opportunities.ts",
  "beta-source/lib/academy-opportunity-adapter.ts",
  "beta-source/lib/academy-portal-actions.ts",
  "beta-source/lib/academy-portal-queue.ts",
  "beta-source/lib/academy-student-preview.ts",
  "beta-source/lib/beta-academy-calendar.ts",
  "beta-source/lib/conversation-signature.ts",
  "beta-source/lib/family-reschedule.ts",
  "beta-source/lib/odeon-demo-setup.ts",
  "beta-source/lib/odeon-demo-workspace.ts",
  "beta-source/lib/odeon-demo.ts",
  "beta-source/lib/organisation-email-policy.ts",
  "components/bands/BandNotes.tsx",
  "components/campaigns/ComposePanel.tsx",
  "components/contacts/BulkEditPanel.tsx",
  "components/contacts/FamilyListTable.tsx",
  "components/contacts/LiveContactPanel.tsx",
  "components/contacts/LiveFamilyManagement.tsx",
  "components/content-studio/ContentStudio.tsx",
  "components/enrollment/LessonSchedule.tsx",
  "components/enrollment/NativeEnrollmentHost.tsx",
  "components/enrollment/StaffEnrollment.tsx",
  "components/follow-ups/ContactFollowUps.tsx",
  "components/inbox/Conversations.tsx",
  "components/inbox/ConversationsPrototype.tsx",
  "components/inbox/PrototypeEmailComposer.tsx",
  "components/leads/LeadsView.tsx",
  "components/ui/LoadingButton.tsx",
  "components/ui/NotesSection.tsx",
  "lib/band-review-data.ts",
  "lib/contact-family-integration.ts",
  "lib/contact-family-page.ts",
  "lib/contact-follow-up-summary.ts",
  "lib/content-studio.ts",
  "lib/conversation-signature.ts",
  "lib/enrollment/native-enrollment.ts",
  "lib/gmail/google.ts",
  "lib/lead-table-priority.ts",
  "lib/operational-calendar-view.ts",
  "lib/opus-import/attendance.ts",
  "lib/opus-import/commit.ts",
  "lib/opus-import/subscriptions.ts",
  "lib/organisation-email-policy.ts",
  "lib/organisation-email.ts",
  "lib/request-context.ts",
  "lib/school-setup-content.ts",
  "lib/supabase/admin.ts",
  "lib/supabase/client.ts",
  "lib/supabase/server.ts",
  "lib/tenant-access.ts",
  "lib/work-area-navigation.ts",
  "middleware.ts",
];

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    files: NON_NULL_LEGACY,
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  {
    // A const called by a filter that is declared further down the component is a temporal dead
    // zone crash in the built bundle: "Cannot access 'x' before initialization". It only fires on
    // the branch that reaches it, so the calendar's rehearsal path failed in production while the
    // others worked. Functions are excluded because declarations are hoisted and safe.
    files: ["beta-source/app/odeon-demo/**/*.tsx", "components/enrollment/**/*.tsx"],
    rules: {
      "@typescript-eslint/no-use-before-define": ["error", {
        functions: false,
        classes: true,
        variables: true,
        enums: true,
        typedefs: false,
        ignoreTypeReferences: true,
      }],
    },
  },
];

export default eslintConfig;
