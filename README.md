# Open Control Docs

The documentation site of three projects:

| Project | What it is | Documentation today |
| -- | -- | -- |
| [Open Control Engine](https://github.com/jscott3201/open-control-engine) | An embeddable, deterministic control engine for smart buildings | [Guide](https://jscott3201.github.io/open-control-engine/) |
| [Open Control Library](https://github.com/jscott3201/open-control-library) | Fault detection rules that run on the engine | [Book](https://jscott3201.github.io/open-control-library/) |
| [Open Control Ontology](https://github.com/jscott3201/open-control-ontology) | The names and relations that both use for equipment and points | [Repository](https://github.com/jscott3201/open-control-ontology) |

**Status:** in preparation. The site is not public yet, and the links above are the current documentation. The engine's section comes first, then the library and the ontology. The start page leads to the engine's section on this site, and to the links above for the other two.

## Where things live

The texts stay in the project that they describe. This repository holds the site around them: the look, the start page, the search, the checks, and the pins that say which version of each project the site shows. [How the site is built](docs/how-the-site-is-built.md) explains it.

## Build and check the site

You need Git, Node 26 and [rustup](https://rustup.rs/), which fetches the Rust version that the engine asks for. `npm run verify` and [the test of a pull request](#test-the-texts-of-a-pull-request) also need Python 3, because they run scripts of the engine. `npm run build` runs none.

```sh
npm ci
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
npm run verify
npm run preview
```

The variable is there because all projects on a machine share one folder of browsers, and Playwright would delete there what it finds unused, also a browser that another project needs.

Then open <http://localhost:4321/open-control-docs/>.

`npm run verify` fetches the engine at its pin into `sources/engine`, checks types and style, builds the site into `dist/` and tests the result: links, headings, texts, colours, fonts, keyboard, search, print, and reading without scripts, on the start page too, and every address of the engine's old book. It also plants mistakes in the engine's texts, which have to be refused. It takes four to five minutes.

`npm run commands` follows the engine's guide: it clones the release, runs the commands of the pages and builds a small project against it. It takes about half a minute and needs a network.

A build takes nothing but the commits in `pins.json` and this repository's own. It stops if one of these checkouts has a changed or a new file, so commit your work before you build. Only the `.gitignore` at the root can excuse a file; a list of your own cannot. `dist/build.json` names the commits, the tools and a checksum of the pages and of the Rust reference. `npm run preview` refuses files that no longer match it.

### Test the texts of a pull request

This builds and tests the section of a project from the commit that its checkout is at, as its pull request does. It runs code of that commit with your rights, so do it only with a commit that you trust. For a stranger's pull request, use a container or a machine that you can throw away.

```sh
node section.mjs engine ../open-control-engine
```

It reads from the project's workflow which commit of this repository to use, and fetches that. While the project calls none, or to try a change of the site, put `--here` behind it: then it takes the files of this clone. It needs what the build above needs, `npm ci` in this clone included, and Python 3. It installs the packages of the copy itself, and takes about a minute and a half. [How the site is built](docs/how-the-site-is-built.md#call-it-from-a-project) has the lines that a project writes into its workflow.

### More checks

`CHECK_EXTERNAL=1` also requests every link that leaves the site, and `DOCS_SCREENSHOTS=<folder>` saves pictures of the pages. Both belong in front of `npm test`.

## Release the site, and restore it

The public site comes from a file that is attached to a release of this repository, and never from a new build. [Cut, check and restore a documentation release](docs/releases.md) has the steps. To show the site of a release from its file alone, without a build or a network:

```sh
node release.mjs restore v1 open-control-docs-v1.tar ../v1-restored
python3 -m http.server --bind 127.0.0.1 --directory ../v1-restored
```

## Edit

`npm run dev` shows an edit at once. It has no search and no Rust reference. Run `npm run sources` once before it.

The guide and the chapters come from the engine's `docs/`. Its `docs/site.json` says which file stands where. To see your edits of them, point the server at your checkout of the engine:

```sh
DOCS_SOURCE_ENGINE=../open-control-engine npm run dev
```

A page of the guide stands at its own address, and a mistake in it shows in the terminal. A chapter stands at an address such as `/open-control-docs/engine/reference/docs-architecture.html/`. A production build refuses this variable.

## Move the pin to a new release

`pins.json` names a release tag and its full commit. Corrected texts of a release have a field of their own, which [How the site is built](docs/how-the-site-is-built.md#pins) describes. This prints the commit of a tag:

```sh
git ls-remote https://github.com/jscott3201/open-control-engine 'refs/tags/v0.14.0^{}'
```

1. Change both values and take out `texts` if it is there. For corrected texts of the same release, change only `texts`.
2. Commit, and run `npm run verify` and `npm run commands`.
3. Where a check stops because the engine's pages say something new, read the page and update what repeats it here:

   | File | What it repeats |
   | -- | -- |
   | `src/content/docs/index.mdx` | What the start page says about each project. The table of versions below it is made from the pins. |
   | `src/cited.mjs` | The version, the one before it, and the library's content id |
   | `src/reference.mjs` | The sentences around the example of "Embed the engine", and their links, from the engine's `scripts/docs/stage.py` |
   | `tests/commands.mjs` | The commands of the guide, which `npm run commands` runs |
   | `tests/install.mjs` | The code blocks of "Embed with Rust", with their number and order |
   | `tests/prose.mjs` | Sentences about the checkout, the version and the scope |
   | `tests/parity.mjs` | The digest of the start page's text. Compare the words before you record a new one. |
   | `tests/production.mjs` | Two headings, on "Build from source" and "Test an economizer", and the names of links that it follows |

## How it fits together

| File | What it does |
| -- | -- |
| `fetch-sources.mjs`, `src/sources.mjs` | Fetch the pinned commit and check it. Only `src/sources.mjs` knows where it is. |
| `section.mjs`, `.github/workflows/section.yml` | Build and test one section from a commit of a pull request: the command, and the workflow that a project calls, which runs it |
| `differences.mjs` | `npm run differences`: the corrected texts of a release, and what `development` does not have of them |
| `src/processes.mjs` | Every call of Git, and the variables that the engine's Python and Cargo get. If a build on your machine needs one more, add its name there. |
| `src/guide.mjs`, `src/identity.mjs` | Addresses, left column and version of the engine's section |
| `src/sections.mjs`, `src/columns.mjs`, `src/section.ts` | The list of the sections, and what a page gets from its section: the left column, the name in the header, the version and the links at its end |
| `src/content/docs/index.mdx`, `src/releases.mjs`, `src/Versions.astro` | The start page and its table of versions |
| `src/list.mjs`, `src/names.mjs`, `src/pages.mjs` | A project's own pages: its `docs/site.json`, the names in them, and their way into the site |
| `src/check.mjs`, `src/markup.mjs` | The check of each page in the middle of Astro's rendering, and what HTML a page can have. Everything that is not on the lists is refused. |
| `src/mistakes.mjs` | The one place that writes a message with text of a project |
| `src/Content.astro` | The layouts that `docs/site.json` can name |
| `src/reference.mjs` | The engine's chapters, read from its Markdown |
| `src/moved.mjs` | A project's `docs/moved.json`: headings and pages that were renamed, moved or taken out, and how their old addresses lead on |
| `src/declarations.mjs` | The line of an item in a source file, for a link of a chapter such as `../src/frame.rs#prepare` |
| `assemble.mjs` | Gives each chapter its address, and copies the files that go with it |
| `rustdoc.mjs` | The Rust reference and `build.json` |
| `release.mjs`, `src/archive.mjs`, `releases/` | Pack the built site into the file of a release, download it, restore the site and compare it with the tag; the form of that file; the checksum of each release |
| `.github/workflows/publish.yml` | Publishes the file of a release to GitHub Pages, by hand |
| `src/theme/` | Colours, type and fonts |
| `tests/` | The checks of the built site. `tests/alone.mjs` has those for one section of a pull request, and `npm test` those at the pin. `tests/references.mjs` and `tests/sweep.mjs` belong to both. |

Below `/open-control-docs/engine/`, a page keeps the path that it had in the engine's old book. Pages that forward an old address rely on that.

**The old book.** Until this site replaces it, `tests/parity.mjs` compares headings, tables, code and text of every chapter with the engine's Markdown. To compare with the rendered book as well, run `bash scripts/docs/release-book.sh local` in `sources/engine`, and then `npm run parity -- --rendered` here.

**Its addresses** have to work for good, and `npm test` looks up all of them:

* `tests/old-book.json` is the live book of 0.14.0: 54 addresses of pages with their headings and other names, the files with their checksums, and the links into the book from the projects' texts and release notes.
* `tests/old-book.mjs` finds each of them on the built site. A page, a heading or a name that is gone stops the test.
* A heading or a page that a later text renames, moves or takes out needs an entry in the project's `docs/moved.json`. [How the site is built](docs/how-the-site-is-built.md#what-moved) has its form. `tests/moved.mjs` follows one of each kind, also from the pages at the old addresses.
* `tests/forwarding.mjs` tests the pages that will stand at the old addresses and forward to this site. The engine's command `scripts/docs/forward_book.py` writes them, at the commit that the test names. That commit has to be on the engine's `development`; whoever reviews a change of it looks that up. The test has the reviewed page, compares each one with it byte for byte, and follows it in a browser, with and without scripts. A change of the page in the engine needs the same change here. To look through a folder of such pages for the address that the site will have, build the site and run `node tests/forwarding.mjs <folder> <address>`.

The list changes only if another version of the old book is published. Then record it again, with a checkout of that release, and one of each project whose texts can link into the book:

```sh
bash scripts/docs/release-book.sh local   # in the checkout of the engine's release
node tests/capture.mjs <that checkout> <engine> <library> <ontology>
```

It reads the live pages, compares them with the build and prints each difference. Where they differ, the live book counts. The file `.nojekyll` always differs, because GitHub does not serve it.

**Theme and fonts.** `src/theme/theme.css` is a copy. Its header names the commit and lists what differs, and a colour changes at the master first. `src/guide.css` has only the layout and takes every colour from the theme. The fonts are IBM's own split files from the folder `fonts/split/woff2/` of its packages, and their `unicode-range` values come from the stylesheets in the same folder. To update a family, replace all its files from one release, then `LICENSE.txt`, the ranges, `SHA256SUMS` and the versions in [the notices](THIRD-PARTY-NOTICES.md). Copy the files: IBM's packages run a telemetry program when npm installs them.

## Held dependencies

Three packages that others bring in are held at patched versions by `overrides` in `package.json`, because no release of `cheerio`, `cheerio-select` or `svgo` asks for one yet. They run only while the site is built and tested, and none is part of the site.

| Package | Held at | Asked for by | Remove when |
| -- | -- | -- | -- |
| `css-what` | 8.1.0 | `svgo` and `css-select` 6 (`^7.0.0`), `cheerio-select` and `css-select` 5 (`^6.1.0`) | all of them ask for 8.1.0 or later |
| `domutils` | 4.1.2, through `domutils-compat/` | `cheerio`, `cheerio-select`, `htmlparser2` and both `css-select` versions (`^3`) | see below |
| `parse5` | 8.1.1 | `cheerio` and its two parse5 adapters (`^7`) | all of them ask for 8.1.1 or later. It stays a development dependency, because `src/markup.mjs` uses it. |

`domutils` 4 no longer exports `isTag`, which the selectors of `cheerio` 1.2.0 still call ([cheeriojs/cheerio#5852](https://github.com/cheeriojs/cheerio/issues/5852)). `domutils-compat/` is a local package that adds that one export back. The override gives it to every package that asks for `domutils`, and gives `domutils` 4.1.2 to `domutils-compat` alone. The real package keeps its own name in the lock file, so that GitHub still reports a new advisory for it.

`tests/overrides.mjs` fails with "remove domutils-compat" once the installed `cheerio`, `cheerio-select` and `css-select` no longer ask for `domutils` 3. Then delete the folder, that test and its call, the `domutils` development dependency and override, and what this section says about them. If `svgo` still brings in `css-select` 6, hold `domutils` at the exact patched version instead: `svgo` does not use the missing export.

After changing an override, run `npm install`, `npm audit` and `npm run verify`, and compare the built site with the one from before.

## Something is wrong or missing

* **In a text:** open an issue in the project that it describes: [engine](https://github.com/jscott3201/open-control-engine/issues), [library](https://github.com/jscott3201/open-control-library/issues) or [ontology](https://github.com/jscott3201/open-control-ontology/issues).
* **In the site itself:** open an issue in the [engine's tracker](https://github.com/jscott3201/open-control-engine/issues).

This repository has no issues of its own, so there is one place for each question.

## Licence

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or [MIT licence](LICENSE-MIT), at your option. The fonts have [their own licence](THIRD-PARTY-NOTICES.md).
