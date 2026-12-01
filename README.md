# Memora – Visitor Photo Experience
Setup: `cp .env.example .env` (fill in values) → `mysql -u USER -p < database/schema.sql` → `npm run install:all` → `npm run server` and `npm run client`.
Routes: `/upload` (visitors), `/display` (TV, click once for fullscreen), `/admin` (login from ADMIN_USERNAME/ADMIN_PASSWORD in .env; admin is created on first start).
Decisions: returning visitors via httpOnly cookie token (SHA-256 hash in DB); photos validated by magic bytes and re-encoded with sharp (strips EXIF); random filenames served only via /media for approved photos; new photos auto-approved unless "require approval" is on; consent stored per upload batch.
Status: written but NOT yet run or tested here.
