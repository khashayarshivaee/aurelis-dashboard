import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../auth/auth.service';
import { apiOrigin } from '../auth/session.interceptor';
import type { DiamondShape, DiamondWeight, ConfiguredWeight, ShapeInput, WeightInput } from './diamond.models';

export const catalogUrl = apiOrigin + '/api/v1/jewellery/';
const shapes = catalogUrl + 'diamond-shapes';
const weights = catalogUrl + 'diamond-weights';

export function catalogError(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 422) {
    const errors = error.error?.errors ?? {};
    return Object.values(errors).flat().join(' ') || 'Check the catalog values and try again.';
  }
  return errorMessage(error);
}

@Injectable({ providedIn: 'root' })
export class DiamondService {
  private http = inject(HttpClient);
  async shapes() {
    return (await firstValueFrom(this.http.get<{ data: DiamondShape[] }>(shapes))).data;
  }
  async weights() {
    return (await firstValueFrom(this.http.get<{ data: DiamondWeight[] }>(weights))).data;
  }
  async configured(id: number) {
    return (await firstValueFrom(this.http.get<{ data: ConfiguredWeight[] }>(shapes + '/' + id + '/weights'))).data;
  }
  async saveShape(input: ShapeInput, id?: number) {
    const request = id
      ? this.http.patch<{ data: DiamondShape }>(shapes + '/' + id, input)
      : this.http.post<{ data: DiamondShape }>(shapes, input);
    return (await firstValueFrom(request)).data;
  }
  async saveWeight(input: WeightInput, id?: number) {
    const request = id
      ? this.http.patch<{ data: DiamondWeight }>(weights + '/' + id, input)
      : this.http.post<{ data: DiamondWeight }>(weights, input);
    return (await firstValueFrom(request)).data;
  }
  saveConfiguration(id: number, weight_ids: number[]) {
    return firstValueFrom(this.http.put<{ data: ConfiguredWeight[] }>(shapes + '/' + id + '/weights', { weight_ids }));
  }
}
