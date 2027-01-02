export type DigitizationStatus = 'queued' | 'processing' | 'completed' | 'failed';

/** 'legacy' only appears on jobs backfilled from the old flow; it cannot be chosen for a run */
export type DigitizationOcrEngine = 'textract' | 'sarvam' | 'gemini' | 'legacy';

export interface DigitizationRedigitizeOptions {
  ocr_engine: DigitizationOcrEngine;
  /** Gemini model for OCR; only sent with the gemini engine */
  ocr_model?: string;
  enable_validation: boolean;
  enable_arithmetic_validation: boolean;
  enable_document_classification: boolean;
}

export interface DigitizationExpectedFields {
  ulb_name: string | null;
  financial_year: string | null;
  doc_type: string | null;
}

export interface DigitizationJobSubmitResponse {
  job_id: string;
  status: string;
  message: string;
}

/** Bulk arithmetic rerun: only completed jobs with a FAIL arithmetic assessment that were never re-run. */
export interface DigitizationBulkArithmeticRequest {
  job_ids?: string[];
  batch_id?: string;
  ulb_name?: string;
  financial_year?: string;
  doc_type?: string;
  limit?: number;
  gemini_model?: string;
  dry_run?: boolean;
}

export interface DigitizationBulkArithmeticResponse {
  queued: boolean;
  job_ids: string[];
  total_matching: number;
  not_eligible: string[];
  message: string;
}

export interface DigitizationJobStatusResponse {
  job_id: string;
  /** Who submitted the job: '15thfc', '16thfc', 'ocr' or 'backfill' (old-flow jobs) */
  source: string;
  status: DigitizationStatus;
  filename: string;
  file_size_bytes: number | null;
  ocr_engine: DigitizationOcrEngine;
  /** Groups jobs queued together (e.g. one NestJS enqueue run); null for jobs submitted without one */
  batch_id?: string | null;
  gemini_model: string;
  enable_validation: boolean;
  enable_arithmetic_validation: boolean;
  expected: DigitizationExpectedFields | null;
  notes: string | null;
  progress_step: string | null;
  error_message: string | null;
  confidence_score: number | null;
  accuracy_score: number | null;
  overall_assessment?: string | null;
  arithmetic_assessment: string | null;
  doc_match?: 'match' | 'mismatch' | null;
  enable_document_classification: boolean;
  detected_document_type: AfsDocumentType | null;
  multiple_documents_detected: boolean | null;
  page_count: number | null;
  ocr_cost_usd: number | null;
  ocr_price_inr: number | null;
  gemini_cost_inr?: number | null;
  cost_breakdown_inr?: DigitizationCostBreakdown | null;
  total_cost_inr?: number | null;
  excel_s3_key: string | null;
  created_at: string | null;
  updated_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  message: string;
}

export interface OcrCell {
  row_index: number;
  column_index: number;
  row_span: number;
  column_span: number;
  text: string;
  confidence: number | null;
  is_header: boolean;
}

export interface OcrTable {
  table_index: number;
  page_number: number;
  row_count: number;
  column_count: number;
  confidence: number | null;
  cells: OcrCell[];
}

export interface OcrKeyValuePair {
  page_number: number;
  key: string;
  value: string;
  confidence: number | null;
}

export interface OcrExtraction {
  ocr_job_id: string | null;
  page_count: number;
  tables: OcrTable[];
  key_value_pairs: OcrKeyValuePair[];
  confidence_score: number | null;
  low_confidence_block_count: number;
  total_block_count: number;
  extraction_seconds: number | null;
  feature_types: string[];
  cost_usd: number | null;
  price_inr: number | null;
}

export interface GeminiFieldCheck {
  location: string;
  extracted_value: string | null;
  source_value: string | null;
  matched: boolean;
  note: string | null;
}

export interface GeminiValidation {
  model: string;
  total_fields_checked: number;
  matched_fields: number;
  mismatched_fields: number;
  field_checks: GeminiFieldCheck[];
  accuracy_score: number | null;
  overall_assessment: string | null;
  summary: string | null;
  usage_metadata: Record<string, unknown> | null;
  validation_seconds: number | null;
}

