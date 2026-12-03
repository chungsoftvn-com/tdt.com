// Staging form and admin must share the same explicitly configured Worker.
export const bookingStaging = import.meta.env.PUBLIC_LEAD_PROTOCOL === 'v2';
export const productionBookingOrigin = 'https://site-admin-worker.nvtuan1689.workers.dev';
const productionHost = new URL(productionBookingOrigin).hostname;
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
// Deployment configuration lists individual verified staging hostnames, without wildcards.
const stagingHosts = new Set(String(import.meta.env.PUBLIC_BOOKING_STAGING_HOSTS || '')
  .split(',').map(host => host.trim().toLowerCase()).filter(Boolean));

function readStagingEndpoint() {
  if (!bookingStaging) return null;
  try {
    const url = new URL(String(import.meta.env.PUBLIC_LEAD_ENDPOINT || '').trim());
    const loopback = localHosts.has(url.hostname);
    const production = url.hostname === productionHost || /^(www\.)?todaytourist\.com$/i.test(url.hostname);
    const allowedHost = loopback
      ? url.protocol === 'https:' || url.protocol === 'http:'
      : stagingHosts.has(url.hostname) && url.protocol === 'https:' && !url.port;
    if (production || !allowedHost
      || url.username || url.password || url.search || url.hash || url.pathname !== '/todaytourist/api/bookings') return null;
    return url;
  } catch {
    return null;
  }
}

export const bookingStagingEndpoint = readStagingEndpoint();
