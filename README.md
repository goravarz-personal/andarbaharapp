# AndarBaharApp

A game-night ledger for iOS and Android. It keeps track of who played, what
they put in, what they took out, who won, and what the night cost.

Anybody can sign up, start a group and add their friends. Every player sees the
whole ledger of each group they are in, and nothing of any other. A group's
admins record its games and manage its roster.

<p align="center">
  <img src="docs/screens/dashboard.png" width="24%" alt="Dashboard showing your record and recent nights" />
  <img src="docs/screens/live-table.png" width="24%" alt="A night in play: who is seated, who has cashed out" />
  <img src="docs/screens/seat.png" width="24%" alt="One player's trips to the banker, each with its time" />
  <img src="docs/screens/dinner.png" width="24%" alt="What the night cost, and what the winner owes whoever paid" />
</p>

## What it does

**Groups.** Whoever starts a group is its admin, and can make others admins too.
The same person can be in several groups, an admin in some and a player in the
rest; Home shows how they are doing in each and overall. New players get a login
made for them. Somebody who has an account already is invited by username, and is
in once they accept. If the last admin leaves, whoever has played the most nights
takes over, and on a tie whoever joined first.

**Games.** Open a night and it is just a date, a name and a room — and the
name and the room fill themselves in: *Saturday-Regular*, wherever the group
played last.
Nothing about the play is entered up front, because none of it has happened
yet.

**The table, live.** Players are seated as they turn up, each with whatever
they bought to sit down. Somebody who has never played before can be added from
the game screen itself and gets their own login on the spot — a friend arriving
at ten o'clock should not mean setting up an account first.

**Chips.** *Cash-in* is what a player bought from the banker, and they can go
back for more as often as they like; every trip is kept separately, with the
time it happened. *Cash-out* is what they handed back at the end, before any of
the night's costs, and it happens once — undo it if the number was wrong or
they decide to play on. Chips come from the banker and go back to the banker,
so once everybody has cashed out the two totals have to match:

```
total cash-in  =  total cash-out
```

Until the last person stands up the night is simply unfinished: no winnings, no
winner, no dinner bill, and nothing on anyone's record.

**Ending it is the admin's call.** Everybody having cashed out is what *allows*
a night to be ended, not what ends it — a table somebody is still sitting at
has no result to close. Ending freezes the night: no more buy-ins, cash-outs or
costs, which is what makes the summary worth sending. Reopening is one tap, and
is the honest way to fix a wrong number, because the ledger is worked out from
the chips every time it is read. If the chips do not add up, the app says so
before you end it — a warning, not a bar, since somebody has to be able to
close a night they cannot reconcile.

**What the night cost.** Dinner, drinks, the new decks, the cab — picked from a
list rather than typed out, with dinner the default. Several people order food
over an evening, so each round is recorded against whoever paid for it, and
they all add up to one dinner bill. **That bill is always on whoever won the
most**, worked out from the numbers, so there is nothing to choose — and the
game screen says what the winner owes each person who actually spent the money.
Correct someone's cash-out weeks later and the bill follows whoever that makes
the top winner. Anything else is carried by whoever says they will — one
person, or split evenly between several.

**Winnings.** What a player won or lost at the table, worked out for them:

```
winnings           =  cash-out - cash-in
effective winning  =  winnings - dinner and any other cost they are carrying
```

Winnings are winnings: every total, ranking, streak and trend uses the first
line, and dinner is never taken off it. The effective winning is shown beside it
on the night, on the player's cash-out and in the WhatsApp summary. What each
player has paid for dinner over time is kept as a figure of its own.

Nobody is marked as the winner by hand. Anyone who finishes ahead counts as a
win; the single biggest result is the one who buys dinner. Somebody who
finished behind is never the top winner, however everyone else did.

**WhatsApp.** Once the last player has cashed out, the app writes the night up
— who won, where everyone finished, what it cost, and what the top winner owes
whoever bought the food — and hands it to WhatsApp. Pick the group, hit send.
There is a second list for sending it to one person at a time. The same goes
for asking who is coming to the next one: pick a date, write as many options as
you like, and the app composes the message.

