import { APP_BASE_HREF, BrowserPlatformLocation, Location, PlatformLocation } from '@angular/common';
import { Component, Provider, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
  RouterOutlet,
  provideRouter,
  withRouterConfig,
} from '@angular/router';
import { Observable, Subject, filter, firstValueFrom, of } from 'rxjs';
import { XviFcModuleComponent } from '../../xvi-fc-module.component';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { BackButtonComponent } from './back-button.component';
import { rememberPlace } from './back-navigation.service';

@Component({ selector: 'app-menu', template: '' })
class MenuStubComponent {
  readonly model = input<unknown>();
}

/** Rows arrive after the page is shown, as from the API. */
let rowsReady = signal(true);

@Component({
  template: `
    <h1>List</h1>
    @if (rowsReady()) {
      <div style="height: 5000px">page {{ page() }}</div>
    }
  `,
})
class ListComponent {
  private readonly place: { page: number } | null = rememberPlace<{ page: number }>('list', {
    name: () => 'The list',
    save: () => ({ page: this.page() }),
  });
  readonly page = signal(this.place?.page ?? 1);
  readonly rowsReady = rowsReady;
}

let canLeave: () => Observable<boolean> = () => of(true);
let failsToOpen = false;

@Component({
  imports: [BackButtonComponent],
  template: `
    <app-back-button [parentLink]="['/parent']" parentName="Parent" [parentQuery]="{ form: 'GTC' }" />
    <div style="height: 5000px">detail</div>
  `,
})
class DetailComponent {
  constructor() {
    rememberPlace('detail', { name: () => 'The detail' });
  }
}

/** Has a leave guard, and does not keep its place. */
@Component({
  imports: [BackButtonComponent],
  template: `
    <app-back-button [parentLink]="['/parent']" parentName="Parent" [canLeave]="ask" />
    <div style="height: 5000px">guarded</div>
  `,
})
class GuardedComponent {
  readonly ask = () => canLeave();
}

@Component({ template: 'parent' })
class ParentComponent {}

/** Loads only when scrolled to, like Claim Eligibility on the Overview. */
@Component({ selector: 'app-section', template: '<p data-cy="section">{{ filter() }}</p>' })
class SectionComponent {
  private readonly place: string | null = rememberPlace<string>('section', { save: () => this.filter() });
  readonly filter = signal(this.place ?? 'none');
}

const sectionShown = signal(false);

@Component({
  imports: [SectionComponent],
  template: `
    @if (shown()) {
      <app-section />
    }
  `,
})
class SectionPageComponent {
  readonly shown = sectionShown;
  constructor() {
    rememberPlace('section-page', { name: () => 'Sections' });
  }
}

/** TestBed fakes the browser history by default. */
const REAL_HISTORY: Provider[] = [
  { provide: PlatformLocation, useClass: BrowserPlatformLocation },
  { provide: APP_BASE_HREF, useValue: '/' },
];

