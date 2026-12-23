# hotmix.studio

The homepage: static pages (`site/`), with no build step on Cloudflare. It links to the
instrument (play.hotmix.studio), the docs, the source on GitHub, and the
community, which for now is the catalogue of starters at `/i/`, generated
from `src/presets.js` by `npm run build:catalogue` (run it after changing a
starter, and commit the output).

The look is the instrument's Ruled style (paper, ink, rules, magenta, Inter
and JetBrains Mono) laid out like a page from a standards manual: a 12-column
grid, empty paper and numbered sections. Fonts are copied from the
instrument's `@fontsource` packages; their licences sit beside them in
`site/fonts/`.

Preview it locally with any static server, for example
`npx serve home/site`.

## Putting it live at hotmix.studio

Pushing `main` deploys only the instrument. The homepage is a second Worker,
set up once in the Cloudflare dashboard:

1. **Rules → Redirect Rules:** delete or turn off the rule that sends
   hotmix.studio to play.hotmix.studio.
2. **Workers & Pages → Create → Import a repository:** pick this repo, name
   the Worker `hotmix-home`, and set the root directory to `home`. The
   deploy command is `npx wrangler deploy`; leave the build command empty.
3. Deploy. `wrangler.jsonc` here claims hotmix.studio as the Worker's custom
   domain, so the address points at it on the first deploy.

After that, every push to `main` that changes `home/` redeploys it.
