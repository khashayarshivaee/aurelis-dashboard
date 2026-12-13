import { Component, computed, input } from '@angular/core';

export interface ChartRow {
  label: string;
  values: (number | null)[];
}
@Component({
  selector: 'app-insight-chart',
  templateUrl: 'insight-chart.html',
  styleUrl: 'insight-chart.scss',
})
export class InsightChartComponent {
  readonly title = input.required<string>();
  readonly rows = input.required<ChartRow[]>();
  readonly series = input.required<string[]>();
  readonly peak = computed(() => {
    const values = this.rows()
      .flatMap((row) => row.values)
      .filter((value): value is number => value !== null);
    return values.length ? Math.max(...values) : null;
  });
  readonly maximum = computed(() => (this.peak() === null ? null : Math.max(1, this.peak() ?? 1)));
}
