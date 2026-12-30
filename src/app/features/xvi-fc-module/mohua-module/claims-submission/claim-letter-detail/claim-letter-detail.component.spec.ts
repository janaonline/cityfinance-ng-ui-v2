import { Location } from '@angular/common';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { fakePlaces } from '../../../shared/back-navigation/back-navigation.testing';
import { AuthPermissionService } from '../../../../../core/auth/auth-permission.service';
import { UtilityService } from '../../../../../core/services/utility.service';
import { ConfirmDialogService } from '../../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { MohuaStateDetailService } from '../../state-detail/mohua-state-detail.service';
import { StateDetailData } from '../../state-detail/state-detail.models';
import { ClaimLetterDetail, ClaimLetterSoDecision, ClaimLetterUlbs } from '../claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission.service';
import { ClaimLetterDetailComponent } from './claim-letter-detail.component';

const detail: ClaimLetterDetail = {
  id: 'c3',
  revision: 3,
  number: 'AP-CL-003',
  batchNumber: 3,
  state: { id: 's1', name: 'Andhra Pradesh' },
  yearId: 'y1',
  installment: 1,
  receivedOn: '2026-07-22T00:00:00.000Z',
  status: 15,
  statusLabel: 'Under Review by SO',
  signedClaimFile: { name: 'AP-CL-003.pdf', url: 'https://signed/file', sizeKb: 67 },
  summary: {
    claimAmountReceived: 1_880_000_000,
    totalCities: 10,
    exemptionsApplied: 2,
    exemptionAmount: 310_000_000,
    submittedClaimAmount: 4_200_000_000,
    submittedUlbs: 24,
  },
  returnDetails: null,
  returnedUlbCount: 0,
  pendingExemptionCount: 0,
};

const ulbs: ClaimLetterUlbs = {
  items: [
    {
      ulbId: 'u1',
      name: 'Visakhapatnam',
      censusCode: '1',
      installmentShare: 1_123_000_000,
      claimedAmount: 1_123_000_000,
      ulbStatus: 'ELIGIBLE',
      reviewStatus: 5,
      reviewStatusLabel: 'Under Review by MoHUA',
      returnedFormIds: [],
      soDecision: null,
      exemptions: [],
    },
    {
      ulbId: 'u2',
      name: 'Vizianagaram',
      censusCode: '2',
      installmentShare: 146_000_000,
      claimedAmount: 146_000_000,
      ulbStatus: 'ELIGIBLE_VIA_EXEMPTION',
      reviewStatus: 5,
      reviewStatusLabel: 'Under Review by MoHUA',
      returnedFormIds: [],
      soDecision: null,
      exemptions: [],
    },
  ],
  pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
};

