import {
  diamondOutline,
  globeOutline,
  imagesOutline,
  logoInstagram,
  peopleOutline,
  settingsOutline,
} from 'ionicons/icons';

import type { Account } from '../auth/auth.service';

export const workspace = [
  { label: 'Instagram', icon: logoInstagram, description: 'Account connection', route: '/home/instagram' },
  { label: 'Jewellery', icon: diamondOutline, description: 'Pieces and collections' },
  { label: 'Media Library', icon: imagesOutline, description: 'Photography and video' },
  { label: 'Website', icon: globeOutline, description: 'Pages and storefront' },
];

export function administration(role: Account['role'] | undefined): { label: string; icon: string; route?: string }[] {
  return [
    ...(role === 'administrator' ? [{ label: 'Team & Access', icon: peopleOutline }] : []),
    { label: 'Settings', icon: settingsOutline },
  ];
}