export type ArithmeticCheckStatus = 'pass' | 'fail' | 'not_applicable';

/** source_document: digitized figures match the PDF, the statement itself is off. */
export type ArithmeticErrorSource = 'source_document' | 'digitization';

export interface DigitizationMismatch {
  table_index: number;
  row_index: number;
  column_index: number;
  digitized_value: string | null;
  pdf_value: string | null;
}

export interface ArithmeticCheck {
  rule: string;
  location: string;
  description: string | null;
  table_index: number | null;
  row_index: number | null;
  column_index: number | null;
  reported_value: number | null;
  component_values: number[] | null;
  component_rows: number[] | null;
  compare_value: number | null;
  compare_row_index: number | null;
  compare_column_index: number | null;
  computed_value: number | null;
  difference: number | null;
  raw_value: string | null;
  status: ArithmeticCheckStatus;
  gemini_status: string | null;
  error_source: ArithmeticErrorSource | null;
  mismatched_cells: DigitizationMismatch[];
  note: string | null;
}

export interface ArithmeticValidation {
  model: string;
  detected_doc_type: string | null;
  total_checks: number;
  passed_checks: number;
  failed_checks: number;
  not_applicable_checks: number;
  /** Per rule: PASS / FAIL / NOT_APPLICABLE / NOT_CHECKED. */
  rule_results: Record<string, string>;
  checks: ArithmeticCheck[];
  arithmetic_score: number | null;
  assessment: string;
  pdf_used: boolean;
  source_document_failures: number;
  digitization_failures: number;
  digitization_mismatches: DigitizationMismatch[];
  summary: string | null;
  usage_metadata: Record<string, unknown> | null;
  validation_seconds: number | null;
}

export type AfsDocumentType =
  | 'BALANCE_SHEET'
  | 'BALANCE_SHEET_SCHEDULE'
  | 'INCOME_EXPENDITURE'
  | 'INCOME_EXPENDITURE_SCHEDULE'
  | 'CASH_FLOW'
  | 'AUDITOR_REPORT'
  | 'UNKNOWN'
  /** Only ever the overall type of a PDF holding more than one document. */
  | 'MULTIPLE_DOCUMENTS';

/** One document found inside the uploaded PDF (1-based, inclusive pages). */
export interface DocumentSegment {
  document_type: AfsDocumentType;
  start_page: number;
  end_page: number;
  pages: number[];
  title: string | null;
  is_duplicate: boolean;
  confidence: number | null;
}

export interface DocumentClassification {
  model: string;
  document_type: AfsDocumentType;
  multiple_documents_detected: boolean;
  duplicate_documents_detected: boolean;
  document_count: number;
  document_types: AfsDocumentType[];
  segments: DocumentSegment[];
  unclassified_pages: number[];
  page_count: number;
  summary: string | null;
  usage_metadata: Record<string, unknown> | null;
  classification_seconds: number | null;
}

export interface DigitizationResult {
  filename: string;
  doc_id: string;
  file_size_bytes: number | null;
  processing_time_seconds: number;
  expected: DigitizationExpectedFields | null;
  ocr_engine: DigitizationOcrEngine;
  ocr_extraction: OcrExtraction;
  gemini_validation: GeminiValidation | null;
  confidence_score: number | null;
  accuracy_score: number | null;
  overall_assessment: string | null;
  arithmetic_validation: ArithmeticValidation | null;
  arithmetic_assessment: string | null;
  document_classification: DocumentClassification | null;
  detected_document_type: AfsDocumentType | null;
  error_messages: string[];
  excel_s3_key: string | null;
}

export interface DigitizationJobResultResponse {
  job_id: string;
  status: DigitizationStatus;
  filename: string;
  expected: DigitizationExpectedFields | null;
  notes: string | null;
  progress_step: string | null;
  error_message: string | null;
  created_at: string | null;
  updated_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  result: DigitizationResult | null;
  message: string;
}

export interface DigitizationCostBreakdown {
  ocr: number | null;
  cross_check: number | null;
  arithmetic: number | null;
  classification: number | null;
  total: number | null;
}