describe('ClaimLetterDetailComponent', () => {
  let fixture: ComponentFixture<ClaimLetterDetailComponent>;
  let service: jasmine.SpyObj<ClaimsSubmissionService>;

  /** MoHUA acts on this page; PMU only monitors it. */
  let isMohuaUser: boolean;
  /** MoHUA admin and reviewer may approve / return; a MoHUA viewer may not. */
  let canApprove: boolean;
  /** The `?tab=` the page opens with; most tests look at the ULB table, so they open ULB Review. */
  let queryTab: string | null;
  let stateDetail: jasmine.SpyObj<MohuaStateDetailService>;

  const create = (): HTMLElement => {
    fixture = TestBed.createComponent(ClaimLetterDetailComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  beforeEach(async () => {
    service = jasmine.createSpyObj<ClaimsSubmissionService>('ClaimsSubmissionService', [
      'getClaimLetter',
      'getClaimLetterUlbs',
      'approveClaimLetter',
      'decideUlb',
      'decideStateForm',
      'decideUlbs',
    ]);
    stateDetail = jasmine.createSpyObj<MohuaStateDetailService>('MohuaStateDetailService', ['getDetail']);
    stateDetail.getDetail.and.returnValue(
      of({
        forms: [
          {
            key: 'SFC_STATUS',
            label: 'SFC',
            statusCode: 15,
            canView: true,
            statusLabel: 'Approved by PMU',
            completed: true,
            approved: true,
          },
          {
            key: 'ELECTED_BODIES',
            label: 'EB',
            statusCode: 13,
            canView: true,
            statusLabel: 'Under Review by PMU',
            completed: true,
          },
          {
            key: 'DEVOLUTION',
            label: 'DF',
            statusCode: 15,
            canView: false,
            statusLabel: 'Approved by PMU',
            completed: true,
          },
          {
            key: 'FC_UNSPENT',
            label: 'FCU',
            statusCode: 15,
            canView: true,
            statusLabel: 'Approved by PMU',
            completed: true,
          },
          { key: 'GTC', label: 'GTC', statusCode: 15, canView: true, statusLabel: 'Approved by PMU', completed: true },
        ],
      } as unknown as StateDetailData),
    );
    queryTab = 'ulbs';
    service.getClaimLetter.and.returnValue(of(detail));
    service.getClaimLetterUlbs.and.returnValue(of(ulbs));
    isMohuaUser = true;
    canApprove = true;
    await TestBed.configureTestingModule({
      imports: [ClaimLetterDetailComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: ClaimsSubmissionService, useValue: service },
        { provide: MohuaStateDetailService, useValue: stateDetail },
        {
          provide: AuthPermissionService,
          useValue: {
            isMohuaUser: () => isMohuaUser,
            canApproveStateSubmissions: () => canApprove,
            // A MoHUA viewer holds neither permission; admin and reviewer hold both.
            canIssueOfficeMemorandum: () => canApprove,
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: new Map([
                ['stateId', 's1'],
                ['claimLetterId', 'c3'],
              ]),
              get queryParamMap() {
                return new Map(queryTab ? [['tab', queryTab]] : []);
              },
            },
            parent: null,
          },
        },
      ],
    }).compileComponents();
  });

  const backLink = (host: HTMLElement) => host.querySelector('a[data-cy="back-button"]') as HTMLAnchorElement;

  it("links Back to the State's claim letters when opened directly", () => {
    const link = backLink(create());
    expect(link.textContent?.trim()).toBe(`Back to ${detail.state.name} Claim Letters`);
    expect(link.getAttribute('href')).toBe('/claims-submission/s1');
  });

  it('links Back to the ULB Eligibility page, filters included, when opened from it and refreshed', () => {
    const url = '/xvifc/y1/claims-submission/s1/ulb-eligibility?batch=2';
    spyOn(TestBed.inject(Location), 'getState').and.returnValue({ ulbEligibilityUrl: url });
    const host = create();
    const back = backLink(host);
    expect(back.textContent).toContain('Back to Claim Eligibility');
    expect(back.getAttribute('href')).toBe(url);
  });

  it('links to Claim Eligibility filtered to this batch, before Generate OM, for MoHUA and PMU', () => {
    service.getClaimLetter.and.returnValue(of({ ...detail, status: 5, statusLabel: 'Verified' }));
    let host = create();
    const link = () => host.querySelector('[data-cy="claim-letter-eligibility-link"]') as HTMLAnchorElement;

    expect(link().textContent).toContain('Claim eligibility');
    expect(link().getAttribute('href')).toBe('/claims-submission/s1/ulb-eligibility?batch=3');
    expect(
      link().compareDocumentPosition(host.querySelector('.cl-om-btn')!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fixture.destroy();
    isMohuaUser = false;
    host = create();
    expect(link().getAttribute('href')).toBe('/claims-submission/s1/ulb-eligibility?batch=3');
  });

  it('shows "OM generated" and View OM instead of Generate OM once the letter has an OM', () => {
    service.getClaimLetter.and.returnValue(
      of({ ...detail, status: 5, statusLabel: 'Verified', om: { status: 'GENERATED', refNo: 'OM/TR/2026-27/1' } }),
    );
    const host = create();

    expect(host.querySelector('.cl-om-btn')).toBeNull();
    expect(host.querySelector('[data-cy="claim-letter-om-status"]')?.textContent).toContain('OM generated');
    expect(host.textContent).toContain('View OM');
  });

  it('opens the whole State from a returned letter, whose ULBs are in no batch there', () => {
    service.getClaimLetter.and.returnValue(of({ ...detail, status: 16, statusLabel: 'Returned' }));
    const link = create().querySelector('[data-cy="claim-letter-eligibility-link"]') as HTMLAnchorElement;

    expect(link.getAttribute('href')).toBe('/claims-submission/s1/ulb-eligibility');
  });

  it('is read-only for PMU: no review actions on a letter under SO review, and no Generate OM once verified', () => {
    isMohuaUser = false;
    let host = create();

    expect(fixture.componentInstance.canReview()).toBeFalse();
    expect(host.querySelector('.cl-actions')).toBeNull();
    expect(host.querySelector('.cl-icon-btn')).toBeNull();
    expect(host.querySelectorAll('tbody tr').length).toBe(2);

    fixture.destroy();
    service.getClaimLetter.and.returnValue(of({ ...detail, status: 5, statusLabel: 'Under Review by MoHUA' }));
    host = create();
    expect(host.querySelector('.cl-om-btn')).toBeNull();
  });

  it('is read-only for a MoHUA viewer, who may not approve: no review actions that would be refused', () => {
    canApprove = false;
    const host = create();

    expect(fixture.componentInstance.canReview()).toBeFalse();
    expect(host.querySelector('.cl-actions')).toBeNull();
  });

  it('shows the OM status to a MoHUA viewer (with View OM) and to PMU (status only)', () => {
    const withOm = { ...detail, status: 5, statusLabel: 'Verified', om: { status: 'SIGNED_UPLOADED', refNo: 'OM/1' } };
    canApprove = false;
    service.getClaimLetter.and.returnValue(of(withOm as typeof detail));
    let host = create();
    expect(host.querySelector('[data-cy="claim-letter-om-status"]')?.textContent).toContain('OM issued');
    expect(host.querySelector('[data-cy="claim-letter-view-om"]')).not.toBeNull();

    fixture.destroy();
    isMohuaUser = false;
    host = create();
    expect(host.querySelector('[data-cy="claim-letter-om-status"]')?.textContent).toContain('OM issued');
    // The OM page is a MoHUA route, so PMU gets no link to it.
    expect(host.querySelector('[data-cy="claim-letter-view-om"]')).toBeNull();
    expect(host.querySelector('.cl-om-btn')).toBeNull();
  });

  it('shows a MoHUA viewer no Generate OM on a verified letter', () => {
    canApprove = false;
    service.getClaimLetter.and.returnValue(of({ ...detail, status: 5, statusLabel: 'Under Review by MoHUA' }));
    const host = create();

    expect(fixture.componentInstance.canGenerateOm()).toBeFalse();
    expect(host.querySelector('.cl-om-btn')).toBeNull();
  });

  it('shows the title with the letter status', () => {
    const host = create();

    expect(service.getClaimLetter).toHaveBeenCalledWith('c3');
    const title = host.querySelector('h1');
    expect(title?.textContent).toContain('AP-CL-003 — Andhra Pradesh');
    expect(title?.querySelector('.cs-badge')).not.toBeNull();
  });

  it('shows the four headline cards above the tabs, Grant Released last', () => {
    const host = create();

    const labels = Array.from(host.querySelectorAll('.cl-stats .cl-stat__label')).map((l) => l.textContent?.trim());
    expect(labels).toEqual(['Amount Claimed', 'Claims Submitted', 'Exemption Requested', 'Grant Released']);
    const stats = host.querySelector('.cl-stats') as HTMLElement;
    const tabs = host.querySelector('.cl-tabs') as HTMLElement;
    expect(stats.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Figures come from the letter (they count up on screen, so they are read from the model, not the DOM).
    expect(fixture.componentInstance.stats().map((s) => [s.amount, s.ulbs])).toEqual([
      [1_880_000_000, 10],
      [4_200_000_000, 24],
      [310_000_000, 2],
      [null, null],
    ]);
  });

  it('shows Grant Released as "Coming soon" until the release step exists', () => {
    const host = create();

    const released = Array.from(host.querySelectorAll<HTMLElement>('.cl-stats .cl-stat')).at(-1) as HTMLElement;
    // Same order as the dashboard's stat cards: the value, then the label.
    expect(released.querySelector('.cl-stat__value')?.textContent).toContain('Coming soon');
    expect(released.querySelector('.cl-stat__value + .cl-stat__label')?.textContent).toContain('Grant Released');
  });

  it('shows "None" in grey, not ₹0, on a card with nothing in it', () => {
    service.getClaimLetter.and.returnValue(
      of({ ...detail, summary: { ...detail.summary, exemptionAmount: 0, exemptionsApplied: 0 } }),
    );

    const host = create();

    const exemption = Array.from(host.querySelectorAll<HTMLElement>('.cl-stats .cl-stat'))[2];
    expect(exemption.classList).toContain('cl-stat--empty');
    expect(exemption.querySelector('.cl-stat__value')?.textContent).toContain('None');
    expect(exemption.querySelector('.cl-stat__note')?.textContent).toContain('No exemption requests');
  });

  describe('Claim Letter and State Forms tab', () => {
    const card = (host: HTMLElement, name: string) =>
      Array.from(host.querySelectorAll<HTMLElement>('.cl-form')).find((c) =>
        c.querySelector('.cl-form__name')?.textContent?.includes(name),
      ) as HTMLElement;
    const button = (root: HTMLElement, text: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes(text),
      ) as HTMLButtonElement;
    const withStateForms = (
      soDecisions: { sfc?: 'APPROVED' | 'RETURNED' | null; gtc?: 'APPROVED' | 'RETURNED' | null } = {},
    ): ClaimLetterDetail => ({
      ...detail,
      stateForms: [
        {
          formId: 22,
          name: 'SFC Status',
          returnable: true,
          lockReason: null,
          acceptedWithLetter: null,
          soDecision: soDecisions.sfc ?? null,
        },
        {
          formId: 35,
          name: 'Grant Transfer Certificate',
          returnable: true,
          lockReason: null,
          acceptedWithLetter: null,
          soDecision: soDecisions.gtc ?? null,
        },
      ],
    });

    beforeEach(() => {
      queryTab = null;
    });

    it('opens on this tab by default and switches to ULB Review, recording it in the URL', () => {
      const host = create();
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);

      expect(host.querySelector('#cl-panel-letter')).not.toBeNull();
      expect(host.querySelector('tbody tr')).toBeNull();

      button(host.querySelector('.cl-tabs') as HTMLElement, 'ULB Review').click();
      fixture.detectChanges();

      expect(host.querySelectorAll('tbody tr').length).toBe(2);
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { tab: 'ulbs' }, replaceUrl: true }),
      );
    });

    it('offers the signed letter in a new tab, with Approve and Return for the SO', () => {
      const host = create();

      const letter = host.querySelector('.cl-letter') as HTMLElement;
      expect(letter.textContent).toContain('AP-CL-003.pdf');
      expect(letter.textContent).toContain('Received');
      const pdf = Array.from(letter.querySelectorAll('a')).find((a) => a.textContent?.includes('View PDF'));
      expect(pdf?.getAttribute('href')).toBe('https://signed/file');
      expect(pdf?.getAttribute('target')).toBe('_blank');
      expect(button(letter, 'Approve')).toBeDefined();
      expect(button(letter, 'Return')).toBeDefined();
    });

    it('says when the State attached no signed letter, with no View PDF', () => {
      service.getClaimLetter.and.returnValue(of({ ...detail, signedClaimFile: null }));

      const letter = create().querySelector('.cl-letter') as HTMLElement;

      expect(letter.textContent).toContain('No signed claim letter attached');
      expect(letter.textContent).not.toContain('View PDF');
    });

    it('shows five cards with their status; SFC and GTC get Return and Approve, the rest send the SO to ULB Review', () => {
      service.getClaimLetter.and.returnValue(of(withStateForms()));
      const host = create();

      expect(stateDetail.getDetail).toHaveBeenCalledWith('s1', 'y1');
      expect(Array.from(host.querySelectorAll('.cl-form__name')).map((n) => n.textContent?.trim())).toEqual([
        'SFC Status',
        'Elected Bodies',
        'ULB-wise Grant Allocation',
        'FC Unspent Disclosure',
        'Grant Transfer Certificate',
      ]);
      const sfc = card(host, 'SFC Status');
      expect(sfc.textContent).toContain('Approved by PMU');
      expect(button(sfc, 'Return')).toBeDefined();
      expect(button(sfc, 'Approve')).toBeDefined();
      expect(sfc.querySelector('a')?.getAttribute('href')).toContain('review-state-submissions/s1/sfc-status');

      const elected = card(host, 'Elected Bodies');
      expect(elected.textContent).toContain('Returned for each ULB');
      button(elected, 'Return ULBs').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.tab()).toBe('ulbs');
    });

    it('has no View on a card MoHUA may not open yet', () => {
      const allocation = card(create(), 'ULB-wise Grant Allocation');

      expect(allocation.querySelector('a')).toBeNull();
    });

    it("marks SFC returned from its card, then blocks the letter's Approve until it is undone", () => {
      service.getClaimLetter.and.returnValue(of(withStateForms()));
      service.decideStateForm.and.returnValue(of('RETURNED'));
      const host = create();

      button(card(host, 'SFC Status'), 'Return').click();
      fixture.detectChanges();

      expect(service.decideStateForm).toHaveBeenCalledWith('c3', 22, 'RETURNED');
      const sfc = card(host, 'SFC Status');
      expect(sfc.textContent).toContain('Marked for return');
      expect(button(host.querySelector('.cl-letter') as HTMLElement, 'Approve').disabled).toBeTrue();
      expect(fixture.componentInstance.approveBlockedReason()).toContain('State form is marked returned');

      service.decideStateForm.and.returnValue(of(null));
      button(sfc, 'Undo').click();
      fixture.detectChanges();

      expect(service.decideStateForm).toHaveBeenCalledWith('c3', 22, 'PENDING');
      expect(button(host.querySelector('.cl-letter') as HTMLElement, 'Approve').disabled).toBeFalse();
    });

    it('shows an approved mark and keeps Approve on the letter open', () => {
      service.getClaimLetter.and.returnValue(of(withStateForms({ gtc: 'APPROVED' })));
      const host = create();

      expect(card(host, 'Grant Transfer Certificate').textContent).toContain('Approved by SO');
      expect(button(host.querySelector('.cl-letter') as HTMLElement, 'Approve').disabled).toBeFalse();
    });

    it('shows why a settled form cannot be decided, with no buttons', () => {
      service.getClaimLetter.and.returnValue(
        of({
          ...detail,
          stateForms: [
            {
              formId: 22,
              name: 'SFC Status',
              returnable: false,
              lockReason: 'ACCEPTED',
              acceptedWithLetter: 'Claim Letter 1',
            },
          ],
        }),
      );
      const sfc = card(create(), 'SFC Status');

      expect(sfc.textContent).toContain('Accepted');
      expect(button(sfc, 'Approve')).toBeUndefined();
      expect(button(sfc, 'Return')).toBeUndefined();
    });

    it('shows the save error and reloads the letter on a conflict', () => {
      service.getClaimLetter.and.returnValue(of(withStateForms()));
      service.decideStateForm.and.returnValue(
        throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Moved on' } })),
      );
      const snackbar = spyOn(TestBed.inject(UtilityService), 'triggerSnackbar');
      const host = create();

      button(card(host, 'Grant Transfer Certificate'), 'Approve').click();

      expect(snackbar).toHaveBeenCalledWith('Moved on', 'snackbar-danger');
      expect(service.getClaimLetter).toHaveBeenCalledTimes(2);
    });

    it('gives PMU and a closed letter only View on the cards', () => {
      isMohuaUser = false;
      service.getClaimLetter.and.returnValue(of(withStateForms()));
      let host = create();
      expect(button(card(host, 'SFC Status'), 'Approve')).toBeUndefined();
      expect(button(host.querySelector('.cl-letter') as HTMLElement, 'Approve')).toBeUndefined();

      fixture.destroy();
      isMohuaUser = true;
      service.getClaimLetter.and.returnValue(of({ ...detail, status: 5, statusLabel: 'Under Review by MoHUA' }));
      host = create();
      expect(button(card(host, 'SFC Status'), 'Approve')).toBeUndefined();
      expect(button(card(host, 'Elected Bodies'), 'Return ULBs')).toBeUndefined();
    });
  });

  it('lists the ULBs with their share in crore and an eligibility badge, numbered from 1', () => {
    const rows = Array.from(create().querySelectorAll('tbody tr'));

    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Visakhapatnam');
    expect(rows[0].textContent).toContain('₹112.3 cr');
    expect(rows[0].textContent).toContain('Eligible');
    expect(rows[0].querySelector('.cs-badge--bad')).toBeNull();
    expect(rows[1].textContent).toContain('Exemption sought');
    expect(rows[0].querySelectorAll('td')[0].textContent?.trim()).toBe('1');
  });

  it("opens the State's exemption request beside the pill, before and after MoHUA decides it, and only there", () => {
    const request = (ground: string) => ({
      ground,
      details: 'd',
      document: { name: 'a.pdf', url: 'https://signed/a' },
    });
    const [eligible, exempt] = ulbs.items;
    const trigger = (host: HTMLElement, row: number) =>
      host.querySelectorAll('tbody tr')[row].querySelector<HTMLButtonElement>('[data-cy="exemption-request-trigger"]');

    for (const status of [5, 6, 7]) {
      const exemptions = [
        { formId: 23, exemptionId: 'e1', status, request: request('Election') },
        { formId: 31, exemptionId: 'e1', status, request: request('Provisional') },
      ];
      service.getClaimLetterUlbs.and.returnValue(of({ ...ulbs, items: [eligible, { ...exempt, exemptions }] }));
      const host = create();
      expect(trigger(host, 0)).toBeNull();
      expect(trigger(host, 1)?.getAttribute('aria-label')).toContain('Vizianagaram');
      // Pill and icon on one line.
      const line = trigger(host, 1)!.closest('.flex-nowrap')!;
      expect(line.querySelector('.cs-badge')?.textContent).toContain('Exemption sought');
      trigger(host, 1)!.click();
      fixture.detectChanges();
      const card = document.querySelector('[data-cy="exemption-request-card"]')!;
      expect(Array.from(card.querySelectorAll('dl dd:first-of-type')).map((dd) => dd.textContent?.trim())).toEqual([
        'Election',
        'Provisional',
      ]);
      fixture.destroy();
    }

    // An older API sends no request: the pill stays on its own.
    const old = [{ formId: 23, exemptionId: 'e1', status: 5 }];
    service.getClaimLetterUlbs.and.returnValue(of({ ...ulbs, items: [eligible, { ...exempt, exemptions: old }] }));
    const host = create();
    expect(host.textContent).toContain('Exemption sought');
    expect(trigger(host, 1)).toBeNull();
  });

  it('shows a "Newly Formed ULB" pill with its own card, alone or under "Exemption sought"', () => {
    const autoExemption = {
      constitutedOn: '2025-12-13T00:00:00.000Z',
      gazetteNumber: '462',
      forms: ['Audited Financial Statements', 'DUR'],
      document: { name: 'gazette.pdf', url: 'https://signed/g' },
    };
    const request = { ground: 'Provisional', details: 'd', document: null };
    const [plain, exempt] = ulbs.items;
    const items = [
      plain,
      { ...plain, ulbId: 'u3', name: 'Tarapur', autoExemption },
      { ...exempt, exemptions: [{ formId: 31, exemptionId: 'e1', status: 5, request }], autoExemption },
    ];
    service.getClaimLetterUlbs.and.returnValue(of({ ...ulbs, items }));
    const host = create();
    const statusCells = Array.from(host.querySelectorAll('tbody tr')).map((tr) => tr.querySelectorAll('td')[3]);
    const pills = (cell: Element) => Array.from(cell.querySelectorAll('.cs-badge')).map((p) => p.textContent?.trim());

    expect(statusCells.map(pills)).toEqual([
      ['Eligible'],
      ['Newly Formed ULB'],
      ['Exemption sought', 'Newly Formed ULB'],
    ]);

    const triggers = Array.from(
      statusCells[2].querySelectorAll<HTMLButtonElement>('[data-cy="exemption-request-trigger"]'),
    );
    const opened = triggers.map((trigger) => {
      trigger.click();
      fixture.detectChanges();
      const card = document.querySelector('[data-cy="exemption-request-card"]')!;
      const shown = [card.querySelector('h3')?.textContent?.trim(), card.querySelector('dd')?.textContent?.trim()];
      card.querySelector<HTMLButtonElement>('[data-cy="exemption-request-close"]')!.click();
      fixture.detectChanges();
      return shown;
    });
    expect(opened).toEqual([
      ['Exemption request from the State', 'Provisional'],
      ['Newly Formed ULB', '13 Dec 2025'],
    ]);
  });

  it('links each ULB to its page, remembering this claim letter so Back returns here', () => {
    const link = create().querySelector('tbody tr a.cl-ulb-link') as HTMLAnchorElement;

    expect(link.textContent).toContain('Visakhapatnam');
    expect(link.getAttribute('href')).toContain('review-state-submissions/s1/ulb/u1');
    expect(link.getAttribute('href')).toContain('claimLetter=c3');
  });

  describe('per-ULB return marks', () => {
    const returnIcon = (host: HTMLElement, row: number) =>
      host.querySelectorAll<HTMLButtonElement>('tbody tr .cl-icon-btn--return')[row];
    const actionButton = (host: HTMLElement, text: string) =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('.cl-actions button')).find((b) =>
        b.textContent?.includes(text),
      ) as HTMLButtonElement;
    const returnedRow = () =>
      of({
        ...ulbs,
        items: [
          {
            ...ulbs.items[0],
            soDecision: {
              status: 'RETURNED' as const,
              ulbFormIds: [33],
              rowFormIds: [23],
              rejectExemptionFormIds: [],
              remark: 'Wrong IFSC',
              decidedAt: '2026-11-03T00:00:00.000Z',
            },
          },
          ulbs.items[1],
        ],
      });

    afterEach(() => TestBed.inject(MatDialog).closeAll());

    it('shows only a return icon on each ULB of a letter under SO review, and no badge while unmarked', () => {
      const host = create();

      expect(host.querySelectorAll('tbody tr .cl-icon-btn--return').length).toBe(2);
      expect(host.querySelectorAll('tbody tr .cl-icon-btn').length).toBe(2);
      expect(host.querySelector('tbody .cs-badge--bad')).toBeNull();
      expect(host.querySelector('.cl-hint__counts')?.textContent).toContain('0 of 10 ULBs marked for return');
    });

    it('says what happens to an unmarked ULB, and flags a marked one and the count in red', () => {
      service.getClaimLetter.and.returnValue(of({ ...detail, returnedUlbCount: 1 }));
      service.getClaimLetterUlbs.and.returnValue(returnedRow());
      const host = create();

      expect(host.querySelector('#cl-ulbs-heading')?.textContent).toContain('ULBs in this claim letter');
      const [marked, unmarked] = Array.from(host.querySelectorAll<HTMLElement>('tbody tr'));
      expect(marked.classList).toContain('cl-row--returned');
      expect(marked.querySelector('.cl-icon-btn--active')).not.toBeNull();
      expect(unmarked.querySelector('.cl-pending')?.textContent).toContain('Approves with the letter');
      expect(host.querySelector('.cl-hint__counts')?.classList).toContain('cl-hint__counts--some');
    });

    it("shows PMU the SO's saved marks read-only while the letter is under SO review", () => {
      isMohuaUser = false;
      service.getClaimLetter.and.returnValue(of({ ...detail, returnedUlbCount: 1 }));
      service.getClaimLetterUlbs.and.returnValue(returnedRow());
      const host = create();

      const [marked] = Array.from(host.querySelectorAll<HTMLElement>('tbody tr'));
      expect(marked.classList).toContain('cl-row--returned');
      expect(marked.querySelector('.cs-badge--bad')?.textContent).toContain('Returned');
      expect(marked.textContent).toContain('Wrong IFSC');
      expect(host.querySelector('.cl-hint__counts')?.textContent).toContain('1 of 10 ULBs marked for return');
      expect(host.querySelector('tbody .cl-link-btn')).toBeNull(); // no Clear
      expect(host.querySelector('tbody .cl-icon-btn')).toBeNull(); // no Return column
      expect(host.querySelector('.cl-actions')).toBeNull();
    });

    it('clears a return mark, updating the row and the count without reloading', () => {
      service.getClaimLetter.and.returnValue(of({ ...detail, returnedUlbCount: 1 }));
      service.getClaimLetterUlbs.and.returnValue(returnedRow());
      service.decideUlb.and.returnValue(of(null));
      const host = create();
      service.getClaimLetter.calls.reset();

      (host.querySelector('tbody .cl-link-btn') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(service.decideUlb).toHaveBeenCalledOnceWith('c3', 'u1', { status: 'PENDING' });
      expect(host.querySelector('tbody .cs-badge--bad')).toBeNull();
      expect(host.querySelector('.cl-hint__counts')?.textContent).toContain('0 of 10');
      expect(service.getClaimLetter).not.toHaveBeenCalled();
    });

    it("keeps the row-mark count in step, so the return dialog's warning about other letters follows it", () => {
      // The page loaded with one ULB marked with an Elected Body row.
      service.getClaimLetter.and.returnValue(of({ ...detail, returnedUlbCount: 1, returnedRowUlbCount: 1 }));
      service.getClaimLetterUlbs.and.returnValue(returnedRow());
      service.decideUlb.and.returnValue(of(null));
      const host = create();

      (host.querySelector('tbody .cl-link-btn') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(fixture.componentInstance.letter()?.returnedRowUlbCount).toBe(0);
    });

    it('counts a ULB newly marked with a State-form row, which the page did not have when it loaded', () => {
      service.decideUlb.and.returnValue(
        of({
          status: 'RETURNED' as const,
          ulbFormIds: [],
          rowFormIds: [23],
          rejectExemptionFormIds: [],
          remark: 'Wrong ward count',
          decidedAt: '2026-11-20T00:00:00.000Z',
        }),
      );
      create();

      fixture.componentInstance['saveDecision'](ulbs.items[0], {
        status: 'RETURNED',
        ulbFormIds: [],
        rowFormIds: [23],
        rejectExemptionFormIds: [],
        remark: 'Wrong ward count',
      });

      expect(fixture.componentInstance.letter()).toEqual(
        jasmine.objectContaining({ returnedUlbCount: 1, returnedRowUlbCount: 1 }),
      );
    });

    it('paints a ULB of a returned letter red only when the return reopened something for it', () => {
      service.getClaimLetter.and.returnValue(of({ ...detail, status: 16, statusLabel: 'Returned for Correction' }));
      const mark = {
        status: 'RETURNED' as const,
        ulbFormIds: [33],
        rowFormIds: [],
        rejectExemptionFormIds: [],
        remark: 'Wrong IFSC',
        decidedAt: '2026-11-03T00:00:00.000Z',
      };
      service.getClaimLetterUlbs.and.returnValue(
        of({
          ...ulbs,
          items: [
            // Marked, but the letter came back with another letter's State form: nothing reopened for it.
            { ...ulbs.items[0], soDecision: mark, returnedFormIds: [] },
            { ...ulbs.items[1], soDecision: mark, returnedFormIds: [33] },
          ],
        }),
      );
      const host = create();

      const [notReturned, returned] = Array.from(host.querySelectorAll<HTMLElement>('tbody tr'));
      expect(notReturned.classList).not.toContain('cl-row--returned');
      expect(returned.classList).toContain('cl-row--returned');
    });

    it('lists only the exemptions in the return dialog of an "Eligible via exemption" ULB', () => {
      service.getClaimLetterUlbs.and.returnValue(
        of({
          ...ulbs,
          items: [ulbs.items[0], { ...ulbs.items[1], exemptions: [{ formId: 23, exemptionId: 'e1', status: 5 }] }],
        }),
      );
      const host = create();

      returnIcon(host, 1).click();
      TestBed.tick(); // the dialog lives in the overlay, outside the fixture

      const dialog = document.querySelector('app-mohua-return-claim-letter-dialog')?.textContent ?? '';
      expect(dialog).toContain('Elected Bodies (exemption under review)');
      expect(dialog).not.toContain('PFMS Bank Account');
    });

    it('says the Approve confirmation also approves the forms and pending exemptions, and which State forms it settles, in green', () => {
      const confirm = spyOn(TestBed.inject(ConfirmDialogService), 'confirm').and.returnValue(of(false));
      service.getClaimLetter.and.returnValue(
        of({
          ...detail,
          pendingExemptionCount: 2,
          stateForms: [
            { formId: 22, name: 'SFC Status', returnable: true, lockReason: null, acceptedWithLetter: null },
            {
              formId: 35,
              name: 'Grant Transfer Certificate',
              returnable: true,
              lockReason: null,
              acceptedWithLetter: null,
            },
          ],
        }),
      );
      const host = create();

      actionButton(host, 'Approve').click();

      const data = confirm.calls.mostRecent().args[0]!;
      expect(data.message).toContain(
        'This also approves its State and ULB forms and 2 pending exemption request(s). ' +
          "SFC Status and Grant Transfer Certificate will then be final for all of this State's claim letters.",
      );
      expect(data.confirmButtonColor).toBe('success');
    });

    it('names only the State forms this approval settles', () => {
      const confirm = spyOn(TestBed.inject(ConfirmDialogService), 'confirm').and.returnValue(of(false));
      service.getClaimLetter.and.returnValue(
        of({
          ...detail,
          stateForms: [
            {
              formId: 22,
              name: 'SFC Status',
              returnable: false,
              lockReason: 'ACCEPTED',
              acceptedWithLetter: 'Claim Letter 1',
            },
            {
              formId: 35,
              name: 'Grant Transfer Certificate',
              returnable: true,
              lockReason: null,
              acceptedWithLetter: null,
            },
          ],
        }),
      );
      const host = create();

      actionButton(host, 'Approve').click();

      const message = confirm.calls.mostRecent().args[0]!.message ?? '';
      expect(message).toContain("Grant Transfer Certificate will then be final for all of this State's claim letters.");
      expect(message).not.toContain('SFC Status');
    });

    it('leaves exemptions and the finality line out when nothing is pending and SFC/GTC are already settled', () => {
      const confirm = spyOn(TestBed.inject(ConfirmDialogService), 'confirm').and.returnValue(of(false));
      service.getClaimLetter.and.returnValue(
        of({
          ...detail,
          pendingExemptionCount: 0,
          stateForms: [
            {
              formId: 22,
              name: 'SFC Status',
              returnable: false,
              lockReason: 'ACCEPTED',
              acceptedWithLetter: 'Claim Letter 1',
            },
            {
              formId: 35,
              name: 'Grant Transfer Certificate',
              returnable: false,
              lockReason: 'EXEMPTED',
              acceptedWithLetter: null,
            },
          ],
        }),
      );
      const host = create();

      actionButton(host, 'Approve').click();

      const message = confirm.calls.mostRecent().args[0]!.message ?? '';
      expect(message).toMatch(/This also approves its State and ULB forms\.$/);
      expect(message).not.toContain('exemption');
      expect(message).not.toContain('final');
    });

    it('opens the return dialog for that one ULB from its return icon', () => {
      const host = create();

      returnIcon(host, 1).click();
      TestBed.tick(); // the dialog lives in the overlay, outside the fixture

      const dialog = document.querySelector('app-mohua-return-claim-letter-dialog');
      expect(dialog?.textContent).toContain('Return Vizianagaram for correction?');
      expect(dialog?.textContent).toContain("this ULB's row only");
    });

    it('shows a returned ULB with its picks and remark, and blocks Approve while any ULB is returned', () => {
      service.getClaimLetter.and.returnValue(of({ ...detail, returnedUlbCount: 1 }));
      service.getClaimLetterUlbs.and.returnValue(returnedRow());
      const host = create();

      const row = host.querySelectorAll('tbody tr')[0].textContent ?? '';
      expect(row).toContain('Returned');
      expect(row).toContain('PFMS Bank Account, Elected Bodies — Wrong IFSC');
      expect(actionButton(host, 'Approve').disabled).toBeTrue();
      expect(actionButton(host, 'Return Claim Letter').textContent).toContain('(1)');
    });

    it('opens the letter-level return with the State-wide items from Return Claim Letter', () => {
      const host = create();

      actionButton(host, 'Return Claim Letter').click();
      TestBed.tick(); // the dialog lives in the overlay, outside the fixture

      const dialog = document.querySelector('app-mohua-return-claim-letter-dialog');
      expect(dialog?.textContent).toContain('Return this claim letter for correction?');
      expect(dialog?.textContent).toContain('Grant Transfer Certificate');
      expect(dialog?.textContent).not.toContain('Elected Bodies');
    });
  });

  describe('Approve', () => {
    let confirmDialog: jasmine.SpyObj<ConfirmDialogService>;
    let snackbar: jasmine.Spy;
    const approved: ClaimLetterDetail = { ...detail, revision: 4, status: 5, statusLabel: 'Under Review by MoHUA' };

    const approveButton = (host: HTMLElement) =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('.cl-actions button')).find((b) =>
        b.textContent?.includes('Approve'),
      ) as HTMLButtonElement;

    beforeEach(() => {
      confirmDialog = jasmine.createSpyObj<ConfirmDialogService>('ConfirmDialogService', ['confirm']);
      confirmDialog.confirm.and.returnValue(of(true));
      TestBed.overrideProvider(ConfirmDialogService, { useValue: confirmDialog });
      snackbar = spyOn(TestBed.inject(UtilityService), 'triggerSnackbar');
      service.approveClaimLetter.and.returnValue(of(approved));
    });

    it('asks for confirmation, approves with the revision the page showed, then shows the letter as under MoHUA review and read-only', () => {
      const host = create();

      approveButton(host).click();
      fixture.detectChanges();

      expect(confirmDialog.confirm).toHaveBeenCalledWith(
        jasmine.objectContaining({
          title: 'Approve this claim letter?',
          message: jasmine.stringContaining('AP-CL-003'),
        }),
      );
      expect(service.approveClaimLetter).toHaveBeenCalledOnceWith('c3', 3);
      expect(snackbar).toHaveBeenCalledWith('Claim letter approved.', 'snackbar-success');
      expect(host.querySelector('.cl-actions')).toBeNull();
      expect(host.querySelector('.cs-badge')?.textContent).toContain('Approved');
    });

    it('does nothing when the confirmation is cancelled', () => {
      confirmDialog.confirm.and.returnValue(of(false));
      const host = create();

      approveButton(host).click();

      expect(service.approveClaimLetter).not.toHaveBeenCalled();
    });

    it('shows the server message and reloads the letter when it changed meanwhile (409)', () => {
      service.approveClaimLetter.and.returnValue(
        throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'The claim letter changed.' } })),
      );
      const host = create();
      service.getClaimLetter.calls.reset();

      approveButton(host).click();
      fixture.detectChanges();

      expect(snackbar).toHaveBeenCalledWith('The claim letter changed.', 'snackbar-danger');
      expect(service.getClaimLetter).toHaveBeenCalledTimes(1);
      expect(approveButton(host).disabled).toBeFalse();
    });
  });

  describe('Elected Body term flags', () => {
    const termView = {
      today: '2026-12-22',
      cutoff: '2026-12-29',
      defaultCutoff: '2026-12-29',
      flagWithin: '1w',
      filterWindows: ['1w', '1m'],
      blocksEnded: true,
      flaggedCount: 2,
      flaggedUlbIds: ['u1', 'u2'],
    };
    const remark = 'Elected body term ends before 29 Dec 2026. Update with the latest election details.';

    beforeEach(() => {
      service.getClaimLetterUlbs.and.returnValue(
        of({
          ...ulbs,
          items: [
            { ...ulbs.items[0], expiry: { state: 'FLAGGED' as const, expiresOn: '2026-12-26', daysLeft: 4 } },
            ulbs.items[1],
          ],
          expiry: termView,
        }),
      );
      spyOn(MatDialog.prototype, 'open').and.returnValue({ afterClosed: () => of(remark) } as never);
    });

    it('shows the cutoff line, a clock beside a flagged ULB, and Mark 2 for return to the SO', () => {
      const host = create();
      expect(host.querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain(
        '2 ULBs have a term ending before 29 Dec 2026 (1 week from today).',
      );
      expect(host.querySelectorAll('tbody [data-cy="term-expiry-icon"]').length).toBe(1);
      expect(host.querySelector('[data-cy="so-mark-flagged"]')?.textContent?.trim()).toBe('Mark 2 for return');
    });

    it('gives PMU the line but not the button', () => {
      isMohuaUser = false;
      const host = create();
      expect(host.querySelector('[data-cy="term-expiry-line"]')).not.toBeNull();
      expect(host.querySelector('[data-cy="so-mark-flagged"]')).toBeNull();
    });

    it('reloads from the top with the picked cutoff, and keeps it when more ULBs load', () => {
      create();
      fixture.componentInstance.onCutoffChange('2027-01-22');
      expect(service.getClaimLetterUlbs.calls.mostRecent().args[1]).toEqual({
        search: '',
        page: 1,
        limit: 50,
        expiryBefore: '2027-01-22',
      });
      fixture.componentInstance.onFlaggedOnlyChange(true);
      expect(service.getClaimLetterUlbs.calls.mostRecent().args[1]).toEqual({
        search: '',
        page: 1,
        limit: 50,
        expiryBefore: '2027-01-22',
        flaggedOnly: true,
      });
    });

    it('drops "only flagged" once the letter has no term check (approved), so every ULB shows again', () => {
      create();
      fixture.componentInstance.onFlaggedOnlyChange(true);
      expect(service.getClaimLetterUlbs.calls.mostRecent().args[1]).toEqual(
        jasmine.objectContaining({ flaggedOnly: true }),
      );

      // The reload after approving: the letter is past SO review, so the API sends no term check.
      service.getClaimLetterUlbs.calls.reset();
      service.getClaimLetterUlbs.and.returnValue(of({ ...ulbs, expiry: null }));
      fixture.componentInstance.loadUlbs();
      fixture.detectChanges();

      expect(service.getClaimLetterUlbs).toHaveBeenCalledTimes(2);
      expect(service.getClaimLetterUlbs.calls.mostRecent().args[1]).toEqual({ search: '', page: 1, limit: 50 });
      expect(fixture.componentInstance.flaggedOnly()).toBeFalse();
      expect(fixture.componentInstance.ulbs()?.items.length).toBe(ulbs.items.length);
    });

    it('holds every decision while the letter reloads, with the old copy still on screen', () => {
      const host = create();
      const reload = new Subject<ClaimLetterDetail>();
      service.getClaimLetter.and.returnValue(reload);

      fixture.componentInstance.load();
      fixture.detectChanges();
      expect(fixture.componentInstance.busy()).toBeTrue();
      expect(host.querySelector('[data-cy="so-mark-flagged"]')).not.toBeNull();
      expect((host.querySelector('[data-cy="so-mark-flagged"]') as HTMLButtonElement).disabled).toBeTrue();

      reload.next(detail);
      fixture.detectChanges();
      expect(fixture.componentInstance.busy()).toBeFalse();
    });

    it('holds Mark while the ULBs for a new cutoff load, and after that load fails', () => {
      const host = create();
      const mark = () => host.querySelector('[data-cy="so-mark-flagged"]') as HTMLButtonElement;
      const pending = new Subject<ClaimLetterUlbs>();
      service.getClaimLetterUlbs.and.returnValue(pending);

      fixture.componentInstance.onCutoffChange('2027-01-22');
      fixture.detectChanges();
      expect(mark().disabled).toBeTrue();
      fixture.componentInstance.markFlaggedForReturn();
      expect(MatDialog.prototype.open).not.toHaveBeenCalled();

      pending.error(new Error('boom'));
      fixture.detectChanges();
      fixture.componentInstance.markFlaggedForReturn();
      expect(MatDialog.prototype.open).not.toHaveBeenCalled();
    });

    it('marks every flagged ULB for return with the Elected Body row, names the skipped ones, and reloads', () => {
      service.decideUlbs.and.returnValue(
        of({
          markedUlbIds: ['u1'],
          skipped: [{ ulbId: 'u2', name: 'Vizianagaram', reason: 'Eligible via exemption' }],
          soDecision: null,
        }),
      );
      const snackbar = spyOn(TestBed.inject(UtilityService), 'triggerSnackbar');
      const host = create();
      (host.querySelector('[data-cy="so-mark-flagged"]') as HTMLButtonElement).click();

      expect(service.decideUlbs).toHaveBeenCalledOnceWith('c3', { ulbIds: ['u1', 'u2'], rowFormIds: [23], remark });
      expect(snackbar).toHaveBeenCalledWith(
        '1 ULB marked for return. 1 ULB left for you to decide: Vizianagaram.',
        'snackbar-success',
        { persistent: true },
      );
      expect(service.getClaimLetter).toHaveBeenCalledTimes(2);
    });
  });

  it('is read-only once the letter is past SO review: no decision icons and no approve or return buttons', () => {
    service.getClaimLetter.and.returnValue(of({ ...detail, status: 5, statusLabel: 'Under Review by MoHUA' }));

    const host = create();

    expect(host.querySelector('.cl-icon-btn')).toBeNull();
    expect(host.querySelector('.cl-actions')).toBeNull();
    expect(host.querySelector('tbody tr a.cl-ulb-link')).not.toBeNull();
  });

  describe('ULB list of a long letter', () => {
    const all = Array.from({ length: 230 }, (_, i) => ({ ...ulbs.items[0], ulbId: `u${i + 1}`, name: `ULB ${i + 1}` }));
    type Query = { search?: string; page?: number; limit?: number };
    /** As the API answers: searched, sorted by name, one page; past the end, the last page. */
    const answer = ({ search = '', page: asked = 1, limit = 20 }: Query): ClaimLetterUlbs => {
      const found = all.filter((ulb) => ulb.name.includes(search));
      const totalPages = Math.max(1, Math.ceil(found.length / limit));
      const page = Math.min(asked, totalPages);
      return {
        items: found.slice((page - 1) * limit, page * limit),
        pagination: { page, limit, total: found.length, totalPages },
      };
    };
    const rows = (host: HTMLElement) => Array.from(host.querySelectorAll('tbody tr'));
    const shown = (host: HTMLElement) => host.querySelector('.cl-ulbs [role="status"]')?.textContent;
    const more = () => {
      fixture.componentInstance.loadMoreUlbs();
      fixture.detectChanges();
    };
    const type = (host: HTMLElement, term: string) => {
      const input = host.querySelector('input[type="search"]') as HTMLInputElement;
      input.value = term;
      input.dispatchEvent(new Event('input'));
    };

    beforeEach(() => service.getClaimLetterUlbs.and.callFake((_id, query) => of(answer(query))));

    it('adds the next ULBs below, numbered on, up to the last one, with no page buttons', () => {
      const host = create();
      expect(service.getClaimLetterUlbs).toHaveBeenCalledOnceWith('c3', { search: '', page: 1, limit: 50 });
      expect(shown(host)).toBe('Showing 50 of 230 ULBs');
      expect(host.querySelector('nav')).toBeNull();

      more();
      expect(service.getClaimLetterUlbs.calls.mostRecent().args[1]).toEqual({ search: '', page: 2, limit: 50 });
      expect(rows(host).length).toBe(100);
      expect(rows(host)[50].querySelector('td')?.textContent).toBe('51');
      expect(rows(host)[50].textContent).toContain('ULB 51');

      more();
      more();
      expect(fixture.componentInstance.canLoadMoreUlbs()).toBeTrue();
      more();
      expect(shown(host)).toBe('Showing 230 of 230 ULBs');
      expect(new Set(rows(host).map((row) => row.textContent)).size).toBe(230);
      expect(fixture.componentInstance.canLoadMoreUlbs()).toBeFalse();
    });

    it('searches all the ULBs after a short pause, from the first match', fakeAsync(() => {
      const host = create();
      more();
      service.getClaimLetterUlbs.calls.reset();

      type(host, 'ULB 22');
      tick(299);
      expect(service.getClaimLetterUlbs).not.toHaveBeenCalled();
      tick(1);
      fixture.detectChanges();

      expect(service.getClaimLetterUlbs).toHaveBeenCalledOnceWith('c3', { search: 'ULB 22', page: 1, limit: 50 });
      // Only 22 of these were loaded before.
      expect(rows(host).length).toBe(11);
      expect(shown(host)).toBe('Showing 11 of 11 ULBs');
    }));

    it('ignores a late answer to an older search, and to a load of more that a search overtook', fakeAsync(() => {
      const answers: Subject<ClaimLetterUlbs>[] = [];
      const host = create();
      service.getClaimLetterUlbs.and.callFake(() => {
        answers.push(new Subject<ClaimLetterUlbs>());
        return answers[answers.length - 1];
      });
      more();
      type(host, 'ULB 1');
      tick(300);
      type(host, 'ULB 22');
      tick(300);

      answers[2].next(answer({ search: 'ULB 22', limit: 50 }));
      answers[2].complete();
      answers[1].next(answer({ search: 'ULB 1', limit: 50 }));
      answers[1].complete();
      answers[0].next(answer({ page: 2, limit: 50 }));
      answers[0].complete();
      fixture.detectChanges();

      expect(shown(host)).toBe('Showing 11 of 11 ULBs');
      expect(fixture.componentInstance.ulbsLoading()).toBeFalse();
    }));

    it('keeps the ULBs shown when loading more fails, does not retry by itself, and goes on from Try again', () => {
      const host = create();
      service.getClaimLetterUlbs.and.returnValue(throwError(() => new Error('boom')));
      more();
      expect(rows(host).length).toBe(50);
      expect(host.querySelector('.cl-ulbs [role="alert"]')?.textContent).toContain('Could not load more ULBs');
      expect(fixture.componentInstance.canLoadMoreUlbs()).toBeFalse();

      service.getClaimLetterUlbs.and.callFake((_id, query) => of(answer(query)));
      const retry = Array.from(host.querySelectorAll<HTMLButtonElement>('.cl-ulbs button')).find((b) =>
        b.textContent?.includes('Try again'),
      );
      retry!.click();
      fixture.detectChanges();
      expect(rows(host).length).toBe(100);
      expect(host.querySelector('.cl-ulbs [role="alert"]')).toBeNull();
    });

    it('lists each match once when a failed search is tried again far down the list', fakeAsync(() => {
      const host = create();
      more();
      more();
      more();
      service.getClaimLetterUlbs.and.returnValue(throwError(() => new Error('boom')));
      type(host, 'ULB 22');
      tick(300);
      fixture.detectChanges();
      expect(host.querySelector('.cl-ulbs [role="alert"]')?.textContent).toContain('Could not load the ULBs');

      service.getClaimLetterUlbs.and.callFake((_id, query) => of(answer(query)));
      (host.querySelector('.cl-ulbs [role="alert"] button') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(rows(host).length).toBe(11);
      expect(shown(host)).toBe('Showing 11 of 11 ULBs');
    }));

    it('lists each match once on coming back from a ULB opened before the search was answered', fakeAsync(() => {
      const places = fakePlaces();
      const left = create();
      more();
      more();
      more();
      service.getClaimLetterUlbs.and.returnValue(NEVER);
      type(left, 'ULB 22');
      tick(300);
      places.leave();
      fixture.destroy();

      service.getClaimLetterUlbs.and.callFake((_id, query) => of(answer(query)));
      const host = create();
      expect(rows(host).length).toBe(11);
      expect(shown(host)).toBe('Showing 11 of 11 ULBs');
    }));

    it('keeps a return mark made while more ULBs were on their way', () => {
      const host = create();
      const next = new Subject<ClaimLetterUlbs>();
      service.getClaimLetterUlbs.and.returnValue(next);
      more();
      const decision = { status: 'RETURNED', ulbFormIds: [33], rowFormIds: [], remark: 'x' };
      service.decideUlb.and.returnValue(of(decision as unknown as ClaimLetterSoDecision));
      fixture.componentInstance.clearDecision(fixture.componentInstance.ulbs()!.items[4]);

      next.next(answer({ page: 2, limit: 50 }));
      next.complete();
      fixture.detectChanges();
      expect(rows(host).length).toBe(100);
      expect(rows(host)[4].classList).toContain('cl-row--returned');
    });

    it('loads as many ULBs again when the list is reloaded (after Approve or Return)', () => {
      const host = create();
      more();
      more();
      service.getClaimLetterUlbs.calls.reset();

      fixture.componentInstance.loadUlbs();
      fixture.detectChanges();
      expect(service.getClaimLetterUlbs.calls.allArgs().map(([, query]) => query)).toEqual([
        { search: '', page: 1, limit: 100 },
        { search: '', page: 2, limit: 100 },
      ]);
      expect(rows(host).length).toBe(200);

      more();
      expect(service.getClaimLetterUlbs.calls.mostRecent().args[1]).toEqual({ search: '', page: 5, limit: 50 });
      expect(rows(host)[200].textContent).toContain('ULB 201');
    });

    it('comes back to its search and as many ULBs, and gives its number as its name', fakeAsync(() => {
      const places = fakePlaces();
      const left = create();
      type(left, 'ULB 1');
      tick(300);
      more();
      more();
      expect(fixture.componentInstance.ulbs()!.items.length).toBe(111);
      expect(places.leave()).toBe(detail.number);
      fixture.destroy();
      service.getClaimLetterUlbs.calls.reset();

      const host = create();
      expect(service.getClaimLetterUlbs.calls.allArgs().map(([, query]) => query)).toEqual([
        { search: 'ULB 1', page: 1, limit: 100 },
        { search: 'ULB 1', page: 2, limit: 100 },
      ]);
      expect(rows(host).length).toBe(111);
      expect(host.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('ULB 1');
    }));
  });

  it('shows an error with a retry when the letter cannot be loaded', () => {
    service.getClaimLetter.and.returnValue(throwError(() => new Error('boom')));

    expect(create().querySelector('[role="alert"]')?.textContent).toContain('Could not load this claim letter');
  });
});
