import { Component, input } from '@angular/core';

import type { Capabilities } from './instagram.service';

@Component({
  selector: 'app-feature-access',
  templateUrl: 'feature-access.html',
  styleUrl: 'feature-access.scss',
})
export class FeatureAccessComponent {
  readonly access = input.required<Capabilities>();
  readonly features = [
    { key: 'profile', label: 'Account Profile' },
    { key: 'media', label: 'Media Library' },
    { key: 'publishing', label: 'Publishing Studio' },
    { key: 'inbox', label: 'Instagram Inbox' },
    { key: 'comments', label: 'Comments' },
    { key: 'analytics', label: 'Analytics' },
    { key: 'webhooks', label: 'Webhooks' },
  ] as const;
  readonly labels: Record<string, string> = {
    available: 'Available',
    granted: 'Permission granted',
    missing_permission: 'Missing permission',
    not_configured: 'Not configured',
    temporary: 'Temporarily unavailable',
    network: 'Connection interrupted',
    rate_limited: 'Rate limited',
    unverified: 'Not verified',
    authentication_required: 'Authentication required',
    unsupported: 'Unsupported',
  };
}
