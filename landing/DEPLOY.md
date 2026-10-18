# Deploying the Kahawa landing page (kahawa.site)

## 1. What it is
- A static folder, `landing/`: HTML/CSS, a few images, ~0.7 KB inline JS. No build step, no server code, no external CDNs or fonts.
- Publish the **contents** of `landing/` as the site root: `landing/index.html` → `https://kahawa.site/`.
- Files: `index.html`, `evidence.html`, `404.html`, `robots.txt`, `sitemap.xml`, `img/` (`hero.webp`, `hero-800.webp`, `og-image.jpg`), `_headers`, `DEPLOY.md`.
- `_headers` is read by the host (Cloudflare Pages / Netlify). `DEPLOY.md` (this file) contains no secrets, so it is harmless if public; `_headers` marks it `noindex`. To leave it out, use direct upload from a copy: `rsync -a --exclude DEPLOY.md landing/ /tmp/site/`.

## 2. Hosting: Cloudflare Pages (recommended)
The domain's DNS is already on Cloudflare (`NS: joan.ns.cloudflare.com, rodney.ns.cloudflare.com`, checked 2026-10-13), so Pages needs no DNS move. The Pages project must be in the **same Cloudflare account** as the `kahawa.site` zone; ask whoever owns that account for access.
- Workers & Pages → Create → Pages → Connect to Git → private repo `3xpp/kahawa-platform` (or "Direct upload" the folder).
- Framework preset: **None**. Build command: **empty**. Build output directory: **`landing`**. Production branch: **`main`**.
- Note: Pages serves `evidence.html` at `/evidence` (it 308-redirects `/evidence.html` → `/evidence`). Links still work; `_headers` covers both paths.
- Alternatives: **Netlify** (same settings: publish dir `landing`, no build; reads `_headers` too). **Any static host / nginx**: copy the folder contents to the web root and add the headers from section 5.

## 3. Domains
- Canonical URL: **`https://kahawa.site/`** (apex). The HTML's canonical and og:url already point there.
- Pages → project → Custom domains → add `kahawa.site` (Cloudflare creates the apex record itself).
- `www.kahawa.site` → **301** to `https://kahawa.site/`. On Cloudflare, either:
  - add `www.kahawa.site` as a second Pages custom domain, then a Redirect Rule: hostname equals `www.kahawa.site` → dynamic `concat("https://kahawa.site", http.request.uri.path)`, 301, preserve query string; or
  - create a proxied DNS record for `www` (e.g. `AAAA www 100::`, orange cloud) plus the same Redirect Rule (or a Bulk Redirect).
- SSL/TLS → Edge Certificates → **Always Use HTTPS: on**.

## 4. DNS rules
Records found on 2026-10-13 (`dig`). **Keep all of them.**
```
kahawa.site      MX   12 route2.mx.cloudflare.net / 27 route3.mx.cloudflare.net / 99 route1.mx.cloudflare.net
kahawa.site      TXT  "v=spf1 include:_spf.mx.cloudflare.net ~all"
kahawa.site      TXT  "brevo-code:5c1394eee8a7a96ba3b9f70c5b58edf5"
app.kahawa.site  A    172.67.195.141, 104.21.68.131          (Cloudflare proxy IPs)
app.kahawa.site  AAAA 2606:4700:3030::ac43:c38d, 2606:4700:3032::6815:4483
kahawa.site      A/AAAA/CNAME: none yet     www.kahawa.site: no records
```
- **Do not change `app.kahawa.site`**: it serves the live demo.
- Mail: the MX/SPF records mean Cloudflare Email Routing is switched on for the zone, but it is not known whether a rule for `support@kahawa.site` forwards to a real inbox. The page has three `mailto:support@kahawa.site` links. **Before announcing the site**, check Email → Email Routing has a rule for `support@` to a monitored address, and send a test mail. (The `brevo-code` TXT is a Brevo domain verification; someone set it up, leave it.)

