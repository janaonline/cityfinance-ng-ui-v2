import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { delay, of, throwError } from 'rxjs';
import { AuthPermissionService } from '../../../../../core/auth/auth-permission.service';
import { XviFcModuleComponent } from '../../../xvi-fc-module.component';
import { XvifcModuleService } from '../../../xvi-fc-module.service';
import { MohuaStateDetailService } from '../../state-detail/mohua-state-detail.service';
import { ClaimLetterDetail, ClaimLetterUlbRow } from '../claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission.service';
import { ClaimLetterDetailComponent } from './claim-letter-detail.component';

const menuOpen = signal(false);

/** Opened on a small screen, the side menu and its backdrop cover the page. */
@Component({
  selector: 'app-menu',
  template: `
    @if (open()) {
      <div data-cy="menu" style="position: fixed; inset: 0"></div>
    }
  `,
})
class MenuStubComponent {
  readonly model = input<unknown>();
  readonly open = menuOpen;
}

@Component({ template: 'ULB forms' })
class UlbPageComponent {}

const TOTAL = 230;
const letter = {
  id: 'c3',
  revision: 3,
  number: 'UP-CL-001',
  batchNumber: 1,
  state: { id: 's1', name: 'Uttar Pradesh' },
  status: 15,
  statusLabel: 'Under Review by SO',
  signedClaimFile: null,
  summary: { totalCities: TOTAL },
  returnDetails: null,
  returnedUlbCount: 0,
  pendingExemptionCount: 0,
} as unknown as ClaimLetterDetail;
const allUlbs = Array.from(
  { length: TOTAL },
  (_, i) =>
    ({
      ulbId: `u${i + 1}`,
      name: `ULB ${i + 1}`,
      installmentShare: 10_000_000,
      ulbStatus: 'ELIGIBLE',
      returnedFormIds: [],
      soDecision: null,
      exemptions: [],
    }) as unknown as ClaimLetterUlbRow,
);

