import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Subject, of, throwError } from 'rxjs';
import { StateTeamProfileComponent } from './state-team-profile.component';
import { StateProfile, StateTeamProfileService } from './state-team-profile.service';

describe('StateTeamProfileComponent', () => {
  const saved: StateProfile = {
    departmentName: 'MAUD Department',
    departmentEmail: 'dma@ap.gov.in',
    departmentAddress: 'Vijayawada',
    slsCode: 'AP9990',
    canEdit: true,
  };
  const empty: StateProfile = {
    departmentName: '',
    departmentEmail: '',
    departmentAddress: '',
    slsCode: '',
    canEdit: true,
  };

  let fixture: ComponentFixture<StateTeamProfileComponent>;
  let component: StateTeamProfileComponent;
  let service: jasmine.SpyObj<StateTeamProfileService>;

  async function setup(profile: StateProfile): Promise<void> {
    service = jasmine.createSpyObj<StateTeamProfileService>('StateTeamProfileService', [
      'get',
      'saveDepartment',
      'savePfms',
    ]);
    service.get.and.returnValue(of(profile));
    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, StateTeamProfileComponent],
      providers: [
        { provide: StateTeamProfileService, useValue: service },
        { provide: MatSnackBar, useValue: jasmine.createSpyObj<MatSnackBar>('MatSnackBar', ['open']) },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(StateTeamProfileComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const buttons = (label: string) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).filter((b) =>
      b.textContent?.includes(label),
    );

  it('shows the saved values read-only with Edit for the State Admin', async () => {
    await setup(saved);

    expect(component.editing()).toEqual({ department: false, pfms: false });
    expect(text()).toContain('MAUD Department');
    expect(text()).toContain('AP9990');
    expect(buttons('Edit').length).toBe(2);
  });

  it('opens both forms straight away for an Admin with nothing saved yet, with no Cancel', async () => {
    await setup(empty);

    expect(component.editing()).toEqual({ department: true, pfms: true });
    expect(buttons('Cancel').length).toBe(0);
  });

  it('is read-only for a Reviewer or Viewer, with "Not added yet" for empty values', async () => {
    await setup({ ...empty, canEdit: false });

    expect(component.editing()).toEqual({ department: false, pfms: false });
    expect(buttons('Edit').length).toBe(0);
    expect(text()).toContain('Not added yet');
  });

  it('saves the department card and returns to the read-only view', async () => {
    await setup(empty);
    service.saveDepartment.and.returnValue(of({ ...empty, ...saved, slsCode: '' }));

    component.departmentForm.setValue({
      departmentName: 'MAUD Department',
      departmentEmail: 'dma@ap.gov.in',
      departmentAddress: 'Vijayawada',
    });
    component.save('department');
    fixture.detectChanges();

    expect(service.saveDepartment).toHaveBeenCalledWith({
      departmentName: 'MAUD Department',
      departmentEmail: 'dma@ap.gov.in',
      departmentAddress: 'Vijayawada',
    });
    expect(component.editing().department).toBeFalse();
    expect(component.editing().pfms).toBeTrue();
  });

  it('keeps unsaved input in the other card when one card is saved', async () => {
    await setup(empty);
    service.saveDepartment.and.returnValue(of({ ...empty, ...saved, slsCode: '' }));
    component.pfmsForm.controls.slsCode.setValue('AP9990');

    component.departmentForm.setValue({
      departmentName: 'MAUD Department',
      departmentEmail: 'dma@ap.gov.in',
      departmentAddress: 'Vijayawada',
    });
    component.save('department');

    expect(component.pfmsForm.controls.slsCode.value).toBe('AP9990');
  });

  it('does not call the API while the form is invalid, and shows the field errors', async () => {
    await setup(empty);

    component.save('department');
    fixture.detectChanges();

    expect(service.saveDepartment).not.toHaveBeenCalled();
    expect(text()).toContain('Department Name is required.');
    expect(component.fieldError('department', 'departmentEmail', 'Email ID')).toBe('Email ID is required.');
  });

  it('upper-cases the SLS Code and removes spaces while typing', async () => {
    await setup(empty);
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'input[formcontrolname="slsCode"]',
    )!;

    input.value = 'ap 99 90';
    input.dispatchEvent(new Event('input'));

    expect(input.value).toBe('AP9990');
    expect(component.pfmsForm.controls.slsCode.value).toBe('AP9990');
  });

  it('Cancel puts the saved values back', async () => {
    await setup(saved);
    // Second Edit button is the PFMS card's (Department comes first).
    buttons('Edit')[1].click();
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'input[formcontrolname="slsCode"]',
    )!;
    input.value = 'XX1';
    input.dispatchEvent(new Event('input'));

    buttons('Cancel')[0].click();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('input[formcontrolname="slsCode"]')).toBeNull();
    expect(text()).toContain('AP9990');
    expect(text()).not.toContain('XX1');
  });

  it("shows the server's message when a save fails and keeps the form open", async () => {
    await setup(saved);
    component.startEdit('pfms');
    service.savePfms.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({ status: 400, error: { message: ['SLS Code can have only letters and digits.'] } }),
      ),
    );

    component.save('pfms');
    fixture.detectChanges();

    expect(component.saveError().pfms).toBe('SLS Code can have only letters and digits.');
    expect(component.editing().pfms).toBeTrue();
    expect(text()).toContain('SLS Code can have only letters and digits.');
  });

  it('shows a spinner on Save while the request is pending', async () => {
    await setup(saved);
    const pending = new Subject<StateProfile>();
    service.savePfms.and.returnValue(pending);
    component.startEdit('pfms');

    component.save('pfms');
    fixture.detectChanges();

    expect(component.saving().pfms).toBeTrue();
    expect(text()).toContain('Saving…');
    pending.next(saved);
    pending.complete();
    expect(component.saving().pfms).toBeFalse();
  });
});