/** The real shell and router: what the user does with the Back button and the browser's Back. */
describe('Back navigation', () => {
  let fixture: ComponentFixture<XviFcModuleComponent>;
  let router: Router;
  const startUrl = window.location.href;

  const host = () => fixture.nativeElement as HTMLElement;
  const pane = () => host().querySelector('.component-content') as HTMLElement;
  const backButton = () => host().querySelector('[data-cy="back-button"]') as HTMLElement;
  const label = () => backButton().textContent?.trim();
  const list = () => host().querySelector('div[style]')?.textContent?.trim();
  const frames = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Runs a step and waits until the navigation it starts is over. */
  const go = async (step: () => unknown) => {
    const over = firstValueFrom(
      router.events.pipe(
        filter(
          (e) =>
            e instanceof NavigationEnd ||
            e instanceof NavigationCancel ||
            e instanceof NavigationError ||
            e instanceof NavigationSkipped,
        ),
      ),
    );
    step();
    await over;
    fixture.detectChanges();
    await frames();
  };
  const open = (url: string) => go(() => router.navigateByUrl(url));
  const browserBack = () => go(() => TestBed.inject(Location).back());
  const browserForward = () => go(() => TestBed.inject(Location).forward());
  const clickBack = () => go(() => backButton().click());

  const setUp = (historyProviders: Provider[] = []) => {
    rowsReady = signal(true);
    canLeave = () => of(true);
    failsToOpen = false;
    TestBed.configureTestingModule({
      imports: [XviFcModuleComponent],
      providers: [
        historyProviders,
        provideRouter(
          [
            { path: 'list', component: ListComponent },
            { path: 'detail', component: DetailComponent },
            { path: 'deeper', component: DetailComponent },
            { path: 'guarded', component: GuardedComponent, canDeactivate: [() => canLeave()] },
            { path: 'sections', component: SectionPageComponent },
            { path: 'parent', component: ParentComponent },
            {
              path: 'fragile',
              component: ParentComponent,
              canActivate: [
                () => {
                  if (failsToOpen) throw new Error('boom');
                  return true;
                },
              ],
            },
            { path: '**', component: ParentComponent },
          ],
          // Else a failed Back is thrown again, outside any test.
          withRouterConfig({ resolveNavigationPromiseOnError: true }),
        ),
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
      ],
    }).overrideComponent(XviFcModuleComponent, { set: { imports: [MenuStubComponent, RouterOutlet] } });
    router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    fixture = TestBed.createComponent(XviFcModuleComponent);
    fixture.autoDetectChanges();
  };

  afterEach(() => {
    fixture.destroy();
    history.replaceState(null, '', startUrl);
  });

  /** On page 2 of the list, scrolled down, then into a row. */
  const openRowFromPage2 = async (row = '/detail') => {
    await open('/list');
    (
      fixture.debugElement.query((d) => d.componentInstance instanceof ListComponent).componentInstance as ListComponent
    ).page.set(2);
    fixture.detectChanges();
    pane().scrollTop = 1800;
    await open(row);
  };

  describe('with a stand-in for the browser history', () => {
    beforeEach(() => setUp());

    it('opens a new page at the top and names the page before it', async () => {
      await openRowFromPage2();

      expect(pane().scrollTop).toBe(0);
      expect(label()).toBe('Back to The list');
    });

    it('returns to the same page number and scroll position from the Back button', async () => {
      await openRowFromPage2();
      await clickBack();

      expect(TestBed.inject(Location).path()).toBe('/list');
      expect(list()).toBe('page 2');
      expect(pane().scrollTop).toBe(1800);
    });

    it('waits for rows that load late, and gets to the position once they are in', async () => {
      await openRowFromPage2();
      rowsReady.set(false);
      await clickBack();
      expect(pane().scrollTop).toBe(0);

      rowsReady.set(true);
      fixture.detectChanges();
      await frames();
      expect(pane().scrollTop).toBe(1800);
    });

    it('leaves the scroll to the user as soon as they use it', async () => {
      await openRowFromPage2();
      await clickBack();
      pane().dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
      pane().scrollTop = 300;
      await frames();

      expect(pane().scrollTop).toBe(300);
    });

    it('keeps the position when the user leaves again before the rows are in', async () => {
      await openRowFromPage2();
      rowsReady.set(false);
      await clickBack();
      await open('/detail');
      rowsReady.set(true);
      await clickBack();

      expect(pane().scrollTop).toBe(1800);
    });

    it('opens the list afresh when the user follows a link to it instead', async () => {
      await openRowFromPage2();
      await open('/list');

      expect(list()).toBe('page 1');
      expect(pane().scrollTop).toBe(0);
    });

    it('still knows the page before when only the address of the current one changes', async () => {
      await openRowFromPage2();
      await go(() => router.navigate([], { queryParams: { tab: 'x' }, replaceUrl: true }));
      expect(label()).toBe('Back to The list');

      await clickBack();
      expect(list()).toBe('page 2');
      expect(pane().scrollTop).toBe(1800);
    });

    it('says only "Back" when the page before gave no name, and shows that one from the top', async () => {
      await open('/guarded');
      pane().scrollTop = 900;
      await open('/detail');
      expect(label()).toBe('Back');

      await clickBack();
      expect(TestBed.inject(Location).path()).toBe('/guarded');
      expect(pane().scrollTop).toBe(0);
    });

    it('links to the parent page when opened directly', async () => {
      await open('/detail');

      expect(backButton().tagName).toBe('A');
      expect(label()).toBe('Back to Parent');
      expect(backButton().getAttribute('href')).toBe('/parent?form=GTC');
      await clickBack();
      expect(TestBed.inject(Location).path()).toBe('/parent?form=GTC');
    });

    it('goes back one page, not two, on a double click', async () => {
      await open('/list');
      await open('/detail');
      await open('/deeper');
      const back = spyOn(TestBed.inject(Location), 'back').and.callThrough();
      await go(() => {
        backButton().click();
        backButton().click();
      });

      expect(back).toHaveBeenCalledTimes(1);
      expect(TestBed.inject(Location).path()).toBe('/detail');
    });

    it('asks a page with a leave guard first: staying keeps the history as it was', async () => {
      await openRowFromPage2('/guarded');
      canLeave = () => of(false);
      const back = spyOn(TestBed.inject(Location), 'back').and.callThrough();
      backButton().click();
      await frames();
      expect(back).not.toHaveBeenCalled();
      expect(TestBed.inject(Location).path()).toBe('/guarded');

      canLeave = () => of(true);
      await clickBack();
      expect(list()).toBe('page 2');
      expect(pane().scrollTop).toBe(1800);
    });

    it('keeps the current page as it is when a navigation is refused', async () => {
      await openRowFromPage2('/guarded');
      canLeave = () => of(false);
      await open('/detail');
      expect(TestBed.inject(Location).path()).toBe('/guarded');
      expect(label()).toBe('Back to The list');

      canLeave = () => of(true);
      await open('/detail');
      await clickBack();
      expect(label()).toBe('Back to The list');
      await clickBack();
      expect(list()).toBe('page 2');
    });

    it('links to the parent page once the page before failed to open', async () => {
      await open('/list');
      await open('/fragile');
      await open('/detail');
      failsToOpen = true;
      await clickBack();

      expect(TestBed.inject(Location).path()).toBe('/detail');
      expect(label()).toBe('Back to Parent');
      await clickBack();
      expect(TestBed.inject(Location).path()).toBe('/parent?form=GTC');
    });

    it('asks once while the answer is awaited, and again after "stay"', async () => {
      await open('/list');
      await open('/guarded');
      let answer = new Subject<boolean>();
      const ask = jasmine.createSpy('canLeave').and.callFake(() => answer);
      canLeave = ask;
      backButton().click();
      backButton().click();
      expect(ask).toHaveBeenCalledTimes(1);

      answer.next(false);
      answer = new Subject<boolean>();
      backButton().click();
      expect(ask).toHaveBeenCalledTimes(2);
    });

    it('gives a section that loads later its place, even after a visit where it never loaded', async () => {
      const section = () => host().querySelector('[data-cy="section"]')?.textContent;
      const show = async (shown: boolean) => {
        sectionShown.set(shown);
        fixture.detectChanges();
        await frames();
      };
      await show(true);
      await open('/sections');
      (
        fixture.debugElement.query((d) => d.componentInstance instanceof SectionComponent)
          .componentInstance as SectionComponent
      ).filter.set('batch 2');
      await open('/detail');
      await show(false);

      await clickBack();
      expect(section()).toBeUndefined();
      await open('/detail');
      await clickBack();
      await show(true);
      expect(section()).toBe('batch 2');

      await open('/sections?new=1');
      expect(section()).toBe('batch 2'); // same page, only its address changed
      await open('/detail');
      await open('/sections');
      expect(section()).toBe('none');
    });
  });

  // Few on purpose: Chrome silently drops history calls after 200 in 10 seconds.
  describe('in the real browser history', () => {
    beforeEach(() => setUp(REAL_HISTORY));

    it("returns to the same page number and scroll position from the browser's Back", async () => {
      await openRowFromPage2();
      await browserBack();

      expect(list()).toBe('page 2');
      expect(pane().scrollTop).toBe(1800);
    });

    it('goes back one page at a time, each naming the one before it, and works again after Forward', async () => {
      await openRowFromPage2();
      await open('/deeper');
      expect(label()).toBe('Back to The detail');

      await clickBack();
      expect(TestBed.inject(Location).path()).toBe('/detail');
      expect(label()).toBe('Back to The list');
      await clickBack();
      expect(list()).toBe('page 2');

      await browserForward();
      expect(label()).toBe('Back to The list');
      await clickBack();
      expect(list()).toBe('page 2');
      expect(pane().scrollTop).toBe(1800);
    });

    it("links to the parent page once the browser's Back was refused, since that page is no longer the one before", async () => {
      await open('/fragile');
      await openRowFromPage2('/guarded');
      canLeave = () => of(false);
      await browserBack();
      expect(TestBed.inject(Location).path()).toBe('/guarded');
      expect(label()).toBe('Back to Parent');

      canLeave = () => of(true);
      await clickBack();
      expect(TestBed.inject(Location).path()).toBe('/parent');
      await browserBack();
      expect(TestBed.inject(Location).path()).toBe('/guarded');
      expect(label()).toBe('Back to Parent');
    });

    it('still works after a Back that Angular skips, because the entry before has the same address', async () => {
      await openRowFromPage2();
      const location = TestBed.inject(Location);
      location.go('/detail', '', location.getState());
      await clickBack();
      expect(label()).toBe('Back to The list');

      await clickBack();
      expect(list()).toBe('page 2');
      expect(pane().scrollTop).toBe(1800);
    });

    it('does not give the place of a newer page to an entry from before a refresh with the same id', async () => {
      await openRowFromPage2();
      const listId = router.lastSuccessfulNavigation!.id - 1;
      TestBed.inject(Location).go('/list', '', { navigationId: listId });
      await open('/deeper');
      await browserBack();

      expect(list()).toBe('page 1');
      expect(pane().scrollTop).toBe(0);
    });
  });
});
