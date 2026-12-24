# Nexaura One Admin Web (Standalone)

Self-contained admin console ready to push to its own GitHub repository.

## Local Development

```bash
cp .env.example .env
# Set VITE_API_BASE_URL to your live Nexaura One backend URL
npm install
npm run dev
```

## Deploy to GitHub Pages

1. Push the contents of this folder to your new GitHub repository (`main` branch).
2. Open **Settings -> Pages -> Source** and select **GitHub Actions**.
3. Open **Settings -> Secrets and variables -> Actions -> Variables** and add:
   - `VITE_API_BASE_URL` = your live backend URL (no trailing slash)
   - `VITE_BASE_PATH` = `/` for a custom domain (e.g. `admin.one.nexauratech.in`), or `/<repo-name>/` for a GitHub Pages subpath.
4. Push to `main` (or trigger **Actions -> Deploy Nexaura Admin Web to GitHub Pages**).

## Deploy to Vercel / Netlify / Cloudflare Pages

- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variable:** `VITE_API_BASE_URL` = your live backend URL

## Build Admin Mobile App (Android APK)

This repo includes standalone Capacitor config (`in.nexauratech.one.admin`) so the Admin Android app installs alongside the client app (`in.nexauratech.one`).

- **Automatic via GitHub Actions:** After setting repository variable `VITE_API_BASE_URL`, open **Actions -> Build Nexaura One Admin APK** to download `Nexaura-One-Admin-debug.apk`.
- **Local Build:**
  ```bash
  npm install
  npx cap add android
  npm run cap:sync
  cd android && ./gradlew assembleDebug
  ```
