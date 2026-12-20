<p align="center"><img src="public/icons/logo.png" width="140" alt="VaultCast logo"></p>

# VaultCast ♛

**Every chat. One broadcast.**

🌐 **Website:** [vaultcast-auth.netlify.app](https://vaultcast-auth.netlify.app) · Free multistream chat overlay for OBS

One chat overlay for **Twitch, YouTube, Kick, TikTok and Rumble**, styled in the Vault Broadcast look, with a plug-in folder for add-ons.

*Made by ToadFx*

---

## ⬇ Download

<p align="center">
  <a href="https://github.com/triggleman/vaultcast/releases/latest/download/VaultCast-Windows-Setup.exe"><img src="https://img.shields.io/badge/Download-Windows-F7C948?style=for-the-badge&logo=windows&logoColor=black&labelColor=0b0b0d" alt="Download for Windows"></a>
  <a href="https://github.com/triggleman/vaultcast/releases/latest/download/VaultCast-Mac.dmg"><img src="https://img.shields.io/badge/Download-Mac-F7C948?style=for-the-badge&logo=apple&logoColor=black&labelColor=0b0b0d" alt="Download for Mac"></a>
  <a href="https://github.com/triggleman/vaultcast/releases/latest/download/VaultCast-Linux.AppImage"><img src="https://img.shields.io/badge/Download-Linux-F7C948?style=for-the-badge&logo=linux&logoColor=black&labelColor=0b0b0d" alt="Download for Linux"></a>
</p>

<p align="center"><a href="https://github.com/triggleman/vaultcast/releases/latest">All versions and release notes</a></p>

**First time opening it?** The app isn't code-signed yet, so your computer will warn you once:
- **Windows:** "Windows protected your PC" → click **More info** → **Run anyway**.
- **Mac:** right-click VaultCast in Applications → **Open** → **Open**. (Or System Settings → Privacy & Security → **Open Anyway**.) Works on both Apple Silicon and Intel Macs.

---

## The desktop app (recommended)

VaultCast installs like any other program. It opens in its own window and sits in your system tray, so there's no black command window and no Node.js to install.

- **Install:** grab it from **Download** above: `VaultCast-Windows-Setup.exe`, `VaultCast-Mac.dmg` or `VaultCast-Linux.AppImage`.
- **Updates itself (Windows & Linux):** every time VaultCast opens it checks GitHub. If there's a newer version it downloads, installs and reopens by itself (you'll see "Updating to VaultCast x.y.z…"). Updates found later, while you might be live, wait for you: they install next time you open VaultCast, or right away with **Restart & update now**. (Mac needs a signed app for this; Mac users download new versions by hand for now.)
- **Closing the window** keeps VaultCast running in the tray, so your OBS overlays keep working. Right-click the tray icon (the crown) to copy overlay links, turn on **Start with my computer**, open your VaultCast folder, or **Quit**.
- **Your stuff** (settings, logins, uploaded sounds, your own add-ons) is saved in your user folder, not the install folder, so updates never wipe it:
  - Windows: `%APPDATA%\VaultCast`
  - Mac: `~/Library/Application Support/VaultCast`
  - Linux: `~/.config/VaultCast`
