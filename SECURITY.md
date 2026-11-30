# Security Policy

## Supported versions

Only the latest version on the `main` branch is supported.

## Reporting a vulnerability

Please **don't** open a public issue for security problems.

Report them privately through GitHub: on this repository's **Security** tab, choose
**Report a vulnerability**. Include what you found, how to reproduce it, and what an attacker could do.
Don't include your own IPTV login; describe the problem with the simulator's fake provider if you can.

You'll get a reply as soon as possible, and credit in the fix if you want it.

## How the app handles your data

- **Your IPTV login** (server URL, username, password) is stored only on your TV, in the app's local
  storage. The app sends it only to the server you entered.
- **Xtream Codes protocol:** the login is part of every request URL, as the protocol requires.
  Providers that only offer `http://` send it unencrypted; use `https://` when your provider supports it.
- **The simulator's relay** (`dev/server.js`) only listens on `127.0.0.1`, so other devices on your
  network can't use it. Its log shows server names and status codes, never your login.
- There is no analytics, tracking or server of our own.
