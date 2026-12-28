# Onboarding › ODE-118

School owners can review published wording and account-holder responses in School Onboarding → Policies → Agreements & acceptance. An owner can invite an existing holder from that list or a new holder after enrollment. Opening the list, saving a draft and publishing a version send nothing. Only an explicit send contacts a family.

## Release

* Keep enrollment invitations disabled during the changeover. Count outstanding, unrevoked, unexpired invitations with no acceptance before switching. Existing manual links cannot prove private delivery. Let them expire or arrange a replacement with the school. Preserve existing accepted records.
* After the account-holder invitation migrations, apply `supabase/pending/family-terms-review.sql` once and release the matching application. The earlier Opus history migration is separate.
* Set `ENABLE_NATIVE_ENROLLMENT=true` for the enrollment flow. Private email is opt-in for the school UUID in `FAMILY_TERMS_TENANT`. Set the bare HTTPS application origin in `FAMILY_TERMS_ORIGIN`, a verified sender address in `FAMILY_TERMS_FROM` and a dedicated server-side Resend key in `FAMILY_TERMS_RESEND_KEY`. Sending and retrieving delivery status require access to the provider’s email API. Disable link tracking and keep message body access private to the service. Staff with access to the provider’s message body could otherwise read invitation links.
* Rehearse with a controlled mailbox before contacting families. Check the exact version, the returned delivery state, and the single-use link. Only the family action creates acceptance. An email delivery event never creates an acceptance. A forwarded link can be used by its recipient. This flow relies on mailbox control and provides no independent identity or payment verification.
* The provider sees the recipient and link. The app stores the token hash, provider message identifier and acceptance evidence. Delivery status is retrieved on demand. After an ambiguous failure check status before retrying. Issuing a replacement invalidates the previous outstanding invitation for that holder and account.
* Run `bash scripts/security/rehearse-family-terms.sh` to create and dispose of the test schema. No live family or provider data belongs in tests.
