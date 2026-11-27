// ---------------------------------------------------------------------------
// Shared dataset filter contract for the researcher Analysis pages
// (Final Result / Behavioral / Sequential). One definition so every Analysis
// path filters the same mst_datasets catalog the same way (Master Scope §24–26).
//
// Filter values are passed through verbatim — this module does not decide the
// batch_type vocabulary (pilot/main/practice vs main/trial/pilot is an open
// decision, see M5.32 audit §E-4).
// ---------------------------------------------------------------------------

export type DatasetFilters = {
  search: string;
  batchType: string;
  setFamily: string;
  taskType: string;
};

/** Minimal dataset shape the shared filters need. */
export type FilterableDataset = {
  code: string;
  name: string;
  batch_type: string;
  set_family: string;
  task_type: string | null;
};

export const EMPTY_DATASET_FILTERS: DatasetFilters = {
  search: "",
  batchType: "",
  setFamily: "",
  taskType: "",
};

/** Task types offered in the Task filter, in display order. */
export const DATASET_TASK_TYPES_IN_SCOPE = ["sql_text", "stored_procedure", "sql_block", "er_diagram"] as const;

export const DATASET_TASK_LABEL: Record<string, string> = {
  sql_text: "SQL Query",
  sql_block: "Query Block",
  stored_procedure: "Stored Procedure",
  er_diagram: "ER Diagram",
};

export function hasActiveDatasetFilters(filters: DatasetFilters): boolean {
  return Boolean(filters.search || filters.batchType || filters.setFamily || filters.taskType);
}

export function matchesDatasetFilters(dataset: FilterableDataset, filters: DatasetFilters): boolean {
  if (filters.search) {
    const q = filters.search.toLowerCase();
    if (!dataset.code.toLowerCase().includes(q) && !dataset.name.toLowerCase().includes(q)) return false;
  }
  if (filters.batchType && dataset.batch_type !== filters.batchType) return false;
  if (filters.setFamily && dataset.set_family !== filters.setFamily) return false;
  if (filters.taskType && dataset.task_type !== filters.taskType) return false;
  return true;
}
