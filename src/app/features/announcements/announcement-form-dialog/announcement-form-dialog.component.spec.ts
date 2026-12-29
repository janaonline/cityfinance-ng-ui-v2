import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject, of, throwError } from 'rxjs';

import { StateService } from '../../../core/services/state/state.service';
import { istDay } from '../announcements.models';
import { AnnouncementsService } from '../announcements.service';
import { AnnouncementFormDialogComponent } from './announcement-form-dialog.component';

describe('AnnouncementFormDialogComponent', () => {
  let service: jasmine.SpyObj<AnnouncementsService>;
  let ref: jasmine.SpyObj<MatDialogRef<AnnouncementFormDialogComponent>>;
  let snackBar: jasmine.SpyObj<MatSnackBar>;
  let fixture: ComponentFixture<AnnouncementFormDialogComponent>;

  const el = () => fixture.nativeElement as HTMLElement;
  const $ = <T extends HTMLElement>(selector: string) => el().querySelector<T>(selector)!;
  const type = (selector: string, value: string) => {
    const input = $<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const option = (text: string) =>
    Array.from(el().querySelectorAll('label.ann-form__option'))
      .find((label) => label.textContent?.trim() === text)!
      .querySelector('input')!;
  const pick = (text: string) => {
    option(text).click();
    fixture.detectChanges();
  };
  const publish = () => {
    $<HTMLButtonElement>('.ann-form__publish').click();
    fixture.detectChanges();
  };
  const fill = () => {
    type('#ann-title', 'Submit the claim letter');
    type('#ann-message', 'Please submit it by Friday.');
    fixture.detectChanges();
  };

  beforeEach(() => {
    service = jasmine.createSpyObj('AnnouncementsService', ['publish']);
    ref = jasmine.createSpyObj('MatDialogRef', ['close']);
    snackBar = jasmine.createSpyObj('MatSnackBar', ['open']);
    TestBed.configureTestingModule({
      imports: [AnnouncementFormDialogComponent],
      providers: [
        { provide: AnnouncementsService, useValue: service },
        { provide: MatDialogRef, useValue: ref },
        { provide: MatSnackBar, useValue: snackBar },
        {
          provide: StateService,
          useValue: {
            getStates: () =>
              of({
                data: [
                  { _id: 'tg', name: 'Telangana' },
                  { _id: 'kl', name: 'Kerala' },
                ],
              }),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(AnnouncementFormDialogComponent);
    fixture.detectChanges();
  });

  it('starts with everyone and an expiry 30 days away', () => {
    expect(option('Everyone').checked).toBeTrue();
    expect($<HTMLInputElement>('#ann-expiry').value).toBe(istDay(30));
  });

  it('shows errors at the fields and sends nothing', () => {
    publish();
    expect($('#ann-title-err').textContent).toContain('at least 8');
    expect($('#ann-message-err').textContent).toContain('Enter the message.');
    expect(service.publish).not.toHaveBeenCalled();
    fill();
    expect($('#ann-title-err').textContent).toBe('');
  });

  it('counts words as they are typed', () => {
    type('#ann-message', 'one two three');
    fixture.detectChanges();
    expect($('#ann-message-count').textContent).toContain('3 of 250 words');
  });

  it('publishes to the picked States, closes and confirms', () => {
    service.publish.and.returnValue(of({ id: 'a1' }));
    fill();
    pick('Selected States');
    publish();
    expect($('#ann-states-err').textContent).toBe('Select at least one State.');
    pick('Kerala');
    pick('No expiry date');
    publish();
    expect(service.publish).toHaveBeenCalledOnceWith(
      {
        title: 'Submit the claim letter',
        message: 'Please submit it by Friday.',
        audience: 'STATES',
        roles: [],
        states: ['kl'],
        expiryDate: null,
      },
      null,
    );
    expect(ref.close).toHaveBeenCalledOnceWith(true);
    expect(snackBar.open.calls.mostRecent().args[0]).toBe('Announcement published to Kerala.');
  });

  it('does not send twice', () => {
    service.publish.and.returnValue(new Subject());
    fill();
    publish();
    expect($<HTMLButtonElement>('.ann-form__publish').disabled).toBeTrue();
    $('form').dispatchEvent(new Event('submit'));
    expect(service.publish).toHaveBeenCalledTimes(1);
  });

  it('refuses a file that is not a PDF, and keeps a good one', () => {
    const choose = (name: string) => {
      const files = new DataTransfer();
      files.items.add(new File(['%PDF-'], name));
      const input = $<HTMLInputElement>('#ann-file');
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    choose('note.docx');
    expect($('#ann-file-err').textContent).toContain('not a PDF');
    choose('note.pdf');
    expect($('#ann-file-err').textContent).toBe('');
    expect($('.ann-form__file').textContent).toContain('note.pdf');
  });

  it('puts server errors at their fields and keeps the form open', () => {
    fill();
    service.publish.and.returnValue(
      throwError(
        () => new HttpErrorResponse({ status: 400, error: { data: { errors: { file: 'Attach a PDF file.' } } } }),
      ),
    );
    publish();
    expect($('#ann-file-err').textContent).toBe('Attach a PDF file.');

    service.publish.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    publish();
    expect($('[role="alert"].ann-form__error').textContent).toContain('was not published');
    expect(ref.close).not.toHaveBeenCalled();
    expect($<HTMLButtonElement>('.ann-form__publish').disabled).toBeFalse();
  });
});