export interface DigitizationAssessmentCounts {
  passed: number;
  partial: number;
  failed: number;
  not_applicable: number;
  /** Arithmetic skipped on a doc mismatch. Absent from older API responses. */
  skipped?: number;
}

export interface DigitizationListSummary {
  total: number;
  digitized: number;
  failed: number;
  avg_confidence: number | null;
  confidence_gte_80: number;
  confidence_lt_80: number;
  doc_match: number;
  doc_mismatch: number;
  arithmetic: DigitizationAssessmentCounts;
  overall: DigitizationAssessmentCounts;
}

export interface DigitizationJobsListResponse {
  jobs: DigitizationJobStatusResponse[];
  summary?: DigitizationListSummary;
  total_cost_breakdown_inr?: DigitizationCostBreakdown;
  total_ocr_cost_inr?: number;
  total_gemini_cost_inr?: number;
  total_cost_inr?: number;
  total: number;
  skip: number;
  limit: number;
  total_pages: number;
}

/** What a job was submitted with, shown in the job card's "Input" section. */
export interface DigitizationJobInput {
  source: string | null;
  ocrEngine: DigitizationOcrEngine | null;
  geminiModel: string | null;
  expected: DigitizationExpectedFields | null;
  fileSizeBytes: number | null;
  enableValidation: boolean | null;
  enableArithmeticValidation: boolean | null;
  enableDocumentClassification: boolean | null;
}

/** Client-side tracker for a job shown on the upload/tracking page. */
export interface DigitizationJobTracker {
  input?: DigitizationJobInput;
  jobId: string;
  /** Set for jobs queued in a batch (e.g. from NestJS); filled in once the status is loaded */
  batchId?: string | null;
  filename: string;
  status: DigitizationStatus;
  message: string;
  progressStep: string | null;
  result: DigitizationResult | null;
  excelS3Key: string | null;
  notes: string | null;
  showResult: boolean;
}

/** One year of the progress table (Nest GET afs-digitization/metrics-progress). */
export interface AfsProgressRow {
  year: string;
  counts: Record<string, number>;
  total: number;
  pages: number;
}

/** Quality scores of the digitized files in one slice. */
export interface AfsMetricScores {
  withScores: number;
  avgAccuracy: number | null;
  accuracyCount: number;
  confidenceHigh: number;
  confidenceLow: number;
  arithmeticPass: number;
  arithmeticFail: number;
  arithmeticSkipped: number;
  mismatches: number;
}

/** Totals, digitized / failed, scores and overall assessment of one slice (audit type, or year x docType x audit type). */
export interface AfsAuditMetrics {
  /** PDFs uploaded including duplicates; null until the uniqueness baseline is built. */
  total: number | null;
  unique: number | null;
  uniquePages: number | null;
  duplicates: number | null;
  digitized: number;
  digitizedPages: number;
  failed: number;
  failedPages: number;
  /** Failed because the file itself is invalid (e.g. no table); not counted under `failed`. Missing in metrics stored before it was added: read as 0. */
  invalid?: number;
  invalidPages?: number;
  scores: AfsMetricScores;
  overall: { pass: number; partial: number; fail: number };
}

export interface AfsAuditYearDocTypeMetrics extends AfsAuditMetrics {
  auditType: 'audited' | 'unAudited' | string;
  year: string;
  docType: string;
}

export interface AfsAuditTypeMetrics {
  audited: AfsAuditMetrics;
  unAudited: AfsAuditMetrics;
  all: AfsAuditMetrics;
}

export interface AfsProgress {
  docTypes: { key: string; label: string }[];
  rows: AfsProgressRow[];
  totals: { counts: Record<string, number>; total: number; pages: number };
  updatedAt: string | null;
  /** True until afs_metrics has a breakdown: refresh once to compute it. */
  needsRefresh: boolean;
  /** Audited vs un-audited (+ combined); null until computed. */
  auditTypeMetrics: AfsAuditTypeMetrics | null;
  /** Per audit type x year x docType; null until computed. */
  auditYearDocTypeMetrics: AfsAuditYearDocTypeMetrics[] | null;
}
