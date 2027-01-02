// The dashboard is served only at admin.ausamatech.com, which sits behind Cloudflare Access (sign-in with MFA).
// Requests to the project's pages.dev addresses are sent there, so there is no second way in.
const HOME = 'admin.ausamatech.com';

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const home = env.ADMIN_HOST || HOME;
  if (url.hostname.endsWith('.pages.dev')) {
    return new Response(null, {
      status: 301,
      headers: { location: `https://${home}${url.pathname}${url.search}`, 'cache-control': 'no-store' },
    });
  }
  return next();
}
