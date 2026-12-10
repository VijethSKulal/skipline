# SkipLine

Wait in a queue without standing in it. A clinic, salon or office puts up a QR code. Visitors scan it,
get a number, and watch their place in line update live on their phone. There is no app to install.

## What it does

- **Visitors** join by QR code or a 6-character code, see their position and estimated wait, and get a sound
  and a colour change when their turn is close.
- **Staff** create queues, print the QR poster, and call the next person, mark a no-show, or remove someone.
- **Stats** show today's visitors, average wait and busiest hour, calculated from real visits only.

## Run it

You need Node.js 20 or newer. PostgreSQL is downloaded and run inside the project folder for you.

```
npm install
npm run dev
```

Open http://localhost:5180 and choose "Open the staff desk" to create an account.

To try it with a phone on the same Wi-Fi, open the "Network" address that `npm run dev` prints, on your
computer. The QR code then points to an address the phone can reach.

Run the tests with `npm test`. They use their own temporary PostgreSQL.

## How it works

| Part | Built with |
|---|---|
| Pages | React, React Router, Vite |
| API | Node.js, Express |
| Live updates | Socket.IO |
| Data | PostgreSQL |

**Two staff press Next at the same time.** Each press says who was being served on that screen. The server
locks the queue's row, so presses run one at a time. The second finds the line has already moved and changes
nothing. A unique index also stops a queue from ever having two people being served. A test sends 20 presses
at once and checks that the line moves exactly once.

**Wait estimates.** SkipLine uses the median length of the last 10 finished visits, so one unusually long
visit does not distort it. Until a visit finishes, it uses the owner's guess. Time already spent with the
current visitor is subtracted.

**Live updates.** When a queue changes, the server sends a signal with no personal data. Each screen then
fetches only what it is allowed to see. A phone that loses connection catches up when it reconnects.

**Privacy.** Visitor names are shown only to that queue's staff and to the visitor.

## Deploy

Any host that runs Node.js and supports WebSockets will work, with a hosted PostgreSQL database.

- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm start`
- Environment variables: `DATABASE_URL`, `JWT_SECRET` (a long random string), `NODE_ENV=production`

The tables are created on first start.

## Known limits

- The visitor's page must stay open to play the alert. A locked phone may stay silent. SMS or push
  notifications would fix this.
- Everyone at one business shares a login.
- It runs as a single server. Running several would need the Socket.IO Redis adapter.
- Numbers keep counting up and do not restart each day.
