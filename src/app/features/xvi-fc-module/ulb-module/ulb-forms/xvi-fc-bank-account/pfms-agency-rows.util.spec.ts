import type { FieldConfig } from '../../../../../shared/dynamic-form/field.interface';
import { pfmsAgencyRows } from './pfms-agency-rows.util';

const fields = [
  { key: 'agencyUniqueId', label: 'Agency Unique ID', formFieldType: 'text', column: 'start' },
  { key: 'agencyName', label: 'Agency Name', formFieldType: 'text', column: 'start' },
  { key: 'ifscCode', label: 'IFSC Code', formFieldType: 'text', column: 'end' },
  { key: 'proofFile', label: 'Proof', formFieldType: 'file' },
] as FieldConfig[];

describe('pfmsAgencyRows (TS-1442)', () => {
  it("lists formjson's left-column fields with their labels and the record's values", () => {
    expect(
      pfmsAgencyRows(fields, { agencyUniqueId: 'MPAGY0001', agencyName: 'Bhopal MC', ifscCode: 'SBIN0123456' }),
    ).toEqual([
      { key: 'agencyUniqueId', label: 'Agency Unique ID', value: 'MPAGY0001' },
      { key: 'agencyName', label: 'Agency Name', value: 'Bhopal MC' },
    ]);
  });

  it('gives an empty value for a form submitted before the fields existed', () => {
    expect(pfmsAgencyRows(fields, { ifscCode: 'SBIN0123456' }).map((row) => row.value)).toEqual(['', '']);
  });

  it('is empty without a record or without the form config', () => {
    expect(pfmsAgencyRows(fields, null)).toEqual([]);
    expect(pfmsAgencyRows(undefined, { agencyName: 'Bhopal MC' })).toEqual([]);
  });
});