## 5. Cache and security headers
`landing/_headers` (Cloudflare Pages and Netlify syntax; other hosts ignore it) sets:
- `img/*` → `Cache-Control: public, max-age=31536000, immutable`. **If an image changes, rename the file and update the HTML**; otherwise browsers keep the old one for a year.
- `/`, `*.html` (and `/evidence`), `robots.txt`, `sitemap.xml` → `Cache-Control: public, max-age=300, must-revalidate`.
- Every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and a CSP that fits the page exactly: `default-src 'self'; img-src 'self' data:` (data: = the inline SVG favicon)`; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'`.
- Pages merges every matching rule and joins duplicate headers with commas, so Cache-Control is set on explicit paths only, never on `/*`.
- Optional tightening: replace `'unsafe-inline'` in `script-src` with the hash of the one inline script, once `index.html` is final:
```bash
python3 -c "import re,hashlib,base64;s=re.search(r'<script>(.*?)</script>',open('landing/index.html').read(),re.S).group(1);print(\"'sha256-\"+base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()+\"'\")"
```
  Re-run it whenever that script changes, or the animation silently stops (check the browser console).

nginx equivalent (security lines go in a snippet, because nginx drops server-level `add_header` inside a `location` that sets its own):
```nginx
# /etc/nginx/snippets/kahawa-security.conf
add_header X-Content-Type-Options nosniff always;
add_header Referrer-Policy strict-origin-when-cross-origin always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
add_header Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'" always;
# server block
root /var/www/kahawa; index index.html; error_page 404 /404.html;
location /img/ { add_header Cache-Control "public, max-age=31536000, immutable"; include snippets/kahawa-security.conf; }
location /     { add_header Cache-Control "public, max-age=300, must-revalidate";  include snippets/kahawa-security.conf; }
location = /DEPLOY.md { return 404; }
```

## 6. The live demo at app.kahawa.site (separate from this page)
- Today `app.kahawa.site` serves a Next.js build behind Cloudflare (`server: cloudflare`, `x-powered-by: Next.js`). **It is not deployed from this repo and the host/account is unknown. Find out who controls it.**
- It must be **redeployed from `kahawa-platform/app/` with the offline fix before partners use it**: `ORT_DISABLE_TELEMETRY=1` (set in `app/Dockerfile`, forced by `app/app/offline.py`) and `onnxruntime<1.29` (`app/requirements.txt`). Older builds send Microsoft telemetry (`app/docs/evidence.md`, "Outbound connections").
- Two pieces:
  - **Backend** (FastAPI): `app/Dockerfile` (Whisper baked in, `USE_LLM=0`, port 8080, also ships the plain `static/` UI at `/demo.html`). Deploy with `cd app && ./scripts/deploy_gcloud.sh <PROJECT_ID>` (Cloud Run, europe-west3, max 1 instance) or any container host.
  - **Next.js UI** (`app/web/`, serves `/demo`): proxies `/api/*` and `/data/demo_audio/*` to `FIELDVOICE_API` (default `http://127.0.0.1:8000`), so set `FIELDVOICE_API=<backend URL>`. **No Dockerfile exists yet**; `npm ci && npm run build && npm start`, or a Node host.
- Verify before going live (must print `NO EGRESS: 0 outbound attempts`):
```bash
cd app && ./scripts/no_egress_check.sh --docker
```
- **Warning:** the backend has no authentication. Anyone with the URL can use it, including "Reset demo data". Fine for a synthetic demo only; never put real farmer data there.

## 7. After-publish checklist
- [ ] `https://kahawa.site/` and `https://kahawa.site/evidence.html` load over HTTPS (http redirects to https).
- [ ] `https://www.kahawa.site/anything` → 301 → `https://kahawa.site/anything`.
- [ ] `curl -sI https://kahawa.site/does-not-exist` → status **404**, body is the 404 page.
- [ ] `/robots.txt` and `/sitemap.xml` reachable.
- [ ] `curl -sI https://kahawa.site/img/hero.webp` shows the 1-year Cache-Control; `/` shows `max-age=300` and the CSP.
- [ ] LinkedIn Post Inspector (https://www.linkedin.com/post-inspector/) shows title, description and the 1200×630 image.
- [ ] Demo buttons open `https://app.kahawa.site/demo`.
- [ ] `mailto:` reaches a real inbox (section 4).
- [ ] Lighthouse, mobile: expected ~100 in all categories. Browser console: no CSP errors.

## 8. Notes
- `3xpp/kahawa-platform` is **private** (proprietary).
- The open-source core `3xpp/kahawa` is public (MIT) and **frozen** as the judged submission: do not push there.
