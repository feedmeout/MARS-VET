# MARS-VET

Rules for every Claude session in this repository.

## Commits are the owner's only

- Make every commit as Athanasios Christopoulos
  <60924792+feedmeout@users.noreply.github.com>. Set this once in your clone
  with `git config user.name "Athanasios Christopoulos"` and
  `git config user.email "60924792+feedmeout@users.noreply.github.com"`.
- Add no `Co-Authored-By` line and no Claude line to commits or pull requests.
- Main takes changes only through pull requests, and the `authors` check
  refuses a pull request with any other commit author or any co-author line.
  If it fails, make the commits again in the owner's name on a new branch and
  open a new pull request. Never force-push.

## This repository is public

- Never push a branch from the old private repository
  (feedmeout/AR_STORYTELLING) or from a clone of it. Its history holds
  research files and personal data, and a pushed branch brings all of that
  history with it. To bring work across, apply its changes to a new branch
  made from this repository's main and commit them fresh.
- Commit no personal data, such as real names or e-mail addresses of students,
  teachers or participants, and no research exports.
- Keep the README to the description, the links to the Student App, the
  Teacher Hub and the Demo, and the licence. Add no other links to it.
- The internal docs (known limitations, the security model, the research
  archive, project management, the evaluation walkthrough and the PX study
  folder) are kept outside this repository, with the owner. Code comments may
  still name them. Add no research, study or internal planning documents here.
