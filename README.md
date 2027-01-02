# AusamaTech website

Public site: https://www.ausamatech.com · Admin dashboard: https://admin.ausamatech.com

## How it is built
- `site/index.html` – the page (look, layout, scripts). `site/_headers` – security headers.
- `data/texts.json` – interface texts in English and Arabic.
- `data/stories/YYYY-MM.json` – stories, one file per month (by story date), newest first.
- `build.mjs` – Cloudflare Pages runs `node build.mjs` and publishes `dist/`: the newest 40 stories are built
  into the page for a fast first load; older ones go to `/archive/YYYY-MM.json` and load when a visitor asks.
  The build stops (and the live site stays as it was) if a story is invalid.
- `functions/api/hit.js` – cookie-free visit statistics (D1 binding `DB`). No cookies, no IP addresses stored.

## Story format
`{"id":"short-id","topic":"ai|security|it|cloud|fintech|ngo","date":"YYYY-MM-DD","at":"optional release time, e.g. 2027-01-03T10:40+03:00","en":[title,text,takeaway],"ar":[title,text,takeaway],"src":[["Source name","https://…"]],"via":["News site","https://…"],"fb":"https://www.facebook.com/…","hidden":true}`
`at`, `via`, `fb` and `hidden` are optional. The story link is https://www.ausamatech.com/#id.

## Admin dashboard (`admin/`)
A second Cloudflare Pages project (root directory `admin`, output `public`), protected by Cloudflare Access with MFA.
It edits `data/` through the GitHub API, shows analytics from D1 and manages users.
Settings: `DB` (D1), `OWNER_EMAIL`, `ACCESS_TEAM`, `ACCESS_AUD`, secret `GITHUB_TOKEN` (fine-grained, this repository only:
Contents read/write, Commit statuses read), optional `CF_API_TOKEN` + `CF_ACCOUNT_ID` + `ACCESS_POLICY_ID` to add users from the dashboard.
