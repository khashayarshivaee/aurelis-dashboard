// Ionic may start without the Angular proxy. Keep cookies on the same host.
const ionicHosts: Record<string, string> = {
  'http://localhost:8100': 'http://localhost:8000',
  'http://127.0.0.1:8100': 'http://127.0.0.1:8000',
};

export const environment = { production: false, apiOrigin: ionicHosts[location.origin] ?? '' };
