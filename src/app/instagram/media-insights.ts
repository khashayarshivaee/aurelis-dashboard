import { DatePipe, KeyValuePipe } from '@angular/common';
import { Component, inject, input, signal, type OnInit } from '@angular/core';

import { AnalyticsService, labels, type Performance } from './analytics.service';

@Component({
  selector: 'app-media-insights',
  imports: [KeyValuePipe, DatePipe],
  template:
    '<h3>Lifetime insights</h3>@if(item();as post){@if(post.synced_at){<small>Updated {{post.synced_at|date:"medium"}}</small><dl>@for(entry of post.metrics|keyvalue;track entry.key){<dt>{{labels[entry.key]}}</dt><dd>{{entry.value??"—"}}</dd>}</dl>}@else{<p>Insights unavailable for this post.</p>}}@else{<p>{{message()}}</p>}',
  styles:
    'dl{display:grid;grid-template-columns:1fr auto;font-size:.85rem;gap:6px}dd{margin:0}h3{margin:22px 0 6px;font-size:1.55rem}',
})
export class MediaInsightsComponent implements OnInit {
  private api = inject(AnalyticsService);
  readonly id = input.required<string>();
  readonly labels = labels;
  readonly item = signal<Performance | null>(null);
  readonly message = signal('Loading insights…');
  ngOnInit(): void {
    void this.api
      .media(this.id())
      .then((value) => this.item.set(value))
      .catch(() => this.message.set('Unable to load lifetime insights.'));
  }
}
