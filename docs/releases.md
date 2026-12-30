# Cut, check and restore a documentation release

A documentation release is a GitHub release of this repository, with the whole built site attached as one file. The public site comes from that file and never from a new build. So what was tested is what readers get, and any release can be put back later.

Releases have the numbers `v1`, `v2` and so on. A published one cannot be changed: a correction is the next number, and the older ones stay.

**Creating a draft, publishing a release and publishing the site each need the owner's approval.**

## What belongs to a release

| Thing | Where | What it is |
| -- | -- | -- |
| `open-control-docs-v1.tar` | attached to the release | The site, with a list of its files |
| `open-control-docs-v1.tar.sha256` | attached to the release | The checksum of the file |
| `releases/v1.sha256` | in this repository, on `main` | The same line. This is the one that counts. |
| The notes | the text of the release | The commits that the site was built from, as in its `build.json`: `revision` is the release of a project, and `texts` the commit with corrected texts |

The tagged commit cannot have the checksum of a file that is built from it, so the checksum comes to `main` afterwards. Each release adds one file in `releases/`, and none of them ever changes. Whoever reviews a pull request that changes one refuses it.

## Cut a release

The example is `v1`.

1. **Build from an empty start.** A clone that was used before can have changes that Git does not show. So take a new one, at the commit of `main` that is to be released:

   ```sh
   git clone https://github.com/jscott3201/open-control-docs docs-v1
   cd docs-v1
   git rev-parse HEAD
   npm ci
   PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
   DOCS_RELEASE=v1 npm run verify
   node release.mjs pack v1 ../v1-packed
   ```

   The last command refuses a site that has no release number, has another one or is from a trial, and a `dist/` that no longer matches its `build.json`. The new folder has the file, its checksum and `notes.md`.
2. **Create the draft.** It names the full commit from step 1. Otherwise GitHub would tag the commit that `main` has on the day of publication.

   ```sh
   gh release create v1 --repo jscott3201/open-control-docs --draft --target <full commit> --title "Documentation v1" \
     --notes-file ../v1-packed/notes.md ../v1-packed/open-control-docs-v1.tar ../v1-packed/open-control-docs-v1.tar.sha256
   ```

3. **Add the checksum**, in a pull request into `main`: copy `open-control-docs-v1.tar.sha256` to `releases/v1.sha256`.
4. **Restore a test copy** from the file that the draft has, in a checkout that has the checksum:

   ```sh
   gh release download v1 --repo jscott3201/open-control-docs --pattern '*.tar' --dir ../v1-draft
   node release.mjs restore v1 ../v1-draft/open-control-docs-v1.tar ../v1-restored
   ```

   Then compare it with the build, in the clone from step 1, and open it in a browser without a server or a network:

   ```sh
   DOCS_RELEASE=v1 node --input-type=module --eval "import { verifyBuild } from './rustdoc.mjs'; verifyBuild('../v1-restored/open-control-docs')"
   node tests/offline.mjs ../v1-restored/open-control-docs
   ```

