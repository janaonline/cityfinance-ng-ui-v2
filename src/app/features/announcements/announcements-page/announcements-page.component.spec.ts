import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';

import { AuthPermissionService } from '../../../core/auth/auth-permission.service';
import { ConfirmDialogService } from '../../../shared/components/confirm-dialog/confirm-dialog.service';
import { AnnouncementPage, AnnouncementRow } from '../announcements.models';
import { AnnouncementsService } from '../announcements.service';
import { AnnouncementsPageComponent } from './announcements-page.component';

const row = (change: Partial<AnnouncementRow> = {}): AnnouncementRow => ({
  id: 'a1',
  title: 'Submit the claim letter',
  message: 'Line one\n<b>line two</b>',
  publishedAt: '2026-12-20T06:00:00Z',
  isNew: false,
  audience: 'EVERYONE',
  roles: [],
  states: [],
  status: 'ACTIVE',
  expiryDate: '2027-01-10',
  endsAt: '2027-01-10T18:30:00Z',
  withdrawnAt: null,
  publishedBy: { name: 'A Viewer', designation: 'Section Officer' },
  attachment: null,
  ...change,
});
const page = (items: AnnouncementRow[], change: Partial<AnnouncementPage> = {}): AnnouncementPage => ({
  canWrite: false,
  canFilterStatus: false,
  items,
  total: items.length,
  page: 1,
  limit: 10,
  totalPages: 1,
  ...change,
});

