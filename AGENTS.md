# Project instructions

- Framework: Astro (the same stack as the KKHUI catalog: https://github.com/saiaku501d/KKHUI, a read-only reference).
- Inspect the existing architecture before editing.
- Implement requested features end-to-end.
- Preserve existing working functionality.
- Reuse existing components and conventions.
- Avoid unnecessary dependencies and refactoring.
- Add tests for important new behavior.
- Run build and relevant checks after changes.
- Fix errors introduced by your changes.
- Never commit secrets or environment files.
- Work in feature branches, not directly in main.
- Do not merge or deploy to production without approval.
- Explain completed work in Ukrainian. Commit messages, pull request titles and descriptions are in Ukrainian too.
- Report any checks that could not be performed.

# Checks

- Tests: `npm test`. Data validation: `npm run validate:data`. Types: `npx astro check`.
- `npm run build` runs `validate:data` first and fails if the data is invalid.

# Data

- `src/data/channels.json` holds the catalog: one channel per row of the source sheet «Сирі дані».
- Classification (`docs/classification.md`): a category means values of the other axes (`categoryMeanings` in
  `src/lib/classification.ts`); those values are never stored, pages and filters use `classification()`.
- Every value a project can have is explained on `/guide/` (`src/lib/guide.ts`): a new value or tag comes with its description
  (`*Descriptions` beside the labels, `descriptions` in `src/data/tags.json`): what it is and where it ends beside a similar one, in a sentence or two; the reasons stay in `docs/decisions.md`.
- `src/data/authors.json` holds authors; projects reference them by `authorIds`. One address belongs to one project or one
  author only (`npm run validate:data` checks it). Authors have no pages: a project's page names them (`authorship`), the catalog's filter «Автор» shows the projects of one, so their names do not repeat.
  All their links (explicit or not) and texts are on the pages of their projects:
  `withAuthorResources` (`src/lib/authors.ts`), for the page, the search and the platform filter only.
  `npm run sync:kkhui` adds to authors with `kkhuiDeveloper` the KKHUI developer's resources, descriptions, names and avatar they lack,
  and their projects the descriptions of their own links (never removes or rewrites); devlogs go to the materials.
- It was filled once by `npm run import:sheet` (config: `config/sheet-import.json`). A new import replaces the file,
  so it is run only on purpose; edits are made in the JSON itself or in the local panel (`npm run admin:local`,
  `scripts/editor-panel.mjs`) until a two-way sync exists.
- `src/data/edit-history.jsonl` keeps every edit of a project or an author, one per line, only appended
  (`scripts/lib/edit-history.mjs`). The panel (its own edits and accepted suggestions, `origin: community`) and `sync:kkhui` write it; a script that edits records as an editor would
  must call `historyEntries` and `appendHistory` too. Counts and texts of `sync:telegram`/`sync:youtube`, moved covers and
  renames by migrations are not edits.
  The side panel of a project page and the pages `/edits/<id>/` show it (`src/lib/edit-history.ts`): free text only while it is still on the page; a new field of a record needs its caption in `historyFieldLabels`.
- Visitors' suggestions: the fields and their rules live only in `src/lib/suggestions.ts` (the form `src/components/SuggestForm.astro`, `worker/suggestions.js` and the
  panel use them). A new field a visitor may change goes there, into a block of `suggestionGroups` and into `withSuggestion` (`scripts/lib/suggestions.mjs`). A new `kind` of field also goes into `restore` of the form: the visitor's draft (`src/lib/suggestion-draft.ts`) is put back by it. A suggestion with `isNew` is of a project not in the catalog (`src/pages/[suggest].astro`). Nothing is applied without the moderator;
  the queue (`data/suggestions.json`, `data/local-suggestions.sqlite`) is never committed or quoted in docs and tests.
- The page «Долучитися» (`/edits/`): what everybody sees of a suggestion is `publicSummary` (`worker/suggestions.js`) and `src/lib/community.ts` — the project, names of fields, the state; never
  values, comments, signatures or addresses of new projects. `src/data/maintenance.json` holds planned works (the panel) and the last full checks (`recordRun`, called by the sync and check scripts).
- Only channels with `verified: true` and without `inRussian` (run in Russian: marked, not shown for now) are published: `isPublished()`.
- The panel reads channels (`scripts/lib/channel-readers.mjs`: Telegram, YouTube with `YOUTUBE_API_KEY` from `.env`) to fill in a new project and the new links of an accepted suggestion;
  what is read is not an edit and does not go into the history.
- Covers downloaded by the panel («Заповнити з Telegram чи YouTube») live in `public/covers/` (not in git); the data holds
  `/covers/<name>-<hash>.<ext>`. `npm run covers:upload` (`scripts/lib/cover-storage.mjs`) makes the private R2 bucket the same as the data: only covers the site shows
  (`coverKey()`); the site takes them at `/images/covers/…` through `worker/images.js` (`coverUrl()`, `src/lib/covers.ts`). Nothing is put there or deleted by hand.
  `npm run covers:download` brings the remaining postimg.cc covers there the same way (it does not touch `updatedAt`).
- `npm run avatars:telegram` keeps Telegram avatars in a local archive (`data/avatars/telegram/`, not in git) for review;
  it never changes the data or the NSFW mark. The panel's page «Аватари» (`avatarReview`, `applyAvatars`) goes through all covers at once; the same picture in a better quality is not an edit. The panel's «Взяти обкладинкою» copies an archived avatar to `public/covers/`
  («Взяти, NSFW» — marked explicit). `coverNsfw` belongs to that very cover; explicit covers are shown, `censorNsfwCovers`
  (`src/lib/channels.ts`) hides them all at once.
