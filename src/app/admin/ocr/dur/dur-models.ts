export type DurJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface DurJobSubmitResponse {
  job_id: string;
  status: DurJobStatus;
  message: string;
}

export type DurGrantType = 'tied' | 'untied';

export interface DurExpectedFields {
  ulb_name: string | null;
  financial_year: string | null;
  grant_type: DurGrantType | null;
}

export interface DurExtraction {
  state_name: string | null;
  ulb_name: string | null;
  financial_year: string | null;
  grant_financial_year: string | null;
  grant_type: DurGrantType | null;
  is_dur_format: boolean | null;
  format_issues: string[];
  signature_present: boolean | null;
  seal_present: boolean | null;
  /** ULB name read from the seal; a different ULB from `ulb_name` fails the ULB check. */
  seal_ulb_name?: string | null;
  /** Financial summary row 3, "Expenditure incurred during the previous year". Absent on results from before TS-1479. */
  expenditure_incurred?: number | null;
  /** Component / activity rows (tied: Section A row 5; untied: Section B). */
  component_rows?: { name: string | null; amount: number | null }[];
  /** Project details rows (tied: Section B; untied: Section C). */
  project_rows?: { project_name: string | null }[];
  extraction_notes: string | null;
}

export interface DurChecks {
  ulb_name_match: boolean | null;
  financial_year_match: boolean | null;
  grant_type_match: boolean | null;
  format_valid: boolean | null;
  signature_present: boolean | null;
  seal_present: boolean | null;
  /** Row 3 expenditure agrees with the component and project sections. null = not checked
   *  (document isn't a valid DUR); absent on results from before TS-1479. */
  expenditure_details_consistent?: boolean | null;
  overall_valid: boolean;
}

export interface DurValidationResult {
  filename: string;
  doc_id: string;
  model: string;
  processing_time_seconds: number;
  expected: DurExpectedFields | null;
  extraction: DurExtraction;
  checks: DurChecks;
  failed_checks: string[];
  usage_metadata: Record<string, unknown> | null;
  total_tokens: number | null;
}

export interface DurJobStatusResponse {
  job_id: string;
  status: DurJobStatus;
  filename: string;
  model: string;
  expected: DurExpectedFields | null;
  progress_step: string | null;
  error_message: string | null;
  checks: DurChecks | null;
  total_tokens?: number | null;
  price_inr?: number | null;
  created_at: string | null;
  updated_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  message: string;
}

export interface DurJobResultResponse {
  job_id: string;
  status: DurJobStatus;
  filename: string;
  expected: DurExpectedFields | null;
  progress_step: string | null;
  error_message: string | null;
  created_at: string | null;
  updated_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  result: DurValidationResult | null;
  price_inr?: number | null;
  message: string;
}

export interface DurJobListResponse {
  jobs: DurJobStatusResponse[];
  total: number;
  skip: number;
  limit: number;
  total_pages: number;
}

export interface DurJobTracker {
  jobId: string;
  filename: string;
  status: DurJobStatus;
  message: string;
  progressStep: string | null;
  result: DurValidationResult | null;
  showResult: boolean;
  showRaw: boolean;
  rawResult: DurJobResultResponse | null;
}
