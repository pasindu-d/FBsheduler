# Facebook Post Scheduler (Google Drive → Facebook Page)

A small website on Vercel that:

1. Reads your **Google Drive folder** — the Excel sheet of posts and the images you uploaded.
2. Shows you a **preview** of every post: picture, date and time, caption, and whether it's ready.
3. With one click, **schedules each post on your Facebook page** at the time in the sheet.
   Facebook itself holds and publishes them, so nothing needs to stay open.
4. Runs **once a day by itself** to schedule any posts that are further than 29 days out
   (Facebook only accepts scheduling up to about 30 days ahead).

Running it twice never creates duplicates: rows whose time already has a scheduled post on the page are skipped.

---

## How your Drive folder should look

```
📁 FB Posts (the folder you share)
   📊 November posts.xlsx      ← or a Google Sheet; newest one is used
   🖼 day1_post1.jpg
   🖼 day1_post2.jpg
   ...
```

**The sheet** needs a header row. Columns are detected by name, in any order:

| Column | Header examples | Notes |
|---|---|---|
| Date | `Date`, `Post Date` | `05/11/2026`, `2026-11-05`, `5 Nov 2026`, or a real Excel date |
| Time | `Time`, `Time Slot`, `Posting Time` | `7:00 AM`, `19:30`, `7 pm`, or an Excel time |
| Date & time together | `Scheduled Date & Time` | instead of the two above |
| Day number | `Day` | only if there's no date — then set `START_DATE` |
| Caption | `Caption`, `Post Text`, `Message`, `Content` | the post text |
| Hashtags | `Hashtags` | added under the caption |
| Image | `Image File Name`, `Image`, `Photo` | file name in the folder (extension optional). Several images: separate with commas |

Columns like `Image Prompt` or `Image Idea` are ignored.
If there's **no image column**, images are matched to rows in file-name order
(post1, post2, … post10) — check the preview to make sure they line up.

All times are read as **Sri Lanka time (UTC+05:30)**.

---

## Setup (about 30 minutes, once)

### 1. Google — let the app read your Drive folder

1. Go to <https://console.cloud.google.com/> and create a project (e.g. "fb-scheduler").
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → Service account**. Give it a name, click Done.
4. Open the service account → **Keys → Add key → Create new key → JSON**. A `.json` file downloads.
   Keep it private.
5. Copy the service account's email (looks like `fb-scheduler@your-project.iam.gserviceaccount.com`).
6. In Google Drive, right-click your posts folder → **Share** → paste that email → **Viewer** → Send.
7. Open the folder and copy its ID from the address bar:
   `https://drive.google.com/drive/folders/`**`1AbCdEf...`** ← that part is `DRIVE_FOLDER_ID`.

### 2. Facebook — get a Page token that doesn't expire

1. Go to <https://developers.facebook.com/apps> → **Create app** → choose the use case for
   managing a Page / "Other" → type **Business**. Name it anything.
2. Open **Tools → Graph API Explorer**.
   - Choose your new app in the top-right.
   - **User or Page** → *Get User Access Token*.
   - Add permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`.
   - Click **Generate Access Token** and allow access to your wellness page.
3. Make it long-lived: click the ⓘ next to the token → **Open in Access Token Tool** →
   **Extend Access Token** → copy the new (long-lived) token.
4. Back in Graph API Explorer, paste that long-lived token, and run: `me/accounts`
5. In the result, find your page. Copy:
   - `id` → this is **FB_PAGE_ID**
   - `access_token` → this is **FB_PAGE_TOKEN** (a Page token made from a long-lived user token does not expire)

> The app can stay in **Development mode** — it only posts to pages you manage.
> If you ever change your Facebook password, generate a new Page token and update it in Vercel.

### 3. Vercel — deploy

1. Put this folder in a new **GitHub** repository (same way as your portfolio site).
2. On <https://vercel.com/new>, import the repository.
3. Before deploying, open **Environment Variables** and add:

| Name | Value |
|---|---|
| `APP_PASSWORD` | a password you choose — needed to open the site |
| `DRIVE_FOLDER_ID` | from step 1.7 |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | open the downloaded `.json` file, copy **all** of it, paste |
| `FB_PAGE_ID` | from step 2.5 |
| `FB_PAGE_TOKEN` | from step 2.5 |
| `CRON_SECRET` | any long random text (protects the daily job) |

4. **Deploy.** Open the site, enter your password.

---

## Using it

1. Upload the images and the Excel sheet to the Drive folder.
2. Open your site → **Refresh from Drive**.
3. Check the preview. Each post shows a status:
   - **Ready** — will be scheduled when you click the button
   - **Scheduled** — already on Facebook's schedule
   - **Later** — more than 29 days ahead; the daily job schedules it automatically when it's in range
   - **Problem** — fix the row in the sheet (date not understood, image not found, etc.)
   - **Past / Too soon** — the time has passed or is under 15 minutes away; skipped
4. Click **Schedule N ready posts**.
5. Check them on Facebook: **Meta Business Suite → Planner** (or Content → Scheduled).

To **change or cancel** a post after scheduling, edit or delete it in Meta Business Suite.
Editing the sheet afterwards does not change posts already scheduled.
If you change a row's **time** and refresh, it's treated as a new post — delete the old one in
Business Suite first.

---

## Good to know

- **Daily job:** runs at 06:30 Sri Lanka time (01:00 UTC) — set in `vercel.json`. It works on Vercel's free plan.
- **Image size:** keep images under ~4 MB each (JPG/PNG) for reliable uploads.
- **Wrong column picked?** The preview shows which columns were used. Rename the header, or set
  `COL_CAPTION`, `COL_IMAGE`, etc. to the exact header name in Vercel (see `.env.example`).
- **More than one spreadsheet in the folder?** The newest is used. Pin one with `SHEET_FILE_NAME`.
- **US-style dates (11/05/2026 = Nov 5)?** Set `DATE_ORDER=MDY`.
- After changing environment variables in Vercel, **redeploy** for them to take effect.

## Run locally (optional)

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev                  # http://localhost:3000
```
