# SkipLine

Wait in a queue without standing in it. A clinic, salon or office puts up a QR code. Visitors scan it,
get a number, and watch their place in line update live on their phone. There is no app to install.

| Waiting in line | Your turn |
|---|---|
| <img src="docs/waiting.png" width="300" alt="A visitor's phone showing number 4, two people ahead and a wait of about 30 minutes"> | <img src="docs/your-turn.png" width="300" alt="The same phone turned green, saying it is the visitor's turn"> |

**The staff desk**

<img src="docs/staff-desk.png" width="700" alt="The staff desk showing who is being served, the waiting list and the QR code to join">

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

`render.yaml` sets up the app on Render's free plan, with a free PostgreSQL database from Neon.

1. Create a Neon project and copy its connection string.
2. In Render, choose New, then Blueprint, and pick this repository.
3. Paste the connection string when it asks for `DATABASE_URL`.

The tables are created on first start. Free Render services sleep after 15 minutes without visitors, and the
next visit takes about a minute to load.

Any other Node.js host that supports WebSockets also works. Use the same commands and variables as
`render.yaml`.

## Known limits

- The visitor's page must stay open to play the alert. A locked phone may stay silent. SMS or push
  notifications would fix this.
- Everyone at one business shares a login.
- It runs as a single server. Running several would need the Socket.IO Redis adapter.
- Numbers keep counting up and do not restart each day.
