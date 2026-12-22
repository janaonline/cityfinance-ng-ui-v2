import { discretionaryRejectedNotice, isLockedByDiscretionaryExemption } from './discretionary-exemption.util';

describe('discretionary-exemption.util', () => {
  it('locks the form only while the request is pending or approved', () => {
    expect(isLockedByDiscretionaryExemption('PENDING')).toBeTrue();
    expect(isLockedByDiscretionaryExemption('APPROVED')).toBeTrue();
    expect(isLockedByDiscretionaryExemption('REJECTED')).toBeFalse();
    expect(isLockedByDiscretionaryExemption(null)).toBeFalse();
  });

  it('shows the rejection only while the form is not started, with the remark when there is one', () => {
    expect(discretionaryRejectedNotice('REJECTED', 'Data exists', true, 'SLB')).toContain('Remarks: Data exists');
    expect(discretionaryRejectedNotice('REJECTED', null, true, 'SLB')).toContain('was rejected by MoHUA');
    expect(discretionaryRejectedNotice('REJECTED', 'Data exists', false, 'SLB')).toBeNull();
    expect(discretionaryRejectedNotice('PENDING', null, true, 'SLB')).toBeNull();
  });
});