describe('AnnouncementsPageComponent', () => {
  let service: jasmine.SpyObj<AnnouncementsService>;
  let confirm: jasmine.SpyObj<ConfirmDialogService>;
  let fixture: ComponentFixture<AnnouncementsPageComponent>;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent!.replace(/\s+/g, ' ');
  const options = () => fixture.componentInstance['audienceOptions']().map(([, label]) => label);
  const click = (selector: string) => {
    el().querySelector<HTMLElement>(selector)!.click();
    fixture.detectChanges();
  };

  function render(user: object, open: string | null = null): void {
    TestBed.configureTestingModule({
      imports: [AnnouncementsPageComponent],
      providers: [
        provideRouter([]),
        { provide: AnnouncementsService, useValue: service },
        { provide: ConfirmDialogService, useValue: confirm },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(true) }) } },
        { provide: MatSnackBar, useValue: { open: () => undefined } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(open ? { open } : {}) } } },
        {
          provide: AuthPermissionService,
          useValue: { user: () => user, isMohuaUser: () => (user as { role: string }).role === 'MoHUA' },
        },
      ],
    });
    fixture = TestBed.createComponent(AnnouncementsPageComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    service = jasmine.createSpyObj('AnnouncementsService', ['getPage', 'withdraw']);
    confirm = jasmine.createSpyObj('ConfirmDialogService', ['confirm']);
    service.getPage.and.returnValue(of(page([row()])));
  });

  it('gives a ULB user its own audience filter and no writer controls', () => {
    render({ role: 'ULB', state: 'kl', stateName: 'Kerala' });
    expect(options()).toEqual(['All announcements', 'Everyone', 'For ULB', 'For Kerala']);
    expect(el().querySelectorAll('mat-select').length).toBe(1);
    expect(el().querySelector('.ann-new, .ann-withdraw, .ann-views')).toBeNull();
    expect(text()).toContain('A Viewer, Section Officer');
    expect(text()).toContain('10 Jan 2027');
  });

  it('shows the message as text, never as HTML', () => {
    render({ role: 'ULB' }, 'a1');
    expect(el().querySelector('.ann-message')!.textContent).toBe('Line one\n<b>line two</b>');
    expect(el().querySelector('.ann-message b')).toBeNull();
  });

  it('opens the announcement named in the link', () => {
    render({ role: 'ULB' }, 'a1');
    expect(el().querySelector('.ann-view')!.getAttribute('aria-expanded')).toBe('true');
    expect(el().querySelector('.ann-detail')).not.toBeNull();
    click('.ann-view');
    expect(el().querySelector('.ann-detail')).toBeNull();
  });

  it('opens a linked announcement that is on a later page, and stays on that page', () => {
    service.getPage.and.returnValue(of(page([row({ id: 'a11' })], { page: 2, total: 21, totalPages: 3 })));
    render({ role: 'ULB' }, 'a11');
    expect(service.getPage).toHaveBeenCalledOnceWith({ page: 1, audience: '', status: 'ACTIVE' }, 'a11');
    expect(el().querySelector('.ann-detail')).not.toBeNull();
    expect(el().querySelector('.ann-unavailable')).toBeNull();
    fixture.componentInstance['retry']();
    expect(service.getPage.calls.mostRecent().args).toEqual([{ page: 2, audience: '', status: 'ACTIVE' }, null]);
  });

  it('says so when the linked announcement cannot be opened, until the list changes', () => {
    render({ role: 'ULB' }, 'gone');
    expect(el().querySelector('.ann-unavailable')!.textContent).toContain('is not available');
    expect(el().querySelector('.ann-detail')).toBeNull();
    fixture.componentInstance['setAudience']('EVERYONE');
    fixture.detectChanges();
    expect(el().querySelector('.ann-unavailable')).toBeNull();
  });

  it('still opens the linked announcement after a failed first load', () => {
    service.getPage.and.returnValue(throwError(() => new Error('down')));
    render({ role: 'ULB' }, 'a1');
    service.getPage.and.returnValue(of(page([row()])));
    click('.ann-retry');
    expect(service.getPage.calls.mostRecent().args[1]).toBe('a1');
    expect(el().querySelector('.ann-detail')).not.toBeNull();
  });

  it('lets MoHUA filter by status, back on page 1', () => {
    service.getPage.and.returnValue(of(page([row()], { canFilterStatus: true, page: 2, totalPages: 2 })));
    render({ role: 'MoHUA' });
    expect(options()).toEqual(['All announcements', 'Everyone', 'Selected roles', 'Selected States']);
    expect(el().querySelectorAll('mat-select').length).toBe(2);
    fixture.componentInstance['setStatus']('WITHDRAWN');
    expect(service.getPage.calls.mostRecent().args[0]).toEqual({ page: 1, audience: '', status: 'WITHDRAWN' });
  });

  it('shows the newest filter result when an older request answers late', () => {
    const slow = new Subject<AnnouncementPage>();
    service.getPage.and.returnValue(slow);
    render({ role: 'ULB' });
    service.getPage.and.returnValue(of(page([row({ title: 'Newest result' })])));
    fixture.componentInstance['setAudience']('EVERYONE');
    fixture.detectChanges();
    slow.next(page([row({ title: 'Late result' })]));
    fixture.detectChanges();
    expect(text()).toContain('Newest result');
    expect(text()).not.toContain('Late result');
  });

  it('shows writers the views by State and withdraws after a confirm', () => {
    const views = [
      { state: 'Kerala', count: 88 },
      { state: 'Assam', count: 2 },
    ];
    service.getPage.and.returnValue(of(page([row({ viewsByState: views })], { canWrite: true })));
    service.withdraw.and.returnValue(of({ id: 'a1' }));
    render({ role: 'MoHUA' }, 'a1');
    expect(text()).toContain('90');
    expect(text()).toContain('Views by State:');
    expect(text()).toContain('Kerala: 88');

    const button = el().querySelector<HTMLButtonElement>('.ann-withdraw')!;
    confirm.confirm.and.returnValue(of(false));
    button.click();
    expect(service.withdraw).not.toHaveBeenCalled();
    confirm.confirm.and.returnValue(of(true));
    button.click();
    expect(service.withdraw).toHaveBeenCalledOnceWith('a1');
    expect(service.getPage).toHaveBeenCalledTimes(2);
  });

  it('says so when the account may no longer withdraw', () => {
    service.getPage.and.returnValue(of(page([row()], { canWrite: true })));
    service.withdraw.and.returnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
    confirm.confirm.and.returnValue(of(true));
    render({ role: 'MoHUA' });
    const open = spyOn(TestBed.inject(MatSnackBar), 'open');
    click('.ann-withdraw');
    expect(open.calls.mostRecent().args[0]).toBe('Your account cannot withdraw announcements.');
    expect(el().querySelector<HTMLButtonElement>('.ann-withdraw')!.disabled).toBeFalse();
  });

  it('tags ended announcements and offers no Withdraw on them', () => {
    const items = [
      row({ id: 'e', status: 'EXPIRED' }),
      row({ id: 'r', status: 'ARCHIVED', expiryDate: null }),
      row({ id: 'w', status: 'WITHDRAWN', withdrawnAt: '2026-12-21T06:00:00Z' }),
    ];
    service.getPage.and.returnValue(of(page(items, { canWrite: true, canFilterStatus: true })));
    render({ role: 'MoHUA' });
    const badges = Array.from(el().querySelectorAll('.cs-badge')).map((badge) => badge.textContent!.trim());
    expect(badges).toEqual(['Expired', 'Archived', 'Withdrawn']);
    expect(text()).toContain('Archived 11 Jan 2027');
    expect(text()).toContain('21 Dec 2026');
    expect(el().querySelector('.ann-withdraw')).toBeNull();
  });

  it('steps back when the last page has become empty', () => {
    service.getPage.and.returnValues(
      of(page([row()], { total: 11, totalPages: 2 })),
      of(page([], { page: 2, totalPages: 1 })),
      of(page([row({ title: 'Back on page 1' })])),
    );
    render({ role: 'ULB' });
    click('.mat-mdc-paginator-navigation-next');
    expect(service.getPage.calls.allArgs().map(([query]) => query.page)).toEqual([1, 2, 1]);
    expect(text()).toContain('Back on page 1');
  });

  it('offers Retry after a failure', () => {
    service.getPage.and.returnValue(throwError(() => new Error('down')));
    render({ role: 'ULB' });
    expect(text()).toContain('could not be loaded');
    service.getPage.and.returnValue(of(page([row()])));
    click('.ann-retry');
    expect(text()).toContain('1 announcement');
  });
});
