# Deploying Elijah's-Projects Online for $0 via GitHub & Render

Publish **Elijah's-Projects** to a permanent public HTTPS URL without buying a domain, server, or credit-card plan by connecting your GitHub repository to **Render's Free Web Service** while keeping all project bins, playable builds, videos, and binaries inside your existing **Cloudflare R2** bucket.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Choices**:
> - **Hosting Style**: Free GitHub-connected host (Render or Koyeb)
> - **Source Control**: Using your existing GitHub account
> - **Sleep Behavior**: Short ~45–60 second cold-start wake-up pause after inactivity is acceptable to keep hosting at **$0/month**
>
> **Why Render Over Koyeb for Truly $0 / No-Purchase Setup**: Koyeb now requires a credit card on signup (with a temporary $29 verification hold), whereas **Render's Hobby/Free Web Service requires no credit card**, includes 750 free instance hours per month, auto-deploys on every `git push`, and serves on a free `onrender.com` HTTPS URL.

- **Alternative Zero-Setup Option Already Available**: You can also share the built-in AI Studio Cloud Run app link immediately for quick testing without setting up GitHub, though pushing to GitHub + Render gives you a permanent standalone site you control completely outside AI Studio.
- **Data Persistence Guarantee**: Render's free web container resets its local disk on sleep or redeploy, which is safe because your app stores zero local database files—every project bin, version bin, video, playable ZIP, and catalog entry lives permanently in Cloudflare R2.

---

## 1. Overview & Core Concept

- **What It Does**: Prepares the workspace for zero-cost production hosting on Render (with automatic HTTPS, Express + compiled frontend delivery, and environment-variable wiring) and gives you an exact step-by-step GitHub push and Render setup flow—plus an optional in-app deployment checklist inside the existing setup dialog.
- **Target Audience / Persona**: You (the creator) publishing your personal archive to a permanent public URL and anyone you share your playable builds and devlogs with.
- **Key Value**: **$0/month total cost** (no credit card on Render, 10 GB free storage + unlimited zero-egress reads on Cloudflare R2) with automatic redeploys whenever you push updates to GitHub.

---

## 2. User Experience & Deployment Flow

- **Key User Flows**:
  1. **Prepare & Push to GitHub**: Download/export the project from AI Studio (keeping local `.env` secrets ignored so credentials are never committed), initialize a Git repository, and push to a new private or public repository on your GitHub account.
  2. **Connect Render Blueprint (No Credit Card)**: Sign in to Render with GitHub, create a **New Web Service** (or **Blueprint**) pointing to your repository, and select the **Free** instance plan.
  3. **Paste Your Existing Secrets**: Add your four Cloudflare R2 environment variables (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) plus `ADMIN_PASSCODE` and a stable `SESSION_SECRET` inside Render's Environment tab.
  4. **Verify Live URL & Optional R2 CORS Update**: Open your live `https://<your-service>.onrender.com` link; all previously uploaded bins (like `BasicHtml`) appear automatically from R2, and adding that Render URL to your R2 bucket CORS policy enables fast direct browser uploads alongside the built-in server relay fallback.
- **Visual Identity & In-App Polish**:
  - Preserves the existing **Elijah's-Projects** workspace, 3-color HSV theme studio, and playable theater layout unchanged.
  - Extends the existing **R2 Setup** modal with a concise **Deploy Online Free (GitHub + Render)** section so your exact environment variable list, build/start commands, and live-origin CORS JSON stay accessible directly inside your deployed site.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Render Free Web Service as Primary $0 Host**
  - *Chosen Approach*: Configure a Render Blueprint and production build/start flow targeting Render's Free Node Web Service alongside a clean static-first fallback notice.
  - *Why*: Render requires zero payment card, supports full-stack Express + Vite apps (needed for presigned R2 URLs, ZIP unpacking, `/play/...` proxy, and passcode cookies), and suspends rather than bills if free limits are ever hit.
  - *Alternatives Considered*:
    - *Koyeb*: Skipped as primary recommendation because signup requires a credit card and $29 authorization hold.
    - *GitHub Pages / Cloudflare Pages Static*: Cannot run Express API routes or unpack playable ZIPs server-side without rewriting the backend into serverless Workers.
    - *Cloudflare Workers Port*: Avoided for now so you do not have to rewrite the working Node/Express/AdmZip server just to go live today.
- **Decision 2: Compile Production Frontend + Server Runtime Compatibility**
  - *Chosen Approach*: Ensure the production build outputs the static Vite bundle cleanly and runs the Express TypeScript server reliably under Render's production Node environment (even when `NODE_ENV=production` omits dev-only packages unless explicitly included or compiled).
  - *Why*: Free hosts often default to Node 20 or omit `devDependencies` during production installs; guaranteeing the production start command works cleanly avoids mysterious boot crashes on first deploy.
- **Decision 3: Explicit `SESSION_SECRET` & Proxy-Aware Cookies**
  - *Chosen Approach*: Document adding `SESSION_SECRET` in Render's environment settings (with the existing deterministic R2-key fallback as safety net) and rely on Express `trust proxy` + HTTPS-aware `HttpOnly` cookie emission.
  - *Why*: Keeps your passcode unlock cookie valid across Render's 15-minute sleep/wake cycles.

---

## 4. Technical Architecture & Data Strategy

```
┌──────────────────┐     git push      ┌────────────────────────────────────┐
│  Your GitHub     │ ────────────────► │  Render Free Web Service ($0)      │
│  Repository      │   auto-deploy     │  • Static Vite React UI (dist)     │
└──────────────────┘                   │  • Express API + /play/* Proxy     │
                                       │  • Env Vars: R2 Keys + Passcode    │
                                       └──────────────────┬─────────────────┘
                                                          │ S3 API / Signed URLs
                                                          ▼
┌──────────────────┐   Direct PUT/GET  ┌────────────────────────────────────┐
│  Visitor / Your  │ ◄───────────────► │  Cloudflare R2 Bucket ($0 Free)    │
│  Browser         │   or Relay Proxy  │  • catalog.json (all bins/stars)   │
└──────────────────┘                   │  • Unpacked Web/XR/Unity builds    │
                                       │  • MP4 devlogs & APK/EXE binaries  │
                                       └────────────────────────────────────┘
```

- **State & Persistence Flow**: Render acts purely as a stateless compute and signing gateway between visitors and Cloudflare R2. When Render spins down after 15 minutes of idle time and wakes on the next visit, the server boots from your built bundle, reads `catalog.json` from R2, and immediately restores every project bin, favorite star, video, and playable build.
- **Interactive Mapping**:
  - Adding a Render Blueprint and health-check verification ensures Render detects port binding (`0.0.0.0:$PORT`) and `/api/health` readiness cleanly during deploys.
  - Updating the in-app setup modal adds copyable Render build/start configuration and automatically updates the CORS snippet to match the active `.onrender.com` origin once deployed.
