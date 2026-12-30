import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { fakePlaces } from '../../shared/back-navigation/back-navigation.testing';
import { OmGenerationComponent } from './om-generation.component';
import { OmStates } from './om-generation.models';
import { OmGenerationService } from './om-generation.service';

describe('OmGenerationComponent', () => {
  it('comes back with its search and filters', () => {
    const data = { year: { id: 'y1', label: '2026-27' }, states: [] } as unknown as OmStates;
    TestBed.configureTestingModule({
      imports: [OmGenerationComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: OmGenerationService, useValue: { getStates: () => of(data) } },
      ],
    });
    const places = fakePlaces();
    const left = TestBed.createComponent(OmGenerationComponent);
    left.detectChanges();
    left.componentInstance.query.set('CF_UP');
    left.componentInstance.stateFilter.set('s1');
    left.componentInstance.stageFilter.set('GENERATED');
    expect(places.leave()).toBe('Generate OM');
    left.destroy();

    const page = TestBed.createComponent(OmGenerationComponent).componentInstance;
    expect([page.query(), page.stateFilter(), page.stageFilter()]).toEqual(['CF_UP', 's1', 'GENERATED']);
  });
});
