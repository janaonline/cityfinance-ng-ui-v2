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
  const set = (value: Partial<ReturnType<AnnouncementFormDialogComponent['form']['getRawValue']>>) => {
    fixture.componentInstance['form'].patchValue(value);
    fixture.detectChanges();
  };
  const errors = () => Array.from(el().querySelectorAll('mat-error')).map((error) => error.textContent!.trim());
  const publish = () => {
    $<HTMLButtonElement>('.ann-publish').click();
    fixture.detectChanges();
  };
  const fill = () => {
    type('#ann-title', 'Submit the claim letter');
    type('#ann-message', 'Please submit it by Friday.');
    fixture.detectChanges();
  };

  const choose = (name: string) => {
    const files = new DataTransfer();
    files.items.add(new File(['%PDF-'], name));
    const input = $<HTMLInputElement>('#ann-file');
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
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
    expect($<HTMLInputElement>('mat-radio-button input').checked).toBeTrue();
    expect(fixture.componentInstance['payload']()).toEqual(
      jasmine.objectContaining({ audience: 'EVERYONE', expiryDate: istDay(30) }),
    );
    // The app's usual date format, e.g. 28 Jan 2027.
    expect($<HTMLInputElement>('#ann-expiry').value).toMatch(/^\d{2} [A-Z][a-z]{2} \d{4}$/);
  });

  it('shows errors at the fields and sends nothing', () => {
    publish();
    expect(errors()).toEqual(['Enter a title of at least 8 characters.', 'Enter the message.']);
    expect(service.publish).not.toHaveBeenCalled();
    fill();
    expect(errors()).toEqual([]);
  });

  it('says what is wrong in a field that is left empty, before any Publish click', () => {
    const leave = (selector: string) => {
      $(selector).dispatchEvent(new Event('blur'));
      fixture.detectChanges();
    };
    expect(errors()).toEqual([]);
    leave('#ann-title');
    expect(errors()).toEqual(['Enter a title of at least 8 characters.']);
    type('#ann-title', 'Submit the claim letter');
    fixture.detectChanges();
    expect(errors()).toEqual([]);
    leave('#ann-message');
    expect(errors()).toEqual(['Enter the message.']);

    set({ audience: 'STATES' });
    expect(errors()).toEqual(['Enter the message.']);
    fixture.componentInstance['form'].controls.states.markAsTouched();
    fixture.detectChanges();
    expect(errors()).toEqual(['Enter the message.', 'Select at least one State.']);
  });

  it('counts words as they are typed', () => {
    type('#ann-message', 'one two three');
    fixture.detectChanges();
    expect(el().textContent).toContain('3 of 250 words');
  });

  it('publishes to the picked States, closes and confirms', () => {
    service.publish.and.returnValue(of({ id: 'a1' }));
    fill();
    set({ audience: 'STATES' });
    publish();
    expect(errors()).toEqual(['Select at least one State.']);
    set({ states: ['kl'], hasExpiry: false });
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
    expect($<HTMLButtonElement>('.ann-publish').disabled).toBeTrue();
    $('form').dispatchEvent(new Event('submit'));
    expect(service.publish).toHaveBeenCalledTimes(1);
  });

  it('refuses a file that is not a PDF, and keeps a good one', () => {
    choose('note.docx');
    expect($('#ann-file-error').textContent).toContain('not a PDF');
    choose('note.pdf');
    expect($('#ann-file-error').textContent).toBe('');
    expect($('.ann-file').textContent).toContain('note.pdf');
  });

  it('does not publish while a refused file is unresolved', () => {
    service.publish.and.returnValue(of({ id: 'a1' }));
    fill();
    choose('guidelines.docx');
    publish();
    expect(service.publish).not.toHaveBeenCalled();
    expect($('#ann-file-error').textContent).toContain('not a PDF');

    $('.ann-no-file').click();
    fixture.detectChanges();
    expect($('.ann-no-file')).toBeNull();
    publish();
    expect(service.publish).toHaveBeenCalledOnceWith(jasmine.anything(), null);
  });

  it('keeps the form open with its text when the account may no longer publish', () => {
    service.publish.and.returnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
    fill();
    publish();
    expect($('.alert-danger').textContent).toContain('cannot publish');
    expect($<HTMLInputElement>('#ann-title').value).toBe('Submit the claim letter');
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('keeps a server error on the file until the file changes', () => {
    const refuse = (status: number, errors?: object) =>
      service.publish.and.returnValue(
        throwError(() => new HttpErrorResponse({ status, error: errors && { data: { errors } } })),
      );
    fill();
    choose('note.pdf');
    refuse(400, { file: 'Attach a PDF file.' });
    publish();
    type('#ann-title', 'Submit the claim letter today');
    fixture.detectChanges();
    expect($('#ann-file-error').textContent).toBe('Attach a PDF file.');
    $('.ann-file__remove').click();
    fixture.detectChanges();
    expect($('#ann-file-error').textContent).toBe('');

    choose('big.pdf');
    refuse(413);
    publish();
    type('#ann-message', 'Please submit it by Monday.');
    fixture.detectChanges();
    expect($('#ann-file-error').textContent).toContain('larger than 5 MB');
  });

  it('puts server errors at their fields and keeps the form open', () => {
    fill();
    service.publish.and.returnValue(
      throwError(
        () => new HttpErrorResponse({ status: 400, error: { data: { errors: { title: 'Change the title.' } } } }),
      ),
    );
    publish();
    expect(errors()).toEqual(['Change the title.']);

    service.publish.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    publish();
    expect($('.alert-danger').textContent).toContain('was not published');
    expect(ref.close).not.toHaveBeenCalled();
    expect($<HTMLButtonElement>('.ann-publish').disabled).toBeFalse();
  });
});
