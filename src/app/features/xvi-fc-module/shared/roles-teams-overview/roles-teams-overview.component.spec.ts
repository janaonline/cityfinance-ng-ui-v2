import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { RolesTeamsOverviewComponent } from './roles-teams-overview.component';
import {
  ADC_ROLES_CONFIG,
  STATE_ROLES_CONFIG,
  MOHUA_ROLES_CONFIG,
  PMU_ROLES_CONFIG,
} from './roles-teams-overview.models';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';

describe('RolesTeamsOverviewComponent', () => {
  let component: RolesTeamsOverviewComponent;
  let fixture: ComponentFixture<RolesTeamsOverviewComponent>;
  let httpMock: HttpTestingController;
  const baseUrl = environment.api.url2;

  async function setup(rolesConfig = STATE_ROLES_CONFIG): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, NoopAnimationsModule, RolesTeamsOverviewComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { data: { rolesConfig } } } },
        { provide: AuthService, useValue: { refreshAccessToken: () => ({ pipe: () => ({ subscribe: () => {} }) }) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RolesTeamsOverviewComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  }

  // The State page's profile cards load their own data (covered in state-team-profile's spec).
  const profileUrl = `${baseUrl}xvi-fc/state-profile`;
  afterEach(() => {
    httpMock?.match(profileUrl);
    httpMock?.verify();
  });

  it('shows the Department details / PFMS linkage cards on the State page only', async () => {
    await setup(STATE_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/state-members`).flush([]);
    expect(fixture.nativeElement.querySelector('app-state-team-profile')).not.toBeNull();
    expect(httpMock.match(profileUrl).length).toBe(1);
  });

  it('does not show the State cards on the MoHUA page', async () => {
    await setup(MOHUA_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/mohua-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/mohua-members`).flush([]);
    httpMock.expectOne(`${baseUrl}users/pmu-members`).flush([]);
    expect(fixture.nativeElement.querySelector('app-state-team-profile')).toBeNull();
    expect(httpMock.match(profileUrl).length).toBe(0);
  });

  it('should create with the STATE config', async () => {
    await setup(STATE_ROLES_CONFIG);
    expect(component).toBeTruthy();
    httpMock.expectOne(`${baseUrl}users/permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/state-members`).flush([]);
  });

  it('should create with the MoHUA config and hit MoHUA-specific endpoints', async () => {
    await setup(MOHUA_ROLES_CONFIG);
    expect(component).toBeTruthy();
    httpMock.expectOne(`${baseUrl}users/mohua-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/mohua-members`).flush([]);
    httpMock.expectOne(`${baseUrl}users/pmu-members`).flush([]);
  });

  it("falls back to each config's defaultSubRole when the stored user has none", async () => {
    await setup(STATE_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/state-members`).flush([]);
    expect(component.currentSubRole()).toBe('SUBMITTER');
  });

  it('builds member-action URLs from memberActionBasePath (MoHUA prefixes with mohua-members)', async () => {
    await setup(MOHUA_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/mohua-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/mohua-members`).flush([]);
    httpMock.expectOne(`${baseUrl}users/pmu-members`).flush([]);

    component.confirmDelete({
      _id: 'm1',
      name: 'Test',
      mobile: '9000000000',
      designation: '',
      subRole: 'EDITOR',
      isActive: true,
      isXVIFCProfileVerified: true,
      lastActive: null,
    });
    httpMock.expectOne(`${baseUrl}users/mohua-members/m1`).flush({});
  });

  it('MoHUA page lists the PMU team read-only, and PMU page lists the MoHUA team', async () => {
    await setup(MOHUA_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/mohua-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/mohua-members`).flush([]);
    httpMock
      .expectOne(`${baseUrl}users/pmu-members`)
      .flush([
        {
          _id: 'p1',
          name: 'Pmu One',
          mobile: '9000000001',
          designation: '',
          subRole: 'EDITOR',
          isActive: true,
          isXVIFCProfileVerified: true,
          lastActive: null,
        },
      ]);

    expect(component.otherTeams()).toEqual([
      jasmine.objectContaining({
        title: 'PMU team',
        status: 'ready',
        members: [jasmine.objectContaining({ _id: 'p1' })],
      }),
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Pmu One');
  });

  it('keeps the own-team page working when the other team fails to load', async () => {
    await setup(PMU_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/pmu-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/pmu-members`).flush([]);
    httpMock.expectOne(`${baseUrl}users/mohua-members`).flush('forbidden', { status: 403, statusText: 'Forbidden' });

    expect(component.otherTeams()).toEqual([jasmine.objectContaining({ title: 'MoHUA team', status: 'error' })]);
    expect(component.hasError()).toBeFalse();
  });

  it('shows no extra team for a config without readOnlyTeams', async () => {
    await setup(STATE_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/state-members`).flush([]);

    expect(component.otherTeams()).toEqual([]);
  });

  it('ADC page hits the ADC endpoints with the Transfer card on', async () => {
    await setup(ADC_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/adc-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/adc-members`).flush([]);

    expect(component.transferEnabled).toBeTrue();
  });

  it('demotes the ADC admin to Reviewer after they transfer ownership', async () => {
    await setup(ADC_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/adc-permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/adc-members`).flush([]);

    component.transferTargetId.set('m2');
    component.confirmTransfer();
    httpMock.expectOne(`${baseUrl}users/adc-members/transfer-submitter`).flush({});
    httpMock.expectOne(`${baseUrl}users/adc-members`).flush([]);

    expect(component.currentSubRole()).toBe('EDITOR');
  });

  it('keeps the Transfer card off for the existing State page', async () => {
    await setup(STATE_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/state-members`).flush([]);

    expect(component.transferEnabled).toBeFalse();
  });

  it('gives the State page no ADC lookup and no ADC Teams button', async () => {
    await setup(STATE_ROLES_CONFIG);
    httpMock.expectOne(`${baseUrl}users/permission-matrix`).flush([]);
    httpMock.expectOne(`${baseUrl}users/state-members`).flush([]);
    httpMock.expectNone(`${baseUrl}master/adc`);

    expect(component.actionButtons().map((b) => b.label)).toEqual(['Permission matrix', 'Add Member']);
  });
});
