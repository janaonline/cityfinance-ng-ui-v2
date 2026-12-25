import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import type { ActionGate } from '../../../../../shared/components/document-action-row/document-action-row.types';
import type { UploadDocumentDef, UploadPageConfig } from './upload-documents.component';

interface ApiFieldConfig {
  key: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  /** Set only when the request names a ULB: its State is exempt from this document (TS-1398). */
  exempted?: boolean;
  allowedFileTypes?: string[];
  maxFileSize?: number;
  validations?: Array<{ name: string; validator: unknown; message: string }>;
}

interface UploadConfigApiData {
  meta: {
    uploadType: 'audited' | 'provisional';
    description: string;
    confirmLabel: string;
    documentYearId: string;
    documentYear: string;
  };
  data: ApiFieldConfig[];
  actionGates?: ActionGate[];
}

@Injectable({ providedIn: 'root' })
export class UploadDocumentsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.api.url2;

  /** With `ulbId`, the API marks the documents that ULB's State is exempt from (TS-1398). */
  getUploadConfig(
    type: 'audited' | 'provisional',
    designYearId: string,
    ulbId?: string | null,
  ): Observable<UploadPageConfig> {
    const params: Record<string, string> = { yearId: designYearId };
    if (ulbId) params['ulbId'] = ulbId;
    return this.http
      .get<
        { success: boolean; data: UploadConfigApiData } | UploadConfigApiData
      >(`${this.baseUrl}xvi-fc/annual-account/upload-config/${type}`, { params })
      .pipe(
        map((res) => {
          // Dev server returns raw payload; local NestJS wraps it as { success, data, timestamp }
          const apiData = 'success' in res ? res.data : res;
          return this.mapToConfig(type, apiData);
        }),
      );
  }

  private mapToConfig(type: 'audited' | 'provisional', apiData: UploadConfigApiData): UploadPageConfig {
    return {
      type,
      description: apiData.meta.description,
      confirmLabel: apiData.meta.confirmLabel,
      documentYearId: apiData.meta.documentYearId,
      documentYear: apiData.meta.documentYear,
      actionGates: apiData.actionGates ?? [],
      documents: apiData.data.map(
        (field): UploadDocumentDef => ({
          id: field.key,
          title: field.label,
          subtitle: field.placeholder ?? '',
          // An exempt document is never required, even if the API leaves `required` out.
          required: field.exempted !== true && field.required !== false,
          exempted: field.exempted === true,
          allowedFileTypes: field.allowedFileTypes ?? ['pdf'],
          maxFileSize: field.maxFileSize ?? 50,
          minPages: field.validations?.find((v) => v.name === 'minPages')?.validator as number | undefined,
        }),
      ),
    };
  }
}
