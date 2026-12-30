import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../../environments/environment';
import { StateProfile, StateTeamProfileService } from './state-team-profile.service';

describe('StateTeamProfileService', () => {
  const url = `${environment.api.url2}xvi-fc/state-profile`;
  const profile: StateProfile = {
    departmentName: 'MAUD',
    departmentEmail: 'dma@ap.gov.in',
    departmentAddress: 'Vijayawada',
    slsCode: 'AP9990',
    canEdit: true,
  };
  let service: StateTeamProfileService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(StateTeamProfileService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads the profile, unwrapping { success, data } or a raw payload', () => {
    let wrapped: StateProfile | undefined;
    let raw: StateProfile | undefined;
    service.get().subscribe((p) => (wrapped = p));
    service.get().subscribe((p) => (raw = p));
    const [first, second] = http.match(url);
    first.flush({ success: true, data: profile });
    second.flush(profile);

    expect(wrapped).toEqual(profile);
    expect(raw).toEqual(profile);
  });

  it('saves each card to its own endpoint', () => {
    service
      .saveDepartment({ departmentName: 'MAUD', departmentEmail: 'dma@ap.gov.in', departmentAddress: 'X' })
      .subscribe();
    service.savePfms('AP9990').subscribe();

    const dept = http.expectOne(`${url}/department`);
    expect(dept.request.method).toBe('PUT');
    expect(dept.request.body).toEqual({
      departmentName: 'MAUD',
      departmentEmail: 'dma@ap.gov.in',
      departmentAddress: 'X',
    });
    dept.flush({ success: true, data: profile });

    const pfms = http.expectOne(`${url}/pfms`);
    expect(pfms.request.method).toBe('PUT');
    expect(pfms.request.body).toEqual({ slsCode: 'AP9990' });
    pfms.flush({ success: true, data: profile });
  });
});
