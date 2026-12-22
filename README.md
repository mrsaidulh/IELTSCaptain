# IELTS Captain website

React (Vite) website with a Node.js/Express API and a MySQL or SQLite database.
Students can browse courses, register, pay by bKash or Nagad, and study their lessons.

## Run it on your computer

Needs Node.js 22.13 or newer.

    npm install
    npm run setup
    npm run dev

Open http://localhost:5173. `npm run setup` creates a private `.env` file. Your admin
email and password are inside it. Log in with them to open the admin area.

## Settings (`.env`)

- `BKASH_NUMBER`, `NAGAD_NUMBER`: where students send money. Checkout stays closed until one is set.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: used once, when setup creates the admin account.
- `DB_CLIENT`: `sqlite` (a local file) or `mysql` (fill in the `MYSQL_` values, then run `npm run setup`).

- `CRM_SYNC_KEY`: sends accounts and payments to the CRM, and "Forgot password" codes through its SMS gateway. Use the same text as `WEBSITE_SYNC_KEY` in the CRM's `.env`.

Never commit `.env`.

## Change your details

Name, logo, phone, email, address, social links, statistics and student reviews: `client/src/site.js`.
Courses, lessons, blog posts and vocabulary: the admin area on the website.

## How buying works

1. The student registers, sends the money and enters the Transaction ID.
2. The order appears in Admin > Orders.
3. Check the Transaction ID in your bKash or Nagad app, then press Approve. The course unlocks.

## Put it online

The host must run Node.js. Set `NODE_ENV=production`, use HTTPS, and set `TRUST_PROXY=1` if the
host uses a proxy. Then:

    npm install --include=dev
    npm run build
    npm run setup
    npm start

## Tests

    npm test
