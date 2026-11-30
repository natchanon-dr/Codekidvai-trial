import { describe, expect, it } from "vitest";
import {
  EMPTY_DATASET_FILTERS,
  hasActiveDatasetFilters,
  matchesDatasetFilters,
  type FilterableDataset,
} from "@/lib/analysis/dataset-filters";

const ds: FilterableDataset = {
  code: "PAQT0001",
  name: "Pilot Assignment Query Text",
  batch_type: "pilot",
  set_family: "assignment",
  task_type: "sql_text",
};

describe("matchesDatasetFilters", () => {
  it("matches everything when no filter is set", () => {
    expect(matchesDatasetFilters(ds, EMPTY_DATASET_FILTERS)).toBe(true);
  });

  it("searches code and name case-insensitively", () => {
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, search: "paqt" })).toBe(true);
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, search: "ASSIGNMENT query" })).toBe(true);
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, search: "TAQT" })).toBe(false);
  });

  it("filters on batch type, set family and task type exactly", () => {
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, batchType: "pilot" })).toBe(true);
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, batchType: "main" })).toBe(false);
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, setFamily: "exam" })).toBe(false);
    expect(matchesDatasetFilters(ds, { ...EMPTY_DATASET_FILTERS, taskType: "sql_block" })).toBe(false);
  });

  it("never matches a task filter when the dataset has no task type (exam datasets)", () => {
    const exam = { ...ds, task_type: null };
    expect(matchesDatasetFilters(exam, { ...EMPTY_DATASET_FILTERS, taskType: "sql_text" })).toBe(false);
    expect(matchesDatasetFilters(exam, EMPTY_DATASET_FILTERS)).toBe(true);
  });

  it("requires every active filter to match", () => {
    const f = { search: "PAQT", batchType: "pilot", setFamily: "assignment", taskType: "sql_text" };
    expect(matchesDatasetFilters(ds, f)).toBe(true);
    expect(matchesDatasetFilters(ds, { ...f, setFamily: "lab" })).toBe(false);
  });
});

describe("hasActiveDatasetFilters", () => {
  it("is false only when all filters are empty", () => {
    expect(hasActiveDatasetFilters(EMPTY_DATASET_FILTERS)).toBe(false);
    expect(hasActiveDatasetFilters({ ...EMPTY_DATASET_FILTERS, taskType: "er_diagram" })).toBe(true);
  });
});
