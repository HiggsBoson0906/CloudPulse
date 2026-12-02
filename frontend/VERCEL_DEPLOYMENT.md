# CloudPulse Frontend — Vercel Deployment Guide

This guide describes how to deploy the CloudPulse React + Vite + TypeScript frontend on [Vercel](https://vercel.com) using the GitHub-connected workflow, connecting to the CloudPulse backend on **Render**.

---

## 1. Import Repository into Vercel

1. Log in to your [Vercel Dashboard](https://vercel.com/dashboard).
2. Click **Add New...** → **Project**.
3. Select your Git provider (GitHub) and locate your **CloudPulse** repository.
4. Click **Import**.

---

## 2. Project Settings & Build Configuration

In the **Configure Project** screen, configure the following settings:

| Setting | Value | Notes |
| :--- | :--- | :--- |
| **Framework Preset** | `Vite` | Detected automatically by Vercel |
| **Root Directory** | `frontend` | **CRITICAL**: Click *Edit* next to Root Directory and select `frontend` |
| **Build Command** | `npm run build` | Executes `tsc -b && vite build` |
| **Output Directory** | `dist` | Generated Vite output bundle |
| **Install Command** | `npm install` | Installs frontend dependencies |

> [!IMPORTANT]
> The repository is structured as a monorepo containing backend services at the root and the web dashboard in `frontend/`. Setting the **Root Directory** to `frontend` ensures Vercel only installs frontend dependencies and builds the client application.

---

## 3. Environment Variables

All variables prefixed with `VITE_` are embedded into the client-side JavaScript bundle during the build. **Never place secrets, private keys, or database credentials here.**

### Available Environment Variables

| Variable | Public / Secret | Default (Local) | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | **Public** | `""` (relative path) | Public URL of your Render backend API (e.g. `https://cloudpulse-api.onrender.com`, no trailing slash). Leave empty for local development to use Vite's dev proxy. |

### Security Architecture & API Keys (Option B: Public Reads, Protected Writes)
* **Do NOT set admin or operator API keys in Vercel environment variables**: Any `VITE_*` variable is bundled into public browser scripts and visible to all site visitors.
* **Public Read Mode (`PUBLIC_READ_ACCESS=true`)**: Visitors can view the Overview, Services, Metrics, Alert Rules, Alerts, and Incidents immediately without entering a key (`Read-Only` badge in the top bar).
* **Runtime Write Authentication**: Click **Read-Only** (or **Set API Key**) in the header to verify and save an **Operator** key (acknowledge/resolve incidents) or **Admin** key (add/edit/delete services & alert rules). Keys are verified live against `/auth/session` and stored locally in the browser (`localStorage` / `sessionStorage`).

---

## 4. Connecting Vercel to Your Render Backend

1. Go to your Vercel Project Dashboard → **Settings** → **Environment Variables**.
2. Add:
   * **Key**: `VITE_API_BASE_URL`
   * **Value**: Your Render Web Service URL, e.g. `https://cloudpulse-api.onrender.com` (no trailing slash).
   * **Environments**: Check *Production*, *Preview*, and *Development*.
3. Save the variable and trigger a **Redeploy** (Vite bakes `VITE_*` variables into the bundle at build time).

---

## 5. Configuring Backend CORS for Your Vercel Domain

Because the frontend and backend are hosted on different origins:

1. Copy your Vercel URL (e.g. `https://cloudpulse-xyz.vercel.app`).
2. In Render Dashboard → your **cloudpulse-api** service → **Environment**, set:
   ```text
   CORS_ALLOWED_ORIGINS=https://cloudpulse-xyz.vercel.app
   ```
   *(Note: Vercel preview domains `*.vercel.app` are also permitted automatically by the backend CORS policy.)*
3. Save changes so Render restarts with the updated variable.
