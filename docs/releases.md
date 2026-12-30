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

The example is `v1`. All commands run in the clone from step 1.

1. **Build from an empty start**, at the commit of `main` that is to be released:

   ```sh
   git clone https://github.com/jscott3201/open-control-docs docs-v1
   cd docs-v1
   git rev-parse HEAD
   npm ci
   PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
   DOCS_RELEASE=v1 npm run verify
   node release.mjs pack v1 ../v1-packed
   ```

   **Take a new clone, and never one that was used before.** That is an instruction, and no command checks it. When `verify` and `pack` run, `node_modules/` and `sources/` have to be there, so neither can tell whether they were there before. A check can only stand in front of `npm ci`, in a job that builds releases, and there is none yet. Git makes a clone only in a new or empty folder.

   `pack` refuses a site that is from a trial or from a pull request, has no release number or has another one, and a `dist/` that no longer matches its `build.json`. It also refuses a checkout, here or in `sources/`, in which Git was told not to look at a file (`--assume-unchanged`, `--skip-worktree`), because a change of that file shows nowhere. The new folder has the file, its checksum and `notes.md`.
2. **Create the draft.** It names the full commit from step 1. Otherwise GitHub would tag the commit that `main` has on the day of publication.

   ```sh
   gh release create v1 --repo jscott3201/open-control-docs --draft --target <full commit> --title "Documentation v1" \
     --notes-file ../v1-packed/notes.md ../v1-packed/open-control-docs-v1.tar ../v1-packed/open-control-docs-v1.tar.sha256
   ```

3. **Open a pull request with the checksum, and do not merge it yet.** `main` gets the checksum only of a release that is published.

   ```sh
   git switch -c release/v1-checksum
   mkdir -p releases
   cp ../v1-packed/open-control-docs-v1.tar.sha256 releases/v1.sha256
   git add releases/v1.sha256
   git commit -m "docs(release): record the checksum of v1"
   git push -u origin release/v1-checksum
   gh pr create --repo jscott3201/open-control-docs --base main --fill
   ```

4. **Restore a test copy** from the file that the draft has. The clone is on the branch of the pull request, so `restore` takes the checksum from there:

   ```sh
   gh release download v1 --repo jscott3201/open-control-docs --pattern '*.tar' --dir ../v1-draft
   node release.mjs restore v1 ../v1-draft/open-control-docs-v1.tar ../v1-restored
   ```

   Then compare it with the build, back at the commit that it was built from, and open it in a browser without a server or a network:

   ```sh
   git switch --detach <full commit>
   DOCS_RELEASE=v1 node --input-type=module --eval "import { verifyBuild } from './rustdoc.mjs'; verifyBuild('../v1-restored/open-control-docs')"
   node tests/offline.mjs ../v1-restored/open-control-docs
   ```

