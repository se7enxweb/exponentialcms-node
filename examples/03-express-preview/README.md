# 03: Draft previews in Express

**Shows:** `exponentialPreview` (with `maxAgeSeconds`), `exponentialPreviewExit`, Express's `trust proxy` making the
cookie `Secure` behind a TLS-terminating proxy, reading the token on a page (`previewTokenFromRequest` of the client
with `toWebRequest`), and `cacheTagHeaders` making preview pages private.

```bash
npm run build && npm run examples -- 03
```

| Request | Answer |
|---|---|
| `/api/preview?token=<valid>&to=/news` | 307 to `/news`, cookie `exp_preview` (`HttpOnly; SameSite=Lax; Secure` on https) |
| `/api/preview?token=<refused>` | 401 |
| `/api/preview` (no token) | 400 |
| `...&to=//evil.example` | 307 to `/`: never another host |
| a page with the cookie | the draft, `Cache-Control: private, no-store`, no tag header |
| `/api/preview/exit?to=/news` | 307, cookie dropped (`Max-Age=0`) |

See [docs/express.md](../../docs/express.md#previews).
