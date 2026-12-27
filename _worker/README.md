# Contact form backend

A small Cloudflare Worker. The form on the site posts to `/api/contact`, and this emails the message to the site owner. Replying to that email answers the visitor.

GitHub Pages doesn't publish folders that start with `_`, so this one isn't served on the site. Merging a pull request doesn't deploy it either: that's the last step below.

## Set it up once

In the [Cloudflare dashboard](https://dash.cloudflare.com/), on the account that holds the domain:

1. **SSL/TLS > Edge Certificates:** turn on **Always Use HTTPS**. The form refuses messages from the `http://` version of the site.
2. **Compute > Email Service > Email Sending:** choose **Onboard Domain** and pick `hridayanshuacharya.com.np`. Cloudflare adds the DNS records itself, including a DMARC record that tells other providers to reject mail pretending to come from this domain.
3. **Compute > Email Service > Email Routing > Destination Addresses:** add the Gmail address from `wrangler.jsonc`, then click the link in the email Cloudflare sends.

Then, from this folder:

```sh
npx wrangler@4 login
npx wrangler@4 deploy
```

Send yourself a message from the live site to check it. Run the deploy command again whenever `contact.mjs` or `wrangler.jsonc` changes.

## If messages don't arrive

`npx wrangler@4 tail` shows errors live while you send a test. The visitor's message is never logged. Until the Worker is running, the form offers to open the visitor's mail app instead.

## Limits

- Sending to your own verified address is free. The binding is locked to that address, so it can't email anyone else.
- Each visitor can send about 5 messages a minute.
- Spam is held back by the origin check, that limit and a hidden field bots fill in. If spam still gets through, the next step is Cloudflare Turnstile.

## Test

```sh
node --test contact.test.mjs
```
