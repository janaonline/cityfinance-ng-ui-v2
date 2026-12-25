import { Route } from '@angular/router';

export const OCR_ROUTES: Route[] = [
  {
    path: '',
    redirectTo: 'validation-list',
    pathMatch: 'full',
  },
  {
    path: 'list',
    loadComponent: () => import('./ocr-list/ocr-list.component').then((mod) => mod.OcrListComponent),
  },
  {
    path: 'upload',
    loadComponent: () =>
      import('./upload-file-ocr/upload-file-ocr.component').then((mod) => mod.UploadFileOcrComponent),
  },
  {
    path: 'details',
    loadComponent: () =>
      import('./get-ocr-details/get-ocr-details.component').then((mod) => mod.GetOcrDetailsComponent),
  },
  {
    path: 'validation',
    loadComponent: () => import('./ocr-validation/ocr-validation.component').then((mod) => mod.OcrValidationComponent),
  },
  {
    path: 'validation-list',
    loadComponent: () =>
      import('./ocr-validation-list/ocr-validation-list.component').then((mod) => mod.OcrValidationListComponent),
  },
  {
    path: 'eval-benchmarks',
    loadComponent: () =>
      import('./ocr-eval-benchmarks/ocr-eval-benchmarks.component').then((mod) => mod.OcrEvalBenchmarksComponent),
  },
  {
    path: 'eval-run-detail',
    loadComponent: () =>
      import('./ocr-eval-run-detail/ocr-eval-run-detail.component').then((mod) => mod.OcrEvalRunDetailComponent),
  },
  {
    path: 'eval-run-compare',
    loadComponent: () =>
      import('./ocr-eval-run-compare/ocr-eval-run-compare.component').then((mod) => mod.OcrEvalRunCompareComponent),
  },
  {
    path: 'auditor-report',
    loadComponent: () =>
      import('./auditor-report-extract/auditor-report-extract.component').then(
        (mod) => mod.AuditorReportExtractComponent,
      ),
  },
  {
    path: 'auditor-report-list',
    loadComponent: () =>
      import('./auditor-report-list/auditor-report-list.component').then((mod) => mod.AuditorReportListComponent),
  },
  {
    path: 'dur',
    loadComponent: () => import('./dur/dur-validate/dur-validate.component').then((mod) => mod.DurValidateComponent),
  },
  {
    path: 'dur-list',
    loadComponent: () => import('./dur/dur-list/dur-list.component').then((mod) => mod.DurListComponent),
  },
  {
    path: 'afs-digitization',
    loadChildren: () => import('./afs-digitization/afs-digitization.routes').then((mod) => mod.AFS_DIGITIZATION_ROUTES),
  },
  {
    path: 'afs-dashboard',
    loadComponent: () =>
      import('../afs-dashboard/afs-dashboard.component').then((m) => m.AfsDashboardComponent),
  },
  {
    path: 'afs-digitization-v3',
    loadComponent: () =>
      import('../afs-digitization-v3/afs-digitization-v3.component').then((m) => m.AfsDigitizationV3Component),
  },
  {
    path: 'afs-standardization',
    loadComponent: () =>
      import('../afs-standardization/afs-standardization.component').then((m) => m.AfsStandardizationComponent),
  },
  {
    path: 'xvifc-afs-digitization',
    loadComponent: () =>
      import('../xvifc-afs-digitization/xvifc-afs-digitization.component').then((m) => m.XvifcAfsDigitizationComponent),
  },
  {
    path: 'afs-xl-files',
    loadComponent: () =>
      import('../afs-xl-files-list/afs-xl-files-list.component').then((m) => m.AfsXlFilesListComponent),
  },
];
