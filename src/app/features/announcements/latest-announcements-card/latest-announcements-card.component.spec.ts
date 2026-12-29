import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AnnouncementsService } from '../announcements.service';
import { LatestAnnouncementsCardComponent } from './latest-announcements-card.component';

const item = { id: 'a1', title: 'Submit the claim letter', publishedAt: '2026-12-31T19:00:00Z', isNew: true };

describe('LatestAnnouncementsCardComponent', () => {
  let service: jasmine.SpyObj<AnnouncementsService>;
  let dialog: jasmine.SpyObj<MatDialog>;
  let fixture: ComponentFixture<LatestAnnouncementsCardComponent>;

  const el = () => fixture.nativeElement as HTMLElement;
  const render = () => {
    fixture = TestBed.createComponent(LatestAnnouncementsCardComponent);
    fixture.detectChanges();
  };

  beforeEach(() => {
    service = jasmine.createSpyObj('AnnouncementsService', ['getLatest']);
    dialog = jasmine.createSpyObj('MatDialog', ['open']);
    TestBed.configureTestingModule({
      imports: [LatestAnnouncementsCardComponent],
      providers: [
        provideRouter([]),
        { provide: AnnouncementsService, useValue: service },
        { provide: MatDialog, useValue: dialog },
      ],
    });
  });

  it('links each announcement to the page, with the Indian date and a New tag', () => {
    service.getLatest.and.returnValue(of({ canWrite: false, items: [item] }));
    render();
    const row = el().querySelector<HTMLAnchorElement>('.ann-card__row')!;
    expect(row.getAttribute('href')).toBe('/announcements?open=a1');
    expect(row.textContent).toContain('1 Jan 2027');
    expect(row.textContent).toContain('New');
    expect(el().querySelector('.ann-card__new')).toBeNull();
  });

  it('says so when there is nothing to show', () => {
    service.getLatest.and.returnValue(of({ canWrite: false, items: [] }));
    render();
    expect(el().textContent).toContain('No announcements for you right now.');
  });

  it('offers Retry after a failure', () => {
    service.getLatest.and.returnValue(throwError(() => new Error('down')));
    render();
    expect(el().textContent).toContain('could not be loaded');
    service.getLatest.and.returnValue(of({ canWrite: false, items: [item] }));
    el().querySelector<HTMLButtonElement>('.ann-card__retry')!.click();
    fixture.detectChanges();
    expect(el().textContent).toContain(item.title);
  });

  it('lets a writer publish, then reloads', () => {
    service.getLatest.and.returnValue(of({ canWrite: true, items: [] }));
    dialog.open.and.returnValue({ afterClosed: () => of(true) } as never);
    render();
    el().querySelector<HTMLButtonElement>('.ann-card__new')!.click();
    expect(service.getLatest).toHaveBeenCalledTimes(2);
  });
});
