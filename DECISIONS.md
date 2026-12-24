# Decisions (project-starter)

Technical decisions taken alone by a builder session, with the alternatives, so a reviewer reads decisions rather
than diffs.

## 2026-11-20: design-lint's phone check loads its own page at 390x844

- **Chosen:** the «Mobile skim» in `scripts/design-lint.mjs` opens a fresh page in the same browser context, sets
  390x844 before it loads, and gives it the desktop page's `networkidle` load and scroll. The off-origin route abort
  and `reducedMotion` stay on the context. `scripts/design-lint-mobile.test.mjs` reads the script and holds that shape.
- **Why:** the old check resized the loaded 1440 px page and measured in the same instant, before the layout had
  settled. On the self-hosted runner's Linux Chromium, mitchind's start page read its CTA at 1008 px in one run and
  491 px in the next: its staging runs 44673855920, 44674290425 and 44685555000 failed `mobile-cta-fold` on unchanged
  code (old script 4 of 7 FAIL, new 5 of 5 PASS against one build). Products copy this script, and from 26.11.2026 the
  step blocks their staging deploys.
- **Rejected:** a fixed wait after the resize (a guess, on a busy laptop runner); a ceiling or `skipGates` per product
  (the pages are fine, the measurement was wrong); a browser test in `guards.yml`, which has no Chromium.
- **Same change:** predivo-ch/mitchind#245, predivo-ch/ChannelMover#231, predivo-ch/ReplyFlow#173. Board row
  `design-lint-blocks-staging-deploys-from-2026-11-26`.

## 2026-12-03 The design-review rubric score blocks the merge (board design-review-score-becomes-a-gate-from-2026-12-03)
The reviewer agents' rubric (design quality, originality, craft, function; pass mark 14/20, no criterion below 3)
switched from advice to blocking on the planned date: a FAIL is a BLOCK verdict and the change does not merge until
it is re-scored to a PASS. Chosen although the two-week advice period produced no scored review to calibrate
against: a search of the laptop's session transcripts, every pull request in the six product repos, the shared
records and the board evidence since 20.11 found 0 rubric scores. The plan's only reason to recalibrate first (a
FAIL on work Roger accepted) therefore never arose. Alternative not taken: keep it advice-only until a number of real
scores exist. Pass mark and criteria unchanged; the gate lives in the agent's verdict, no CI step was added (an AI
step in CI is Roger's decision). Technical.

## 2026-12-24 The staged deploy template carries spare machines for its staging tests
The web host does not answer some of GitHub's own machines since 17.12, while the next one connects at once. BoatBuddy's
nightly went red for it on 19.12, 23.12 and 24.12 with the site up. Chosen: `deploy-supabase-staged.yml.template` gets
two spare jobs with the same steps as `e2e-staging` (one YAML anchor). They run only on a push, only from one of
GitHub's own machines (with `RUNNER_LABEL` set the next job could land on the machine that failed), and only when all six
tries got no HTTP answer; the last one still goes red. A release behaves exactly as before. BoatBuddy's deploy.yml has
the same jobs on its nightly run (Predivo-GmbH/BoatBuddy#67). Alternatives: tie them to a `schedule:` run here as well
(the delivery check forbids a scheduled deploy workflow, and such a run would deploy staging); keep it in BoatBuddy only
(against the rule that deploy configuration comes from this template); a workflow that re-runs from outside (it can push
a waiting deploy out of its queue). Technical.
