# Site backend

A small Cloudflare Worker with two jobs:

- **Contact form** (`contact.mjs`): the form posts to `/api/contact`, and this emails the message to the site owner. Replying to that email answers the visitor.
- **Spotify line** (`now-playing.mjs`): `/api/now-playing` says what the site owner is playing, or played last.

GitHub Pages doesn't publish folders that start with `_`, so this one isn't served on the site. Merging a pull request doesn't deploy it either: that's the last step below.

## Set up the contact form once

In the [Cloudflare dashboard](https://dash.cloudflare.com/), on the account that holds the domain:

1. **SSL/TLS > Edge Certificates:** turn on **Always Use HTTPS**. The form refuses messages from the `http://` version of the site.
2. **Compute > Email Service > Email Sending:** choose **Onboard Domain** and pick `hridayanshuacharya.com.np`. Cloudflare adds the DNS records itself, including a DMARC record that tells other providers to reject mail pretending to come from this domain.
3. **Compute > Email Service > Email Routing > Destination Addresses:** add the Gmail address from `wrangler.jsonc`, then click the link in the email Cloudflare sends.

Then, from this folder:

```sh
npx wrangler@4 login
npx wrangler@4 deploy
```

Send yourself a message from the live site to check it. Run the deploy command again whenever a `.mjs` file or `wrangler.jsonc` changes.

## Connect Spotify

You need Spotify Premium. Once:

1. In the [Spotify dashboard](https://developer.spotify.com/dashboard), create an app. Choose **Web API**, and add exactly this redirect URI: `http://127.0.0.1:8124/callback`
2. From this folder, run `npx wrangler@4 deploy`. The storage for the login is already listed in `wrangler.jsonc`.

Then, and **again every 6 months** because Spotify's login expires (the Worker emails a reminder 14, 7 and 1 days before):

```sh
node connect-spotify.mjs
```

It asks for the app's Client ID and Client Secret (both on the app's page in the dashboard), then gives you a link to allow access. Use your own terminal, so the secret isn't shared with anyone.

- **To stop sharing:** remove the app under [Manage apps](https://www.spotify.com/account/apps/) in your Spotify account. The line disappears from the site within about an hour.
- **If the line is missing:** the site hides it whenever there's no answer. `npx wrangler@4 tail` shows why. `invalid_grant` means the login expired, so connect again.
- Everyone shares one answer for 30 seconds, so visitors can't use up Spotify's quota.

## If messages don't arrive

`npx wrangler@4 tail` shows errors live while you send a test. The visitor's message is never logged. Until the Worker is running, the form offers to open the visitor's mail app instead.

## Limits

- Sending to your own verified address is free. The binding is locked to that address, so it can't email anyone else.
- Each visitor can send about 5 messages a minute.
- Spam is held back by the origin check, that limit and a hidden field bots fill in. If spam still gets through, the next step is Cloudflare Turnstile.

## Test

```sh
node --test "*.test.mjs"
```