- The catalog's search looks through `searchTexts()` (`src/lib/search-texts.ts`): a new field shown on the project page goes there too. Spelling and transliteration are in `src/lib/catalog-search.ts`.
- When a record changes, set its `updatedAt` (the page's technical row shows it in the button of the side panel; when the project was added is the last row of its history). Links stay in the display order
  of `src/lib/platforms.ts`; `npm run validate:data` checks it.
- A link to a Telegram post is a page of its own (`telegramPost()`, `src/lib/addresses.ts`), never the channel: it gets no counts and says nothing of activity.
- `npm run sync:telegram` refreshes subscriber counts, descriptions and the day of the last post (`links[].lastPost`) from public t.me pages, `npm run sync:youtube`
  the same through the YouTube Data API v3 (key in `YOUTUBE_API_KEY`, never committed); neither touches `updatedAt`
  (counts and texts carry their own dates).
- Corners (`/corners/<id>/`) are told in `src/lib/corners.ts`: the rule that gathers projects (the catalog's hint «Окрема сторінка теми» follows it: `cornerFilters`), the main filters (the rest come by themselves), the blocks, a filter as a button at the top (`pick`); the contents of them all is `CornerNav.astro`; a new corner is a new entry there and a place in `mainOrder` (which corner's preview on `/corners/` a project is in: one only). A project the rule takes in vain has `notInCorners` (the panel). Its list is the
  catalog's own (`CatalogList.astro`, `facet-values.ts`). They show the sorted materials with their themes.
- `src/data/materials.json` (`src/lib/materials.ts`) holds the projects' videos, devlogs and reviews: addresses and what is known of them, never the materials or their texts.
  `npm run sync:videos` and `sync:kkhui` fill in the title, the day, the length; `moderatorFields` (where to show, kind, themes, game, featured, not checked) are chosen in the panel («Матеріали») and scripts never change them.
  Nothing is deleted by scripts: a video gone from YouTube gets `gone`. What the moderator deletes goes to `src/data/materials-removed.json` (with `withoutShorts`, the projects whose
  short videos are not taken): scripts must not bring it back. A material has either `project` or `author` (a name and a channel out of the catalog: corners only; `withOwners` gives it to the project once the channel is a project's link). A YouTube link with `skipVideos` is passed by (its videos only). Versions of both files changed on two sides are merged by `scripts/merge-materials.mjs` (a new field goes into its `materialFields`). The page of a project shows all but the hidden, corners only `show: corners`.
- A link that no longer works keeps its place with `inactive: { since, note? }`; use `isWorking()` (`src/lib/activity.ts`) wherever a living
  resource is needed. `npm run check:links` only reports, the moderator marks.
- `npm start` (`scripts/start.mjs`, `start.cmd`) runs the site, the panel and the page «Керування» (`scripts/control.mjs`: git and the scripts by buttons). `control.mjs` and what it imports use
  only Node: no data, no packages. A script that reads the records, works for long and writes them back uses `writeRefreshed` (`scripts/lib/channel-editor.mjs`): the panel may be in use meanwhile.
- Candidates (channels looked at and not in the catalog) live in `data/candidates.json`, local and never committed: the repository is
  public. Only the panel uses them (`scripts/lib/candidates.mjs`); never put their names or addresses into git, docs or tests.
- Activity («Затишшя», «Неактивний») is worked out from `lastPost` by `projectActivity()` (`src/lib/activity.ts`) and never stored;
  `inactive` is only the moderator's mark. Pages and filters use `projectActivity()`, not `inactive`.
- In this cloud environment Node's `fetch` needs `NODE_USE_ENV_PROXY=1` to reach docs.google.com, t.me and www.googleapis.com.

# Design

- Colours are only the variables of `src/styles/palettes.css`; a new variable goes into every palette
  (`tests/palettes.test.mjs` checks it and the contrast of text on its background).

# Texts

- The site's own texts are short and impersonal: never «ми», «наш», «додаємо» — the catalog itself or a passive («не показуються»); the visitor is «ви».
  `tests/texts.test.mjs` checks it. A thing is told once, where it is needed.

# Link policy

- Platforms are the registry of `src/lib/platforms.ts`; what a new link gets by its platform (the role, the level) is `linkDefaults()`, the same in the panel,
  accepted suggestions and candidates.
- Public links point only to the channel's or the author's own resources: channels, social networks, support pages
  (Patreon and similar), link hubs. Pages others keep about a project (a translator's page of a manga library, a wiki, KKHUI)
  are allowed as unofficial resources: the link's role `foreign`; use `isOwn()` (`src/lib/activity.ts`) wherever the project's own resource is needed.
  Danbooru is one of them, by an artist's tag only (`danbooruIssue()`), taken away when the artist asks. Of Google's documents only tables and forms. Never file hosts, leaks, forum threads with downloads or Russian resources.
- The catalog stores no materials: only information about channels and authors, covers and category tags.

# Decisions and plans

- Read `docs/decisions.md` (accepted decisions and why) and `docs/roadmap.md` (plans and open questions) before changing behaviour.
- When a decision changes or a plan is done, update these files in the same change.
