# How the site is built

**Status:** design, agreed on 26 December 2026. The parts are built one after another; [open-control-engine#1364](https://github.com/jscott3201/open-control-engine/issues/1364) tracks them.

`open-control-docs` builds one documentation site for three projects: the engine, the library and the ontology. This page says how a text gets from its project to the site, and who checks what. The decisions behind it are on [open-control-engine#1119](https://github.com/jscott3201/open-control-engine/issues/1119).

## What lives where

| Thing | Home |
| -- | -- |
| The texts of a section, their order, and the names of their groups | the project itself |
| Look, header, footer, search, start page, the guide across all three, glossary | here |
| Which version of each project the site shows | here, in `pins.json` |
| Built site, checksum, release | here |
| Forwarding pages for an old address | the project that had the address |

A change of code and of its text stays one pull request in the project. Nothing is written twice.

## Pins

`pins.json` names, for each project, a release tag and a commit. The commit is the tag's own, or one that adds documentation to it and nothing else. The build fetches exactly these commits, checks that each checkout is clean, and refuses a commit that changes any other path. The list of paths that count as documentation stands here, once for each project.

A correction to the texts of a released version is a branch in the project that starts at the tag. The pin then names its last commit. The branch stays, so that the commit can always be fetched.

The table of versions on the start page is written from `pins.json` and from the pins that the releases themselves carry. If the library's own pin of the engine names another version than ours, the table says so.

## What a project hands over

A file `docs/site.json` in the project lists its pages in order, with their groups. A page is plain Markdown. It can use a small, fixed set of names, which the build replaces before it renders:

* `{{version}}`, `{{tag}}`, `{{commit}}`: the project's own, or another project's with its name in front
* `{{file: path}}`: a link to a file at the pinned commit
* `{{include: path}}`: the content of a file at the pinned commit, as a code block

An unknown name, a missing file or a page that is not in the list stops the build. A page contains no code that runs in the build, so a pull request in a project cannot run anything here.

The library's pages are written by its own generator into a folder that is not tracked. The build runs it at the pinned commit, and it writes the same kind of list.

## Sections

Each section has its own left column, set for each page by Starlight's route data hook. The search covers the whole site and can be narrowed to a section. Every page names the version of its section, and the footer names the documentation release.

The Rust reference is built from the engine's tag, never from a documentation commit, and stands under `/engine/api/`.

Design notes are not part of the site. They stay in their project, and a page may link to one as background.

## Checks

* **Here, on each pull request:** all sections at their pins, all tests of the site.
* **In a project, on a pull request that changes its texts:** the project calls the workflow `section.yml` of this repository at a full commit. That workflow fetches its own files at the same commit, takes the texts from the pull request, and builds and tests that section alone. A link into another section is checked against the list of addresses of the pinned version.
* **On a local machine:** one script does the same. It reads the commit from the project's workflow file, so there is only one place to change it.
* **The commands and examples in the engine's texts** are run in the engine, where the build that they need exists already.

A text that needs a new feature of the site takes two steps: the feature lands here, then the project moves its commit together with the text.

## Releases

Documentation releases are numbered `v1`, `v2` and so on. The number says nothing about the projects; the start page and the footer do. The order is fixed, because a published release cannot be changed:

1. Create a draft release and attach the built site and its checksum.
2. Download the file from the draft, and restore a test copy of the site from that file alone.
3. The owner looks at the test copy and approves it.
4. Publish the release, and publish the site from the same file.

A correction is a new release. The older ones stay, and each of them can be restored. The full steps come with [open-control-engine#1362](https://github.com/jscott3201/open-control-engine/issues/1362).

## Not decided here

* An address of its own for the site. It stays at the address that GitHub gives the repository. A later change of address needs forwarding once more.
