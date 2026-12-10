# Fintrack inbox (Cloudflare Worker)

Holds bank messages from the iPhone Shortcut until the app collects them.
Messages are stored in Cloudflare KV, deleted when the app saves them, and expire
after 14 days.

## Deploy (about 10 minutes, free tier)

1. Make a free Cloudflare account, then from this folder:
   ```
   npx wrangler login
   npx wrangler kv namespace create INBOX
   ```
   Paste the printed `id` into `wrangler.toml`.
2. Make a long random secret on your own machine and store it as the Worker secret
   (do not paste it into chat or commit it):
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   npx wrangler secret put TOKEN
   ```
   Wrangler asks for the value; paste the secret you just generated.
3. Deploy:
   ```
   npx wrangler deploy
   ```
   It prints your URL, like `https://fintrack-inbox.<you>.workers.dev`.
4. In the app: Settings → Cloud inbox → enter that URL and the same secret.

## Shortcut ("Fintrack Save")

Replace the URL Encode / Text / Open URLs actions with one **Get Contents of URL**:
- URL: your Worker URL + `/add`
- Method: POST
- Headers: `Authorization` = `Bearer <your secret>`
- Request Body: JSON, one field `text` = **Shortcut Input**

## Rotate the secret

Run `npx wrangler secret put TOKEN` with a new value, then update the Shortcut and the app.
