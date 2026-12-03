import { isDataSubmissionUlb } from '../../../../core/auth/data-submission-access';
import { SideBarModel } from '../../../../shared/components/side-menu';
import { resolveXvifcLandingPage, skipsYearPicker, xvifcNextQueryParams } from '../../shared/xvifc-next-page';
import { withDataSubmissionItem } from './data-submission-menu.util';

const MENU: SideBarModel = {
  topModel: [
    { label: 'Home', routerLink: ['/'] },
    { label: 'Overview', routerLink: ['/xvifc', 'y1', 'overview'] },
    {
      label: 'Profile',
      items: [{ label: 'People & Roles', routerLink: ['/xvifc', 'y1', 'roles-teams-unified-view'] }],
    },
  ],
  bottomModel: [],
};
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

describe('withDataSubmissionItem', () => {
  it('adds ULB Data Hub right after Overview for a data-submission ULB', () => {
    const labels = withDataSubmissionItem(MENU, DELHI_ULB, 'y1').topModel.map((i) => i.label);
    expect(labels).toEqual(['Home', 'Overview', 'ULB Data Hub', 'Profile']);
  });

  it('links to the upload page for the current year', () => {
    const item = withDataSubmissionItem(MENU, DELHI_ULB, 'y1').topModel[2];
    expect(item.routerLink).toEqual(['/xvifc', 'y1', 'data-submission']);
  });

  it('leaves the menu untouched for any other ULB', () => {
    expect(withDataSubmissionItem(MENU, { role: 'ULB', stateCode: 'AP' }, 'y1')).toBe(MENU);
  });

  it('still offers ULB Data Hub when the API menu is empty (e.g. the menu request failed)', () => {
    const empty: SideBarModel = { topModel: [], bottomModel: [] };
    const labels = withDataSubmissionItem(empty, DELHI_ULB, 'y1').topModel.map((i) => i.label);
    expect(labels).toEqual(['ULB Data Hub']);
  });

  it('does not add a second item once the API menu already links the page', () => {
    const seeded: SideBarModel = {
      ...MENU,
      topModel: [...MENU.topModel, { label: 'Data Hub', routerLink: ['/xvifc', 'y1', 'data-submission'] }],
    };
    expect(withDataSubmissionItem(seeded, DELHI_ULB, 'y1')).toBe(seeded);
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