/** The claim letter in the real page frame, whose content pane does the scrolling. */
describe('ClaimLetterDetailComponent: scrolling a long letter', () => {
  let fixture: ComponentFixture<XviFcModuleComponent>;
  let requests: { page: number; limit: number }[];

  const host = () => fixture.nativeElement as HTMLElement;
  const pane = () => host().querySelector('.component-content') as HTMLElement;
  const rows = () => host().querySelectorAll<HTMLElement>('tbody tr');
  const topInPane = (element: Element) => element.getBoundingClientRect().top - pane().getBoundingClientRect().top;
  const until = async (isDone: () => boolean) => {
    for (let i = 0; i < 100 && !isDone(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isDone()).withContext(isDone.toString()).toBeTrue();
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

  beforeEach(async () => {
    requests = [];
    menuOpen.set(false);
    TestBed.configureTestingModule({
      imports: [XviFcModuleComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([
          { path: 'claims-submission/:stateId/letter/:claimLetterId', component: ClaimLetterDetailComponent },
          { path: '**', component: UlbPageComponent },
        ]),
        {
          provide: XvifcModuleService,
          useValue: {
            syncContextFromRoute: () => undefined,
            role: signal('MOHUA'),
            yearId: signal('y1'),
            sideMenuModel: signal({}),
            isDataSubmissionShell: signal(false),
          },
        },
        {
          provide: AuthPermissionService,
          useValue: {
            isMohuaUser: () => true,
            canApproveStateSubmissions: () => true,
            canIssueOfficeMemorandum: () => true,
          },
        },
        { provide: MohuaStateDetailService, useValue: { getDetail: () => of({ forms: [] }).pipe(delay(5)) } },
        {
          provide: ClaimsSubmissionService,
          useValue: {
            getClaimLetter: () => of(letter).pipe(delay(5)),
            decideUlb: () => throwError(() => new HttpErrorResponse({ status: 409 })),
            getClaimLetterUlbs: (_id: string, { page: asked, limit }: { page: number; limit: number }) => {
              requests.push({ page: asked, limit });
              const totalPages = Math.ceil(TOTAL / limit);
              const page = Math.min(asked, totalPages);
              const items = allUlbs.slice((page - 1) * limit, page * limit);
              const pagination = { page, limit, total: TOTAL, totalPages };
              return of({ items, pagination }).pipe(delay(5));
            },
          },
        },
      ],
    }).overrideComponent(XviFcModuleComponent, { set: { imports: [MenuStubComponent, RouterOutlet] } });
    TestBed.inject(Router).setUpLocationChangeListener();
    fixture = TestBed.createComponent(XviFcModuleComponent);
    fixture.autoDetectChanges();
    await TestBed.inject(Router).navigateByUrl('/claims-submission/s1/letter/c3');
    await until(() => !!host().querySelector('#cl-tab-ulbs'));
    (host().querySelector('#cl-tab-ulbs') as HTMLElement).click();
    await until(() => rows().length === 50 && TestBed.inject(Router).url.endsWith('?tab=ulbs'));
  });

  const scrollToRow = async (row: number) => {
    // Jasmine's report above the page grows with every spec, and pushes it out of the window in a complete run.
    host().scrollIntoView({ behavior: 'instant' });
    while (rows().length < row) {
      const shown = rows().length;
      pane().scrollTop = pane().scrollHeight;
      await until(() => rows().length > shown);
    }
    pane().scrollTop += topInPane(rows()[row - 1]) - 200;
    await settle();
  };

  it('loads nothing more until the user scrolls, then goes on to the last ULB and stops', async () => {
    await settle();
    expect(requests).toEqual([{ page: 1, limit: 50 }]);

    await scrollToRow(TOTAL);
    pane().scrollTop = pane().scrollHeight;
    await settle();
    expect(requests.map((r) => r.page)).toEqual([1, 2, 3, 4, 5]);
    expect(rows().length).toBe(TOTAL);
    expect(rows()[TOTAL - 1].textContent).toContain('ULB 230');
  });

  it('keeps the search box and the Return / Approve buttons at the top of the pane', async () => {
    await scrollToRow(120);
    const bar = host().querySelector('.cl-ulbs__bar') as HTMLElement;

    expect(Math.abs(topInPane(bar))).toBeLessThanOrEqual(1);
    const box = bar.getBoundingClientRect();
    expect(bar.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))).toBeTrue();
    expect(bar.querySelector('input[type="search"]')).not.toBeNull();
    expect(bar.querySelectorAll('.cl-actions button').length).toBe(2);
  });

  it('leaves the side menu on top when it is opened over the bar', async () => {
    await scrollToRow(120);
    const bar = host().querySelector('.cl-ulbs__bar')!.getBoundingClientRect();
    const atBar = () => document.elementFromPoint(bar.left + 20, bar.top + bar.height / 2);
    expect(atBar()?.closest('.cl-ulbs__bar')).not.toBeNull();

    menuOpen.set(true);
    await settle();
    expect(atBar()?.getAttribute('data-cy')).toBe('menu');
  });

  // Karma runs the specs in a frame, so its width stands in for the screen's.
  for (const width of [600, 1200]) {
    it(`scrolls a focused row clear of the bar on a screen ${width} px wide`, async () => {
      const screen = window.frameElement as HTMLElement;
      const before = screen.style.width;
      screen.style.width = `${width}px`;
      try {
        await scrollToRow(120);
        const bar = host().querySelector('.cl-ulbs__bar') as HTMLElement;
        for (const control of ['a.cl-ulb-link', '.cl-icon-btn--return']) {
          const element = rows()[119].querySelector<HTMLElement>(control)!;
          pane().scrollTop += topInPane(element) - 5;
          expect(topInPane(element)).toBeLessThan(bar.offsetHeight);
          element.focus();
          expect(topInPane(element)).withContext(control).toBeGreaterThanOrEqual(bar.offsetHeight);
        }
      } finally {
        screen.style.width = before;
      }
    });
  }

  it('keeps the place in the list when a conflict makes it load the letter again', async () => {
    await scrollToRow(120);
    const top = topInPane(rows()[119]);
    requests = [];
    const page = fixture.debugElement.query((d) => d.componentInstance instanceof ClaimLetterDetailComponent)
      .componentInstance as ClaimLetterDetailComponent;
    page.clearDecision(page.ulbs()!.items[119]);
    await until(() => requests.length === 2);
    await settle();

    expect(rows().length).toBe(200);
    expect(Math.abs(topInPane(rows()[119]) - top)).toBeLessThanOrEqual(2);
  });

  it('shows the same ULB in the same place after opening it and going back', async () => {
    await scrollToRow(120);
    const top = topInPane(rows()[119]);
    requests = [];
    (rows()[119].querySelector('a.cl-ulb-link') as HTMLElement).click();
    await until(() => host().textContent!.includes('ULB forms'));

    TestBed.inject(Location).back();
    await until(() => rows().length > 0);
    await settle();
    expect(requests.slice(0, 2)).toEqual([
      { page: 1, limit: 100 },
      { page: 2, limit: 100 },
    ]);
    expect(rows()[119].textContent).toContain('ULB 120');
    expect(Math.abs(topInPane(rows()[119]) - top)).toBeLessThanOrEqual(2);
    expect(host().querySelector('#cl-tab-ulbs')?.getAttribute('aria-selected')).toBe('true');
  });

  it('starts at the top of the list for a new search', async () => {
    await scrollToRow(120);
    const search = host().querySelector('input[type="search"]') as HTMLInputElement;
    search.value = 'ULB';
    search.dispatchEvent(new Event('input'));
    await until(() => rows().length === 50);

    expect(topInPane(host().querySelector('#cl-ulbs-heading')!)).toBeGreaterThanOrEqual(0);
    expect(rows()[0].textContent).toContain('ULB 1');
  });
});