It stops there on purpose. Sending a WhatsApp message *from* an app means the
WhatsApp Business API: a verified business, a dedicated number, every message
format approved by Meta before it can go out, and a bill per conversation — and
the message arrives from a business number rather than from a friend. For a
card game among mates that is the wrong trade, so the app writes the message
and a person sends it. Nothing leaves without somebody tapping send.

WhatsApp's own poll, the one with the vote bars, is made inside WhatsApp and
nowhere else — no link or API creates one — so replies to the app's poll come
back as messages in the group thread.

**Players.** Add someone and they get their own login on the spot, with a
one-time password you can send them. Everyone needs a mobile number on file, and
the app asks for one the first time they sign in without it: a player with no
number is a player who never hears how the night went. Numbers are stored the
one way a WhatsApp link can use them, so "98765 43210" and "+91 98765 43210"
become the same thing. Every player sees every game, the leaderboard, and their
own history: nights played, win rate, lifetime winnings, what they have paid for
dinner, best and worst nights.

**Admin.** Full control of one group: opens games and runs the table, adds
players, promotes other admins, and deletes anything that was entered wrong. A deleted night can be brought back, and a
change log says which admin changed what and when. Everyone else reads the ledger and changes
nothing in it.

**SuperAdmin.** Runs the whole app: can open any group as an admin, reset any
password, switch accounts off, and make others SuperAdmins. The first one is the
account named in `ADMIN_USERNAME`.

**Group stats.** Everyone gets a page of the whole group's numbers, for all
time, this year, or the last 90 or 30 days: chips bought, the average and
biggest pot, what dinner and everything else cost, and any night that does not
add up. Below that it goes player by player — bought in, cashed out, other costs,
rebuys, how much they paid for dinner and how often — or night by night. *Trends* charts each player's running
total, ranks every month on its own, and keeps track of winning streaks. Only
finished nights count.

## Getting it online

Most people want this on the internet, not on a laptop — so friends can open a
link and add the app to their home screen. **[DEPLOYMENT.md](DEPLOYMENT.md)**
walks through that start to finish: about 20 minutes, free, no command line.

