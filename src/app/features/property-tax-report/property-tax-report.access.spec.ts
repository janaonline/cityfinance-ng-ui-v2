import { IUserLoggedInDetails } from '../../core/models/login/userLoggedInDetails';
import { SideBarModel } from '../../shared/components/side-menu';
import { addReportItem, isReportAvailable, reportRole } from './property-tax-report.access';

function user(role: string, stateName?: string): IUserLoggedInDetails {
  return { role, stateName } as unknown as IUserLoggedInDetails;
}

const MENU: SideBarModel = {
  topModel: [
    { label: 'Overview', routerLink: ['/xvifc', 'y1', 'overview'] },
    { label: 'Data Hub', routerLink: ['/xvifc', 'y1', 'data-hub'] },
    { label: 'Group', items: [{ label: 'Data Hub', routerLink: ['/xvifc', 'y1', 'data-hub'] }] },
  ],
  bottomModel: [],
};

describe('property tax report access', () => {
  it('gives the report to MoHUA and State users only', () => {
    expect(reportRole(user('MOHUA'))).toBe('MOHUA');
    expect(reportRole(user('XVIFC_STATE'))).toBe('STATE');
    expect(reportRole(user('STATE'))).toBe('STATE');
    expect(reportRole(user('ULB'))).toBeNull();
    expect(reportRole(user('ADMIN'))).toBeNull();
    expect(reportRole(null)).toBeNull();
  });

  it('offers it to State users only in Data Hub states', () => {
    expect(isReportAvailable(user('MOHUA'))).toBeTrue();
    expect(isReportAvailable(user('STATE', 'Kerala'))).toBeTrue();
    expect(isReportAvailable(user('STATE', 'Goa'))).toBeFalse();
    expect(isReportAvailable(user('STATE'))).toBeFalse();
    expect(isReportAvailable(user('ULB', 'Kerala'))).toBeFalse();
  });

  it('adds a Report item after every Data Hub item, groups included', () => {
    const menu = addReportItem(MENU, user('MOHUA'));
    expect(menu.topModel.map((i) => i.label)).toEqual(['Overview', 'Data Hub', 'Report', 'Group']);
    expect(menu.topModel[2].routerLink).toEqual(['/xvifc', 'y1', 'report']);
    expect(menu.topModel[3].items?.map((i) => i.label)).toEqual(['Data Hub', 'Report']);
  });

  it('falls back to right after Overview when the menu has no Data Hub item', () => {
    const noHub: SideBarModel = {
      topModel: [
        { label: 'Overview', routerLink: ['/xvifc', 'y1', 'overview'] },
        { label: 'People', routerLink: ['/xvifc', 'y1', 'people'] },
      ],
      bottomModel: [],
    };
    const menu = addReportItem(noHub, user('STATE', 'Kerala'));
    expect(menu.topModel.map((i) => i.label)).toEqual(['Overview', 'Report', 'People']);
    expect(menu.topModel[1].routerLink).toEqual(['/xvifc', 'y1', 'report']);
  });

  it('does not add it twice or for users without access', () => {
    const once = addReportItem(MENU, user('MOHUA'));
    expect(addReportItem(once, user('MOHUA')).topModel.length).toBe(once.topModel.length);
    expect(addReportItem(MENU, user('ULB'))).toBe(MENU);
    expect(addReportItem(MENU, user('STATE', 'Goa'))).toBe(MENU);
  });
});
