import type { FieldConfig } from '../../../../../shared/dynamic-form/field.interface';

/** One PFMS agency detail as a label/value row, for the read-only State and MoHUA views. */
export interface PfmsAgencyRow {
  key: string;
  label: string;
  /** '' when the form was submitted before the field existed (TS-1442), until support fills it. */
  value: string;
}

/**
 * The PFMS agency details (TS-1442) as label/value rows: every field formjson 33 puts in the form's left column, labelled
 * from formjson and valued from the saved bank account. A field added to that column later shows up here by itself.
 */
export function pfmsAgencyRows(
  fields: readonly FieldConfig[] | null | undefined,
  record: object | null,
): PfmsAgencyRow[] {
  if (!record) return [];
  const values = record as Record<string, unknown>;
  return (fields ?? [])
    .filter((field) => field.column === 'start')
    .map((field) => ({
      key: field.key,
      label: field.label,
      value: typeof values[field.key] === 'string' ? (values[field.key] as string) : '',
    }));
}
