import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { apiOrigin } from '../auth/session.interceptor';

export type Metrics = Record<string, number | null>;
export interface Period {
  values: Metrics;
  range: [string, string] | null;
  observed: Record<string, string>;
}
export interface Point {
  date: string;
  followers: number | null;
  views: number | null;
  reach: number | null;
  total_interactions: number | null;
  follows: number | null;
  unfollows: number | null;
}
export interface Overview {
  username: string;
  current: Period;
  prior: Period;
  series: Point[];
  followers: number | null;
  snapshot_date: string | null;
}
export type Audience = Record<string, { day: string; timeframe: string; buckets: Record<string, number> } | null>;
export interface Performance {
  media_id: string;
  published_at: string | null;
  kind: string;
  thumbnail_url: string | null;
  media_url: string | null;
  media_type: string;
  metrics: Metrics;
  synced_at: string | null;
  permalink: string | null;
}
export interface Ranking {
  data: Performance[];
  formats: { kind: string; average: string | number | null; measured: number }[];
  page: number;
  pages: number;
}
export interface Progress {
  access?: string;
  refresh_allowed?: boolean;
  state: string;
  connection: string;
  permission: string;
  processed: number;
  total: number;
  unavailable: string[];
  last_synced_at: string | null;
  from?: string;
  to?: string;
}
export const labels: Record<string, string> = {
  views: 'Views',
  reach: 'Reach',
  accounts_engaged: 'Accounts engaged',
  total_interactions: 'Total interactions',
  net_growth: 'Net follower growth',
  followers: 'Followers',
  likes: 'Likes',
  comments: 'Comments',
  shares: 'Shares',
  saved: 'Saves',
  saves: 'Saves',
  ig_reels_video_view_total_time: 'Reel watch time (ms)',
  ig_reels_avg_watch_time: 'Average watch time (ms)',
  profile_views: 'Profile views',
  profile_links_taps: 'Profile link taps',
  follows: 'Follows',
  unfollows: 'Unfollows',
};
const base = apiOrigin + '/api/v1/instagram/analytics/';
@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private http = inject(HttpClient);
  private async read<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    return (await firstValueFrom(this.http.get<{ data: T }>(base + path, { params }))).data;
  }
  overview(params: Record<string, string>): Promise<Overview> {
    return this.read<Overview>('overview', params);
  }
  audience(): Promise<Audience> {
    return this.read<Audience>('audience');
  }
  status(): Promise<Progress> {
    return this.read<Progress>('sync-status');
  }
  media(id: string): Promise<Performance> {
    if (!/^[1-9][0-9]{0,31}$/.test(id)) throw new Error('Invalid Instagram media ID');
    return this.read<Performance>('media/' + id);
  }
  content(sort: string, page: number): Promise<Ranking> {
    return firstValueFrom(this.http.get<Ranking>(base + 'content', { params: { sort, page } }));
  }
  async sync(params: Record<string, string>): Promise<Progress> {
    await firstValueFrom(this.http.get<void>(apiOrigin + '/sanctum/csrf-cookie'));
    return (await firstValueFrom(this.http.post<{ data: Progress }>(base + 'sync', params))).data;
  }
}
