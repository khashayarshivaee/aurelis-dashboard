import { Pipe, type PipeTransform } from '@angular/core';

import { apiOrigin } from '../auth/session.interceptor';

// Never fall back to a provider URL, including when a previous API release is still serving requests.
const assetPath =
  /^\/api\/v1\/instagram\/assets\/(?:instagram|facebook)\/[1-9]\d{0,31}\/(?:profile|[1-9]\d{0,31}\/(?:children\/[1-9]\d{0,31}\/)?(?:original|thumbnail))\/[a-f0-9]{16}$/;

@Pipe({ name: 'instagramAsset' })
export class InstagramAssetPipe implements PipeTransform {
  transform(path: string | null | undefined): string | null {
    return path && assetPath.test(path) ? apiOrigin + path : null;
  }
}
