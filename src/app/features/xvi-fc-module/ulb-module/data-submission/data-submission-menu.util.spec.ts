import { isDataSubmissionUlb } from '../../../../core/auth/data-submission-access';
import { resolveXvifcLandingPage, skipsYearPicker, xvifcNextQueryParams } from '../../shared/xvifc-next-page';
import { buildDataSubmissionSideMenu } from './data-submission-menu.util';

const DELHI_ULB = { role: 'ULB', stateCode: 'DL' };

describe('isDataSubmissionUlb', () => {
  it('is true only for a ULB in a listed state', () => {
    expect(isDataSubmissionUlb(DELHI_ULB)).toBeTrue();
    expect(isDataSubmissionUlb({ role: 'ULB', stateCode: ' dl ' })).toBeTrue();
    expect(isDataSubmissionUlb({ role: 'ULB', stateCode: 'AP' })).toBeFalse();
    expect(isDataSubmissionUlb({ role: 'STATE', stateCode: 'DL' })).toBeFalse();
    expect(isDataSubmissionUlb(null)).toBeFalse();
  });
});

describe('buildDataSubmissionSideMenu', () => {
  const menu = () => buildDataSubmissionSideMenu('y1');

  it('lists the Excel Data Submission menu', () => {
    const labels = menu().topModel.map((i) => i.label);
    expect(labels).toEqual(['Data Hub Dashboard', 'Excel Data Submission', 'ULB Profile', 'Support']);
  });

  it('links Excel Data Submission and People and Roles; the rest is not clickable', () => {
    const [dashboard, upload, profile, support] = menu().topModel;
    expect(dashboard.disabled).toBeTrue();
    expect(upload.disabled).toBeFalsy();
    expect(upload.routerLink).toEqual(['/xvifc', 'y1', 'data-submission']);
    expect(profile.items?.map((i) => [i.label, i.disabled ?? false])).toEqual([['People and Roles', false]]);
    expect(profile.items?.[0].routerLink).toEqual(['/xvifc', 'y1', 'roles-teams-unified-view']);
    expect(support.items?.map((i) => [i.label, i.disabled])).toEqual([
      ['For contact & support', true],
      ['Submit Feedback', true],
      ['FAQs', true],
    ]);
  });
});

describe('xvifc next page', () => {
  it('lands on an allow-listed page, else Overview', () => {
    expect(resolveXvifcLandingPage('data-submission')).toBe('data-submission');
    expect(resolveXvifcLandingPage('https://evil.example')).toBe('overview');
    expect(resolveXvifcLandingPage(null)).toBe('overview');
  });

  it('only forwards an allow-listed page', () => {
    expect(xvifcNextQueryParams('data-submission')).toEqual({ next: 'data-submission' });
    expect(xvifcNextQueryParams('../admin')).toEqual({});
  });

  it('skips the year picker only for pages that do not need the year', () => {
    expect(skipsYearPicker('data-submission')).toBeTrue();
    expect(skipsYearPicker(null)).toBeFalse();
    expect(skipsYearPicker('overview')).toBeFalse();
  });
});
