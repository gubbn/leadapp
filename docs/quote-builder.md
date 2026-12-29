# Compass quote builder

Open **Revenue → Quote builder** or choose **Build a quote** on the Quotes page. You can still record a quote prepared elsewhere. A draft is private to its author and does not start follow-ups.

## Prepare the workspace

1. Use the normal Compass login configuration, including the Supabase URL, publishable/anon key and existing sign-in policy. Hosted terms and price storage use the existing server-only service-role key. Use the repository lockfile and Node 24 or later.
2. Recalculate and save the original model in Excel before importing. From the project directory run `npm run quotes:import -- "C:\path\to\Fixing IT Price Model.xlsm"`. This reads the saved cell values and never runs macros. The local server reads `private/quote-catalogue.json`, which is ignored by Git and excluded from Docker builds. Docker Compose's development bind mount includes this local file.
3. For a hosted deployment, provide the **minified** JSON as the server-only `QUOTE_CATALOGUE_JSON` secret or mount the file privately at runtime. The environment value takes precedence. Do not prefix it with `NEXT_PUBLIC_`, put it in `public/`, paste it into chat or commit it. Import again and refresh that secret when the price book changes.
4. Apply [quote-builder.sql](quote-builder.sql) once in the Compass Supabase database after the usual CRM schema. It adds a private working table and ownership policy. If unavailable, manual quoting and printing still work. The existing quotes table is unchanged.
5. Apply [quote-terms.sql](quote-terms.sql) once for hosted terms. It creates an empty shared library with row level security and no direct browser access. The application server checks the signed-in user before reading or changing variants. Local development uses the ignored `private/quote-terms/` directory unless `QUOTE_PRICE_STORE=supabase` is explicitly set.
6. Run [quote-tracking.sql](quote-tracking.sql) after [quotes.sql](quotes.sql) in the Compass Supabase SQL editor. This copies existing quote numbers into the numbering history and creates private profit storage. Configure `SUPABASE_SERVICE_ROLE_KEY` on the server for profit tracking. Without the script, numbering uses the current register and can reuse deleted numbers.
7. Before recording builder quotes, follow the [customer revenue database order](../README.md#customer-revenue), skipping steps already installed. Issuing requires the server-only service role and the private item storage in [won-quote-revenue.sql](won-quote-revenue.sql).
8. Configure any integrations below on the server and restart or redeploy Compass. Run `npm run test:quotes` and `npm run test:auth`. The original model spot checks run when the local catalogue exists.

## Restricted price list

With [direct Entra sign-in](m365-sso.md), **Compass-Administrators** can
automatically view, check and edit prices and compare supplier costs.
Members of **Compass-Users** alone can build standard quotes without
access to the internal price list. Administrators need only the administrator
group. If an account belongs to both groups, administrator permissions apply.

Open **Revenue → Price list** or the price list link in the quote builder.
Only accounts with pricing access see these links.

### Add a product or service

Editors can choose **Add product** above the list. Enter a unique name and a selling price in GBP excluding VAT. Choose one-off billing or monthly billing on a 12, 24 or 36-month term. Unit cost, uplift and the 36-month offer are optional.

New products are available for all quote users by default. Select **Restrict to pricing staff** before saving a customer-specific rate. Editors can change this setting later on Compass products. Workbook restrictions are controlled by the import. **Add product** leaves the price due for review. **Add & mark checked** records today's date.

The list filters to the new item after creation. Clear the search to see the whole list. A quote builder open in another tab of the same browser refreshes its catalogue when a price is saved. Reopen the builder on another device to see the change. Existing line prices stay as quoted.

### Delete or restore a product

Sign in with Microsoft 365 as a member of **Compass-Administrators**. Open a row in **Revenue → Price list**, choose **Delete product**, check the name and confirm. Password sign-ins and other pricing roles cannot delete or restore products.

Deletion removes an imported or manually added product from the active price list and the quote builder. Saved drafts, issued quotes, price history and the source workbook stay unchanged. The name remains reserved while the product is deleted.

To undo a deletion, expand **Deleted products** above the price list, choose **Review & restore** beside the item, then **Restore product**. Its saved prices, access restrictions, last check date and Pax8 link are preserved. Both actions use the existing price revision storage.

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

Docker stores revisions under `private/price-changes/` on the host. Back up that directory with the imported catalogue. The access file, imported prices and change files are excluded from Git and Docker images. Each revision contains a product ID, prices, check date, timestamp and account UUID. Reimporting preserves overrides for unchanged product names. Renaming a product in the workbook creates a new ID. Compass products store their name, restriction and any Pax8 mapping in the same price revision. Keep their names distinct from future additions to the workbook.

For shared hosting, apply [quote-prices.sql](quote-prices.sql) to the Compass database and configure the server-only `SUPABASE_SERVICE_ROLE_KEY` and `QUOTE_PRICE_STORE=supabase`. The price revision table and view are accessible only through the server. Vercel and deployments using `QUOTE_CATALOGUE_JSON` select database storage by default. Only use `QUOTE_PRICE_STORE=file` on a server with a persistent, private writable directory. Local revisions do not automatically transfer to a hosted database.

## Logo and terms

The customer preview and PDF automatically show the Fixing IT logo at the top. Print uses dark ink on white so the logo stays visible with background graphics turned off.

1. Sign in with Microsoft 365 as a member of **Compass-Administrators**. Open **Quote builder → Terms and conditions → Add variant**.
2. Give it an internal name, paste the approved wording and click **Save and select**. Each variant is shared with the team. The name stays internal. The text prints below the customer message with its paragraph breaks.
3. Anyone with quote access can select one variant and use **Review wording** to check it. A draft can be saved without terms. Choose a variant before printing or recording a quote, including when reopening older drafts.
4. To change a shared variant, select its current version and choose **Edit variant**. Saving it updates the current quote and makes the wording available for future selections. Use **Add variant** to keep both choices in the list. Reopened drafts keep their saved text until someone selects a replacement. Issued quote notes include the wording used at the time of issue.

## Quote workflow

Choose a company and an active contact. You can also link an opportunity. Search for a product, choose a shortcut for hardware, installation or freight, or add a custom line. Expand a line to see the source row, bundle, cost, price method, stock and customer note. The catalogue contains customer-specific rates. Check eligibility, billing and any old or missing price checks before issuing.

**Save draft** keeps a snapshot including internal costs. Use **My drafts** to reopen one. Saving again updates that draft and checks for concurrent edits. **Customer preview** contains only the named customer, terms, selling prices, notes explicitly marked for customers and VAT breakdown. Use **Print / Save PDF** there. Review the print preview and turn off browser headers and footers if needed.

After issuing through your usual channel, **Record as issued** creates a tracker entry with the one-off and monthly ex-VAT amounts, itemised customer text and normal five-business-day follow-up. It does not email a customer or place an order.

The builder saves quantities, effective selling prices, costs and terms alongside the quote in private storage. For users without cost access, Compass looks up eligible product costs privately at issue. Missing costs stay blank. After a win, administrators can open **View revenue** to review the products and complete missing costs under **Revenue & margins** on the company profile. Revenue edits leave the issued quote unchanged.

### Add items to an existing quote

Open the quote from **Quotes and chases** as a Microsoft 365 administrator.
In **Products & services**, choose **Add product or service**. You can enter
the details manually or use either search option.

- **Quote price list** uses current prices and terms. Check any restricted
  product is appropriate for this customer.
- **Previous quotes** searches the same company's other quotes by number,
  product name or status. Select a saved line to copy its quantity, unit
  prices and billing without its old dates. For quotes with totals alone,
  **Add products** opens the quote in a new tab. Save its products there
  and choose **Refresh quotes** to make them available.

Review the quantity, unit cost and unit selling price excluding VAT, billing
and optional end date. Use **Save product** for each item. A missing cost
leaves profit unknown until an admin supplies it. You can use the same
search options under **Revenue & margins** on each customer profile.

These lines update the same revenue schedule as builder items. Compare
the one-off and monthly charges against the original totals. Saving an
item leaves the original totals, notes and profit forecast unchanged.
Mark the quote won to start billing. Changes to an already won quote
affect all its linked months, including past months. Use the customer's
**Revenue & margins** panel to change an individual start date or record services
that have no quote. Avoid entering a charge in both places.

### Numbering and deletion

Enter the first full number for a customer or lead, for example **Cust001** for Custard. The builder and **Record existing quote** then suggest **Cust002**, **Cust003** and so on when you select that company. Compass uses the most recently issued code with a numeric suffix and continues after the highest number for that code. You can edit the suggestion for an external quote.

Your saved drafts also count towards your suggestions. Reopening a draft keeps its original number. Choose **Use next** for a revision or if a colleague has already issued that number. Check the new number before printing again. A number is reserved for everyone only when recorded.

Choose the bin beside a quote in **Quotes and chases** or open it and choose **Delete quote**. Check the customer and number before confirming. Deletion permanently removes the record, follow-ups, nurture history, any profit amount and linked revenue entries for all months. Its number stays reserved. **Delete draft** in the builder removes only the selected private draft.

### Record a lost quote

Select **lost** in the register or the quote record. Enter an optional reason and choose **Mark as lost** in the register. In the quote record, choose **Apply to quote**, then **Save quote**. Compass adds the dated reason at the end of Notes. Cancel the prompt to keep the previous status.

### Profit forecasts

**Margin** is the saved profit divided by the first bill excluding VAT, shown as a percentage. The first bill includes one-off charges and one month of subscriptions. A dash means the profit is missing or the bill has no positive value. A recorded profit of £0 on a positive bill shows 0.0%.

Administrators can see this percentage beside the profit in the register and on each quote. Changing the forecast updates the margin. The builder also shows margins by line and billing period using item costs. A manual forecast changes only the first-bill forecast and its margin. Customer previews, PDFs and shared notes exclude these figures.

Sign in with Microsoft 365 as a member of **Compass-Administrators**. The builder pre-fills **Profit forecast (£)** with first-bill profit, covering one-off charges and one month of subscriptions, excluding VAT and less their costs. Missing costs leave the field blank. You can override the amount or choose **Use calculated profit**. The forecast is saved when you record the quote. A manual override is separate from the working draft and never appears in the customer preview, PDF or shared notes.

Enter a forecast when recording an existing quote, or select the amount or **Add profit** in the register or quote record. Blank means unknown. Zero and negative values are accepted. **Forecasted profit** totals issued and chased quotes. **Won profit** totals all wins, using the saved amount. Lost, withdrawn and abandoned quotes contribute to neither total. Showing closed quotes does not change the totals.

## Price model conventions

- Dashboard quantity × Products H determines the standard selling price. Preserve sub-penny rates until extending a line, then round to pennies. VAT defaults to Dashboard D35. The first bill combines one-off and one monthly charge, with VAT on the combined net. Profit excludes VAT. Missing costs suppress profit for the affected periods.
- Use Products E as the unit cost, with the fixed installation cost from F2. Standard selling prices stay fixed when a buy price changes. Select **Cost × uplift** to reprice based on the current cost. Hardware and installation defaults come from HardwareQuotes G20, M4 and M5. Enter prices manually when there is no catalogue.
- Term 1 defaults to one-off. Terms 12, 24 and 36 default to monthly, except the installation at row 86. Onboarding is one-off. Ambiguous zero or blank service terms default to 12 months for review. The year and 36-month figures assume unchanged renewals. You can change billing per line.
- Products I18 is an extended total. Its monthly offer uses the underlying cost and the workbook uplift. I37 gives a monthly offer and I59 is a waived setup charge requiring a recurring 36-month line. Choose offers explicitly. H85 returns a Boolean and H113 references quantity-dependent total cost. Neither is a usable unit price. Enter an amount before previewing. Check E112 against F112 before relying on that installation profit.
- A price check becomes overdue after 90 days. Selecting a supplier price records the date. Changing quantity, SKU or term clears a previously selected supplier cost so it can be checked again.

## Standard catalogue access

The importer checks the product names and row order against the reviewed workbook. If either changes, it keeps the standard sales catalogue empty until the restricted rows and fingerprint have been reviewed. The existing `agent` field in the imported JSON records whether a product can appear in standard quotes. Keep this field when updating the price book.

## Supplier comparisons

**Pax8** uses the 23 product IDs embedded in the original catalogue URLs. In [Pax8 Integrations](https://devx.pax8.com/docs/public-api-details), create an API credential for Compass. In Vercel Production configure `PAX8_CLIENT_ID`, `PAX8_CLIENT_SECRET` and `PAX8_CURRENCY=GBP` only after confirming that partner prices are in GBP before VAT. The [partner authentication flow](https://devx.pax8.com/docs/authentication) supplies a server-side token. Keep both credentials secret and redeploy after configuration.

In the price editor, use **Search Pax8** to [find a product by name, SKU or ID](https://devx.pax8.com/reference/findallproducts). Refine your search if the first 15 results do not include the product you need. Select **Link** to map an item, or **Unlink** to remove a mapping. An empty product name takes the linked name. Review the name and choose the correct billing term. **Compare suppliers** checks cost for one unit in the editor or the selected quantity in a quote. **Use cost** fills the cost field. Review and save to persist changes. No orders are placed.

The [pricing lookup](https://devx.pax8.com/reference/findpricingbyproductid) uses a product ID without a company override. The builder accepts only matching products, billing terms, commitments and per-unit quantity ranges. Tiered, annual-prepaid, usage and flat-charge rates require manual checking.

**Other suppliers** can connect through an HTTPS adapter. Set the private `QUOTE_SUPPLIERS_JSON` to an array of up to eight entries such as `[{"name":"Distributor","url":"https://example.invalid/unit-cost","token":"<secret>"}]`. Enter a common manufacturer SKU in the expanded line. Each configured endpoint receives a bearer-authenticated JSON POST with the SKU, quantity, term (1 means one-off), and GBP currency. Return the same fields plus a numeric unit cost before VAT and optional stock text.

```json
{"sku":"ABC-001","quantity":5,"term":1,"currency":"GBP","unitCost":425.5,"vatIncluded":false,"stock":"7 available"}
```

Use an adapter that maps SKUs and verifies equivalent licensing or hardware specifications. Price checks start when **Compare suppliers** is clicked. A timeout or an unmatched response leaves the quote unchanged. Choose **Use cost** to apply a result.
