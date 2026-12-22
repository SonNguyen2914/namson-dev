import { expect, test } from "@playwright/test";

// SECURITY HEADERS (audit 2026-10-26). next.config.ts `headers()` sends
// these on every response: the site may be framed only by itself (the
// operator console's halt / kill / kill-lift buttons must not be
// clickjackable from another origin), types are not sniffed, and a
// cross-origin referrer carries the origin only. Since 2026-12-21 the
// CSP also pins <base>, plugins and form targets, and Permissions-Policy
// turns off camera, microphone, location, payment and USB. Hermetic: the request
// fixture reads headers off the local server; nothing is rendered.

const EXPECTED: Record<string, string> = {
  "x-frame-options": "SAMEORIGIN",
  "content-security-policy":
    "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'",
  // the whole policy, tried but not enforced (2026-12-22): next.config.ts
  // says what each source is for
  "content-security-policy-report-only":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; "
    + "style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' https://a.espncdn.com https://media.api-sports.io; "
    + "font-src 'self'; connect-src 'self'; "
    + "frame-src https://widgets.sofascore.com; base-uri 'self'; "
    + "object-src 'none'; form-action 'self'; frame-ancestors 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  // 2026-12-21: no page uses these device features, so nothing it embeds may
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

for (const path of ["/", "/ops/trading", "/trivela/var", "/api/ops/trading-status"]) {
  test(`${path} carries the security headers`, async ({ request }) => {
    const r = await request.get(path, { maxRedirects: 0 });
    const h = r.headers();
    for (const [k, v] of Object.entries(EXPECTED)) {
      expect(h[k], `${path} ${k}`).toBe(v);
    }
  });
}
