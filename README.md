# BODI Transport platform (foundation)

Express + `node:sqlite` (Node >= 22.13). Run: `npm install && BODI_OWNER_EMAIL=you@x.de BODI_OWNER_PASSWORD='<12+ chars>' npm start`; test: `npm test`.

## Implemented
- Public site (EN/DE): headline, "From Germany to the World", quote request form (stored in DB).
- Admin-managed regions/countries (enable/disable, add/remove, hide whole section, "verified route" flag separating marketing coverage from confirmed routes).
- Staff login (scrypt, HttpOnly SameSite=Strict sessions, login throttling), roles owner/admin/operations/accounting enforced on the backend, user management, audit log.
- Admin UI at `/admin.html`.

## Not yet implemented
Customer portal, Email Center (IMAP/SMTP; needs mailbox credentials), Document Center + OCR/AI (needs storage and AI provider keys), customers/carriers/orders/invoices/profitability modules, GPS tracking, TIMOCOM/Trans.eu integrations (need official API access), notifications, backups/GDPR tooling. The original BODI logo was not in the repository; add it to `public/` and use it in the header.