5. **The owner reads the test copy and approves it.** [Restore a site](#restore-a-site) says how to show it.
6. **Publish the release**, and look at what GitHub made of it. It has to be immutable, and its tag has to name the commit from step 1:

   ```sh
   gh release edit v1 --repo jscott3201/open-control-docs --draft=false
   gh api repos/jscott3201/open-control-docs/releases/tags/v1 --jq '.draft, .immutable'
   git ls-remote https://github.com/jscott3201/open-control-docs refs/tags/v1
   ```

   The answers are `false`, `true` and that commit.
7. **Publish the site**, as follows.

## Publish the site

The workflow [`publish.yml`](../.github/workflows/publish.yml) takes the name of a published release. Start it on `main`, first as a rehearsal, which is what it does unless you say otherwise:

```sh
gh workflow run publish.yml --repo jscott3201/open-control-docs --ref main -f release=v1
gh workflow run publish.yml --repo jscott3201/open-control-docs --ref main -f release=v1 -f rehearsal=false
```

* **The first job** can only read. It asks GitHub whether the release is published and immutable, downloads the file, checks it with the same command as above and unpacks it. It installs no package.
* **The second job** hands what the first one checked to GitHub Pages. It alone has the rights for that, and it does nothing else. In a rehearsal it does not start, and the summary of the run says why.

**To put an older release back**, start the same workflow with its name.

**Which checksum counts.** The workflow reads `releases/` from the commit of `main` at which it was started, and refuses to run on another branch. The tag cannot be used, because its commit is older than the checksum. `main` is where changes are reviewed, takes only commits that passed `CI OK`, and is protected against a rewrite, though an administrator can go around that. To publish another file, somebody would have to replace it in the release and the checksum on `main` too. One of the two alone is refused. An old run that is started again reads its old commit, which is right as well, because no checksum ever changes.

**What stops it before the second job:** a name that is not of the form `v1`, a release without a checksum, a release that does not exist, a draft, a release that is not immutable, a release without the file, and every file that `restore` refuses. GitHub shows no draft to a token that can only read, so for the workflow a draft is a release that does not exist.

### What the repository needs once

These are settings, and only the owner changes them:

* **Immutable releases** are on. They hold only for releases that are published after that.
* **The rule for tags `v*`** lets only administrators create, move or delete one, so an administrator publishes the release. Once a release is immutable, GitHub keeps its tag as it is.
* **GitHub Pages** has "GitHub Actions" as its source. A rehearsal does not need it.
* **The environment `github-pages`** lets only `main` deploy. GitHub sets that when Pages is turned on. Look at it, because a branch can have another `publish.yml`, and this rule is what stops it. The environment can also ask for the owner's approval before the second job starts.

## Restore a site

This needs Git, Node 26, a clone of this repository with `releases/v1.sha256`, and the file. It needs no `npm ci`, builds nothing and uses no network:

```sh
node release.mjs restore v1 open-control-docs-v1.tar ../v1-restored
python3 -m http.server --bind 127.0.0.1 --directory ../v1-restored
```

Then open <http://localhost:8000/open-control-docs/>. Any other server for plain files does it too.

`node release.mjs fetch v1 ../v1-download` downloads the file of a published release in the way of the workflow. A browser does as well.

Without Node, `sha256sum --check` with the line in `releases/v1.sha256` and `tar -xf` give the same files.

## What is checked

`restore` compares the checksum of the whole file with the one in this repository, before it reads anything else. Then it takes the file apart and still trusts nothing in it. It writes into a new folder with a name of its own, and gives it the right name when all is well. After a refusal that folder is gone, and nothing was written anywhere else.

The file is a plain tar file and not compressed. It starts with `files.txt`, a list with the checksum, the size and the path of every file of the site, and the site follows in `open-control-docs/`. The same site always gives the same file: the order, the times, the owners and the rights are fixed. A compressed file would be a fifth of the size, but other versions of Node could write other bytes, and it could unpack into far more than it seems.

Refused are:

* **What is no plain file:** a link of either kind, a device, a pipe, and also a folder. Folders come from the paths.
* **A path of another form.** Between its slashes it has the letters `A` to `Z` in both sizes, digits, `_`, `-` and `.`, and does not start with `-` or `.`. So it cannot lead out of the folder or start at a root or a drive. A name with two forms in Unicode is not possible.
* **Two paths that some machines cannot tell apart:** the same one twice, two that differ only in capital letters, and a file with the name of a folder.
* **A file that is not in the list, or is missing**, and one with another size or checksum than there.
* **A header that is not, byte for byte, the one that `pack` writes**, and anything between the files or behind them.
* **A site whose `build.json` names another documentation release.**
* **Too much:** more than 20,000 files, 30 MB in one, 500 MB together or 4 MB in the list. That is about ten times what the site has today, and half of what [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) takes. The limits stand in `src/archive.mjs`. One piece of 1 MB is in memory at a time, and the list.

`pack` reads its own file in the same way before it is done. `tests/release.mjs` tries each of these refusals, and restores the built site in a process without a network and without other programs.
