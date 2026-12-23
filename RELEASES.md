# Releases

A document is the whole instrument, so it has to keep sounding the way it
did when it was written. HOT MIX numbers its releases, every document
saved to a file or shared as a link records the release that wrote it,
and earlier releases stay live at their own address.

## The pieces

| Piece | What it does |
| --- | --- |
| `releases.json` | `current`: the release this build is. `archived`: the earlier releases kept live, each `{ release, tag, date }`. `source`: where their built sites are downloaded from. |
| `src/release.js` | `RELEASE`, the stamp (`# HOT MIX release <n>` as the first line of a file or a link's document), where a page runs (`/` or `/v/<n>/`), and where a document belongs (`placeFor`). |
| `src/app.js` | Stamps **Save to File** and **Copy Share Link**; reads the stamp when a link or file opens and, if an earlier release still kept wrote it, goes there. |
| `scripts/cut-release.mjs` | `npm run release:cut`: tags `main` as `release-<n>` and starts release `n+1` in `releases.json`. Pushes nothing. |
| `scripts/workflows/release.yml` | Waiting to be moved to `.github/workflows/release.yml` by Nick (Claude's GitHub access can't add workflows). Then, on a `release-*` tag: tests, `vite build`, and attaches the built site to a GitHub release as `hotmix-release-<n>.tar.gz`. |
| `scripts/assemble-releases.mjs` | Runs after `vite build` in `npm run build` (so in every Cloudflare build): downloads each archived release's site into `dist/v/<n>/` and writes `dist/releases.json` with the ones that made it. |

## How a document finds its release

- **Files and links** record the release that wrote them, as a comment on
  the first line. Any release, and any text editor, reads it as a comment.
  The editor never shows it: it is taken off when a document opens and put
  back when one is saved or shared.
- **Opening one** (a link, a file opened or dropped) written with an
  earlier release goes to `v/<n>/` with the document, if that release
  answers there. If it doesn't (never archived, or the build couldn't fetch
  it), it opens here with a notice saying so.
- **Upgrading:** an archived page says which release it is, with *open in
  the current release*, which goes to the root with `#doc=…&upgrade`;
  `&upgrade` on any link opens it here regardless of its stamp.
- **Documents already in this browser** (the working document and the
  library, which remember the release they were saved with) open in the
  current release, with a notice offering the one that wrote them. They
  are not sent away automatically, because every release on this address
  shares the browser's storage.
- **Unstamped documents** (older links and files, starters) open in the
  current release.
- An archived release keeps its working document and Rewind under keys of
  its own (`hotmix.doc@v<n>`), so visiting one doesn't overwrite your work
  in the current release. Its library is shared.

## Cutting a release

Cut one when a change would make existing instruments sound or read
differently; not every push needs one. On an up-to-date, clean `main`:

```
npm run release:cut          # tags release-<n>, commits releases.json with current n+1
git push origin release-<n>  # GitHub builds it and attaches hotmix-release-<n>.tar.gz
gh run watch                 # wait for the Release workflow
git push origin main         # Cloudflare builds main, with v/<n>/ in it
```

The tag goes first so the asset exists when Cloudflare builds `main`. If
`main` was pushed too early, `v/<n>/` is simply missing until the next
push (the build warns; links stay in the current release meanwhile).

To build an existing tag's asset again: run the Release workflow by hand
with the tag.

## One-time steps (Nick)

1. **Nothing in Cloudflare.** The Worker serves whatever is in `dist/`,
   `v/<n>/` included, and the build command stays `npm run build`. Workers
   Builds needs outbound access to github.com, which it has by default.
2. **GitHub Actions may create releases.** The workflow asks for
   `contents: write`. If the repository's Settings → Actions → General →
   Workflow permissions is set to read-only, the workflow's own
   `permissions:` still grants it for a personal repository; if the
   release step fails with 403, set it to "Read and write permissions".
3. **Cut release 1** when ready (above). Until then nothing is archived and
   every document opens in the current release, as now.

## Limits

- Each archived release adds about 150 files and 3 MB to the deploy.
  Workers static assets allow 20,000 files, so about a hundred releases
  before old ones need retiring (remove them from `archived`; their
  documents then open in the current release with a notice).
- An archived release is the exact site of its tag. Fixes don't reach it;
  that is the point.
- Every release shares the origin, so sound files kept in the browser,
  MIDI permission and the library are shared between them.
