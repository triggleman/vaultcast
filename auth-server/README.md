# VaultCast login server

This tiny site gives VaultCast **one-click logins**. Streamers click **Log in with Twitch / YouTube / Kick**, approve on the platform's page, and they're done. They never need developer keys.

It holds VaultCast's own app secrets, so they never ship inside the app. It stores nothing: no database, and no tokens are kept. The finished login goes straight back to the VaultCast running on that person's own computer (`http://localhost`), and never anywhere else.

## Set it up (once, by you, the VaultCast owner)

### 1. Put it on Netlify (free)
1. Go to app.netlify.com → **Add new site → Import an existing project** → pick the `triggleman/vaultcast` repo.
2. Set **Base directory** to `auth-server` and leave the build command empty. Deploy.
3. Under **Site configuration → Site details → Change site name**, name it `vaultcast-auth`. Your server is now `https://vaultcast-auth.netlify.app`.
   (If that name is taken, pick another and change `BUILTIN_AUTH_SERVER` in `src/config.js` to match.)

### 2. Add each platform's redirect URL to your developer apps
You can reuse the apps you already made. Just **add** these as extra redirect URLs:

| Platform | Redirect URL to add |
|---|---|
| Twitch (dev.twitch.tv/console) | `https://vaultcast-auth.netlify.app/callback/twitch` |
| Kick (kick.com/settings/developer, the **+** next to Redirect URL) | `https://vaultcast-auth.netlify.app/callback/kick` |
| YouTube (Google Cloud → Credentials → your Web client) | `https://vaultcast-auth.netlify.app/callback/youtube` |

### 3. Give Netlify the keys
In Netlify → **Site configuration → Environment variables**, add:

| Name | Value |
|---|---|
| `STATE_SECRET` | any long random string (mash the keyboard, 40+ characters) |
| `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` | from your Twitch app |
| `KICK_CLIENT_ID` / `KICK_CLIENT_SECRET` | from your Kick app |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from your Google Web client |
| `STATS_KEY` | any long random string. It's the password for your user count page: `https://vaultcast-auth.netlify.app/stats?key=<STATS_KEY>` |

Then **Deploys → Trigger deploy**. Open `https://vaultcast-auth.netlify.app/config`. Every platform you set up should say `true`. That's it: every copy of VaultCast now shows one-click login for those platforms.

### YouTube / Google: the one catch
Google treats YouTube chat access as a *sensitive* permission. While your Google app is in **Testing** mode:
- only people you add as **Test users** (up to 100) can log in
- their login expires every 7 days

To open it to everyone, click **Publish app** on the OAuth consent screen and submit it for Google's verification. That needs a homepage, a privacy policy page and a short screen-recording of the login. It's free and usually takes a few days to a few weeks. Twitch and Kick have no review step.

## Endpoints
- `GET /config` lists which platforms are switched on
- `GET /start/:platform?port=&state=` sends the user to the platform's authorize page
- `GET /callback/:platform` is where the platform returns. It swaps the code for tokens and sends them to `http://localhost:<port>/auth/<platform>/receive#…`
- `POST /refresh/:platform` takes `{ refresh_token }` and returns fresh tokens
- `POST /ping` gets the anonymous daily "a copy is open" count from the app (random id, version, OS)
- `GET /stats?key=` shows how many people use VaultCast (add `&format=json` for raw numbers)

People who'd rather not use this can still paste their own developer keys in VaultCast (each card → **use my own app keys**). Set `"authServer": "off"` in config.json to turn the login server off completely.
