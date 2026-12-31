# Maya newsletter dates

The optional Windows task starts disabled. The Compass website cannot register it. No HQ code changes or new database migration are required on the linked installation.

## What counts

1. Approve the newsletter in HQ’s Decision Centre. An edit ends the approval for that version, even if the subject stays the same.
2. Send from `marketing@fixingit.tech` using the exact approved subject, including case and punctuation. Reserve that subject for this newsletter. Save a copy in the Marketing mailbox’s Sent Items.
3. Once enabled, the task checks every 15 minutes while the HQ user is signed in. It uses the subject approved at the time of sending. It ignores drafts, replies, forwards with a changed subject and Ben’s marked messages. A sent copy is evidence of sending. The check cannot confirm delivery or detect an unrelated new message with the same approved subject.

Compass matches each visible external To, Cc and Bcc email address against all contacts, including inactive prospects. Leading and trailing spaces and case are ignored. Only a single exact match linked to an existing company qualifies. Duplicate, unknown and unlinked addresses are skipped. The task cannot expand a distribution list. Use individual addresses where recipient-level tracking is needed.

Only `maya_last_contact_date` changes on the person and company. Each keeps its latest UK calendar date. The task leaves the general last-contact date, contact status, sales activity timeline, Scorecard and follow-up reminders alone. Continue recording newsletter editions in the Monthly plan.

## Check without enabling

From the Compass checkout on the signed-in Windows HQ PC, run the following in PowerShell 7.

```powershell
node scripts/sync-maya-newsletters.mjs --check
.\scripts\MayaNewsletterSync.ps1 -Enable -WhatIf
```

The connection check uses the running HQ database, its application role, HQ’s existing Marketing reader certificate, and the Supabase CLI and project link used by Ben. It queries Sent Items with an empty time range and checks both date columns read-only. It never requests a send token, registers a task, or writes a checkpoint. The preview only describes registration.

Run the offline tests with `node --test scripts/test-maya-newsletters.mjs`. To include the disposable database test, make PGlite available to Node. For example, use an isolated dependency folder on a development PC.

```powershell
npm install --prefix .next/newsletter-test --no-save --ignore-scripts @electric-sql/pglite@0.3.14
$env:NODE_PATH = (Resolve-Path .next/newsletter-test/node_modules).Path
node --test scripts/test-maya-newsletters.mjs
```

## Activation requires a separate decision

After approval, running `.\scripts\MayaNewsletterSync.ps1 -Enable` creates a checkpoint starting at that moment and registers **Compass - Maya newsletter dates** for the current Windows user. This enables production updates. The installer refuses to overwrite a task or a checkpoint. Deploying the website alone does not enable the sync.

Check the task’s Last Run Result in Task Scheduler. The file `%LOCALAPPDATA%\Compass\maya-newsletters.json` holds the activation and scan times in Unix milliseconds, a mailbox fingerprint, recent message fingerprints and aggregate counts. It contains no subjects, addresses, email bodies or tokens. Only recipient hashes and UTC send times go to the fixed Compass query.

When HQ or Maya is paused the checkpoint stays in place. Failed reads or writes also leave it in place. The next successful run catches up from the last completed check, overlapping by one day for late copies and never scanning earlier than activation. Each database batch updates both sides together. A retry can safely repeat an earlier batch. Disable the task in Task Scheduler to suspend it. Re-enabling resumes from the existing checkpoint.
