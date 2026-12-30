# How the site is built

**Status:** design, agreed on 26 December 2026. The parts are built one after another; [open-control-engine#1364](https://github.com/jscott3201/open-control-engine/issues/1364) tracks them.

`open-control-docs` builds one documentation site for three projects: the engine, the library and the ontology. This page says how a text gets from its project to the site, and who checks what. The decisions behind it are on [open-control-engine#1119](https://github.com/jscott3201/open-control-engine/issues/1119).

## What lives where

| Thing | Home |
| -- | -- |
| The texts of a section, their order, and the names of their groups | the project itself |
| Look, header, footer, search, start page, the guide across all three, glossary | here |
| Which version of each project the site shows | here, in `pins.json` |
| Built site and release, with the checksum in the release and in this repository | here, [in the release and in `releases/`](releases.md#what-belongs-to-a-release) |
| Forwarding pages for an old address, and the command that writes them | the project that had the address |
| The list of the old addresses with their headings, and the test of the forwarding pages against the site | here, [in `tests/`](../README.md#how-it-fits-together) |
| The ontology's Turtle files | the ontology publishes them itself, at the addresses that they have today |

A change of code and of its text stays one pull request in the project. Nothing is written twice.

## Pins

`pins.json` names, for each project, a release tag and its commit. If texts of that release were corrected later, the field `texts` names the later commit that has them:

```json
"engine": {
  "repository": "https://github.com/jscott3201/open-control-engine",
  "tag": "v0.14.0",
  "commit": "the commit of the tag",
  "texts": "a later commit that corrects texts"
}
```

The build fetches exactly these commits, with the history since the release, and checks that each checkout is clean. The commit in `texts` has to pass five checks, and `src/sources.mjs` makes them:

* **It comes after the release.** The tag is in its history. A commit beside the release is refused, even with the same files.
* **It is on the branch for corrections**, `site/v0.14.0` for that release: in its history, not only at its end. Nothing protects a commit that is not merged, and it can be gone one day.
* **It differs from the release only in the project's folder for texts.** That is `docs/` for the engine. What counts is the difference between the two commits, so a merge is refused if it brings in anything else. A file that is renamed into the folder or out of it is refused, because it is gone or new outside. A project that is not named there cannot have the field `texts`.
* **What differs is a plain file, before and after.** A program, a link or another repository in place of a text is refused.
* **It has the list `docs/site.json`.** The list is what has every page and every drawing checked.

So the code is always the release's own: the commands that a reader follows, and the Rust reference.

A correction to the texts of a released version is a pull request into that branch, which starts at the tag. After the merge, `texts` names the commit that the branch has then. The same change here updates [what repeats the engine's pages](../README.md#move-the-pin-to-a-new-release).

* **The branch stays, and it is protected** against deletion and against force pushes. The site can only be built again while the commit exists.
* **Each correction also goes into `development`**, in a pull request of its own, and the two link each other. Otherwise the next release loses it. If `development` does not need it, the pull request says why.
* **Before the merge**, a trial build shows that the site takes the correction. The commit has to be pushed, and `pins.json` stays as it is:

  ```sh
  DOCS_TRIAL_ENGINE=<full commit> npm run build
  ```

  This works in a normal checkout of this repository, with nothing taken out of it first. The first lines of the output say `TRIAL` and name the commit. Every check but the one for the branch holds in a trial too. `npm test` and `npm run preview` need the same variable in front, or they refuse the site that was built. On a trial, `npm test` tests the pages as it does at the pin, and that `node release.mjs pack` refuses the site; only a build without a trial shows that `pack` takes a site, and refuses it once a page was changed. CI refuses the variable. `dist/build.json` has the entry `"trial": true`, which tells a copy of that site from the real one. The pages themselves do not say that they are from a trial.

This command lists each file of the texts that differs from the release, with its page:

```sh
npm run differences
```

It is the basis for reading them: no text may describe something that the release does not have, and no check of files can see that. It fetches the branch `development` for the second half of the question, what the next release would lose:

* **A line that starts with `+`** was corrected, and the same file in `development` does not have it.
* **A line that starts with `-`** was taken out, and `development` still has it. A file that the release does not have is compared with its first version after the release.

Such a line is a question and no mistake. `development` may have changed the sentence once more, or it does not need the correction, and then the pull request says why. So the command lists it each time and never fails because of it. It compares line by line: a paragraph with other line breaks shows up, and a line that the file has in another place counts as there. With `DOCS_TRIAL_ENGINE=<full commit>` in front, it lists a correction before its merge.

A project can have a pin before it has a section here. Then pages of the other projects can use its names, and nothing else is taken from it.

### The table of versions

The table on the start page is written from `pins.json` and from the pins that the library's release carries. `src/releases.mjs` reads them from the pinned commit:

| File of the library | What the table takes |
| -- | -- |
| `ENGINE_PIN` | The commit of the engine |
| `registry.json` | The version of the engine at that commit, `engine_version` |
| `routines/ontology/ontology-pins.json` | The release and the commit of the ontology, `oco` |

The build refuses a file that is missing, too large, a link to a place outside of the project or damaged, and a value of another form. The message names the file.

If the texts of a project come from a later commit than its release, its row names that commit too, in the words of the footer.

What the table says of a version that the library names, compared with the one in `pins.json`:

* **Another version:** "Another version than on this site", in bold on a coloured ground, with the version here.
* **The same version at another commit:** that it is not the commit of the release. The library can move to a new engine shortly before the engine's release, so this is common.
* **The same commit:** that it is the same release.

For a project without a pin, such as the ontology today, the table says "No version pinned here". The version that the library names stands in the library's row. A project without a section has a link to the documentation that is live today, also from `src/releases.mjs`.

## What a project hands over

Two things, both in its folder `docs/`: a list, `docs/site.json`, and the pages, in plain Markdown. A mistake in either stops the build, with the page and the line. Once a page or a heading has changed its address, there is [a second list](#what-moved), `docs/moved.json`.

### The list

```json
{
  "pages": [
    { "file": "guide/README.md", "address": "/", "layout": "start",
      "description": "Run and test building control sequences." },
    { "pages": [
      { "label": "Build from source", "file": "guide/install.md", "address": "/start/install/",
        "description": "Build the engine, CLI and examples from one checkout." }
    ] },
    { "label": "User guides", "pages": [
      { "label": "Engine and host", "file": "guide/design.md", "address": "/explore/design/",
        "description": "Which work belongs to the engine, and which to its host." }
    ] }
  ],
  "chapters": ["README.md", "architecture.md"],
  "archive": ["design/port-names.md"],
  "files": ["diagrams/pipeline.svg"],
  "unpublished": ["design/next-step.md"]
}
```

| Field | What it says |
| -- | -- |
| `pages` | The pages and groups, in the order of the left column. An entry with `pages` of its own is a group. |
| `label` of a group | Its name in the left column. One group can go without: the site puts the project's version there. |
| `label` of a page | Its name in the left column. A page outside the groups has none and is not in that column. |
| `file` | The Markdown file, from `docs/` |
| `address` | Where the page stands in the project's section: small letters, digits and `-`, between slashes. `/` is the start of the section, and `/api/` belongs to the Rust reference. The last part cannot be `index`, because `/a/index/` and `/a/` are the same page. |
| `description` | One sentence for search engines and link previews |
| `layout` | Only for a page that does not look like the others. There is one, `start`: the text stands beside a picture, without a left column. |
| `chapters`, `archive` | The chapters and design notes from the engine's old book, in order. Each keeps the address that it had there, so its address is not in the list. The rules for pages below do not hold for them: they allow no HTML at all, and no names. [Their links](#links-in-a-chapter) follow the rules for a page, and can lead to more. |
| `files` | Files that a chapter shows or links to: `.csv`, `.json`, `.mo`, `.py`, `.sh`, `.svg` and `.txt`. A drawing has to follow the rules for drawings below. |
| `unpublished` | Files in the folder that are not on the site |

`label` and `description` are text: no Markdown and no names. The title of a page is its first line.

Every file in `docs/` stands in the list once, apart from the two lists themselves. A file named `.gitattributes` cannot stand there at all: Git reads it when it writes the other files, so the texts could differ from the commit. The build refuses a file that is missing in the folder or in the list, a file, an address or a field that is there twice, a path that leads out of `docs/`, a link in place of a file, and any field that is not in this table.

### A page

A page starts with its title, `# Title`, in its first line, and has no other heading of that size. It is plain Markdown as GitHub reads it. So front matter is refused, and so are the directives that Starlight adds, such as `:::note` and `:name[text]{a=b}`; an id such as `oce:canon1` stays text. Two ways of writing keep a page readable on GitHub too:

* **A link to another page or chapter** is the relative path of its Markdown file, with a heading if needed: `[Test it](sequence.md#check-both)`. The site turns it into the address, and refuses a file that is not on the site and a heading that is not in the page. `npm test` checks the headings in chapters.
* **A link that leaves the site** is a whole address with `https://`.
* **A link into another section** is a whole address too: `https://jscott3201.github.io/open-control-docs/engine/start/install/`. The build looks it up in the list of the pinned version of that section, and refuses it if no page or file there has the address. It needs no build of that section for this. A heading in such a link is checked only where all sections are built, in this repository. A project whose release has no `docs/site.json` yet has no such list, so no link can lead into its section.

What changes with a release has a name, which the build replaces before it reads the Markdown:

| Name | What the reader sees |
| -- | -- |
| `{{version}}`, `{{tag}}` | `0.14.0`, `v0.14.0` |
| `{{commit}}` | The full commit of the release tag, which a reader gets when checking it out |
| `{{api: path}}` | The address of a page in the Rust reference of the project's section, with a heading if needed. For a link: `[prepare a frame]({{api: oce_api/struct.Engine.html#method.prepare_frame}})` |
| `{{file: path}}` | The address of a file on GitHub, at the commit that the texts come from. For a link: `[the example]({{file: examples/run.rs}})` |
| `{{include: path}}` | The content of a file, as a code block with the path as its title. It has to be a paragraph of its own. |

A project's name in front takes the value of that project: `{{library.tag}}`. Its pin has to be in `pins.json`, even if it has no section here yet.

* **A page of the Rust reference** has the path that rustdoc gives it, from the crate on. The build makes the reference after the pages, and then checks each path and heading that they name. `npm run dev` makes none, so it checks nothing there.
* **Paths of files** start at the root of the project. The file has to be in Git there. A link in the checkout is followed only to another such file, so no path leads out of the project, into `.git` or to an ignored file.
* **Code blocks stay as they are written**, because real examples have double braces too, a GitHub workflow for instance. The word `names` after the language, as in ` ```sh names `, turns the names on for one block.
* **Elsewhere** a backslash writes the braces: `\{{version}}`.

A code block can have three options after its language: `names`, a title as in `title="Cargo.toml"`, and lines to mark as in `{1,3-5}`, in their order. The program that draws the block has more, and some of them can keep it busy for ever, so they are refused. A block holds text and no elements. Its language is one of those in [`src/check.mjs`](../src/check.mjs). A new one is a word there, once its time is measured: some languages contain others, and drawing them takes far longer.

The copy button of a shell block leaves out every line that starts with `#`, also inside a here-document, where it is no comment. So a page does not show a here-document with such a line.

A page has at most 50,000 bytes, and the files that it includes have at most 100,000 characters together. Its tables have at most 5,000 cells, it has at most 10,000 elements, and no more than 50 of them stand in each other.

The code of a page that gets colours has at most 5,000 characters, included files too. That is three times what the longest page needs today. A file without a known ending and a block of `txt` have no colours and do not count. The time to draw grows with the square of nested quotes. The slowest page that we found, made for that, takes 8 seconds, and one with ordinary code of that size less than one. Twice the characters took 29. What is left is a pull request with very many such pages. The time limit of the job, 20 minutes, stops that. Some code, such as thousands of `<` in one shell block, is too much for that program. The build stops then, and the message names the page but not the line.

### Links in a chapter

The same code finds where the links of a page and of a chapter lead. In a chapter, the build does not check the heading that a link names. `npm test` does, if the page with the heading is on the site. A chapter has no names such as `{{file: path}}`, so it can write more:

* **A file or a folder that is not on the site** by its path, with `../`: `../src/frame.rs`. The link leads to GitHub, at the commit that the texts come from.
* **An item of a Rust, Python or shell file** by its name: `../src/frame.rs#prepare`. The address has the line that declares it.

What stands behind `#` in a link to any other file on GitHub goes into the address as it is, and nothing checks it: a heading in `../CHANGELOG.md`, or a line of `../Cargo.toml`.

The build refuses these in a chapter, as it does in a page: an address that starts with `/`, one with `?` unless it leaves the site, `http:` and `mailto:`, and the address of this site itself. It also refuses:

* **A name that the file declares never or more than once.** The link would open the wrong place.
* **A line of a Rust, Python or shell file**, such as `../src/frame.rs#L14`. A link names a declaration, not a line, because the next change moves the line.
* **A place in a folder**, such as `../src#frame`.

The links of all chapters together can name 2,000 items, in source files of 20 MB, and no such file can have more than 1 MB. Today they name fewer than 200, in little more than 1 MB. A chapter has at most 1 MB as well.

### HTML in a page

A page can use HTML for what Markdown cannot say, such as a drawing or a key: `<kbd>S</kbd>`. The pages come from pull requests in other repositories, so the build trusts none of it. The lists in `src/markup.mjs` name the elements and attributes that a page can have, with their values, and everything else is refused:

* **Text and tables:** the elements that Markdown makes itself, and others of that kind, such as `kbd`, `sub`, `details` and `figure`.
* **Drawings:** `svg` with shapes and text. Its colours come from the site.
* **Classes:** those that the site offers. `start` makes a button of a link, `paths` a row of cards, `label` a small heading; `wire`, `symbol` and `port` colour a drawing.

So there are no scripts, no attributes that hold code, no frames, forms or styles, no `meta` and no `base`, and nothing that loads something. Images are refused too, until a page needs one. An address in a link starts with `https://` or leads to a page. An element that is opened has to be closed. Control characters and marks that turn the direction of the text are refused as well: in a command they would be copied with the rest, and nobody would see them. In code, so is every other character that is not shown, such as a space of no width. Prose can have those, because some languages and emoji need them.

An `id` has letters, digits and `-`. A Markdown heading gets its own from its text, and can have any that the site does not use itself: `_top` and those that start with `starlight__` are refused.

HTML in a page looks as it would on a page of this repository, where the site adds nothing to it either. So `<h2>` gets no address, no link and no place in the list of contents, and `<pre>` no frame. In a card, which is a link, that is what the page needs: a link cannot stand in a link.

A table written as HTML can have Markdown in its cells. A paragraph, a heading or a code block of Markdown that stands in such a table and in no cell is refused: a browser moves it out of the table, and the site would add no link and no frame to it. HTML written by hand in that place, such as `<table><h2>x</h2></table>`, is accepted, and a browser moves it too.

A parser that works like a browser's reads the rendered page, because a search in the source would miss capital letters, encoded characters and broken tags. It does so twice.

1. **In the middle of Astro's own rendering**, in `src/check.mjs`. Astro reads the Markdown once. Before Starlight and Expressive Code add their parts, the check takes the result, reads it with the parser, checks it, and puts the checked tree in its place. What Markdown made goes back as elements. What the author wrote as HTML goes back as HTML, written out again from the checked tree. So what is checked is what is written, and Starlight and Expressive Code find what they find on any page. `tests/pages.mjs` compares whole pages with the same text on both sides, node by node. A check that read the Markdown for itself, with other settings, could see code where the site shows HTML. If the check did not run, or Astro read something else than the page, the build stops.
2. **At the end**, on the HTML that a reader gets. The rules for an author still hold everywhere, except in the parts that the site adds: a code block's frame with its copy button, and the link beside a heading. They stand in elements with a class that the first check refuses to an author, and each has a short list of its own. A copy button can copy only lines that its block shows.

A page has no part in how its mistakes are shown. The marks that lead to a line have a new random key for each page, and `src/mistakes.mjs` writes every message on one line, without control characters. GitHub would read a line that starts with `::` as a command, and `##[` anywhere in a line. Messages about the engine's chapters and its landing page take the same way. What does not: the output of the project's own programs, such as its documentation script and Cargo, and what the tests print when a chapter fails. A page shows at most 100 mistakes, and a long message loses its middle.

### What moved

An address that was public goes on working. When a heading gets another name, or a section or a page moves or is taken out, the project adds an entry to its `docs/moved.json`, in the same pull request as the change of the text. Nothing has to change in this repository for it. The commit of this repository that the project calls has to know the list, because an older one refuses the file as [not on the list](#the-list). So the pull request that adds the first entry moves that commit too, in every workflow that calls it. The engine has two: `pr-gate.yml` and `release-gate.yml`.

```json
[
  { "kind": "renamed", "from": "/docs/architecture.html#the-crate-map", "to": "/docs/architecture.html#crates",
    "reason": "A shorter name" },
  { "kind": "moved", "from": "/docs/architecture.html#embeddability-posture", "to": "/explore/design/#where-it-runs",
    "reason": "The guide explains this now" },
  { "kind": "gone", "from": "/docs/benchmarks.html#runs",
    "reason": "The records are in the repository, and no reader used them here" }
]
```

| Field | What it says |
| -- | -- |
| `kind` | `renamed`: a heading has another name on the same page. `moved`: a heading, or a whole page, stands on another page. `gone`: nothing has the text any more. |
| `from` | The old address in the project's section, as the site had it: the path of the page, and the heading behind `#`. Without a heading it is the whole page. |
| `to` | Where it leads now, written in the same way, with or without a heading. A heading that is `gone` can go without `to`, and then leads to the top of its page. With `to`, it leads to what a reader should read instead. |
| `reason` | Why, in one line of at most 300 characters, for whoever reads the list later. No page shows it. |

* **A heading that has not moved needs no entry**, and one for it is refused.
* **A page that is gone** needs an entry without a heading. Each of its headings leads to the same name on the new page. One that is not there, or has to lead somewhere else, needs an entry of its own. If the entry of the page names a heading, a browser goes there from every heading without an entry. The test does not take that for enough: if the old book had the page, each of its headings then needs an entry of its own.
* **The page that prints all chapters** has the headings of all of them, so a heading that leaves a chapter often needs a second entry, from `/print.html#…`.
* **Two headings of the same name** get numbers on that page, in the order of the chapters: `#limits`, `#limits-1`, `#limits-2`. If the first one goes, each of the others moves up by one. The test then asks for an entry for the last one, `#limits-2`, which leads to `#limits-1`. The addresses before it are still on the page, so an entry for them is refused, although each now leads to the section of another chapter, and nothing reports that. The only way to keep them right is to give the headings that stay a name of their own: then the old names are free for entries. In the chapters themselves, other chapters do not count.
* **An entry counts for every address that the section had**: one of the old book, and one that only a documentation release had. The test knows all pages and headings of the old book, in `tests/old-book.json`, and stops at one that is lost without an entry. It has no such list of what a documentation release had beside them, so there the author has to think of the entry.
* **Entries stay.** An entry leads to the place itself and never to an address that is forwarded again. So when a place moves twice, the older entry changes with it.
* **The project's own links have to be looked up by hand.** A link in a chapter to a heading that moved, and a link from a page to such a heading in a chapter, still pass their check, because the old name is on the page. Readers get there by the entry. Only a link to a heading that is gone from a page of the guide is refused, from another page of the guide.

The build refuses, each with one line that names the entry: a field or a kind that is not in this table, a missing reason, an old address that is there twice, a new one with no such page or heading, one that is forwarded again, a loop, an entry for a page or a heading that is still there, and one for a page whose address is that of a file, or below one. An address can only lead to a page of the same section, and not into the Rust reference. It has letters, digits, `_`, `-` and single dots, so it holds no scheme, no host, no `..` and no script. A heading of the guide can have another letter in its address, such as `#größe`. No entry can name that one, neither as the old address nor as the new one, because a browser writes it as `#gr%C3%B6%C3%9Fe` and the script could not compare the two. An entry can lead to the page instead. The list has at most 1,000 entries and 200,000 bytes. `npm run dev` checks everything but the headings, and forwards nothing.

What a reader sees, who comes to an old address of this site:

* **On the same page**, the browser goes to the new heading or to the top, because the page has the old name there. That needs no script.
* **On another page**, a short script goes there at once, and "back" leads to where the reader came from. Without scripts, a browser stays on the old page and shows one line at its top that says where the section is, with a link. Nobody else sees that line.
* **At a page that is gone**, there is a small page that leads on, with or without scripts. Without them, the heading in the address counts for nothing, because only a script can read it.

The script compares what stands behind `#` with the old names on the page, and does nothing else with it. For a name that it does not know, it does nothing, and the browser shows the page from its top. Only the small page of a page that is gone hands an unknown name on, to an address that is written in that page. The new addresses come from the page and never from what stands behind `#`.

The pages at the addresses of the old book are fixed. They lead to the same path here, and from there these entries lead on. With scripts, the heading comes along, and the reader ends at the same place as above. Without scripts, the old page cannot hand the heading on. The reader comes to the top of the page here, or of the new page if that one is gone, and no line says where the section is. `src/moved.mjs` has two entries of its own, for texts of the engine from before it had such a list. They do nothing while the old heading is there, or if the engine's list has an entry for the old or the new one.

### The engine and the library

The engine's pages stand in its `docs/guide/`, and its `docs/site.json` lists them with the chapters. What this repository has below `/engine/` is made from them: `src/pages/engine/reference/[slug].astro` writes the chapters, their contents, the page that prints them all and the Quickstart. The only text of its own there is the few sentences around the Quickstart's example, in `src/reference.mjs`. The engine's old book has the same ones, and `npm test` compares the two. So the build refuses a page in `src/content/docs/` with an address in the section, whether from its folder or from its `slug`: the address would have two sources, or the page would be in no list.

The site adds two things to the text of a page. The layout `start` puts the version above the title, as a link to "Release scope". "Engineering reference" ends with a link to the page that prints all chapters, which only the site has.

`src/Hero.astro` is empty for the layout `start`, because that page brings its own title and picture. The build stops at any other page with the field `hero`, which would lose its title.

Some tests repeat what the engine's pages say, so that the pages and the tests cannot share a mistake. When the pin or `texts` moves, they can need an update: [the README](../README.md#move-the-pin-to-a-new-release) lists them.

The library's pages are written by its own generator into a folder that is not tracked. The build runs it at the pinned commit, and it writes the same kind of list.

## Code that runs in the build

A page runs nothing: it is Markdown, not MDX, so it has no components, imports or expressions. But a build of a section also runs code of its project, and a pull request can change that code:

* **The Rust reference.** Cargo runs the build scripts and macros of the engine's crates and of all that they depend on. Which toolchain and which other programs it starts, the engine says in `rust-toolchain.toml` and `.cargo/config.toml`.
* **Python of the engine, in the build.** `scripts/authority_claims/render.py`, with its `model.py`, writes the lines that test how code in a table is shown.
* **Python of the engine, in the tests.** `scripts/docs/check_integrity.py` starts `stage.py` beside it, which loads `scripts/product_contract/check.py`. They write the chapters as the old book had them, for the comparison. `scripts/docs/forward_book.py` writes the pages that forward the old addresses. It comes from a commit of its own, which `tests/forwarding.mjs` names, because it belongs to no release.
* **The library's generator**, once the library has a section.

`src/processes.mjs` gives these programs the few variables that they need and nothing else. That keeps mistakes out, and is no wall: they run with the rights of the job. So every build of a section follows these rules:

* For a pull request it runs on the plain `pull_request` event, never on `pull_request_target`.
* Its token can only read, and it gets no secrets.
* It has no access to GitHub's cache, neither to read nor to write: `cache-mode: none`, which GitHub [enforces with the token for the cache](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#cache-mode). A job usually can write. On a pull request, that reaches only its own runs, but after a push, on a schedule and by hand it reaches those of the branch.
* It never runs in a job that can write. The job that attaches the built site to a draft release takes the file from the build. The job that publishes takes the approved file from the release. Neither of them builds anything. A person attaches the file today, as [the steps](releases.md#cut-a-release) say, and `publish.yml` publishes it.

`tests/workflows.mjs` holds this for `section.yml`. It has the whole workflow once more, as it was reviewed, and refuses any difference in what it reads: another trigger, permission, action, input, condition or command, and an expression in another place. So a change of the workflow changes the reviewed copy in the same pull request, where a reader sees both. Copies with one mistake each prove that the comparison finds it. The events are the choice of the calling workflow, so `section.yml` itself stops at one such as `pull_request_target`.

The test holds `publish.yml` in the same way, all of it: that it starts only by hand and only on `main`, that a run is a rehearsal by itself, that a real run stops when another branch than `main` could deploy, that the job with the rights for Pages has one step, and that no job builds or installs anything. Not compared are the comments, apart from the version behind each action, and what an action does at its commit. `actions/upload-pages-artifact` calls another action, at a commit that it names itself. What the commands in it do is in `release.mjs` and `src/archive.mjs`, and `tests/release.mjs` tests that. Settings of the repository, such as [the environment for Pages](releases.md#what-the-repository-needs-once), are in no file, so no test sees them.

In `ci.yml` the test compares only some parts with a reviewed copy: the workflow's `env` and `defaults`, the whole jobs `section` and `ci-ok`, and of the jobs `site` and `commands` their own settings and the step `npm run verify` or `npm run commands`, not their other steps. In `package.json` it compares the scripts `verify`, `sources`, `check`, `lint`, `build` and `test`, and refuses `preverify` and `postverify`. A step before `npm run verify` or `npm run commands` that changes `package.json`, `.npmrc`, the path or the environment is not seen. A change of a compared part changes the reviewed copy in the same pull request too. For all of `ci.yml` there are rules, such as no secret, no token and no `continue-on-error`. `publish.yml` is the only workflow that has the token in a variable, and the token can only read there. One job of it can also read what GitHub knows about its workflows and environments, `actions: read`.

GitHub reads a workflow with another parser than the test does. Where the two are known to differ, a line could count for GitHub and be part of a comment here. So `src/yaml.mjs` refuses such a file: one with a carriage return alone, U+0085, U+2028 or U+2029, which end a line for GitHub only, and a few rarer forms that it names. We found them by comparing it with the reader that GitHub publishes. That is no proof that there are no others. The two also compare keys in another way for a few letters, such as `ς` and `σ` or `µ` and `μ`: GitHub calls such a pair the same key and refuses the file, and the check here refuses some pairs that GitHub accepts, so neither lets one key win over another.

## Sections

Each section has its own left column, set for each page by Starlight's route data hook. Starlight's settings know only one column, so `src/sections.mjs` lists the sections, and each is a group in that column. `src/section.ts` finds the section of a page from its address and leaves only the entries of that group. The links to the page before and after stop at the end of a section too. A new section is a new entry in that list.

The search covers the whole site and can be narrowed to a section. Each page names its section for Pagefind's filter, `Section`. The start page is in the search and in no section. The Rust reference has a search of its own.

The start page leads to the three projects and has [the table of versions](#the-table-of-versions). It and the page for a wrong address belong to no section, so they have no left column, and their footer names only the documentation release.

The footer of every page in a section names the version of its section with the release's commit, and the documentation release. If the texts come from a later commit, it says so and names that one too. A printed page has the same in its first line. The header of the Rust reference names the version and the release's commit, and nothing else, because nothing else is in it.

Until there is a documentation release, the footer says `Documentation: not released`, with the commit of this repository. The job that makes a release sets `DOCS_RELEASE=v1`, and the footer says `Documentation: v1`. An empty value or another form stops the build, and so does a trial. `dist/build.json` has the number as `documentation`, and `node release.mjs pack`, which packs the file for a release, refuses a site without it. A build never starts from a changed checkout, so the commit is always the one that the pages come from. `npm run dev` says `local edits based on` in front of it.

The Rust reference is built from the engine's checkout, whose code is that of the release tag even if the texts are from a later commit. It stands under `/engine/api/`.

Design notes are not part of the site. They stay in their project, and a page may link to one as background.

## Checks

* **Here, on each pull request:** all sections at their pins, all tests of the site.
* **In a project, on a pull request that changes its texts:** the project calls the workflow `section.yml` of this repository at a full commit. That workflow fetches its own files at the same commit, takes the texts from the pull request, and builds and tests that section alone.
* **On a local machine:** `section.mjs` does the same. The workflow runs that file too, so both give the same result for the same commit. It reads the commit of this repository from the project's workflow file, so there is only one place to change it.
* **The commands and examples in the engine's texts** are run in the engine, where the build that they need exists already.

### Call it from a project

This job goes into a workflow of the project that runs on `pull_request`:

```yaml
jobs:
  docs-section:
    permissions:
      contents: read
    uses: jscott3201/open-control-docs/.github/workflows/section.yml@<full commit>
    with:
      section: engine
```

* **`uses`** has all 40 characters of the commit. `section.mjs` refuses every other form, two calls at two commits, and a call with a condition such as `if: false`, on this job or on any before it in the chain of `needs`. That finds a mistake, and does not prove that the call runs. It does not see a condition that names a value or a function and is false all the same, such as `github.event_name == 'never'` or `false && always()`, nor one such as `failure()`, nor a matrix without entries, such as `a: []`, one with everything excluded or `fromJSON('[]')`, nor what the workflow's own `on` leaves out.
* **The size of the workflows** in the project. `section.mjs` reads at most 100 files, 200,000 bytes in one and 500,000 in all together. The engine has 10 files with 162 kB, and the largest has 68 kB.
* **The commit is on `main` of this repository.** `section.mjs` checks that on a developer's machine. Nothing checks it on GitHub, where a commit of a branch or even of a fork would run too. So whoever reviews the pull request looks it up. After a merge here, that is the commit on `main` and not the last one of the branch.
* **`permissions`** can be left out if the whole workflow has no more than `contents: read`. The called workflow cannot have more than the caller gives it, and it asks for no more.
* **No `secrets`**, not even `secrets: inherit`.
* **`section`** is the name of the section.
* **`ref`** is for a run that has to build something else than the commit of its event, such as a nightly run on `development` whatever the default branch is. It is the name of a branch, such as `development`, or a commit of 40 characters. A name has letters, digits, `_` and `-`, with single dots and slashes between them, and is only looked up as a branch, never as a tag. Without it, the commit of the event is built, and `github.ref` means the same. On `pull_request` and `push`, `section.yml` refuses every ref but the event's own, because the check would be green for texts that it never read. A dispatch can name another ref than its own: the green check then stands at the head of the dispatched branch for the texts of that other ref, so a caller whose check has to speak for its own head passes its own ref or commit, as the engine does on every event but a schedule. `section.mjs` on your machine does not read this input: it builds the commit that the checkout is at.
* **`pinned`** is for this repository: `ci.yml` calls `section.yml` with it for the texts at the pin, so a change that breaks the workflow fails here first. In a project it would give a green check that never read the project's texts, so `section.yml` refuses it there, and `section.mjs` does too.
* **No `timeout-minutes`** in this job. GitHub [does not allow it](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#supported-keywords-for-jobs-that-call-a-reusable-workflow) in a job that calls a workflow. `section.yml` has its own limit, 20 minutes.
* **The one required check of the project has to wait for this job**, and to fail if it was left out by mistake.
* **The name of the check** is that of the calling job and `build and test the section`, with a slash between them.

GitHub tells a called workflow which repository and commit it comes from, in `job.workflow_repository` and `job.workflow_sha` ([GitHub's documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#job-context)). `section.yml` checks out its own files with them.

On your machine, in a clone of this repository, with the project's checkout at the commit to test:

```sh
node section.mjs engine ../open-control-engine
```

**This runs code of that commit on your machine, with your rights and your home folder**, as [the list above](#code-that-runs-in-the-build) says. So do not run it on a stranger's pull request, unless it is in a container or on a machine that you can throw away. On GitHub, the job has a machine of its own, no secret, and a token that can only read.

It needs what a build of the site needs, and Python 3; [the README](../README.md#build-and-check-the-site) lists it. This clone needs its packages too, from `npm ci`, to read the workflow. A changed or new file in the project's checkout is refused, because the pull request would not have it. The site is fetched at the called commit into `sources/open-control-docs/`, and the project's commit goes into `sources/pull-request/` there. The called commit has to be on `main` of this repository or in the history of your clone. GitHub also gives out the commits of forks under this repository's name, and your machine would run them. With `--here` behind it, the command takes the files of your clone instead, for a change of the site together with a text.

On a pull request, GitHub checks out the merge of the branch with its target. If the target has moved on, the check there sees more than your branch.

The trial in `ci.yml` calls the workflow from this repository, at the pin. So the first pull request of a project that calls it has to show the rest:

* The log of the job names this repository and the called commit where it checks out the site. `job.workflow_repository` and `job.workflow_sha` are only the same as the caller's in the trial.
* The project's checkout is the merge commit of the pull request, and `pinned` is `false` in the inputs that the log lists.
* In a workflow that passes `ref`, the project's checkout names that branch or commit.
* A broken link turns the check red, and with it the required check of the project.
* A pull request from a fork works.
* The project keeps the scripts that [the build runs](#code-that-runs-in-the-build). For the engine those are `check_integrity.py` and `stage.py` in `scripts/docs/`, `scripts/product_contract/check.py`, and `render.py` with `model.py` in `scripts/authority_claims/`.

### Who moves the commit

Nobody but the project moves it, by hand, in a pull request there:

* **With a text that needs something new of the site.** The feature lands here first. Then the project moves the commit in the same pull request as the text.
* **When a check here changes**, such as a new rule for a page, and after a documentation release. Whoever merged the change here opens that pull request in the project. Until then, the project tests its texts by the old rules, and a text that breaks a new one shows up only when the pin moves.

GitHub's Dependabot can do this, but not yet. It [updates the commit of a called workflow](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-version-updates), and it needs a tag for that: [its code](https://github.com/dependabot/dependabot-core/blob/b6ba589ca30383994116ac28643e89a5012f81f6/github_actions/lib/dependabot/github_actions/update_checker.rb) proposes nothing for a repository without a version tag, and this one has none before its first documentation release. After that, Dependabot moves a commit that has no tag to the latest one of the branch, and a commit with a tag to that of the next tag. A project also has to switch on version updates for `github-actions` in `.github/dependabot.yml`. It [waits three days](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown-) after a release before it proposes it, unless `cooldown` says otherwise. A text that needs a new feature still moves the commit itself.

### What is tested where

A pull request in a project can only be held to what is true of any text, or to what this repository can relax first. A test that repeats a sentence of the engine would refuse the pull request that improves it, and the change here could not come first either: the pin still has the old sentence. So those tests stay here, at the pin.

| Check | In a project's pull request | Here, at the pin |
| -- | -- | -- |
| The list, the pages, the chapters, their names, links and HTML, as described above | yes | yes |
| Every link, heading, picture and file of the built section; every address and heading of the old book, also where an entry of `docs/moved.json` leads on | yes | yes |
| Each kind of entry in `docs/moved.json`, followed in a browser with and without scripts | no, the test moves something itself | yes |
| The pages that forward the old addresses, also in a browser | no, they are the same for every text | yes |
| Each chapter compared with its Markdown: headings, tables, code, links; the order of the chapters with that of the engine's old book, in its `scripts/docs/stage.py` | yes | yes |
| Drafts stay off the site and design notes out of the search; code in a table stays text | yes | yes |
| The Rust reference: warnings, features, no private item, its links back to the guide, the checksums in `build.json` | yes | yes |
| Each page in a browser, at five widths and in both themes: nothing too wide, axe, links, no request that leaves the site, version in print | yes, with one chapter and one design note for all | yes |
| Types and style of this repository, and the tests that break something on purpose | no | yes |
| What repeats the engine's pages: commands, sentences, two headings, the digest of the start page | no | yes |
| The release and the content id of the library that the engine's README names, compared with the guide | no | yes |
| Colours, fonts, keyboard, search and its order, reading without scripts, the way from the guide into the Rust reference and back | no | yes |
| The order in which the crates of the Rust reference are built | worked out from Cargo | compared with a reviewed list |
| A release, its tag, its corrected texts, and the file that the site is packed into | no, a pull request has none | yes |

What only the pin is tested for belongs to the site and not to a text, or changes together with this repository. A mistake there cannot reach a reader: nothing is published before the pin moves, and the pull request that moves it runs all of it.

`tests/pull-request.mjs` plants a mistake of each kind in the pinned texts: a link to no file, to no heading and to no page of another section, an unknown name, a file that is not in the list, in it twice or only in it, a path in `{{file: …}}` and `{{include: …}}` that is not there, and an entry of `docs/moved.json` that leads to no page, to no heading or from a heading that is still there. Each has to stop the build with a message that names the file.

## Releases

Documentation releases are numbered `v1`, `v2` and so on. The number says nothing about the projects; the start page and the footer do. The order is fixed, because a published release cannot be changed:

1. Create a draft release and attach the built site and its checksum. A pull request here has the checksum too, so that it can be compared with something outside the release.
2. Download the file from the draft, and restore a test copy of the site from that file alone.
3. The owner looks at the test copy and approves it.
4. Publish the release, merge the pull request with the checksum, and publish the site from the same file.

A correction is a new release. The older ones stay, and each of them can be restored. [Cut, check and restore a documentation release](releases.md) has the full steps, with the commands, and says what is checked.

## Not decided here

* An address of its own for the site. It stays at the address that GitHub gives the repository. If it gets a domain of its own later, GitHub forwards each page of the old address to the same page there, as long as the site stays in this repository. Checked on 26 December 2026 with three public project sites that did this.
