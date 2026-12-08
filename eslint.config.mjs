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
  "components/academy/content-studio-prototype/enrollment/LessonSchedule.tsx",
  "components/academy/content-studio-prototype/enrollment/StaffEnrollment.tsx",
  "components/academy/content-studio-prototype/event-explorer/BandEnrollment.tsx",
  "components/academy/content-studio-prototype/event-explorer/EventExplorer.tsx",
  "components/academy/content-studio-prototype/event-explorer/WorkflowEditor.tsx",
  "components/academy/content-studio-prototype/school-setup/DiscountsPanel.tsx",
  "components/academy/content-studio-prototype/school-setup/SchoolSetup.tsx",
  "components/academy/content-studio-prototype/students/AccountEditor.tsx",
  "components/academy/content-studio-prototype/students/IssueInvoice.tsx",
  "components/academy/content-studio-prototype/students/LessonPreview.tsx",
  "components/academy/content-studio-prototype/students/MakeupWorkspace.tsx",
  "components/academy/content-studio-prototype/students/MoveLesson.tsx",
  "components/academy/content-studio-prototype/students/ParentEnrollmentQueue.tsx",
  "components/academy/content-studio-prototype/students/ParentPortal.tsx",
  "components/academy/content-studio-prototype/students/StudentCommunication.tsx",
  "components/academy/content-studio-prototype/students/StudentWorkspaceV2.tsx",
  "components/academy/content-studio-prototype/students/WorkspaceManagement.tsx",
  "components/academy/content-studio-prototype/students/WorkspaceSections.tsx",
  "components/academy/odeon-demo/AcademyCalendar.tsx",
  "components/academy/odeon-demo/DemoWorkspace.tsx",
  "components/academy/campaigns/ComposePanel.tsx",
  "components/academy/contacts/ContactDetailsPanel.tsx",
  "components/academy/inbox/Conversations.tsx",
  "components/academy/inbox/PrototypeEmailComposer.tsx",
  "components/academy/ui/NotesSection.tsx",
  "components/academy/ui/ProfileIdentity.tsx",
  "lib/academy/academy-band-enrollment.ts",
  "lib/academy/academy-billing.ts",
  "lib/academy/academy-calendar-booking.ts",
  "lib/academy/academy-calendar-enrollment.ts",
  "lib/academy/academy-calendar-options.ts",
  "lib/academy/academy-explorer-contacts.ts",
  "lib/academy/academy-family-preview.ts",
  "lib/academy/academy-invoice-document.ts",
  "lib/academy/academy-makeup-preview.ts",
  "lib/academy/academy-opportunities.ts",
  "lib/academy/academy-opportunity-adapter.ts",
  "lib/academy/academy-portal-actions.ts",
  "lib/academy/academy-portal-queue.ts",
  "lib/academy/academy-student-preview.ts",
  "lib/academy/beta-academy-calendar.ts",
  "lib/academy/conversation-signature.ts",
  "lib/academy/family-reschedule.ts",
  "lib/academy/odeon-demo-setup.ts",
  "lib/academy/odeon-demo-workspace.ts",
  "lib/academy/odeon-demo.ts",
  "lib/academy/organisation-email-policy.ts",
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
    files: ["components/academy/odeon-demo/**/*.tsx", "components/enrollment/**/*.tsx"],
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