- **OBS links still say `http://localhost:3000/...`.** That's normal. It's how OBS talks to any app running on your PC (StreamElements' desktop tools and others work the same way). Nobody outside your PC can reach it.

### Making installers for other people (GitHub)

The project already includes everything needed to build installers automatically on GitHub, for free:

1. On GitHub, open the repo → **Actions** → **Build VaultCast** → **Run workflow**. (Pushing a tag like `v1.0.1` also starts it.)
2. In about 10 minutes, the Windows, Mac and Linux installers get attached to a **Release** named after the version in `package.json`.
3. The **Download** buttons at the top always point to the newest release, so they never need changing.
4. For the next version, bump `"version"` in `package.json` (for example to `1.0.1`), push, and run the workflow again.

You can also build on your own PC with `npm install` then `npm run dist:win` (Windows), `npm run dist:mac` (Mac) or `npm run dist:linux`. Installers land in the `dist` folder.

**Heads-up about warnings:** the installers aren't code-signed yet, so Windows shows "Windows protected your PC" (people click **More info → Run anyway**), and Mac asks them to right-click → **Open** the first time. Signing removes these warnings but costs money: a Windows code-signing certificate, plus an Apple Developer account at $99/yr. It's worth it once you have users.

To try the app from this folder without installing: `npm install`, then `npm run app`.

---

## Running from the folder (developer way)

1. Install **Node.js 20 or newer** from nodejs.org (the LTS button).
2. Unzip this folder somewhere you'll keep it, e.g. `Documents\VaultCast`.
3. Double-click **`start.bat`** (Windows). The first run installs everything, then starts the app.
   - Mac/Linux: open a terminal in the folder and run `npm install` once, then `npm start`.
4. Your browser opens the dashboard at **http://localhost:3000**. Check your channel names under **Platforms** and hit **Save & reconnect**.
5. In OBS, add a **Browser Source**:
   - URL: `http://localhost:3000/overlay.html` (or copy it from the dashboard after picking your options)
   - Width `500`, Height `900` (adjust to taste)
   - Leave "Shutdown source when not visible" **off**

Hit **Send test message** in the dashboard to see it move in OBS.

Keep the VaultCast window open while you stream. That's the app running.

---

## App themes

Use the color dots or the dropdown in the top-right of the dashboard to recolor the control panel. The options are Gold (default), Dark, Light, Groove (Spotify-style green), Twilight (purple), Midnight (blurple), Sunset, Ocean and Mono (high contrast). Your choice is remembered in that browser. These only change the dashboard, not your on-stream overlays. To make your own theme, copy one of the `[data-theme="…"]` blocks at the top of `public/dashboard.html`, then add it to `APP_THEMES` and the dropdown.

## Platforms

| Platform | What you need | Notes |
|---|---|---|
| Twitch | Channel name | Connects right away, even when you're offline. Deleted messages, bans and timeouts are removed from the overlay automatically. Shows cheers, subs, gift subs and raids. |
| YouTube | Your handle (`@toadfxx`) | No API key needed. Connects only while you're live, checking once a minute. If it can't find your stream, paste the live video's ID (the part after `watch?v=`) into *Live video ID*. Shows Super Chats and memberships. |
| Kick | Channel name | The app tries to find your Chatroom ID on its own. Kick sometimes blocks that lookup. If the status says so, open `https://kick.com/api/v2/channels/toadfx` in your browser, find `"chatroom":{"id":12345678` and paste the number into **Chatroom ID**. You only do this once. |
| TikTok | Username | Connects only while you're LIVE. Shows chat, gifts and follows; likes are optional. Under heavy use, get a free key from eulerstream.com and paste it into the dashboard. |
| Rumble | Your Live Stream API URL (Connections → Rumble) | Uses Rumble's official API. Get the URL at rumble.com/account/livestream-api. Shows chat, Rants, follows, subs and gifted subs. It checks every 3 seconds while you're live and every 15 seconds otherwise. |

Reading chat never needs a login (except Rumble's API URL). Logging in is what lets VaultCast **post** in your chats.

---

## Connections (reading chat + logging in)

Each platform has one card under **Connections**. The status at the top right is **reading chat**, which only needs your channel name. The middle of the card is **logging in**, which is optional.

Click **Log in with Twitch / YouTube / Kick** and the platform's own authorize page opens: a popup in the browser, or your normal web browser in the desktop app. Approve it, and the card flips to **● Logged in** with your name and avatar on its own. Once you're logged in:

- the **Send to chat** box posts a message to one chat, or to all of your logged-in chats at once
- add-ons can reply in chat. For example, Chat Commands answers `!socials` in whichever chat it was typed in
- YouTube asks your account directly whether you're live, which is faster and more reliable than finding your stream by handle
- blank channel names fill in from your account

| Platform | How you log in | Can post? |
|---|---|---|
| Twitch | Log in with Twitch | ✔ |
| YouTube | Log in with Google | ✔ (while you're live) |
| Kick | Log in with Kick | ✔ |
| Rumble | Paste your Live Stream API URL | ✘ Rumble has no posting API |
| TikTok | No official login exists | ✘ |

### One-click login (VaultCast login server)

Once the VaultCast login server is switched on (see [`auth-server/README.md`](auth-server/README.md)), **Log in** just works: click it, click **Authorize**, done. Nobody needs developer keys.

### Using your own developer app keys (optional)

If the login server is off for a platform, or you'd rather use your own app: Twitch, YouTube and Kick only show a login page to apps they know about, so each one needs a free "app" registered once. The first time you click **Log in**, the card opens a short step-by-step setup with links and the exact **Redirect URL** to paste in.

- **Twitch**: dev.twitch.tv/console/apps → *Register Your Application*. Category: Chat Bot. Client type: Confidential. Add the redirect URL, then copy the Client ID and create a New Secret.
- **YouTube**: console.cloud.google.com → create a project → enable **YouTube Data API v3** → *OAuth consent screen* (External, add yourself as a test user) → *Credentials → Create OAuth client ID → Web application* → add the redirect URL.
- **Kick**: kick.com/settings/developer → create an app → add the redirect URL → copy the Client ID and Secret.

Paste the Client ID and Secret into the card and click **Save & log in**. The authorize page opens right away.

Your logins are saved in `data/accounts.json` on your PC. App keys are saved in `config.json`. **Don't share either file**, and keep them out of GitHub (`.gitignore` already does this). Logging out also cancels the login with the platform.

### Turning this into an app for everyone

The login system is already built to be multi-user:

- Every account call takes a `userId`. Right now it's always `"local"`.
- Logins are saved through a small store (`src/accounts/store.js`) with four methods. To go multi-user, swap the file store for a database.
- You register the developer apps **once**, under the VaultCast name. Your users never see app keys. They only click "Log in with Twitch".

The path from here to a hosted app:

1. Put it on a server with a real domain (HTTPS) and change the redirect URLs to that domain.
2. Add sign-in for VaultCast itself, so each user has an id.
3. Give each user their own hub, connectors and overlay link (e.g. `/overlay/<user-key>`).
4. Get the apps approved: Google needs OAuth verification to let the public use the YouTube scope, and Twitch/Kick apps need their details filled in.

---

## Overlay options

The dashboard builds the URL for you, but these are the knobs:

| Option | Example | What it does |
|---|---|---|
| `max` | `max=8` | Most messages on screen |
| `fade` | `fade=30` | Seconds before a message fades (`0` = never) |
| `scale` | `scale=1.3` | Size |
| `style` | `style=fade` | The look: `vault` (default gold notched cards), `fade` (platform color fading to transparent), `pill` (rounded one-line bubbles), `glass` (frosted see-through panels), `outline` (thin platform-colored frame), `minimal` (one clean line, no box), `plain` (text with a shadow) |
| `logo` | `logo=0` | Hide the platform logo |
| `avatars` | `avatars=1` | Profile pictures (YouTube/TikTok) |
| `platforms` | `platforms=twitch,kick` | Only show some platforms (handy for a second overlay) |
| `events` | `events=0` | Hide subs/gifts/Super Chats |
| `align` | `align=top` | Newest at the top |
| `toast` | `toast=bottom` | Put command banners at the bottom |
| `status` | `status=1` | Little connection lights in the corner |

---

## Widgets (separate OBS sources)

Each widget is its own Browser Source, so you can place and size it anywhere in your scene. You'll find the links and controls under **Widgets** in the dashboard.

| Widget | URL | OBS size | What it does |
|---|---|---|---|
| Alert box | `/widgets/alerts.html` | 800 × 450 | Big alert with sound for subs, gift subs, members, follows, TikTok gifts, cheers, Super Chats, Rants and raids, from every platform. Alerts queue up so none overlap. |
| Goal bar | `/widgets/goal.html` | 800 × 90 | One bar counting across all platforms: subs (incl. members and gift subs), follows, tips in $, or any supporter. Survives restarts. |
| Pinned message | `/widgets/pinned.html` | 600 × 200 | Pin any chat message from any platform, or your own text. |
| TikTok top gifters | `/widgets/tiktok-top.html?board=gifters` | 400 × 340 | Who sent the most coins this LIVE. `?board=likers` shows top likes instead. |
| TikTok like goal | `/widgets/goal.html?source=tiktok-likes` | 800 × 90 | A like goal in any goal bar style. `?source=tiktok-gifts` is the gift goal (all coins, or one gift like Rose). |
| Floating hearts | `/widgets/hearts.html` | 400 × 700 | Hearts float up as people tap likes on your TikTok LIVE. |

**Getting started**

- **YouTube needs no login:** type your channel name, @handle or any YouTube link in Connections, pick your channel, done. Logging in is optional and only needed to send chat and moderate on YouTube.
- **Only the platforms you use:** Connections lists your platforms as blocks (click one for its login and settings). Add others with **+ Add**, and remove any you stop using. Logging in adds a platform by itself.
- New installs open a **setup guide**: pick Twitch, Kick or both (add YouTube, TikTok and Rumble later), add VaultCast to OBS, and send a test message and alert.
- The **?** button at the top has the setup guide, a **tour** of the app, patch notes and a link to report a problem.

**Getting started**

- New installs open a **setup guide**: connect your platforms, add VaultCast to OBS, and send a test message and alert.
- The **?** button at the top has the setup guide, a **tour** of the app, patch notes and a link to report a problem.

**Text to speech** (Chat → Text to speech)

- Reads chat out loud with the voices already on your computer (Windows voices, Mac `say`, or espeak on Linux). Free, no account.
- **Who gets read** on each platform: Twitch, Kick, YouTube and Rumble can be everyone, subs & members, or mods & VIPs. TikTok can be everyone, subscribers, followers or gifters.
- Optional command (e.g. `!tts`) so only messages that start with it are read.
- Plays in OBS through `/widgets/tts.html` (tick "Control audio via OBS" for its own volume slider) or on this computer.
- Skips links, `!` commands, bots and blocked words; trims spam; per-person cooldown; at most 5 waiting. Mods can type `!skip`.

**TikTok LIVE** (Widgets → TikTok LIVE)

- "X joined" lines in the VaultCast chat, grouped when lots of people join at once. They stay off the OBS chat overlay unless you turn that on.
- Gifter effects: once someone sends a gift, their chat messages get ⚡ lightning, 🔥 fire, ✨ flash or 💡 glow around them, plus a 🎁 badge with their coins (pink, then purple at 100 coins, gold at 1,000). The moment a gift lands, the whole chat panel bursts with the same effect.
- Top gifters and top likes boards, a like goal, a gift goal and floating hearts. Counts start from 0 each new LIVE (you can turn that off, or reset by hand).

**Alert box**

- **Themes:** there are 6 built-in alert looks. Pick one under Alerts → Alert box, or open `/widgets/alert-gallery.html` to see them all playing and click "Use this". Your OBS source keeps the same link, and its theme switches on its own.
  - `card`: Clean Card, a white card with a timer bar (the default)
  - `glass`: Frosted Glass, a see-through blurred panel
  - `neon`: Neon, glowing outline in the platform's color
  - `pill`: Pill Banner, a slim capsule that slides across
  - `esports`: Esports Split, a skewed two-tone wipe
  - `pop`: Pop Bubble, a bouncy rounded card with confetti
  - Add `?theme=neon` (or any name above) to a link to lock that source to one theme, e.g. a second alert box for a different scene.
- **Your own alert boxes:** under Alerts → Your alert boxes, add either:
  - **an image, GIF or video** (WEBM or MP4). Use one file for every alert or a different one per alert type, and set the text (`{name}`, `{amount}`), font, colors, layout and animation.
  - **an HTML design file**: one `.html` page, 800 × 450 and see-through. VaultCast fills in `{{name}}`, `{{kind}}`, `{{sub}}`, `{{message}}`, `{{icon}}` and more for each alert. Download the starter from the dashboard (`/widgets/alert-template.html`); it explains every placeholder. Designs run sealed off in their own frame, so they can't talk to the app or other sites.
  - Uploaded boxes are kept in your VaultCast data folder (`alertboxes/`) and show up in the theme list as `custom:<id>`.
- Add `?demo=1` to the URL to loop through sample alerts. The older card style is still at `/widgets/alerts-classic.html`.

- Test every alert type with the buttons in the dashboard.
- **Sounds:** VaultCast comes with 7 original alert sounds in `public/sounds/library/`: Chime, Level Up, Gift Shower, Coin Cascade, Raid Horn, Cha-Ching and Bubble Pop. They're synthesized from scratch, so they're free to use on stream. Pick which sound each alert type plays under **Widgets → Alert box → Alert sounds**, where ▶ previews them. `make_sounds.py` in that folder is the script that generated them. 
- **Volume:** under Alert sounds, the master volume slider sets the level for every alert, and each alert type also has its own slider, so you can turn down one that's too loud. The ▶ preview plays at the level the alert will. Adding `?volume=0.5` to the alert URL overrides the dashboard for that one OBS source.
- **Your own sounds:** under Alert sounds → *Add your own sound*, click **Upload file…** to pick an mp3/wav/ogg/m4a from your PC, or paste a **direct link** to an audio file and click **Add link**. Links get downloaded once and kept in `public/sounds/custom`, so they keep working even if the website goes down. A link to a YouTube video or a web page won't work; it has to point at the audio file itself. Files can be up to 15 MB. Your sounds then appear under "Your sounds" in every dropdown.
- Whatever you pick in the dropdown is exactly what plays. Old-style files in `public/sounds` (like `sub.mp3`) are only used if a type is left without a pick. For a sound of your own, put `.mp3` files in `public/sounds/`: `sub.mp3`, `giftsub.mp3`, `follow.mp3`, `rant.mp3`, `superchat.mp3`, `cheer.mp3`, `raid.mp3`, `gift.mp3`, `member.mp3`, or a single `alert.mp3` for everything.
- **URL options:** `?sound=0` turns sound off, `?icon=0` hides the platform logo, `?volume=0.4` sets the volume, `?scale=1.2` changes the size and `?logo=0` hides the platform logo.
- In OBS, check **Control audio via OBS** on the source if you want the alert sound on your stream mixer.
- Pick which alerts show, minimum bits or dollars, and how long each alert stays under **Add-ons → Alert Box**.

**Goal bar**

- Set the title, what it counts and the target in the dashboard.
- Use the +1/+5/−1/Set/Reset buttons to fix the count by hand.
- When the goal is reached, the bar glows and a banner pops on the chat overlay.
- **Follows** only count where platforms send them to VaultCast (TikTok and Rumble). Twitch, YouTube and Kick don't share follows in chat, so use +1 or "Manual" for those.
- **Tips** add up Super Chats, Rants and bits (100 bits = $1). TikTok gifts aren't counted as dollars.

**Pinned message**

- Click **Pin** next to any message under *Recent chat*, or pin your own text.
- Mods and you can type `!pin username` in any chat to pin that person's latest message, `!pin some text` to pin text, and `!unpin` to clear it.
- To have pins clear on their own, set `autoUnpinMinutes` under **Add-ons → Pinned Message**.
- URL options: `?align=bottom` and `?logo=0`.

---

## Add-ons

Add-ons live in the `addons/` folder. Each one is a folder with an `index.js`, and they load in alphabetical order. Turn them on or off and edit their settings in the dashboard.

Included (the three widgets above are add-ons too: Alert Box, Goal Bar, Pinned Message):

- **Chat Commands**: when a viewer types `!socials`, `!controller` and so on, on any platform, a banner pops on the overlay. If you're logged in to that platform, it also replies in that chat. You can edit the commands in the dashboard.
- **Chat Filter**: hides bots (Nightbot, StreamElements…) and `!commands`, masks blocked words, and can hide links from non-mods.
- **Highlights**: puts a FIRST tag on a viewer's first message of the stream, and highlights messages that mention you or your keywords.

### Making your own

1. Copy `addons/_template` and rename the copy, e.g. `addons/hype-train`. Folders starting with `_` are skipped.
2. Edit `index.js`. The template walks through everything.
3. Hit **Reload from disk** in the dashboard. You don't need to restart.

What an add-on can do:

```js
ctx.onMessage(msg => { ...; return msg; })   // change a message, or return null to hide it
ctx.onFinal(msg => { ... })                  // react after all add-ons ran (stats, sounds, logging)
ctx.onIncoming(msg => { ... })               // see every message first, even ones another add-on hides
ctx.setState(data)                           // widget state, sent to widget pages (and on reconnect)
ctx.store.get() / ctx.store.save(data)       // small storage that survives restarts
ctx.action('name', body => { ... })          // callable from the dashboard: POST /api/addon/<folder>/<name>
ctx.reply(msg, 'text')                       // reply in the chat the message came from (logged-in platforms)
ctx.sendChat('all', 'text')                  // post to every logged-in chat
ctx.toast({ title, text, duration })         // banner on the overlay
ctx.say('text')                              // system line in the chat feed
ctx.broadcast('type', data)                  // custom data to your own overlay widget
ctx.settings                                 // your defaults + whatever was saved in the dashboard
```

Every message looks the same no matter which platform it came from:

```js
{
  platform: 'twitch' | 'youtube' | 'kick' | 'tiktok' | 'rumble',
  kind: 'chat' | 'event',
  user: { name, color, avatar, roles: { owner, mod, vip, sub, member } },
  text: 'plain text',
  parts: [{ type: 'text', text }, { type: 'emote', url, name }],
  event: { type: 'sub' | 'gift' | 'cheer' | 'superchat' | 'rant' | 'raid' | 'follow', label, amount },
  tags: ['FIRST'],
  highlight: false
}
```

Ideas for later: a combined alert box for subs and gifts across all platforms, a chat-vote/poll widget, a "top chatters" leaderboard, text-to-speech for Super Chats, Rants and gifts, and sound effects on keywords.

---

## Files

```
server.js            starts everything (web server + websockets)
src/hub.js           the shared message pipeline
src/connectors/      one file per platform (reading chat)
src/accounts/        logins: one provider per platform + the token store
src/addons.js        add-on loader
addons/              your add-ons
public/overlay.html  the OBS overlay
public/widgets/      alert box, goal bar and pinned widgets
public/sounds/       your custom alert sounds (optional)
public/icons/        platform icons (twitch.png, youtube.png, kick.png, tiktok.png, rumble.png). Swap a file to change it
public/dashboard.html the control panel
config.json          your settings + app keys (created on first run, keep private)
data/accounts.json   your logins (keep private)
data/addons/         saved add-on data (goal count, pinned message)
```

## Troubleshooting

- **Login says "redirect_uri mismatch"**: the Redirect URL in that platform's app has to match the one in the dashboard exactly (`http://localhost:3000/auth/<platform>/callback`).
- **The dashboard won't open from your phone or another PC**: that's on purpose, because the dashboard can post to your chats. Set `"allowLan": true` in `config.json` if you really want it.
- **Port 3000 in use**: VaultCast is probably already open in another window. You can also change `"port"` in `config.json`.
- **Overlay is blank in OBS**: make sure the VaultCast window is running, then right-click the source and choose *Refresh*.
- **YouTube says "not live" while you're live**: paste the live video ID into the dashboard.
- **TikTok won't connect**: it only works while you're LIVE. If it keeps failing, add a free Euler Stream key.
