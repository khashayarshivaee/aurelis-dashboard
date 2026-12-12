import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { IonIcon } from '@ionic/angular';
import { calendarOutline, globeOutline, pulseOutline } from 'ionicons/icons';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';

import { errorMessage } from '../auth/auth.service';
import { apiOrigin } from '../auth/session.interceptor';

interface Overview {
  previous_login_at: string | null;
  current_login_at: string | null;
  website: { available: false; visitors: null; traffic: null };
}

const localTime = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

@Component({
  selector: 'app-overview-statistics',
  imports: [IonIcon],
  templateUrl: 'overview-statistics.component.html',
  styleUrl: 'overview-statistics.component.scss',
})
export class OverviewStatisticsComponent {
  private readonly http = inject(HttpClient);
  readonly icons = { calendarOutline, globeOutline, pulseOutline };
  readonly retry = new Subject<void>();
  readonly state = toSignal(
    this.retry.pipe(
      startWith(undefined),
      switchMap(() =>
        this.http.get<{ data: Overview }>(apiOrigin + '/api/v1/dashboard/overview').pipe(
          map(({ data }) => {
            const previous = data.previous_login_at;
            return { status: 'ready' as const, data, local: previous ? localTime.format(new Date(previous)) : null };
          }),
          catchError((error: unknown) =>
            of({
              status: 'error' as const,
              message:
                error instanceof HttpErrorResponse && [401, 403, 419, 429].includes(error.status)
                  ? errorMessage(error)
                  : 'Unable to load the overview.',
            }),
          ),
          startWith({ status: 'loading' as const }),
        ),
      ),
    ),
    { requireSync: true },
  );
}
