# Target & Prediction-Unit Contract (M5.32 P0 #4)

Status: **D1–D7 APPROVED by the researcher on 2026-12-28 — not implemented yet.**
The approved choices are in §4 and §6; §3 keeps the options that were considered.
This document changes no code, labels, splits or artifacts.

Governing references: Master Project Scope §13–15, §17–19, §49, §68;
`notebooks/PHASE4_RESEARCH_CONTRACT_v1.md` (approved 2026-07-15);
`notebooks/PHASE4_PROXY_LABEL_LIMITATIONS.md`.

## 0. Why this decision blocks the next milestones

The five Analysis paths cannot be compared until every model predicts the
same thing, for the same unit, from the same split. Today they don't (§1).
LR/RF retraining, SVM/XGBoost, BSSI Features/BSSM and the five-result
Assessment comparison all depend on the answers in §3. Per Scope §15 this
must be decided explicitly, not mapped silently in code.

## 1. Current state (verified 2026-11-30)

| Source | Target | Unit | Label source | Evidence |
|---|---|---|---|---|
| TAG (Final Result) | Correct / Incorrect (`trn_submissions.is_passed`) | submission (summarised per learner) | real recorded outcome | `app/api/researcher/final-result-analysis/route.ts` |
| Phase 4 frozen LR / RF / TAG-LR / LSTM / GRU | `at_risk` (proxy: learner never had a correct attempt) | sequence | `proxy_behavioral`, `pilot_only` | `PHASE4_PROXY_LABEL_LIMITATIONS.md` §1 |
| PR #19 LR / RF / LSTM / GRU (not merged) | Success / At-risk from submission pass rate | learner (n = 25) | derived from correctness | M5.32 audit §K |
| Label export / Teacher Review | `at_risk = total_2c3l_score < 65` | learner × batch | 2C3L (teacher-reviewed when available) | `app/api/researcher/teacher-review/route.ts`, `app/api/admin/export-dataset/route.ts` (the researcher label-export route was removed in PR #23) |
| SVM / XGBoost / BSSM | not defined | — | — | — |

So there are four targets on three different units. The approved Phase 4 contract
already defines the intended target (2C3L < 65, learner × batch, cutoff at the
first final submission on the last task), but no live model uses it.

**Live data today:**
- 107 submissions from 26 participants, across 29 learner × batch records.
- 0 submissions are teacher-reviewed (`review_status` is `submitted` on all of them).
- 1 learner × batch record has all five 2C3L criteria scored.
- Task types: `sql_text` 69, `er_diagram` 1, `stored_procedure` 1, `sql_block` 1.

**2C3L weighting check:** the stored per-criterion maxima are 3 / 2 / 2 / 1.5 / 1.5.
That equals the contract's weights (0.30 / 0.20 / 0.20 / 0.15 / 0.15), so
`Σscore / Σmax` in the label routes and Assessment matches the contract formula.

## 2. Constraints any option must respect

- 2C3L may build the **label**. It must not enter `X` (Scope §14).
- No feature may use events at or after `cutoff_timestamp` (Phase 4 contract §3).
- Preprocessors are fitted on training data only, and the split is at participant
  level with no participant overlap (Scope §49).
- 60 participants in total (30 experimental / 30 control), not 60 per task (Scope §17).
- TAG must not depend on any Behavioral / Sequential / Semantic / BSSI feature (Scope §6.1).
- Pilot validity flags stay in place until the label gate is genuinely met (Scope §18).

## 3. Decisions

### D1 — Primary prediction target

| Option | Definition | For | Against |
|---|---|---|---|
| **A (recommended)** | `at_risk = 1` when the validated 2C3L total < 65 | Already approved in the Phase 4 contract and Draft-06. It uses the Ground-Truth lane as designed (Scope §68). It measures more than final correctness. | Needs teacher-reviewed labels, and none exist yet. C1 Correctness carries 30% of the weight, so correctness-derived features stay partly circular (see D5). |
| B | Correct / Incorrect final answer (`is_passed`) | A label exists for every submission today. | TAG *is* this label, so the "baseline" scores 100% by definition. It drops 2C3L as ground truth and contradicts the approved contract. |
| C | Two tiers: A as primary, B as a secondary task | Lets TAG be compared on its own target. | Doubles the experiments and the reporting. B still has the TAG-is-the-label problem. |

### D2 — Prediction unit

| Option | For | Against |
|---|---|---|
| **learner × batch (recommended)** | Already in the contract. Matches the existing label routes. One label per learner per batch. | A learner in several batches gives correlated records, so the split must group by participant (D6). |
| learner | Simplest. One record per participant. | n ≤ 60, very small. Hides differences between batches. |
| learner × task | More records. | 2C3L labels are aggregated per learner × batch; per-task labels would need a new labelling rule. |
| sequence / session (Phase 4 frozen) | Matches the frozen artifacts. | Several records per learner inflate n and leak learner identity. The label is not defined at this grain. |

Sequential models (LSTM / GRU) would consume the learner's event sequence for
the whole batch up to the cutoff, giving one prediction per learner × batch, not one per session.

### D3 — How TAG enters the comparison

TAG grades final answers. It produces Correct / Incorrect per submission, not `at_risk`.

| Option | Meaning | Note |
|---|---|---|
| **(i) Explicit rule mapping (recommended, needs approval of the rule)** | `TAG_at_risk = 1` when the learner's pass rate in the batch is below a threshold to be approved (for example, < 65% of graded tasks passed). TAG then becomes a rule-based baseline on the D1 target. | Report the rule in Chapter 3. The threshold is a methodology choice, not a code default. |
| (ii) Coverage comparison only | TAG is shown side by side but is not scored on `at_risk` metrics. | Honest but weaker. Comparing TAG with the models becomes descriptive only. |

Caveat for either option: TAG uses the **final** answers. The models only see
events **before** the cutoff (the first final submission on the last task). So the
comparison is "final-answer grading vs. early, process-based prediction". It is not
a like-for-like accuracy race, and the thesis text should say so.

### D4 — When a label counts as validated

- **Current behaviour:** `teacher-review/route.ts` marks a learner × batch as `teacher_reviewed`
  when *one* submission is reviewed.
- **Recommended:** every submission in the learner × batch has `review_status = completed`,
  and all five criteria are present.
- Keep the Phase 4 contract's priority table (§5). Auto-scored C2–L3 stay
  `auto_scored_invalid`, because keyword matching cannot measure them.

### D5 — Feature leakage and circularity policy

- Exclude anything at or after the cutoff (already in the contract).
- Exclude the 2C3L criterion scores and any rubric-derived value from `X`.
- Correctness signals *before* the cutoff (`correct_attempts`, `attempt_success_rate`,
  `sql_success` tokens) are legitimate process evidence, but they overlap with C1
  (30% of the label). **Recommended:** keep them in the primary run, and **report an
  ablation without them** for every model family, so circularity can be checked rather
  than assumed.
- Semantic: no AST-to-reference similarity in `X` without the same ablation (it
  approximates correctness, M5.32 §K).

### D6 — Split and evaluation

- With at most 60 participants, a single 80/20 split leaves about 12 test learners,
  which is too few to estimate AUC reliably.
- **Recommended:** stratified participant-grouped k-fold (k = 5), repeated with
  several seeds, with preprocessors fitted inside each fold.
- Metrics: ROC-AUC, PR-AUC, F1, balanced accuracy, confusion matrix, calibration.
- Comparing AUCs: use **DeLong's test** (or a paired bootstrap), not McNemar's.
  McNemar compares paired classification errors. Hypothesis H2 currently says
  McNemar, so the hypothesis text would change.

### D7 — Experimental / control groups

- **Correction (2026-12-28):** the first draft said the schema records no group
  assignment. It does have columns for it: `trn_experiment_participants.participant_group`
  and `.assigned_condition` (migration 002). They are almost unused, so the 30/30
  split still cannot be verified from data.
- `assigned_condition` is documented as task order (`text_first` / `block_first`,
  `docs/data_dictionary.md`), so it should not also carry experimental / control.
- **Approved:** pool both groups for training and use the group only to stratify folds.
- **Proposed, not yet approved:** store the group in `participant_group` as
  `experimental` / `control`. No new column is needed, but writing the values is a
  data change that needs its own approval.

## 4. Approved contract

```
target              = at_risk = 1 if validated total_2c3l_score < 65 else 0
prediction_unit     = learner × batch
observation_window  = first event .. cutoff_timestamp (first final submission on last task)
label_validated     = all submissions reviewed AND all five criteria present
X                   = pre-cutoff features only; no 2C3L / rubric values
ablation            = every model family also without correctness-derived features
TAG                 = TAG_at_risk = 1 if passed / graded tasks in the batch < 0.65 else 0,
                      and always reported as final-answer grading, not prediction
split               = participant-grouped stratified 5-fold, repeated seeds,
                      folds stratified by label and experimental / control group
groups              = pooled for training; group is not a feature or a factor
AUC comparison      = DeLong / paired bootstrap
models              = LR, RF | LSTM, GRU | SVM, XGBoost | BSSM — all on this contract
```

Notes:
- The split replaces the Phase 4 contract §9 (single `GroupShuffleSplit` 80/20
  hold-out) for new Phase 5 runs only. Frozen Phase 4 artifacts keep their split.
- The 65% TAG threshold is a methodology choice and needs a justification in Chapter 3.
- With at most 60 participants, stratifying by label and group together may leave
  very small cells. Check the counts before fixing the folds.

## 5. What changes after approval (not done yet)

1. Version this as `PHASE5_TARGET_CONTRACT_v1.md` (or v2 of the Phase 4 contract).
2. Tighten the review gate in `teacher-review/route.ts` (D4), and check `export-dataset/route.ts`. Small code change plus tests.
3. Add a shared typed label/split contract in `lib/` that every model pipeline reads.
4. Retrain LR / RF under the contract (Milestone 4), then define `X_semantic` (Milestone 6).
5. Update hypothesis H2's test (McNemar → DeLong), with approval. Thesis text is not touched.
6. Assessment Analysis: five-result comparison on this target (Milestone 13).

## 6. Decision record (researcher, 2026-12-28)

- [x] D1: at-risk = validated 2C3L total < 65.
- [x] D2: learner × batch.
- [x] D3: TAG by explicit rule, at-risk when pass rate < 65% of graded tasks in the batch.
- [x] D4: validated only when all submissions are reviewed and all five criteria are scored.
- [x] D5: keep pre-cutoff correctness features, with a mandatory ablation without them.
- [x] D6: participant-grouped stratified 5-fold with repeated seeds; DeLong for AUC.
- [x] D7: pool both groups; use the group only for stratification.

Still needs separate approval: changing H2's test (McNemar → DeLong), writing
`participant_group` values, and each implementation step in §5.
