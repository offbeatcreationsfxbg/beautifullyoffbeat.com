# beautifullyoffbeat.com
Beautiffully Offbeat Main site

## Blind Date development preview

The current branch adds configurable date selections and browser-side cart lines. The existing
private checkout remains for ordinary products. Customized boxes cannot be paid for.

To run a local preview, start a static HTTP server from the repository root, for example
`python3 -m http.server 8000`. Open
`http://localhost:8000/blind-date.html?preview=1`. The preview uses sample prices, with no
Square or database writes. Run `node --test checkout/date-validation.test.mjs` for the
selection and pricing tests.

### Megan's Workshop

Sign in to `workspace.html` with a Beautifully Offbeat administrator account and choose
**Blind Date Builder**. Edit the tiers, included quantities, edition compatibility, packed
measurements and prices. Set which product types can use each fragrance. For upgrades,
enter a price and mark any book or personalization requirements. Use **Available** to
control individual entries, then choose **Save date settings** to save the draft.
The existing Workshop controls ordinary products and their photos.

Before launch Megan needs to approve prices, recipes, mood and book options, compatibility,
photos, ingredient and safety details, packaging measurements and pickup terms. The new
packed measurement fields currently save configuration only.

### Preview deployment and rollback

Push the branch to the existing GitHub repository to trigger the existing Cloudflare
branch deployment, if branch previews are enabled. Verify the build and use the
`?preview=1` route on the branch alias for sample data. The production domain ignores
the demo switch. Leave `main` and the catalog publication flag alone while checkout
and fulfillment still need implementation. To roll back the branch change, revert the
feature commit and let Cloudflare rebuild. This change includes no database migrations.
