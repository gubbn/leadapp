# Compass quote builder

Open **Revenue → Quote builder** or choose **Build a quote** on the Quotes page. You can still record a quote prepared elsewhere. A draft is private to its author and does not start follow-ups.

## Prepare the workspace

1. Use the normal Compass login configuration, including the Supabase URL, publishable/anon key and existing sign-in policy. No service-role key is required by the builder. Use the repository lockfile and Node 24 or later.
2. Recalculate and save the original model in Excel before importing. From the project directory run `npm run quotes:import -- "C:\path\to\Fixing IT Price Model.xlsm"`. This reads the saved cell values and never runs macros. The local server reads `private/quote-catalogue.json`, which is ignored by Git and excluded from Docker builds. Docker Compose's development bind mount includes this local file.
3. For a hosted deployment, provide the **minified** JSON as the server-only `QUOTE_CATALOGUE_JSON` secret or mount the file privately at runtime. The environment value takes precedence. Do not prefix it with `NEXT_PUBLIC_`, put it in `public/`, paste it into chat or commit it. Import again and refresh that secret when the price book changes.
4. Apply [quote-builder.sql](quote-builder.sql) once in the Compass Supabase database after the usual CRM schema. It adds a private working table and ownership policy. If unavailable, manual quoting and printing still work. The existing quotes table is unchanged.
5. Configure any integrations below on the server and restart or redeploy Compass. Run `npm run test:quotes` and `npm run test:auth`. The original model spot checks run when the local catalogue exists.

## Restricted price list

With [direct Entra sign-in](m365-sso.md), **Compass-Administrators** can
automatically view, check and edit prices and compare supplier costs.
Members of **Compass-Users** alone can build standard quotes without
access to the internal price list. Administrators need only the administrator
group. If an account belongs to both groups, administrator permissions apply.

Open **Revenue → Price list** or the price list link in the quote builder.
Only accounts with pricing access see these links.

### Password account permissions

The allowlist below grants pricing permissions only for password sessions.
A missing or unreadable permission file grants no password account access
to the price list. The optional `restrictBuilder` setting applies to all sessions.

On the local Docker installation, create `private/price-access.json` in the project directory. For a hosted deployment, set the server-only `QUOTE_PRICE_ACCESS` to the same JSON. The environment value takes precedence. Use exact Supabase user UUIDs or confirmed sign-in email addresses. Prefer UUIDs when an address might be reassigned. The example uses fictitious accounts.

```json
{
  "editors": ["pricing@example.invalid"],
  "viewers": ["review@example.invalid"],
  "restrictBuilder": false
}
```

- Editors can change prices, terms and 36-month offers and confirm a price check. Viewers can inspect costs, selling prices and margins, including supplier comparisons in the builder. They cannot save changes to the shared price list.
- With `restrictBuilder` set to `false`, other signed-in staff can prepare quotes using standard selling prices. The server removes private products, purchase costs, uplifts and supplier details before sending the catalogue. Set it to `true` to restrict the builder to accounts with pricing access.
- Remove an entry to revoke access on the next server request. Refresh any open tabs to reload permissions and prices. Previously saved personal drafts remain owned by the author. Existing drafts and issued quotes retain their original prices.

Search by product name, bundle or original row number. **Check due** includes missing checks and checks older than 90 days. **Needs review** highlights issues from the import. Open an item to change the cost or selling price. Select **Use cost × uplift as selling price** to recalculate explicitly. A blank cost means unknown and zero means no cost. An empty offer means no offer, while zero waives the charge. **Save changes** leaves a price due for review. **Mark checked today** and **Save & mark checked** use the London date. The server rejects conflicting edits so the newer version is preserved.

### Storing price changes

Docker stores revisions under `private/price-changes/` on the host. Back up that directory with the imported catalogue. The access file, imported prices and change files are excluded from Git and Docker images. Each revision contains a product ID, prices, check date, timestamp and account UUID. Reimporting preserves overrides for unchanged product names. Renaming a product in the workbook creates a new ID.

For shared hosting, apply [quote-prices.sql](quote-prices.sql) to the Compass database and configure the server-only `SUPABASE_SERVICE_ROLE_KEY` and `QUOTE_PRICE_STORE=supabase`. The price revision table and view are accessible only through the server. Vercel and deployments using `QUOTE_CATALOGUE_JSON` select database storage by default. Only use `QUOTE_PRICE_STORE=file` on a server with a persistent, private writable directory. Local revisions do not automatically transfer to a hosted database.

## Quote workflow

Choose a company and an active contact, add a unique reference and select an optional opportunity. Search for an item, add a custom line or start with **Draft with AI**. Expand a line to see the source row, bundle, cost, price method, stock and customer note. The catalogue contains customer-specific rates. Check eligibility, billing and any old or missing price checks before issuing.

