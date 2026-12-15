import { DatePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';

import type { Publication } from './publishing.service';

export function dubai(value: string): string {
  return new Date(Date.parse(value) + 4 * 3600000).toISOString().slice(0, 16);
}
export function shift(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}
export function period(date: string, weekly: boolean): { from: string; to: string } {
  const first = weekly ? date : date.slice(0, 8) + '01';
  const from = shift(first, -((new Date(first).getUTCDay() + 6) % 7));
  return { from, to: shift(from, weekly ? 7 : 42) };
}
@Component({
  selector: 'app-studio-calendar',
  imports: [DatePipe],
  templateUrl: 'calendar.html',
  styleUrl: 'calendar.scss',
})
export class CalendarComponent {
  readonly today = dubai(new Date().toISOString()).slice(0, 10);
  readonly posts = input.required<Publication[]>();
  readonly start = input.required<string>();
  readonly weekly = input.required<boolean>();
  readonly open = output<number>();
  readonly days = computed(() =>
    Array.from({ length: this.weekly() ? 7 : 42 }, (_, i) => {
      const date = shift(this.start(), i);
      return {
        date,
        items: this.posts().filter((p) => dubai(p.published_at || p.scheduled_at || p.created_at).startsWith(date)),
      };
    }),
  );
}
