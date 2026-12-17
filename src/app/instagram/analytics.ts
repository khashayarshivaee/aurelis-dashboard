import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';

import {
  AnalyticsService,
  labels,
  type Overview,
  type Point,
  type Audience,
  type Progress,
  type Ranking,
} from './analytics.service';
import { InsightChartComponent, type ChartRow } from './insight-chart';
import { InstagramAssetPipe } from './instagram-asset.pipe';

type TrendKey = Exclude<keyof Point, 'date'>;

@Component({
  selector: 'app-analytics',
  imports: [InstagramAssetPipe, ReactiveFormsModule, DecimalPipe, DatePipe, InsightChartComponent],
  templateUrl: 'analytics.html',
  styleUrl: 'analytics.scss',
})
export class AnalyticsComponent {
  private api = inject(AnalyticsService);
  private destroy = inject(DestroyRef);
  private timer?: ReturnType<typeof setTimeout>;
  private query: Record<string, string> = { days: '7' };
  private revision = 0;
  private orderRevision = 0;
  readonly admin = input.required<boolean>();
  readonly connectionChanged = output<void>();
  readonly range = inject(FormBuilder).nonNullable.group({ days: '7', from: '', to: '' });
  readonly labels = labels;
  readonly metrics = ['views', 'reach', 'accounts_engaged', 'total_interactions', 'followers', 'net_growth'];
  readonly sortOptions = ['views', 'reach', 'shares', 'saved', 'total_interactions'];
  readonly dimensions = [
    ['age', 'Age groups'],
    ['gender', 'Gender'],
    ['country', 'Countries'],
    ['city', 'Cities'],
    ['hour', 'Audience activity · UTC hours'],
  ];
  readonly sort = signal('views');
  readonly overview = signal<Overview | null>(null);
  readonly audience = signal<Audience>({});
  readonly ranking = signal<Ranking | null>(null);
  readonly status = signal<Progress | null>(null);
  readonly error = signal('');
  readonly loading = signal(true);
  readonly starting = signal(false);
  readonly blocked = computed(
    () =>
      this.status()?.refresh_allowed === false ||
      !['available', 'unverified'].includes(this.status()?.access ?? 'unverified'),
  );
  readonly active = computed(() => this.starting() || ['queued', 'running'].includes(this.status()?.state ?? ''));
  readonly empty = computed(() => !Object.values(this.overview()?.current.values ?? {}).some((v) => v !== null));
  readonly stale = computed(() => {
    const dates = Object.values(this.overview()?.current.observed ?? {});
    return dates.some((d) => Date.now() - Date.parse(d) > 86400000);
  });
  readonly charts = computed(() => {
    const model = this.overview();
    const trend = (title: string, keys: TrendKey[]) => ({
      title,
      series: keys.map((k) => labels[k]),
      rows: (model?.series ?? []).map((day) => ({ label: day.date.slice(5), values: keys.map((k) => day[k]) })),
    });
    return [
      trend('Audience growth', ['followers']),
      trend('Views and reach', ['views', 'reach']),
      trend('Engagement trend', ['total_interactions']),
      trend('Follows and unfollows', ['follows', 'unfollows']),
      {
        title: 'Engagement breakdown',
        series: ['Actions'],
        rows: ['likes', 'comments', 'shares', 'saves'].map((k) => ({
          label: labels[k],
          values: [model?.current.values[k] ?? null],
        })),
      },
      {
        title: 'Profile activity',
        series: ['Actions'],
        rows: ['profile_links_taps'].map((k) => ({
          label: labels[k],
          values: [model?.current.values[k] ?? null],
        })),
      },
    ];
  });
  readonly formatRows = computed<ChartRow[]>(
    () =>
      this.ranking()?.formats.map((f) => ({
        label: (f.kind ?? 'Other') + ' (' + f.measured + ')',
        values: [f.average === null ? null : Math.round(Number(f.average) * 100) / 100],
      })) ?? [],
  );
  constructor() {
    this.destroy.onDestroy(() => clearTimeout(this.timer));
    void this.read();
    void this.poll();
  }
  buckets(key: string): ChartRow[] {
    return Object.entries(this.audience()[key]?.buckets ?? {}).map(([label, value]) => ({ label, values: [value] }));
  }
  change(key: string): number | null {
    const o = this.overview();
    if (!o || key === 'followers' || !o.prior.range) return null;
    const value = o.current.values[key],
      prior = o.prior.values[key];
    const field = key === 'net_growth' ? 'follows' : key;
    const stamp = o.current.observed[field];
    if (
      value == null ||
      prior == null ||
      prior <= 0 ||
      !stamp ||
      stamp.slice(0, 10) !== o.prior.observed[field]?.slice(0, 10)
    )
      return null;
    return ((value - prior) * 100) / prior;
  }
  apply(): void {
    const { days, from, to } = this.range.getRawValue();
    const end = Date.parse(to),
      start = Date.parse(from),
      today = Date.parse(new Date().toISOString().slice(0, 10));
    if (
      days === 'custom' &&
      (!from || !to || start > end || end >= today || start < today - 90 * 86400000 || end - start >= 30 * 86400000)
    ) {
      this.error.set('Select 1–30 complete UTC days within the last 90 days.');
      return;
    }
    this.range.markAsPristine();
    this.query = days === 'custom' ? { from, to } : { days };
    void this.read();
  }
  async read(): Promise<void> {
    this.error.set('');
    this.loading.set(true);
    const revision = ++this.revision;
    try {
      const [overview, audience] = await Promise.all([this.api.overview(this.query), this.api.audience()]);
      if (revision !== this.revision) return;
      this.overview.set(overview);
      this.audience.set(audience);
      await this.rank(this.sort());
    } catch {
      if (revision === this.revision)
        this.error.set('Unable to load analytics. Showing any previously loaded results.');
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }
  async rank(sort: string, page = 1): Promise<void> {
    const request = ++this.orderRevision;
    try {
      const data = await this.api.content(sort, page);
      if (request !== this.orderRevision) return;
      this.ranking.set(data);
      this.sort.set(sort);
    } catch {
      this.error.set('Unable to load content performance.');
    }
  }
  async poll(start = false): Promise<void> {
    if (
      start &&
      (this.blocked() ||
        this.range.dirty ||
        !this.admin() ||
        this.active() ||
        this.status()?.connection !== 'connected')
    )
      return;
    clearTimeout(this.timer);
    const running = this.active();
    this.starting.set(start);
    try {
      const status = start ? await this.api.sync(this.query) : await this.api.status();
      if (this.destroy.destroyed) return;
      this.status.set(status);
      if (['queued', 'running'].includes(status.state)) {
        this.timer = setTimeout(() => void this.poll(), 2500);
      } else if (start || running) {
        this.connectionChanged.emit();
        await this.read();
      }
    } catch (e) {
      if (start && e instanceof HttpErrorResponse && e.status === 409) {
        void this.poll();
        return;
      }
      this.error.set(
        e instanceof HttpErrorResponse && e.status === 429
          ? 'Too many requests. Wait before retrying.'
          : 'Unable to check analytics synchronization.',
      );
    } finally {
      this.starting.set(false);
    }
  }
}