5. **The owner reads the test copy and approves it.** [Restore a site](#restore-a-site) says how to show it.
6. **Publish the release**, and look at what GitHub made of it. It has to be immutable, and its tag has to name the commit from step 1:

   ```sh
   gh release edit v1 --repo jscott3201/open-control-docs --draft=false
   gh api repos/jscott3201/open-control-docs/releases/tags/v1 --jq '.draft, .prerelease, .immutable'
   git ls-remote https://github.com/jscott3201/open-control-docs refs/tags/v1
   ```

   The answers are `false`, `false`, `true` and that commit.
7. **Merge the pull request with the checksum.** Until then, no run can publish the release.
8. **Publish the site**, as follows.

**If the owner does not approve,** delete the draft, close the pull request and start again at step 1, with new folders. The number is used again: nothing was published, a draft has no tag, and `main` has no checksum of it.

```sh
gh release delete v1 --repo jscott3201/open-control-docs
gh pr close release/v1-checksum --repo jscott3201/open-control-docs --delete-branch
```

**If something is wrong after step 6,** the number is used up. That is the case when one of the answers of step 6 is another one, and when the copy is rejected after all. Close the pull request with the checksum and do not merge it: `main` then never has the checksum, so no run can publish that release. Leave the release as it is, and start again at step 1 with the next number. GitHub's documentation says that the tag of an immutable release cannot be used again, also after the release is deleted.

```sh
gh pr close release/v1-checksum --repo jscott3201/open-control-docs --delete-branch
```

## Publish the site

The workflow [`publish.yml`](../.github/workflows/publish.yml) takes the name of a published release. Start it on `main`, first as a rehearsal, which is what it does unless you say otherwise:

```sh
gh workflow run publish.yml --repo jscott3201/open-control-docs --ref main -f release=v1
gh workflow run publish.yml --repo jscott3201/open-control-docs --ref main -f release=v1 -f rehearsal=false
```

* **The first job** can only read. For a real run, it asks GitHub first whether [only `main` can deploy](#what-the-repository-needs-once). It asks whether the release is published and immutable, downloads the file, and checks and unpacks it with the same command as above. Then it compares the commit that `build.json` names with the tag of the release. It installs no package.
* **The second job** hands what the first one checked to GitHub Pages. It alone has the rights for that, and it does nothing else. In a rehearsal it does not start, and the summary of the run says why.

**To put an older release back**, start the same workflow with its name.

**To publish once more, always start a new run, and never use "Re-run".** Each attempt of a run adds its site to the same run, under the name `github-pages`, and the action that deploys stops when it finds two of them. We read this in the source of `actions/deploy-pages` at the commit that the workflow names, and have not seen it happen.

**Compare what is public** with the restored copy. GitHub can show the site from before for some minutes.

```sh
curl -fsS https://jscott3201.github.io/open-control-docs/build.json | cmp - ../v1-restored/open-control-docs/build.json && echo "the same site"
```

`build.json` has the commits and the checksums that were recorded when the site was built, so another release has another one. This does not look at each public page.

**Which checksum counts.** The workflow reads `releases/` from the commit of `main` at which it was started, and refuses to run on another branch. The tag cannot be used, because its commit is older than the checksum. The ruleset of `main` lets in only commits that passed `CI OK`, and refuses its deletion and a force push. An administrator can go around that. It does not ask for a pull request: that a change is reviewed there is our habit, and GitHub does not hold it. To publish another file, somebody would have to replace it in the release and the checksum on `main` too. One of the two alone is refused.

**What stops it before the second job:**

* a name that is not of the form `v1`, or a release without a checksum on `main`
* a release that does not exist. GitHub shows no draft to a token that can only read, so for the workflow a draft is one of these.
* a prerelease, because a documentation release is never one, and a release that is not immutable or does not have the file
* every file that `restore` refuses
* a tag that does not name the commit that the site was built from
* in a real run, an environment that another branch than `main` could deploy to

### What the repository needs once

These are settings, and only an administrator changes them, after the owner's approval:

* **Immutable releases** are on. They hold only for releases that are published after that.
* **The rule for tags `v*`** lets only administrators create, move or delete one, so an administrator publishes the release. Once a release is immutable, GitHub keeps its tag as it is.
* **The environment `github-pages` lets only `main` deploy.** Make it by hand, before GitHub Pages is turned on: in the settings of the repository, under "Environments", add `github-pages`, choose "Selected branches and tags" and add one rule, for the branch `main`. GitHub [recommends this rule](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and does not promise to make it. An environment that a workflow names before it exists [has no rule at all](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). Then another branch could deploy, with a `publish.yml` of its own. These commands only read:

  ```sh
  gh api repos/jscott3201/open-control-docs/environments/github-pages --jq .deployment_branch_policy.custom_branch_policies
  gh api repos/jscott3201/open-control-docs/environments/github-pages/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
  ```

  The answers are `true`, and the one line `branch main`. `node release.mjs protection` asks the same, and the first job runs it before a real run. That keeps us from publishing without the rule. It does not stop another branch, which only the rule does. GitHub's list of rights names `actions: read` for this question, so the first job has that right too. No run has tried it yet.

  The environment can also ask for the owner's approval before the second job starts.
* **GitHub Pages** has "GitHub Actions" as its source. A rehearsal does not need it.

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

`restore` compares the checksum of the whole file with the one in this repository, before it reads anything else. Then it takes the file apart and still trusts nothing in it. It writes into a new folder with a name of its own, `v1-restored-` and six more characters in the example, and gives it the right name when all is well. It deletes that folder after a refusal, and nothing was written anywhere else. Only if the program itself is ended from outside does the folder stay. Then delete it.

The file is a plain tar file and not compressed. It starts with `files.txt`, a list with the checksum, the size and the path of every file of the site, and the site follows in `open-control-docs/`. The list has the order of the paths, and the files have the order of the list. So the same site always gives the same file, and no other file is accepted for it: the times, the owners and the rights are fixed too. A compressed file would be a fifth of the size, but other versions of Node could write other bytes, and it could unpack into far more than it seems.

Refused are:

* **What is no plain file:** a link of either kind, a device, a pipe, and also a folder. Folders come from the paths.
* **A path of another form.** Between its slashes it has the letters `A` to `Z` in both sizes, digits, `_`, `-` and `.`, and does not start with `-` or `.`. It has at most 256 characters. So it cannot lead out of the folder or start at a root or a drive. A name with two forms in Unicode is not possible.
* **Two paths that some machines cannot tell apart:** the same one twice, two that differ only in capital letters, and a file with the name of a folder.
* **A file that is not in the list, is missing or stands in another place than there**, and one with another size or checksum.
* **A header that is not, byte for byte, the one that `pack` writes**, and anything between the files or behind them.
* **A site whose `build.json` names another documentation release.**
* **Too much:** more than 20,000 files, 5,000 folders, 30 MB in one file, 500 MB together or 4 MB in the list. That is about ten times what the site has today, and half of what [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) takes. The limits stand in `src/archive.mjs`. The files go through memory in pieces of 1 MB. The list is there as a whole, and what is made of it grows with its size only: the worst list that we could make within the limits took 0.3 seconds, and 260 MB for the whole program.

`pack` reads its own file in the same way before it is done. `tests/release.mjs` tries each of these refusals, and restores the built site in a process without a network and without other programs.