The short version: a free Postgres database from [Neon](https://neon.com), then
one click on [Render](https://render.com), which reads `render.yaml` and puts up
both the API and the app.

## Installing it on a phone

There is no app store step. Open the address in a phone browser and the app
offers to add itself to the home screen — one tap on Android, Share → *Add to
Home Screen* on an iPhone. After that it runs full screen with its own icon,
like any other app, and updates itself whenever you deploy.

The same code also builds as real iPhone and Android apps. See the end of
DEPLOYMENT.md for how, what it costs and what the stores ask about.

## Running it on your own machine

You need [Node](https://nodejs.org) 20 or newer and a PostgreSQL database. The
quickest way to get the database is Docker:

```bash
git clone <this repo>
cd andarbaharapp
npm install --legacy-peer-deps

docker compose up -d          # Postgres on port 5432

cp server/.env.example server/.env
# fill in DATABASE_URL and JWT_SECRET - the file explains both
```

No Docker? Any Postgres will do, including a free Neon database. Put its
connection string in `DATABASE_URL` and skip the `docker compose` line.

Then:

```bash
npm run db:setup   # applies migrations, creates the admin account
npm run server     # API on http://localhost:4000
npm run mobile     # Expo dev server, in another terminal
```

The admin account comes from `server/.env`. Leave `ADMIN_PASSWORD` blank and it
falls back to `admin123`, which the app forces you to change on first sign-in.

To start with something to look at:

```bash
SEED_DEMO_DATA=true npm run db:seed
```

That adds `ravi`, `meera`, `arjun` and `sana`, all with the password
`andar123`, across two game nights.

### Opening the app

- **On your phone** — install [Expo Go](https://expo.dev/go) and scan the QR
  code. It finds the API by itself, as long as the phone and the computer are
  on the same Wi-Fi.
- **iOS simulator** — press `i` (needs Xcode, so macOS).
- **Android emulator** — press `a` (needs Android Studio).
- **In a browser** — press `w`.

If the app cannot reach the API, tap **Server** on the sign-in screen and type
the address in — `http://192.168.1.5:4000`, say. It is remembered. (That option
is hidden in deployed builds, where the address is fixed.)

## How it is put together

```
server/    Express + Prisma API over PostgreSQL
mobile/    Expo (React Native) app for iOS, Android and the web
```

The web build is a progressive web app: a manifest, a service worker and an
in-app installer, so a phone can add it to the home screen and run it full
screen. That is what makes "send your friends a link" work without an app
store.

### Money

Every amount is stored as an integer number of **paise**. Floating point
belongs nowhere near a ledger people argue over: `0.1 + 0.2` is not `0.3`, and
a rupee that goes missing in rounding is a rupee someone has to explain.
Formatting happens only at the edge, in `mobile/src/utils/money.ts`.

Splitting an odd amount hands the leftover paise out one at a time in a stable
order, so the shares always add back up to exactly what was spent.

### Ledgers are derived, never stored

Nothing about a result is saved — not the winnings, not who won, not who owes for
dinner. It is all worked out from the chips and the costs as they stand right
now, so correcting a cash-out three weeks later moves every number that depends
on it, including which player the dinner bill lands on.
`server/src/services/ledger.service.ts` holds the whole calculation, and it is
the part covered by the most tests.

The top winner is judged on winnings rather than the effective winning, and
deliberately so: dinner lands on that player, so picking them from a number
dinner has already changed would chase its own tail. Only players who have
cashed out can be judged, and only those who finished ahead — mid-way through a
night the first person to bust out is not crowned by default, and dinner simply
has nobody to land on yet.

On a night that balances, everyone's winnings add up to zero. The effective
winnings add up to what the night cost, negated: that money went to the
restaurant. That is the books being right, not wrong.

### Who can do what

| | Player | Admin of the group | SuperAdmin |
| --- | --- | --- | --- |
| See every game, player and stat in the group | yes | yes | any group |
| Edit their own profile and password | yes | yes | yes |
| Start a group, leave a group | yes | yes | yes |
| Open games, seat players, record chips and costs | no | yes | any group |
| Add, invite and remove players, change roles, rename the group | no | yes | any group |
| Rename players and reset passwords | no | logins the group made | anyone |
| Delete games, bring them back, see the change log | no | yes | any group |
| See all groups and accounts, switch accounts off | no | no | yes |

A few rules are deliberate rather than incidental:

- **Dinner is always on whoever won the most**, resolved by the server from the
  numbers rather than taken from whatever the app sends. However many people
  bought food, it is one bill on one player.
- **Only an admin can change a game** — every route that writes to one is
  behind that check, and a test walks all sixteen of them to prove it.
- **Cashing out happens once.** A second attempt is refused, as is a buy-in
  after somebody has cashed out; undo the cash-out first.
- **Winning is not something anyone ticks.** Finish ahead at the table
  and it counts as a win; several people can win the same night, but only
  the biggest result buys dinner.
- **One banker per game**, because somebody has to be holding the cash.
- **Only an admin ends a night, and only once everyone has cashed out.** An
  ended night refuses every change until it is reopened.
- **Nobody uses the app without a mobile number on file.** It is the one thing
  the night's summary cannot be sent without, so it is asked for as a wall
  rather than a prompt.
- **A group always has an admin** while there is anybody in it. The last one
  cannot be demoted, and when they leave somebody takes over.
- **An admin can only reset the password of a login their group handed out**, and
  only while that person is in no other group. An account opens every group its
  owner is in, so otherwise anybody could start a group, invite somebody and take
  their account over.
- **Nobody is put in a group unasked** once they have an account, because its
  members can see each other's numbers.
- **Deleting a game only marks it.** It drops out of every list and every number,
  and an admin can bring it back exactly as it was.
- **Every admin change to a game or the roster is written down**, in the same
  transaction as the change itself.
- **Removing a player who has played keeps their nights**, so past games stay
  intact.
- **Changing a password, resetting one, or deactivating an account retires the
  existing sign-in tokens.**
- **Failed sign-ins are rate limited** — ten per IP per fifteen minutes, with
  successful ones not counted, so nobody gets locked out for fumbling their own
  password while a stranger still cannot guess their way in.

## Development

```bash
npm test           # 111 tests: the night's arithmetic and the API end to end
npm run typecheck  # both halves
npm run server     # API with reload on save
npm run mobile     # Expo dev server
```

The tests need a Postgres to talk to — `docker compose up -d` provides one, and
they use a separate `aadarbahar_test` database so your own data is never
touched. Point `TEST_DATABASE_URL` somewhere else if you prefer. They cover the
night's arithmetic (balancing, rounding, what happens when it does not add up)
and the API end to end: sign-in, roles, seating players and creating one
mid-game, repeat buy-ins, cashing out once, the dinner-on-the-top-winner rule,
splitting a cost between players, history and statistics.

### API

All routes live under `/api` and need `Authorization: Bearer <token>` except
`/api/health`, `/api/auth/login` and `/api/auth/signup`. The roster, games, stats
and change log are about one group, named by the `X-Group-Id` header; without it,
the group you joined first. A game's own routes go by the group it belongs to.

| Method | Route | |
| --- | --- | --- |
| `POST` | `/auth/login` | Sign in |
| `POST` | `/auth/signup` | Make an account |
| `GET` `PATCH` | `/auth/me` | Your account and groups |
| `POST` | `/auth/change-password` | Returns a fresh token |
| `GET` | `/home` | Your stats in each group, and invitations |
| `GET` `POST` | `/groups` | Yours · start one |
| `PATCH` | `/groups/:id` | Rename (admin) |
| `POST` | `/groups/:id/leave` | Leave |
| `GET` `POST` `DELETE` | `/groups/:id/invitations[/:invitationId]` | Who is invited · invite · take back (admin) |
| `POST` | `/invitations/:id/accept` `/decline` | Answer one |
| `GET` | `/admin/groups` `/admin/users` | Everything, `?q=` to search (SuperAdmin) |
| `PATCH` | `/admin/users/:id` | Switch off, make SuperAdmin (SuperAdmin) |
| `POST` | `/admin/users/:id/reset-password` | SuperAdmin |
| `GET` | `/dashboard` | One group's figures |
| `GET` | `/stats` | The whole group's numbers, `?from=` to narrow |
| `GET` `POST` | `/players` | Roster · add (admin) |
| `GET` | `/players/leaderboard` | Ranked by lifetime winnings |
| `GET` | `/players/:id` | Profile, stats and history |
| `PATCH` `DELETE` | `/players/:id` | Edit · remove (admin) |
| `POST` | `/players/:id/reset-password` | Admin |
| `GET` `POST` | `/games` | List · open a night (admin) |
| `GET` `PATCH` `DELETE` | `/games/:id` | One game |
| `GET` | `/games/deleted` | Nights that can be brought back (admin) |
| `POST` | `/games/:id/restore` | Bring one back (admin) |
| `GET` | `/changes` | Who changed what, `?after=` for the next page (admin) |
| `POST` | `/games/:id/end` | Call it a night (admin) |
| `POST` | `/games/:id/reopen` | Open it back up (admin) |
| `POST` | `/games/:id/players` | Seat someone, existing or new (admin) |
| `PATCH` `DELETE` | `/games/:id/players/:seatId` | Banker, notes · remove (admin) |
| `POST` | `/games/:id/players/:seatId/buy-ins` | Another trip to the banker (admin) |
| `DELETE` | `/games/:id/players/:seatId/buy-ins/:buyInId` | Correct one (admin) |
| `POST` `DELETE` | `/games/:id/players/:seatId/cash-out` | Cash out · undo (admin) |
| `POST` `DELETE` | `/games/:id/expenses[/:expenseId]` | Costs (admin) |

The night's summary and the poll are composed in the app rather than on the
server, so they have no routes of their own: they are the game you already
fetched, written out as text.

### Why PostgreSQL

The app started on SQLite, which is lovely on a laptop and useless the moment
you host it — the free hosts hand you a fresh, empty disk on every deploy, so a
database that lives in a file is a database that disappears. Postgres is the
same everywhere, and the test suite runs against it too, so a migration that
would fail in production fails locally first.

## Licence

MIT.
