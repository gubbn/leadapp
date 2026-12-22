This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

See the [Compass quote builder guide](docs/quote-builder.md) for price book import,
[restricted price list access](docs/quote-builder.md#restricted-price-list),
private drafts and supplier comparisons.

## Run with Docker Desktop (development)

Make sure Docker Desktop is running, then open a terminal in this project folder
and run:

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). Changes made to the source
files on your computer are mounted into the container, so the Next.js development
server can reload them without rebuilding the image.

The application reads its existing credentials from `.env.local`. If you change
the environment file or either package lock file, recreate the container:

```bash
docker compose up --build --force-recreate
```

To stop the application, press `Ctrl+C`. To stop it when it was started in the
background, run:

```bash
docker compose down
```

To also reset the container-only dependency and Next.js cache volumes, run:

```bash
docker compose down --volumes
```

## Run without Docker

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Microsoft 365 campaign automation

For direct Microsoft Entra sign-in, group-based pricing permissions and one
emergency password account, follow [the SSO setup guide](docs/m365-sso.md).
Use `AUTH_MODE=m365-preview` for local development. In production,
[`AUTH_MODE=m365-optional`](docs/m365-sso.md#5-offer-microsoft-365-alongside-passwords)
starts with Microsoft 365 and offers a five-minute Compass password fallback
after a sign-in service failure.
Reserve `AUTH_MODE=m365` for enforcement after testing emergency access.
Supabase remains the database and enforces row policies.

Campaign automation uses Microsoft Graph to send mail from a Microsoft 365
mailbox. Add these values to `.env.local` before sending test mail:

```env
M365_TENANT_ID=
M365_CLIENT_ID=
M365_CLIENT_SECRET=
M365_SENDER_USER=
SUPABASE_SERVICE_ROLE_KEY=
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

The Azure app registration needs Microsoft Graph `Mail.Send` application
permission with admin consent. Open `/automation` in the app to check setup and
send a controlled test email. Keep the Supabase service role key server-side.

## Campaign opt-outs by email

Apply [docs/campaign-opt-outs.sql](docs/campaign-opt-outs.sql) after
[docs/campaign-automation.sql](docs/campaign-automation.sql). Set a monitored
reply address when sending. In Campaign Builder, choose **Copy footer** and
paste the text into the mail merge. Recipients can reply directly to the sender.

When someone asks to stop marketing, find the sender in **Contacts** or the
saved campaign and choose **Unsubscribe from marketing**. Confirm the address.
Compass records the staff member and date. Recording the request from the
campaign also records its source. The contact and matching email addresses are
excluded from new lists and repeat downloads. General contact permissions and
other people at the company stay unchanged. Refresh any previously exported
CSV before sending by downloading it again. No inbox monitoring is required
by Compass itself. A staff member must process each reply.

In development, `/unsubscribe?preview=1` on localhost has a resettable staff
demo with sample data. It is disabled in production.

## Customer revenue

For a fresh installation, start with the core CRM tables and apply these
scripts in order. Skip installed steps. If revenue unit prices are
already installed, apply only step 8.

1. [docs/quotes.sql](docs/quotes.sql)
2. [docs/quote-win-values.sql](docs/quote-win-values.sql)
3. [docs/quote-tracking.sql](docs/quote-tracking.sql)
4. [docs/customer-revenue.sql](docs/customer-revenue.sql)
5. [docs/won-quote-revenue.sql](docs/won-quote-revenue.sql)
6. [docs/product-expiries.sql](docs/product-expiries.sql)
7. [docs/revenue-unit-prices.sql](docs/revenue-unit-prices.sql)
8. [docs/one-off-revenue.sql](docs/one-off-revenue.sql)

Apply the database change before deploying the app. Configure the server-only
`SUPABASE_SERVICE_ROLE_KEY` for the [quote builder](docs/quote-builder.md)
and customer revenue actions. Microsoft 365
administrators can select a customer in **Customers** and open **Revenue &
margins** on their company profile. Enter a product or
service, quantity, unit cost and unit charge excluding VAT, frequency and first
billing month. Use **Add product or service** for services the customer
already has. The optional end date includes the final billing month. End the existing line and
add a new one for a price change to preserve earlier months.

For installation work, hardware or another single charge, choose **One-off**
under **Billing frequency**. Select the billing month and save. An optional
expiry date schedules a reminder without extending billing.

Use **Quote price list** to search current products
or **Previous quotes** to copy a saved line from that customer's quotes.
For **Quotes without products**, follow **Add products** to open the original
quote in a new tab. After saving the items, use **Refresh quotes**. You can
also enter everything manually. Review the quantity, unit amounts
and billing before saving. A fixed monthly term calculates an end date from
the first billing month. An exact end date overrides it. Unit amounts support
six decimal places in pounds. Compass rounds each line after multiplying by
quantity. Leave an unknown cost blank and supply any missing selling price.

Won items already appear in revenue when a win date is recorded. Use
**Edit the existing revenue entry** to change one. Confirm a separate charge
only if you want both entries to count. Copying an open quote to revenue
also creates a separate charge if the quote is subsequently won.

Totals include monthly items, annual renewals in their billing month, and
one-off items in the selected month. They represent your schedule of charges
and costs. Gross margin divides total gross profit by total charges. An em
dash indicates no positive charges or a missing cost.

**Customer value** is visible to Microsoft 365 administrators on the customer
cards and profile. It adds the scheduled selling prices excluding VAT for the
current London billing month and the next 11 months. It includes renewals,
one-offs, credits and won quote lines. Enter priced contract and support
charges as services. An end date on its own contributes no charge. The
directory total covers the customers in the directory.

Open **Customers → Customer dashboard** for monthly charges, direct spend,
gross profit and overall gross margin. These totals also include won quote
items awaiting customer conversion. Follow missing cost links to complete
the figures. **Customer breakdown** starts with the highest gross profit
in pounds for the selected billing month. Select a heading to sort by
customer, spend, charges, gross profit or percentage margin. Select it
again to reverse the order. Customers with missing costs still show charges.
Select a customer to review their entries for that month.

The expiry list defaults to the next 90 days from today,
independently of the selected billing month. Use **Edit details** on a
customer profile for the main contract end date. Set individual end dates
under **Revenue & margins** for services, products and support. The contract
date field is part of [sales-workflows.sql](docs/sales-workflows.sql).

Quotes issued from the builder save the quoted items privately. Marking a
quote **Won** shows **Approved** beside its number and includes its items in
revenue even if onboarding is deferred. The win month starts billing.
One-offs appear once and monthly charges run for 12, 24 or 36 months.
Review **Cost needed** items before relying on profit. Forecast overrides
stay separate from product costs. Changing a quote's totals or notes leaves
the saved items alone. Edit revenue directly to adjust prices or dates.

Reopening a quote hides its entries. Winning it again restores them once,
including any edits. Deleting a quote removes all its linked entries.
For an existing quote, open **Quotes and chases**, select the quote and use
**Products & services → Add product or service**. Each item saves separately.
Admins can edit or remove items with no change to the recorded totals,
notes or forecast. Items on a won quote appear in revenue immediately once
the win date is set. Check for existing manual revenue before adding charges.

An exact end date overrides a fixed term. Without one, a term or existing
last billing month expires at the end of that month. Ongoing charges
continue until ended. One-off products can have an expiry independently
of when they were charged. Today lists upcoming expiries through Sunday
in the warranty panel for Microsoft administrators.

Run `node --test scripts/test-customer-tools.mjs scripts/test-product-expiries.mjs`
to test campaign preferences, permissions and billing calculations.
On the test database, run [scripts/test-one-off-revenue.sql](scripts/test-one-off-revenue.sql)
to verify the billing constraints using a temporary table.

## Customer onboarding

Run [docs/customer-onboarding.sql](docs/customer-onboarding.sql) in the Compass
Supabase SQL editor after the CRM and [company tags](docs/company-tags.sql)
scripts, then apply [docs/onboarding-completion.sql](docs/onboarding-completion.sql).
It creates a shared checklist for each customer when onboarding starts.
People who can see the company in Compass can see and update its checklist.

Saving a quote as won offers onboarding from both the register and the quote
record. Continuing converts a lead to a customer after confirmation and opens
the review screen. **Do this later** keeps the win and leaves the company
unchanged. Reopen the prompt from the won quote. **Mark onboarding complete**
records a customer already onboarded elsewhere without any emails or jobs.
**Undo completion** only removes a manual completion, preserving real checklists.

Configure Microsoft 365 sending and the Supabase service role key as described
above. Set `NEXT_PUBLIC_APP_URL` to the HTTPS address engineers use for Compass.
Set `ONBOARDING_ENGINEERS` to a shared engineering mailbox, a distribution list,
or a comma-separated list of approved addresses to choose from. For example,
`ONBOARDING_ENGINEERS=engineering@example.com,projects@example.com`. If unset,
only the live Compass Vercel deployment defaults to `help@fixingit.tech`.
An explicitly empty list disables sending. Restart the app after server setting
changes and rebuild when changing the public URL.

Open **Relationships → Customer onboarding**, or use **Customer onboarding**
on a customer record. Select an active contact, engineering inbox and target
completion date. Review the welcome email and edit the jobs to match the agreed
services. Do not include passwords or access codes. The templates are in
[`lib/onboarding.ts`](lib/onboarding.ts).

**Start onboarding** saves one checklist per company and immediately submits two
separate emails. The customer receives the welcome message and target date.
The selected engineering inbox receives the jobs and a link to the shared
checklist. Engineers sign in to Compass to tick or reopen jobs. Checking the last
job marks the work complete. Refresh to see updates made by colleagues.

Compass records Microsoft 365 acceptance for each email. If a result is
unconfirmed, check the sender's Sent Items before using **Retry email** to avoid
sending a duplicate. For an interrupted send, refresh after two minutes. A retry
uses the original address and checks the current contact permissions or approved
engineering inbox again. Accepted messages cannot be resent from this screen.

Run `npm run test:onboarding` to exercise the workflow with simulated mail and
database clients.

## AI social content

The social planner sends its five weekly briefs to the server, which generates
structured post drafts with the Gemini API. Create a free API key in Google AI
Studio, then add these server-only values to `.env.local`:

```env
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.1-flash-lite
```

Open `/social`, complete the five content notes, and select **Generate with AI**.
The API key is never sent to the browser. Generated copy should be reviewed and
edited before publishing.

## Warranty expiry imports

Run [`docs/warranties.sql`](docs/warranties.sql) in the Supabase SQL editor once,
then open `/warranties`. Export the SharePoint list as CSV or Excel (`.xlsx`),
upload it, confirm the detected column mapping, and import the valid rows. A
SharePoint ID is used to update matching records on later imports; when no ID is
present, customer, product, serial number and expiry date form the match key.

Apply [`docs/warranty-customers.sql`](docs/warranty-customers.sql) after the
warranty table and CRM company status and tags have been set up. Reapply the
script on existing installations to enable company matching for ad-hoc entries.
Select a customer, an internal company, or **Add ad-hoc warranty** when adding a
warranty. Microsoft administrators can [mark their own business as internal](#internal-companies).
If you enter a name, Compass checks for matching companies when you save. Pick
an existing match or, when there is no exact match, create a customer company.
Leave the name blank to save an unlinked warranty. Linked warranties appear on
the company's record. The app also links existing and imported warranties when
the name matches a single CRM company on the Customers list, ignoring case and
surrounding spaces.

## Networking little black book

Run [`docs/networking-black-book.sql`](docs/networking-black-book.sql) in the
Supabase SQL editor once, then open `/networking`. Add the networking group and
event, upload a text-based PDF attendee list, review the extracted people, and
optionally link each person to an existing CRM contact, company, or sales
opportunity before saving. Scanned PDFs can be entered manually from the same
screen.

## Company tags

Run [`docs/company-tags.sql`](docs/company-tags.sql) in the Supabase SQL editor
once, then add tags such as `#customer` or `#screenpop` while editing a company.
The campaign builder can include or exclude companies using any saved tag;
`#customer` marks a company as an existing customer, while `#screenpop`
identifies companies added through the Little Black Book.

## Internal companies

Apply [internal-companies.sql](docs/internal-companies.sql) in the CRM Supabase
project **before deploying**. Run it after the company tags, warranty customers,
maintenance visits and other CRM scripts. Reapply it if you reinstall those
scripts or add optional modules. It restricts existing records as well as new
ones. Verify the [Microsoft database signing key](docs/m365-sso.md#4-establish-database-trust)
is trusted by the project, including for local preview. Sign in again after
deployment. Password sessions and preview sessions without a trusted signing
key have standard company access.

Microsoft-enabled Vercel production builds verify the publishable key, server
access to the expiry view, and a signature against the project's public keys
before building. These checks use the deployment environment. Keep the
production signing key out of local development files.

In **Companies → Edit details**, Microsoft administrators can tick **Internal
company** or use `#internal-company`. This hides the company and linked records
from standard users even if it is also a customer. The separate `#internal-it`
tag just indicates that the company has IT staff.

On the company record, choose **Products, services & contracts → Add item**.
Choose a type, name and optional supplier, expiry date and notes. Administrators
see expiring items on **Today** from Monday through the expiry date, UK time.
Select a reminder to open that item. Edit the date when renewed, or clear it
for an ongoing service. These items stay separate from revenue and email
digests. Removing the company tag restores normal access to the company and
stops reminders. The items stay private and return if the tag is restored.

**No further contact** is the new display name for the existing `negative`
relationship. The separate **Do not contact** setting still controls outreach.

## CRM customer, quote and pipeline enhancements

After the base CRM and quote scripts have been applied, run
[`docs/crm-enhancements.sql`](docs/crm-enhancements.sql) once in the Supabase SQL
editor. It adds the abandoned outcome, quote-to-opportunity links, and persistent
"keep separate" decisions for duplicate companies.

Apply [`docs/quote-follow-up.sql`](docs/quote-follow-up.sql) to record manual
follow-ups and chases. For offer claim links and lead creation, apply
[`docs/offer-claimants.sql`](docs/offer-claimants.sql) after the CRM and offers
scripts.

Apply [`docs/quote-win-values.sql`](docs/quote-win-values.sql) for the Quote
Tracker's won values. The totals combine the recorded one-off and subscription
values. Compass stamps newly won quotes and uses UK calendar dates for the
monthly total. For older wins, fill in **Won on** in the quote record to include
them in monthly reporting.

For quote nurture, apply [`docs/quote-nurture.sql`](docs/quote-nurture.sql) next
and configure Microsoft 365 sending and a random `QUOTE_NURTURE_SECRET` in
`.env.local`. Run `docker compose --profile quote-nurture up --build` to check
for due emails every five minutes. Outside Docker, run
`node --env-file=.env.local scripts/run-quote-nurture.mjs` alongside the app.

Open an individual quote to enter the message and calendar-day delay for each
step and enable sending. Pause nurture when a recipient replies. Follow-ups run
in order, at most one per quote per day. The lost-quote email uses the recorded
loss date. A failed or interrupted send is shown on the quote for review and
does not retry automatically, because Microsoft 365 may already have accepted it.

## Maintenance visits and weekly Compass digest

Apply [`docs/maintenance-visits.sql`](docs/maintenance-visits.sql) in the Compass
Supabase project after the CRM, warranty, and warranty customer scripts. You can
reapply it to upgrade an existing maintenance visit register.

Each new warranty linked to a company starts a yearly maintenance schedule. The
first visit is due one year after the warranty was added, using the UK calendar
date. Edit the first due date or frequency under **Maintenance visits**. A
warranty without a company starts its schedule when linked. Existing linked
warranties keep their current schedules.

On a customer record, select Weekly, Monthly, Quarterly, or Yearly and enter
the last completed visit date. Compass calculates the next due date. When the
visit takes place, use **Record visit** to save its actual date and calculate
the following one for a recurring schedule. **Previous visits** shows completed
visits newest first and includes the last completed date from existing schedules.
The next recurring visit starts as **Action needed to plan**. Use
**Mark as planned** on the customer record or on Today and enter the booked
visit date. The customer record and Today show it alongside the due date.

In Compass, open **Settings** to choose Light, Dark, or System appearance. Your
appearance applies immediately and is saved to your signed-in account.

Apply or reapply [`docs/user-settings.sql`](docs/user-settings.sql) for per-account
digest settings and delivery tracking. In **Settings**, enable Daily and Weekly
independently and choose a UK send time for each. Weekly sends on Mondays. Existing
subscriptions keep their cadence at 09:00. Use **Send daily test** or **Send weekly
test** to send a test immediately to your verified account email.

For scheduled delivery, set `CRON_SECRET` to a random secret in Vercel Production
and deploy to register the cron jobs from `vercel.json`. Both scheduled and test
emails use the configured Microsoft 365 and Supabase server credentials. An
existing `CUSTOMER_DIGEST_RECIPIENT` is a weekly default that the matching user
can override in Settings. New subscribers choose their frequency in Compass.

For custom send times, add two secrets in the Compass project's Supabase Vault.
Use the production Compass URL followed by `/api/customer-digest/check` for
`compass_digest_endpoint`, and use the same value as Vercel Production's
`CRON_SECRET` for `compass_cron_secret`. Run
[`docs/digest-scheduler.sql`](docs/digest-scheduler.sql) in Supabase SQL Editor.
Supabase checks for due digests every five minutes. The existing Vercel jobs
continue to check the 09:00 UK slot.

Each email covers today through 30 days ahead and includes the current warranty
and maintenance stamps. The weekly digest
groups this week's visits by planning status and lists Today actions due through
Sunday. Weekly admin emails also include customer names, products and
subscription end dates through Sunday. The scheduler checks the direct
members of the configured Entra admin group against the immutable account
map and verified Compass email addresses before including this section.
The mail app needs [Microsoft Graph group member read access](https://learn.microsoft.com/en-us/graph/api/group-list-members?view=graph-rest-1.0)
in the same tenant as sign-in. Settings shows the check for signed-in
administrators. If group membership cannot be verified, the scheduled
email omits the private section and continues with the usual digest.
The weekly test uses the current signed-in administrator's permissions.

The daily digest lists Today actions due today, open quotes due for a
follow-up, and quotes approaching their 14-day expiry in the next seven days.
Supabase records one scheduled attempt per recipient, digest type and day. If a
delivery stays `claimed` or shows `failed`, check Vercel logs and the sender’s Sent
Items before resending.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
