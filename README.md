# Elijah's-Projects

Personal project archive, playable Web/WebXR/Unity WebGL theater, devlog video vault, and release manager backed by **Cloudflare R2**.

---

## Host Online Free ($0 — No Credit Card Required) via GitHub + Render

All project metadata (`catalog.json`), playable builds, MP4 devlogs, and binaries live permanently in your **Cloudflare R2** bucket, so you can host the Express + React app on **Render's Free Web Service** without paying for a server, database, or custom domain.

### 1. Push This Project to GitHub

Download/export this project folder to your computer (do **not** commit any `.env` file containing secrets — `.gitignore` already excludes `.env*`), then run:

```bash
git init
git add .
git commit -m "Initial commit: Elijah's-Projects"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### 2. Deploy Free on Render

1. Go to [render.com](https://render.com) and sign in with your **GitHub** account (no credit card needed for Free Web Services).
2. Click **New +** → **Blueprint** (recommended, uses `render.yaml`) **or** **New +** → **Web Service** and select your GitHub repository.
   - If creating a Web Service manually:
     - **Instance Type**: `Free`
     - **Build Command**: `npm install --include=dev && npm run build`
     - **Start Command**: `npx tsx server.ts`
3. Under **Environment Variables**, add the same secrets you configured in AI Studio:
   - `NODE_ENV` = `production`
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME`
   - `ADMIN_PASSCODE`
   - `SESSION_SECRET` (auto-generated if using Blueprint `render.yaml`, or paste any 32+ character random string)
4. Click **Deploy**. After the build finishes (~1–2 minutes), Render gives you a permanent HTTPS link like `https://elijahs-projects.onrender.com`.

> **Note on Free-Tier Sleep**: Render Free Web Services sleep after ~15 minutes with no visitors and wake back up automatically in ~45–60 seconds on the next visit. Nothing in your R2 bucket is ever lost.

### 3. Optional: Update Cloudflare R2 CORS for Your Render URL

Uploads already fall back automatically through the built-in server relay, so uploads work immediately. For even faster direct browser-to-R2 uploads from your new Render URL, open **R2 Setup** in your deployed site header, click **Copy CORS JSON**, and paste it into your Cloudflare R2 bucket's **Settings → CORS Policy**.
