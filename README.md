# satyajitpuhan.github.io

The personal and academic website of **Satyajit Puhan** — postdoctoral
researcher in theoretical hadron physics at the Institute of Physics,
Academia Sinica, Taipei.

Built with [Zola](https://www.getzola.org/) (static site generator), deployed
to GitHub Pages, and kept up to date automatically from INSPIRE-HEP.

---

## Everyday use

**You normally do not have to do anything.** Twice a day (scheduled for 03:15
and 15:15 UTC; GitHub often starts them a few hours late) — and on every
deploy — a GitHub Action asks INSPIRE-HEP what is on your author record
and, for anything new:

* creates the publication page (English + Odia) under `content/portfolio/`,
* renders the **first page of the arXiv PDF** into
  `static/images/portfolio/papers/` and uses it as the card image,
* adds a "New preprint / New publication" entry at the top of
  **Latest news & talks** (`static/sections/news/{en,or}.toml`),
* refreshes citation counts, DOIs and journal references on papers that were
  already there (in the usual form, e.g. "Phys. Rev. D 114, 074052 (2026)"),
* when a preprint appears in a journal, moves it from Preprints to Journal
  articles and adds a "New publication" news item dated from Crossref (if it
  came out in the last 150 days),
* writes titles and abstracts with real symbols (J/ψ, √s, Q², χc0) instead of
  INSPIRE's LaTeX,
* rewrites `static/data/inspire-stats.json`, which drives the paper /
  citation / h-index counters,
* rewrites `static/data/cited-by.json`, the **Recently cited by** list at the
  bottom of the Publications page (self-citations left out),

then commits, rebuilds and redeploys the site.

To run it on demand: **Actions → "Build, sync and deploy" → Run workflow.**

If a paper has no arXiv entry (conference proceedings, for example), the
script generates a clean typographic cover instead, and replaces it with the
real first page later if an arXiv version appears.

The sync never touches the body of a page you wrote by hand — it only fills in
metadata and adds pages that do not exist yet.

## Local development

```bash
# Zola 0.22 — note the config file is zola.toml, not config.toml
zola --config zola.toml serve      # http://127.0.0.1:1111
zola --config zola.toml build      # writes ./public
zola --config zola.toml check      # link + template check

# preview what the daily sync would do, without writing anything
python3 tools/sync_inspire.py --dry-run
```

`mise.toml` pins the Zola version if you use [mise](https://mise.jdx.dev/).

**Testing a local build in a browser:** pages link their CSS and JS with full
URLs from `base_url`, so a plain `zola build` served locally still loads the
*live* site's `site.css` / `site.js`, and your edits seem to have no effect.
Either use `zola serve`, or build with the local address:

```bash
zola --config zola.toml build -u http://127.0.0.1:8765 -o /tmp/site
python3 -m http.server 8765 --directory /tmp/site
```

## Where things live

| Path | What it is |
|------|------------|
| `zola.toml` | site config, menus, socials, translations (EN + OR) |
| `content/portfolio/` | one page per publication (`.md` = English, `.or.md` = Odia) |
| `content/blog/` | talks, seminars and conference write-ups |
| `content/collaborators/` | co-author profiles |
| `static/sections/*/{en,or}.toml` | the editable text of each homepage section |
| `static/data/inspire-stats.json` | live paper / citation / h-index figures |
| `static/data/cited-by.json` | the newest papers by others citing your work ("Recently cited by" on the Publications page) |
| `templates/sections/` | the reusable sections (used by the homepage and the standalone pages) |
| `templates/pages/` | the standalone About / Research / CV / News pages |
| `templates/partials/` | nav, footer, icons, search index, assistant |
| `static/css/site.css` | the entire design system — one hand-written file |
| `static/js/site.js` | all behaviour — theme, search, filters, lightbox, stats |
| `tools/sync_inspire.py` | the daily INSPIRE-HEP sync |
| `.github/workflows/site.yml` | build + sync + deploy |

There is **no CSS/JS build step**. Edit `static/css/site.css` or
`static/js/site.js` and the change is live on the next build.

## Page structure

The homepage is deliberately short — a hero, then a handful of items per
section, each linking to the page that holds the rest:

| Homepage section | shows | links to |
|---|---|---|
| News | 3 newest | `/news/` |
| About | a short bio + 5 photos | `/about/` |
| Research | 4 areas, trimmed | `/research/` |
| Publications | 6 newest, as a list | `/portfolio/` |
| Resume | current post + 2 degrees | `/resume/` |
| Collaborators | 6 | `/collaborators/` |
| Talks | 3 newest | `/blog/` |

Every section partial takes a limit, so the same file renders the short version
on the homepage and the full version on its own page — there is no duplicated
markup to keep in sync.

## Editing content

* **Homepage text** — the TOML files under `static/sections/`. Each section
  has an `en.toml` and an `or.toml`.
* **A publication** — the matching file in `content/portfolio/`. Anything in
  `[extra]` (`thumbnail`, `service`, `client`, `short_description`,
  `challenge`, `solution`, `arxiv`, `doi`, `inspire`, `tags`, `categories`)
  feeds the card and the detail page.
* **A talk or news post** — add a file to `content/blog/`.
* **Menus, social links, contact details** — `zola.toml`.
* **Maths** — write LaTeX between `$…$` (inline) or `$$…$$` (display) in any
  page body, including figure captions. KaTeX (self-hosted in
  `static/js/vendor/katex/`) is loaded only on pages that contain a `$`.
  Titles and the `[extra]` text fields are plain text: use symbols there
  (J/ψ, √s, Q², k⊥), as the INSPIRE sync now does.
* **A figure with a caption** in a page body:

  ```html
  <figure class="paper-figure">
    <img src="/images/portfolio/papers/my-plot.webp" alt="What the plot shows">
    <figcaption><strong>Figure 1:</strong> Caption, maths like $x_{1,2}$ works.</figcaption>
  </figure>
  ```

## Deploys

* Every push to `main` runs **Build, sync and deploy**. Zola is cached between
  runs; when the cache is empty it is downloaded from the Zola release (with
  retries), or copied from the official `ghcr.io/getzola/zola` image if
  GitHub's release downloads are down.
* GitHub Pages then publishes the `gh-pages` branch. Several merges within a few
  minutes make those publishes cancel each other, and the last one can hang
  until it times out (this happened on 2026-11-06). Space merges out, or batch
  them into one push. If Pages is stuck, *Settings → Pages* or
  `gh api -X POST repos/satyajitpuhan/satyajitpuhan.github.io/pages/builds`
  starts a fresh publish.

## Accessibility and performance notes

* Dark and light themes both work with JavaScript disabled; an explicit choice
  is remembered and always wins over the OS preference.
* Every interactive control has a visible focus ring and an accessible name.
* `prefers-reduced-motion` disables all reveal, count-up and scroll animation.
* No framework, no jQuery, no Bootstrap — one stylesheet and one script.

## Licence

Code: MIT (see `LICENSE`). Text, images and research content: © Satyajit Puhan.

## Things you can edit without touching templates (added 2026-09)

| File | What it controls |
|------|------------------|
| `static/sections/outlook/{en,or}.toml` | **Research outlook** roadmap (future plans). `featured = true` shows an item on the homepage; `difficulty` is 1–5. |
| `static/data/places.toml` | Pins on the **talks world map** (Talks page). Add a `[[place]]` with lat/lon after each new talk. |
| `static/data/visualizations.toml` | Cards on the **Visualizations** page. |
| `templates/social-service/list.html` (top) | Durga Seva counters — the strip appears once any number is above zero. |
| `static/images/hero/portrait.webp` | Homepage portrait. `static/images/og-card.jpg` is the preview shown when the site is shared. |

The daily INSPIRE sync now also stores **citations per year** and **papers per year** in
`static/data/inspire-stats.json`; the charts on the homepage and the Publications page read it.

## Site guard (tamper alerts)

`.github/workflows/site-guard.yml` runs `tools/site_guard.py` on every push and every 6 hours.
It opens a GitHub issue labelled `site-guard` — GitHub emails you about it — when

* someone changes the site's code (templates, JS, CSS, workflows, config),
* anything is pushed straight to `gh-pages` instead of through the deploy workflow,
* a live page loads scripts, frames or forms from an unexpected website, loses your name,
  or no longer matches what was deployed.

If an alert is you, just close the issue. If it is not: change your GitHub password, check
Settings → Sessions / Security log, revoke unknown tokens and keys, and revert the commit.
Make sure GitHub notifications for this repository reach your email (Settings → Notifications).

## The companions

A companion lives behind the content on every page. The top-bar companion menu offers
Dragon, Lone wolf, and Off. The choice is remembered.
Wishes (both its Claude and its Codex version), Odisha at sunset, Jade dragon (Codex), Sunrise,
Peacock, Kung fu panda, Minion mayhem and Journey are no longer in the menu, but their files are kept
(`garden.js`, `wishes-canyon.js`, `odisha-evening.js`, `jade-dragon.js`, `sunrise.js`, `peacock.js`,
`panda.js`, `field.js`, `journey.js`); to bring one back, copy its button back into
`templates/partials/nav.html`. A visitor whose saved choice is one of them gets the Dragon.
The 👁️ button after the language switch hides the whole page so only the companion behind it
is left; the "Show the page" button in the corner, or Esc, brings the page back.

* **Dragon** (`static/js/dragon.js`): an Eastern dragon that swims across the page, sometimes
  circles the mouse, and now and then opens its jaws.
* **Jade dragon (Codex)** swims across the viewport using animated jade-scale artwork.
  It follows gentle pointer movements, works without WebGL, and stays still in reduced motion.
  The full-screen comparison control switches directly between the two dragons.
* **Lone wolf** (`static/js/wolf.js`): a big black wolf with glowing amber eyes, an old scar
  across one eye and a torn ear, lit by a cold moon so its outline shows on the dark page. It
  prowls with its head low, stops to sniff the ground or stare out at you, and now and then sits
  and howls while a full moon rises behind it. Move the mouse about and it notices: it drops
  into a crouch, pins its ears back, raises its hackles and stalks your cursor with its fangs
  bared, and if you keep moving it lunges at it, jaws open. Scroll hard and it whips round to
  snarl at you. Sometimes it gallops off the screen and comes back later from the other side.
  In the dark theme snow drifts down through the moonlight and its breath smokes in the cold.
  The wolf is one furred mesh sculpted in code and skinned to a skeleton; its paws are placed by
  inverse kinematics, so they stay planted on the ground in the walk, the trot and the gallop.
* **Odisha at sunset** (`static/js/odisha-evening.js`) shows a coastal hilltop home, a sleeping dog,
  and a second dog walking the terrace as light moves across the water. It runs on a 2D canvas.
* **Wishes (Claude)** is the animated canyon garden and café from `static/js/garden.js`.
* **Wishes (Codex)** shows the canyon terrace as a photorealistic scene with a slowly moving
  camera and drifting rose petals. It uses a compressed image and a 2D canvas, can run without
  WebGL, and shows a still image when reduced motion is enabled.
* **Peacock** (`static/js/peacock.js`): an Indian peacock that keeps its train up the whole time:
  about 150 feathers in staggered rows, each with its eyespot (navy heart, royal blue, turquoise,
  bronze and a green-gold ring in loose golden barbs), whose colours shift with the angle you see
  them from. It has an iridescent royal-blue neck, the crest of blue-tipped wires, the white face
  stripes, a bronze-green scaled back and buff wings barred with black over chestnut primaries. It
  struts about, turns from side to side to show off its fan, rattles it so the eyes shimmer, turns
  round to show its back and shake its wings, and calls. Move the mouse and it watches your cursor;
  keep moving and it turns to face you and puts on a show. Scroll hard and it rattles. By day
  marigold and rose petals drift down; in the dark theme there are fireflies and the eyes glow.
  Its size is `S` at the top of `peacock.js`, the train is laid out by `ROWS`, `L_MIN`, `L_MAX`
  and `TH_MAX`, and what it does is `behave()` (`pose`, `strut`, `shiver`, `show`, `turnback`, `call`).

* **Kung fu panda** (`static/js/panda.js`): a panda with a wooden staff, his master (a red panda),
  a hill with a blossoming peach tree, and a valley of misty mountains with a palace on one peak
  (moonlit, with lit lanterns, in the dark theme). The valley is drawn to look real: fluted
  limestone peaks covered in forest that fade into the blue haze, cumulus clouds, blades of grass
  and boulders on the hill, real bark and a crown of peach blossom; at night, stars and a moon with
  its seas and craters. The panda first peeks in from the side of the
  screen to check that nobody is watching. If the mouse moves or the page scrolls while he is
  looking, he ducks back out and tries again. Then he tiptoes in and goes about his day:
  he wanders with his staff, practises a staff form that ends in a burst of golden chi, knocks
  a peach out of the tree (it lands on his head) and eats it, trains with his master, duels him
  with chopsticks for a dumpling, and naps under the tree.

* **Wishes** (`static/js/garden.js`): a cartoon princess in a flower garden on the rim of a
  red-rock canyon that opens out to the sea (with a waterfall and a rainbow in its spray), next to a little café called Wishes. The world is
  drawn to look real (grass, flowers with real petals, trees, a rose arch, furry rabbits, the
  café with its awning and tables); she is drawn as a cartoon, with a yellow rose
  by her ear. Her story: she picks a rose and smells it, a butterfly lands on her face, and she
  takes the rose to the bench and sits looking out over the canyon. She also has coffee at the
  café, twirls, and gazes at the view. In the dark theme it is dawn and the café is lit.

* **Minion mayhem** (`static/js/field.js`): a gang of minions picks a fight with me in a field
  (a cartoon me: curly hair, beard, grey T-shirt, jeans). They burst out of the haystack, chase
  me round the field, clamp onto my leg and my arm (I hop about and fling them off), pile on
  and knock me flat (I burst out and they go flying), and dive on a banana in a dust-cloud brawl.
  Stunned minions see stars. The field is drawn real: grass, wildflowers, an oak, haystacks, a
  fence and rolling hills of farmland (pasture, crops, hay and ploughed earth, with hedgerows and
  the shadows of the cumulus clouds on them); in the dark theme it is evening, with fireflies.

* **Journey** (`static/js/journey.js`): a 2D cartoon of a broken man (a cartoon me). Four chapters
  of 16 s each. The first three happen on a stormy night drawn in code (storm clouds lit orange
  from below by the city, two layers of skyline in the rain haze with blinking red lights on the
  towers, a wet road and pavement that mirror the lights, street lamps, heavy rain with splashes,
  lightning): a crowd of shadows points and laughs
  at him and a rain cloud gathers over his head; he brings a rose to the girl he loves; she tells
  him "Who told you to help me?", "Be professional with me, not personal." and "You don't follow
  any ethics." (`HER_WORDS`) and walks away without looking back, and lightning strikes as his heart
  cracks in two; he sits alone under a street lamp in the storm until a stray puppy comes and sits
  with him. The last chapter is my own video of the sun rising over a field
  (`static/media/journey/dawn.webm`, with a `.webp` still shown until it loads): to the chant
  "Rise… rise… RISE!" he crouches and leaps for the light, the sun blazes, a swarm of bats bursts
  up out of the dark (a nod to *The Dark Knight Rises*), and he lands standing tall, his heart
  stitched back together, and walks on with the puppy. Captions are in English or Odia.
  The timings are at the top of the file (`CH`, `STRIKES`, `CAPTIONS`, `CROWD`, `HER_WORDS`),
  and each chapter is a function (`chapter1` … `chapter4`).
  In the light theme the night is drawn paler, so the page text stays readable.

The 3D ones are built entirely in code (no model or image files); shared building blocks live in
`static/js/kit.js`. The only library is three.js,
self-hosted in `static/js/vendor/` (MIT licence alongside it), so the Site guard sees no outside
scripts.

* They never load before the page has finished loading. They stay off by default for visitors
  who ask for reduced motion or data saving, or whose computer has no graphics chip. If a device
  can't keep one smooth, it switches itself off.
* Each one carries on from where it was when you move to another page.
* To tune the dragon (size, speed, colours), the constants are at the top of `start()` in
  `dragon.js` (`LEN` is its length, `speed` in `step()` how fast it swims). For the panda,
  the poses are the table `P` in `panda.js`, and each behaviour is a short script further down
  (`kata`, `peachSnack`, `train`, `dumplingDuel`, `nap`). `ACTS` sets how often each one happens.
  For the wolf, its size is `S` at the top of `wolf.js`, the gaits are `GAITS`, and what it does
  is `behave()` (one branch per mode: `roam`, `pause`, `howl`, `run`, `stalk`, `lunge`, `standoff`).