**Save draft** keeps a snapshot including internal costs. Use **My drafts** to reopen one. Saving again updates that draft and checks for concurrent edits. **Customer preview** contains only the named customer, terms, selling prices, notes explicitly marked for customers and VAT breakdown. Use **Print / Save PDF** there. Review the print preview and turn off browser headers and footers if needed.

After issuing through your usual channel, **Record as issued** creates a tracker entry with the one-off and monthly ex-VAT amounts, itemised customer text and normal five-business-day follow-up. It does not email a customer or place an order. Saved working drafts stay separate, so use a new reference when preparing a revision. The existing register enforces unique quote numbers.

## Price model conventions

- Dashboard quantity × Products H determines the standard selling price. Preserve sub-penny rates until extending a line, then round to pennies. VAT defaults to Dashboard D35. The first bill combines one-off and one monthly charge, with VAT on the combined net. Profit excludes VAT. Missing costs suppress profit for the affected periods.
- Use Products E as the unit cost, with the fixed installation cost from F2. Standard selling prices stay fixed when a buy price changes. Select **Cost × uplift** to reprice based on the current cost. Hardware and installation defaults come from HardwareQuotes G20, M4 and M5. Enter prices manually when there is no catalogue.
- Term 1 defaults to one-off. Terms 12, 24 and 36 default to monthly, except the installation at row 86. Onboarding is one-off. Ambiguous zero or blank service terms default to 12 months for review. The year and 36-month figures assume unchanged renewals. You can change billing per line.
- Products I18 is an extended total. Its monthly offer uses the underlying cost and the workbook uplift. I37 gives a monthly offer and I59 is a waived setup charge requiring a recurring 36-month line. Choose offers explicitly. H85 returns a Boolean and H113 references quantity-dependent total cost. Neither is a usable unit price. Enter an amount before previewing. Check E112 against F112 before relying on that installation profit.
- A price check becomes overdue after 90 days. Selecting a supplier price records the date. Changing quantity, SKU or term clears a previously selected supplier cost so it can be checked again.

## AI options

**No integration needed.** Enter a brief without personal information, choose **Copy brief for another agent** and paste it into a trusted assistant. Paste its JSON into Compass and review the proposed items. The copied prompt includes product IDs, names and terms. No CRM records, supplier costs, price lists or customer-specific products are added. The importer disables agent selection if the product names or ordering change. Review excluded rows and the new catalogue fingerprint in the importer before enabling a revised list.

**Direct connection.** Set `QUOTE_AGENT_URL` to a trusted HTTPS endpoint and `QUOTE_AGENT_TOKEN` to its bearer token. The endpoint receives a JSON POST with `instructions`, `brief` and `catalogue` (an array of `id`, `name` and `term`). Return JSON in this format, using actual catalogue IDs.

```json
{"items":[{"productId":"<catalogue id>","quantity":8}],"unmatched":["Confirm installation requirements."]}
```

When no custom URL is configured the existing `GEMINI_API_KEY` and optional `GEMINI_MODEL` enable the same workflow. Network calls happen only when a user requests suggestions. Compass accepts only reviewed catalogue IDs and positive quantities. Extra fields such as prices are ignored. The agent has no ability to issue quotes.

## Supplier comparisons

**Pax8** uses the 23 product IDs embedded in the original catalogue URLs. Configure `PAX8_CLIENT_ID`, `PAX8_CLIENT_SECRET` and `PAX8_CURRENCY=GBP` only after confirming that partner prices are in GBP before VAT. The [partner authentication flow](https://devx.pax8.com/docs/authentication) supplies a server-side token. The [pricing lookup](https://devx.pax8.com/reference/findpricingbyproductid) uses a product ID without a company override. The builder accepts only matching products, billing terms, commitments and per-unit quantity ranges. Tiered, annual-prepaid, usage and flat-charge rates require manual checking.

**Other suppliers** can connect through an HTTPS adapter. Set the private `QUOTE_SUPPLIERS_JSON` to an array of up to eight entries such as `[{"name":"Distributor","url":"https://example.invalid/unit-cost","token":"<secret>"}]`. Enter a common manufacturer SKU in the expanded line. Each configured endpoint receives a bearer-authenticated JSON POST with the SKU, quantity, term (1 means one-off), and GBP currency. Return the same fields plus a numeric unit cost before VAT and optional stock text.

```json
{"sku":"ABC-001","quantity":5,"term":1,"currency":"GBP","unitCost":425.5,"vatIncluded":false,"stock":"7 available"}
```

Use an adapter that maps SKUs and verifies equivalent licensing or hardware specifications. No supplier is contacted until **Compare suppliers** is clicked. A timeout or an unmatched response leaves the quote unchanged. Choose **Use cost** to apply a result.
