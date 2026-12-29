# hotmix.studio

The homepage and Instruments, the community: one Worker, `hotmix-home`.

- `site/`: static pages, served by Cloudflare before any script runs. The
  homepage, the starters at `/i/<name>/` (generated from `src/presets.js` by
  `npm run build:catalogue`; run it after changing a starter, and commit the
  output), the fonts and the stylesheet.
- `worker/`: the script. It renders the list at `/i/` with what's been
  published (instruments and modules together, searched with `?q=`; the app asks
  `/api/search`), a published instrument at `/i/<id>`, `/publish`, `/reports` and
  the small API under `/api/`. `starters.js` and `share.js` in it are
  generated copies (same command), since the Worker deploys with no build
  step.
- `migrations/`: the D1 database (`hotmix-community`): accounts, passkeys,
  sessions, published versions, reports.

The look is the instrument's Ruled style (paper, ink, rules, magenta, Inter
and JetBrains Mono) laid out like a page from a standards manual: a 12-column
grid, empty paper and numbered sections. Fonts are copied from the
instrument's `@fontsource` packages; their licences sit beside them in
`site/fonts/`.

## How Instruments works

- **Accounts are passkeys** (WebAuthn, checked by hand in `worker/webauthn.js`):
  a handle and a key on your device, no password or email. Sessions are an
  HttpOnly cookie. Signed in, /publish's "Add a passkey" makes another for the
  same account (`/api/passkeys/options` and `/verify`), so each device can
  have its own.
- **Publishing**: the instrument's publish button opens
  `hotmix.studio/publish#doc=<share payload>&name=<name>`. The page reads the
  text in the browser, signs you in if needed and posts it. A version's id is
  the first ten hex digits of the SHA-256 of its text, so it can't change;
  publishing again makes a new version.
- **The family tree** is the `# from hotmix.studio/i/<id>` line that "Copy to
  my instrument" writes. An instrument's page shows its line back to a
  starter, what was made from it, and what changed from its parent.
- **Licence**: published text is CC BY 4.0, said on every page.
- **Moderation**: a report link on every instrument; names and handles go
  through a word filter (`worker/words.js`). Reports are reviewed at
  `/reports` by the account named in `ADMIN_HANDLE` (wrangler.jsonc vars;
  empty means nobody).

## Running it locally

```
cd home
npx wrangler d1 migrations apply hotmix-community --local
npx wrangler dev --local-upstream localhost:8787 --env-file dev.vars
```

with a `dev.vars` file (not committed) holding:

```
RP_ID=localhost
ORIGIN=http://localhost:8787
DEV_LOGIN=1
ADMIN_HANDLE=tester
```

`--local-upstream` stops wrangler rewriting requests to hotmix.studio, so
passkeys and the same-origin checks see localhost. `DEV_LOGIN=1` (local only;
refused unless `RP_ID` is localhost) adds `POST /api/dev-login {"handle"}`
for trying publishing without a passkey.

## Putting it live

Pushing `main` deploys both Workers (Workers Builds; this one has its root
directory set to `home` and the deploy command `npx wrangler deploy`). The
database schema is applied by hand, once per new migration, before the
deploy that needs it:

```
cd home && npx wrangler d1 migrations apply hotmix-community --remote
```
