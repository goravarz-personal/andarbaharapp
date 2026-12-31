# Putting AndarBahar online

This walks you through getting the app onto the internet so you can send your
friends a link. No command line, no servers to look after.

**Time:** about 20 minutes, most of it waiting for things to build.
**Cost:** nothing.

---

## What you are setting up

Three pieces, each free:

| Piece | What it does | Who provides it |
| --- | --- | --- |
| **Database** | Holds the games, players and payments | Neon |
| **API** | The rules — the ledger and the arithmetic | Render |
| **App** | What your friends actually open | Render |

The app and the API are kept separate on purpose. On the free plan Render puts
an API to sleep after 15 minutes without a visitor, and it takes about a minute
to wake up. This one [visits itself](#staying-awake) to stay awake, except at quiet
times of the day. When it does have to wake up, and because the app is a
separate piece it opens instantly even then, and says what it is waiting for.

---

## Step 1 — Create the database

1. Go to **[neon.com](https://neon.com)** and sign up. Signing in with your
   GitHub account is the quickest route.
2. Create a project. Call it **aadarbahar**. For the region, pick whichever is
   closest to you and your friends.
3. When it finishes, Neon shows you a **connection string**. It looks like:

   ```
   postgresql://neondb_owner:AbC123xyz@ep-cool-name-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```

4. **Copy it and keep it somewhere for the next step.** If you lose it, it is
   under *Connection Details* on the project dashboard.

> If Neon offers you a *pooled* and a *direct* connection string, take the
> direct one. The app runs database migrations when it starts, and that works
> more reliably on a direct connection.

**Careful:** that string is the key to everything in the app. Do not paste it
into a chat, an email, or a file you commit to GitHub.

---

## Step 2 — Deploy

1. Make sure this project is pushed to your GitHub account.
2. Go to **[render.com](https://render.com)** and sign up with GitHub.
3. Click **New** → **Blueprint**.
4. Choose the `andarbaharapp` repository. Render finds the `render.yaml` file
   and offers to create two services: `aadarbahar-api` and `aadarbahar-app`.
5. It will ask you for two values:

   | Field | What to put |
   | --- | --- |
   | `DATABASE_URL` | The connection string you copied from Neon |
   | `ADMIN_PASSWORD` | A password **you choose** for your own admin account |

   Pick a real password for `ADMIN_PASSWORD` — this account can edit every
   game and every player. If you leave it blank the app falls back to
   `admin123` and will force you to change it the moment you sign in.

6. Click **Apply**. Render builds both pieces. The first build takes about five
   minutes; the app one is the slower of the two.

When it finishes you will have two addresses:

- **`https://aadarbahar-app.onrender.com`** ← this is the one you send people
- `https://aadarbahar-api.onrender.com` ← the engine; nobody needs to see it

> **If the blueprint is rejected because of the region:** open `render.yaml`,
> delete the line `region: singapore`, commit, push, and try again. Free plans
> cannot always use every region.

---

## Step 3 — Sign in and secure your account

1. Open your app address on your own phone.
2. Sign in as **`admin`** with the password you chose in step 2.
3. If you left the password blank, the app signs you in and then refuses to go
   any further until you set a real one. Set it now.

---

## Step 4 — Add your friends

Still on your own phone, in the app:

1. Go to the **Players** tab → **Add a player**.
2. Enter their name and pick a username (their first name in lower case is
   fine). Leave the password field alone.
3. The app shows you a **one-time password** and a **Send them their sign-in**
   button, which hands it to WhatsApp or wherever you like.
4. Repeat for everyone. They will each be asked to choose their own password
   the first time they sign in.

You do not have to do this up front. On the night, **Add a player** on the
game's own screen has a **Someone new** tab that does the same thing without
leaving the table.

> **Everyone needs a mobile number.** The night's summary goes out on WhatsApp,
> so the app asks each player for their number the first time they sign in
> without one, and will not let them past it. Fill it in when you add them and
> they never see that screen. An Indian number can go in without the +91.

The first thing to do is start a group, from **Home**. Everyone in it can see
its games and its players' records, and nobody outside it can. Only its admins
can open a night or change anything; to share that, open **Players** → **Manage
the roster** → **Make admin**.

Anybody with the link can sign up and start a group of their own. Your `admin`
account is the SuperAdmin: under **You** → **All groups and accounts** it can open
any group, reset any password and switch accounts off.

---

## Step 5 — Send out the link

Something like this works. Replace the address with your own:

> Made us an app for tracking our games — buy-ins, cash-outs, who won, and
> what the night cost.
>
> https://aadarbahar-app.onrender.com
>
> Open that on your phone and it will show you how to add it to your home
> screen — takes two taps and then it works like a normal app. Your username is
> below, and it will ask you to pick your own password when you first sign in.

The app shows each person the right instructions for their phone when they open
it — one tap on Android, Share → *Add to Home Screen* on an iPhone.

> **One thing worth telling iPhone users:** the *Add to Home Screen* option only
> exists in **Safari**. If they open the link from inside WhatsApp it may use a
> different browser, in which case they should tap the *Open in Safari* option
> first. The app says this too, but it helps if they hear it from you.

---

## Running a night

The app is meant to be open on your phone while you play, not filled in
afterwards from memory.

1. **Games** → **Start a game night**. The name and the room fill themselves
   in, so this is usually one tap and **Open the table**.
2. As each person sits down, **Add a player** and put in what they bought from
   the banker. Somebody who has never played before goes in under **Someone
   new** and gets their login there and then.
3. When somebody goes back for more chips, tap their name → **Add** under
   *Another buy-in*. There is no limit, and each trip is kept with its time.
4. Food arrives: **What the night cost** → **Add**, with whoever actually paid.
   Several rounds from several people all add up to one dinner bill.
5. As people leave, tap their name and **Cash out** with what they handed back.
   That happens once — if the number was wrong, undo it and do it again.

Until the last person has cashed out the night is simply unfinished: no winnings, no
winner, and nothing on anyone's record. Once everyone is out, the app checks
the chips add up, names whoever won the most, and says what they owe each
person who bought food.

6. Once the last person has cashed out, the button turns into **End the
   night**. That freezes the numbers — no more buy-ins, cash-outs or costs —
   so do it when the cards are actually away. Got something wrong? **Reopen
   the night**, fix it, end it again.
7. Then **Send the summary**. Tap it, read what it wrote, and **Send to the
   group** — WhatsApp opens with the whole thing typed out, you pick the group
   and hit send.

The app never sends anything by itself. It writes the message; you send it. The
only way round that is a verified Meta business account with per-message
billing, which is not worth it for a card game.

To ask who is coming to the next one, **Games** → **Ask who is coming**: pick
the date, write as many options as you want, and send it the same way. Replies
come back in the group chat.

Nobody else can change any of this. For every other player the app is
read-only.

---

## Living with it

**Updating the app.** Push a change to GitHub and Render rebuilds and deploys
by itself. Your friends get the new version next time they open it — no
reinstall, no app store.

<a id="backups"></a>
**Backups.** The server makes them by itself: before each new version touches
the database, before it undoes or restores anything, and once a day if anybody
has used the app. It keeps the last 7 daily ones and the last 10 others. They sit in the
same database, in schemas called `backup_…`, and their names are in the
`aadarbahar-api` log on Render each time it starts.

To put one back, open `aadarbahar-api` → **Environment** on Render, add
`RESTORE_BACKUP` with the backup's name, and save. The server restarts, backs up
what is there now, and replaces it with that backup. It does this once, but
remove the setting afterwards. The log says `Restored …`, or `NOT RESTORED` and
why; a backup only fits the version of the database it was taken from.

These undo a bad change or a mistake. They would not survive losing the database
itself. For that, Neon keeps a short history of its own, and its dashboard has an
export option for a copy of your own.

<a id="staying-awake"></a>
**Staying awake.** The API visits its own public address every 5 minutes, so
Render does not put it to sleep. To save Render's free hours it stops doing that
at quiet times, in India time: **4am to 6am and 11am to 6pm**. Whoever opens the
app then, after 15 minutes without anybody else, waits about a minute.

A sleeping server cannot wake itself, so the **Wake the server** job on GitHub
does it, starting about half an hour before 6am and 6pm. To change the hours,
change them in both `server/src/lib/keepAwake.ts` and
`.github/workflows/wake-server.yml`.

- **GitHub switches the job off after 60 days without any change to the
  repository.** If the app is slow at 6pm again, open **Actions** → **Wake the
  server** on GitHub and choose **Enable workflow**. The same page has **Run
  workflow**, to wake the server by hand.
- Render gives each workspace 750 free hours a month, and this uses about 510,
  plus any daytime use. Another free web service in the same workspace shares
  them, and if they run out Render switches the API off until the next month.
  The app half is a static site and uses none.
- Render may restart a free server whenever it likes, and does not like free
  servers being kept awake. To be rid of both, and of the quiet hours, open
  `aadarbahar-api` → **Settings** → **Instance Type** → **Starter ($7/month)**.

**If you stop paying attention to it.** Neon suspends a database that has had
no queries for a long stretch on the free plan, but the data stays. It wakes up
on the next request.

---

## When something is wrong

**"Could not reach the server" when signing in.**
The API is probably waking up — wait a minute and try again. If it
persists, open `https://aadarbahar-api.onrender.com/api/health` in a browser.
You should see `{"ok":true,...}`. If you see an error instead, go to the Render
dashboard, open `aadarbahar-api`, and read the **Logs** tab — the message there
usually says exactly what is missing.

**The app loads, but signing in never reaches the server.**
The app has the API's address compiled into it, and that address is wrong. On the
Render dashboard open `aadarbahar-app` → **Environment** and check
`EXPO_PUBLIC_API_URL` holds the API's **full public URL**, including
`https://` and `.onrender.com`:

```
https://aadarbahar-api.onrender.com
```

A bare service name like `aadarbahar-api` is Render's *internal* address. It
works between services inside Render, but means nothing to a browser on
someone's phone. Fix the value, then **Manual Deploy** → **Clear build cache &
deploy** - the address is read at build time, so it needs a rebuild rather than
a restart.

**The API keeps restarting.**
Almost always the database. Check `DATABASE_URL` in Render's **Environment**
tab matches what Neon shows you, including the `?sslmode=require` at the end.

**"JWT_SECRET must be at least 32 characters".**
Render was supposed to generate this. In the API's **Environment** tab, delete
`JWT_SECRET`, then add it again with a long random value —
`openssl rand -hex 32` produces a suitable one, or mash the keyboard for 40-odd
characters.

**A friend cannot sign in.**
Open **Players** → **Manage the roster** → **Reset password** next to their
name. You get a fresh one-time password to send them.

**Someone sees an old version of the app.**
Fully close it and reopen. The app checks for a new version each time it
starts.

---

## Other ways to host it

The Render route above is the one this project is set up for. If you would
rather do something else:

**Your own server (a VPS, or a machine at home).** `server/Dockerfile` builds
the API into a container, and `docker-compose.yml` at the root runs a Postgres
next to it. Build from the repository root:

```bash
docker build -f server/Dockerfile -t aadarbahar-api .
docker run -d -p 4000:4000 \
  -e DATABASE_URL="postgresql://..." \
  -e JWT_SECRET="$(openssl rand -hex 32)" \
  -e ADMIN_PASSWORD="choose-something" \
  -e NODE_ENV=production \
  aadarbahar-api
```

Build the app with `npm run build:web --workspace mobile` (set
`EXPO_PUBLIC_API_URL` to your API's address first) and serve `mobile/dist` with
any web server. You will need HTTPS: phones refuse to install an app to the
home screen over plain HTTP. Caddy or a Cloudflare Tunnel both handle that for
free.

*Note: the Dockerfile follows the standard pattern for this stack but has not
been built end to end, so expect to iterate on it.*

**Fly.io, Railway, Koyeb.** All work. Point them at `server/Dockerfile`, give
them the same environment variables listed in `server/.env.example`, and host
the built `mobile/dist` folder anywhere static.

---

## Going back to one group

The change that brought in groups also changed the database, so the code from
before it cannot simply be put back: buy-ins and new games would fail. The
server undoes the database part itself, **as long as the version you go back to
still has the backup code** (`server/src/prepare.ts`). GitHub's own **Revert**
button and Render's **Rollback** would remove that too, so do not use them for
this change. Do this instead, where `BEFORE` is the last commit before the merge
and `MERGE` is the merge itself:

```bash
git checkout -b one-group-again MERGE
git rm -rq . && git checkout BEFORE -- .
git checkout MERGE -- server/package.json server/src/index.ts server/src/prepare.ts \
  server/src/services/backup.service.ts server/tests/backup.test.ts
git commit -m "Go back to one group"
```

Merge that branch at a time when nobody is playing. As the server starts it
takes a backup and then runs the undo script. The first group keeps everything,
including nights played since the merge. **Every other group and its games are
deleted**, and so is every account that was never in the first group. Anyone who
had left the first group is switched off.

To have it *exactly* as it was before the merge instead, losing the nights since
then as well, also restore the backup taken at the merge (see
[Backups](#backups)), once the older version is running.

If the undo was ever missed, run
`server/prisma/rollback/20261225120000_groups.sql` in Neon's SQL editor.

## Real iPhone and Android apps

The home-screen install covers most of what a native app gives you, for
nothing. The same code also builds as real native apps.

Every pull request that touches `mobile/` runs the **Phone apps** workflow. It
builds the Android app, opens it on an emulator against a throwaway server with
demo data, and signs in. The copy that points at your real server is attached to
the run as `AndarBahar-android`. Start the workflow by hand from GitHub's Actions
tab to check the iPhone app the same way, on a simulator.

That Android file is signed with the public test key every React Native project
shares. It is fine for trying the app on your own phone. Use a build from
Expo's service, below, for the one you give to everybody, because a phone will
only update an app from a file signed with the same key.

### Builds to hand out

These use [Expo's build service](https://expo.dev/pricing), which has a free
plan and keeps the signing keys for you. From the `mobile` folder:

```bash
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build --profile preview --platform android     # an APK and a link to send
npx eas-cli@latest build --profile production --platform ios --auto-submit   # to TestFlight
```

`eas init` adds a project id to `app.json`; commit it. The server address is set
in `eas.json`, so change it there if the API moves.

- **iPhone** needs the Apple Developer Program, $99 a year. There is no free way
  to put an app on other people's iPhones. TestFlight builds expire after 90
  days, so upload a fresh one before then.
- **Android** needs nothing to send an APK around. A Play Store account is $25
  once, and a new personal account has to run a test with 12 people for 14 days
  before it can publish.

### Before a public store listing

- Both stores restrict gambling apps. This is a private ledger: nobody bets,
  pays or gets paid in it. The review notes should say so, and it could still
  be refused.
- Both want a privacy policy at a public address, since the app keeps names and
  phone numbers.
- Reviewers need a demo sign-in, and the server awake when they use it.
