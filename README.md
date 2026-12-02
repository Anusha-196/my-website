# Mark Technologies Website

A responsive full-stack starter website based on the supplied Mark Technologies Website Development Brief.

## Requirements
- Node.js 20.9 or newer (required by Sharp image processing)
- npm

## Run locally
1. Extract the ZIP.
2. Open the extracted folder in VS Code.
3. In a terminal run `npm install`.
4. Copy `.env.example` to `.env`.
   - PowerShell: `Copy-Item .env.example .env`
5. Edit `.env` and set a long random `JWT_SECRET` and a strong `ADMIN_PASSWORD`.
6. Run `npm start`.
7. Open http://localhost:3000

The JSON files in `data/` are used as a simple persistent database for local development. This avoids requiring MongoDB installation. For production, move records to a managed database (e.g. PostgreSQL) and uploads to private object storage.

## Admin
Open http://localhost:3000/admin-login.html or choose **Admin** in the site navigation, then sign in using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`. Successful sign-in opens a dedicated Admin page that manages jobs only. Admin can create, publish, unpublish and delete job listings. Application review is available to HR; enquiry review is available to managers.

### HR and manager portals

Open `/hr-login.html` for HR or `/manager-login.html` for managers. Configure distinct `HR_EMAIL`/`HR_PASSWORD` and `MANAGER_EMAIL`/`MANAGER_PASSWORD` values in `.env` before using these portals. HR can review applications, download resumes, update hiring status and manage job listings. Managers can review enquiries and business overview counts, update enquiry status and view published jobs. The server checks each role on every protected API request; the browser dashboard does not grant access by itself.

### Manage team members

After signing in, use **Manage team** to add members, edit their details, upload or replace their photo, hide/show profiles, or delete them after confirmation. Name, designation, department and short bio are required. LinkedIn, skills and photos are optional. Existing members and their skills/photos are preserved; records without a visibility setting are treated as visible.

- **Edit** loads the selected member into the form. Leaving the photo field blank keeps their current photo. You can explicitly remove it to use the default image.
- **Hide / Show** changes public visibility without deleting the record. Deletion removes the record and its uploaded photo; shared files in `public/images/` are never deleted.
- Photos accept JPG/JPEG, PNG and WebP up to 5 MB and 20 megapixels. The server validates and decodes the image with Sharp, rejects corrupt or animated files, strips metadata, and saves a resized WebP. Missing/broken photos use the default profile image.
- Changes update the current page's public team section after saving. Other visitors receive the updated visible members on their next page load. The public API returns visible profiles only; management APIs require the existing admin JWT.

Team records persist in `data/team.json`. Uploaded team photos persist in `uploads/team/` and are served as public profile images at `/team-photos/`. Hiding a member removes their public listing; an already-known photo URL remains public. No browser storage is used as the team database.

### Hosting and persistence

This repository contains an Express server, with no configured hosting provider. Run one Node.js server with a persistent writable disk. Back up both `data/` and `uploads/`. Optional `DATA_DIR` and `UPLOADS_DIR` environment variables can point to absolute persistent-volume directories; copy existing records/photos into those directories before switching paths.

Static-only hosts cannot run these APIs. Ephemeral/serverless or multiple-server deployments need a shared database and durable image/object storage before deployment. The current atomic JSON-file persistence is intended for a single server process. Production startup now requires explicitly configured admin credentials and a non-placeholder JWT secret of at least 32 characters. Use HTTPS, a strong admin password, and `NODE_ENV=production` when hosting.

### Regression tests

```text
node --test tests/team-api.test.cjs tests/team-ui.test.cjs
python tests/regression.py
```

API tests create isolated directories under `.test-runtime/`; they exercise real HTTP requests, admin login, add/edit/hide/show/delete, photo validation/replacement/removal, and persistence after restarting the server. They do not modify the actual team records or existing photos. UI tests exercise the admin event handlers and public renderer without a browser; visual device checks require a browser separately.

## Included
- Home, About, Services, Work, Team, Careers, Contact, Privacy and Terms sections
- Brand palette based on #0BB1EF and #726F6F
- Enquiry form saved on the server
- Job listing and role-specific application form
- Resume upload validation (PDF/DOC/DOCX, max 5 MB)
- JWT-protected admin APIs and password hashing for admin credential comparison
- Job creation, application/enquiry review and CSV export
- Mobile responsive layout and basic SEO metadata

## Before publishing
- Verify phone +91 94923 82912 and email markwebdesignhr@gmail.com.
- Add official social profile URLs, approved team names/photos, approved client logos and real project details.
- Confirm actual service capabilities, job openings, compensation and internship terms.
- Configure HTTPS, backups, private upload storage, email notifications, privacy retention/deletion rules, rate limits and production database.
- Do not treat sample work cards or counters as verified client endorsements or real company metrics.


## Separate website pages

The public site now has separate pages at `/about.html`, `/services.html`, `/work.html`, `/team.html`, `/careers.html`, `/contact.html`, and `/privacy.html`. The shared navigation links each page, and the original service detail pages remain available. Page files are in `public/`; edit the matching file to update that page. The homepage is `public/index.html`.

To add another page: create a new HTML file in `public/`, include `<link rel="stylesheet" href="/styles.css">`, add its content inside `<main>`, and add a link to it in the `<nav id="mainNav">` navigation in the public HTML pages. Express serves files from `public/`, so for example `public/about.html` opens at `/about.html`.



