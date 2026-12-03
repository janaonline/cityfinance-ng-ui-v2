import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { isDataSubmissionUlb } from '../../../../core/auth/data-submission-access';
import { AuthService } from '../../../../core/services/auth.service';

/** Only data-submission ULBs may open the upload page; anyone else lands on their Overview. */
export const dataSubmissionGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  if (isDataSubmissionUlb(inject(AuthService).getCurrentUserSnapshot())) return true;

  const yearId = route.pathFromRoot.map((r) => r.paramMap.get('yearId')).find(Boolean);
  return router.createUrlTree(yearId ? ['/xvifc', yearId, 'overview'] : ['/xvifc/year']);
};
