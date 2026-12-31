import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { KEEP_SESSION_ON_FORBIDDEN, SUPPRESS_ERROR_TOAST } from '../../core/security/custom-http.interceptor';
import { AnnouncementPayload } from './announcements.models';
import { AnnouncementsService } from './announcements.service';

const BASE = `${environment.api.url2}announcements`;

describe('AnnouncementsService', () => {
  let service: AnnouncementsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AnnouncementsService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('unwraps the latest announcements and keeps errors off the snackbar', () => {
    let canWrite: boolean | undefined;
    service.getLatest().subscribe((latest) => (canWrite = latest.canWrite));
    const req = http.expectOne(`${BASE}/latest`);
    expect(req.request.context.get(SUPPRESS_ERROR_TOAST)).toBeTrue();
    req.flush({ success: true, data: { canWrite: true, items: [] } });
    expect(canWrite).toBeTrue();
  });

  it('sends the audience only when one is picked', () => {
    service.getPage({ page: 2, audience: '', status: 'ALL' }).subscribe();
    http.expectOne(`${BASE}?page=2&status=ALL`).flush({ success: true, data: {} });
    service.getPage({ page: 1, audience: 'STATES', status: 'ACTIVE' }).subscribe();
    http.expectOne(`${BASE}?page=1&status=ACTIVE&audience=STATES`).flush({ success: true, data: {} });
  });

  it('asks for the page of a linked announcement', () => {
    service.getPage({ page: 1, audience: '', status: 'ACTIVE' }, 'a11').subscribe();
    http.expectOne(`${BASE}?page=1&status=ACTIVE&open=a11`).flush({ success: true, data: {} });
  });

  it('publishes the form as JSON with the PDF beside it', () => {
    const payload: AnnouncementPayload = {
      title: 'Submit the claim letter',
      message: 'By Friday.',
      audience: 'ROLES',
      roles: ['ULB'],
      states: [],
      expiryDate: null,
    };
    service.publish(payload, new File(['%PDF-'], 'note.pdf')).subscribe();
    const req = http.expectOne(BASE);
    const body = req.request.body as FormData;
    expect(JSON.parse(body.get('data') as string)).toEqual(payload);
    expect((body.get('file') as File).name).toBe('note.pdf');
    req.flush({ success: true, data: { id: 'a1' } });

    service.publish(payload, null).subscribe();
    const second = http.expectOne(BASE);
    expect(second.request.context.get(KEEP_SESSION_ON_FORBIDDEN)).toBeTrue();
    expect((second.request.body as FormData).has('file')).toBeFalse();
    second.flush({ success: true, data: { id: 'a2' } });
  });

  it('withdraws by id', () => {
    service.withdraw('a1').subscribe();
    const req = http.expectOne(`${BASE}/a1/withdraw`);
    expect(req.request.method).toBe('POST');
    expect(req.request.context.get(KEEP_SESSION_ON_FORBIDDEN)).toBeTrue();
    req.flush({ success: true, data: { id: 'a1' } });
  });
});
