import { Route } from '@angular/router';

export const AFS_DIGITIZATION_ROUTES: Route[] = [
  {
    path: '',
    redirectTo: 'upload',
    pathMatch: 'full',
  },
  {
    path: 'upload',
    loadComponent: () =>
      import('./afs-digitization/afs-digitization.component').then((mod) => mod.AfsDigitizationComponent),
  },
  {
    path: 'list',
    loadComponent: () =>
      import('./afs-digitization-list/afs-digitization-list.component').then(
        (mod) => mod.AfsDigitizationListComponent,
      ),
  },
  {
    path: 'progress',
    loadComponent: () =>
      import('./afs-digitization-progress/afs-digitization-progress.component').then(
        (mod) => mod.AfsDigitizationProgressComponent,
      ),
  },
  {
    path: 'evals',
    loadComponent: () =>
      import('./afs-digitization-evals/afs-digitization-evals.component').then(
        (mod) => mod.AfsDigitizationEvalsComponent,
      ),
  },
];
