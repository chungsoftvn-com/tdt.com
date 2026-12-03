// Staging form and admin must share the same explicitly configured Worker.
export const bookingStaging = import.meta.env.PUBLIC_LEAD_PROTOCOL === 'v2';
export const productionBookingOrigin = 'https://site-admin-worker.nvtuan1689.workers.dev';
const productionHost = new URL(productionBookingOrigin).hostname;

function readStagingEndpoint() {
  if (!bookingStaging) return null;
  try {
    const url = new URL(String(import.meta.env.PUBLIC_LEAD_ENDPOINT || '').trim());
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const production = url.hostname === productionHost || /^(www\.)?todaytourist\.com$/i.test(url.hostname);
    if (production || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
      || url.username || url.password || url.search || url.hash || url.pathname !== '/todaytourist/api/bookings') return null;
    return url;
  } catch {
    return null;
  }
}

export const bookingStagingEndpoint = readStagingEndpoint();
