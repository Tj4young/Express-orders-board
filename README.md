# Express Open Orders Board

A live board for the Tempe and Mesa offices of Express Employment Professionals. Laptops, phones, and the office TV all see the same orders. Every **+1 Filled** pops confetti on every screen, including the Battle TV, and names who placed the person. When that fill is the last opening, the room gets the bigger order-filled celebration and the order moves into Wins, where it stays saved so someone can reopen it later.

When a client pulls an order because a competitor filled it, mark **Competitor filled** on the card. That order leaves the board with no confetti and no win. Placements already made keep their credit. The openings that were still empty do not. The order stays in Filled / Saved jobs, marked with the date, and it is listed on the Lost orders page.

The board starts empty. It does not invent sample jobs. Recruiters start as Ivonne, Isabella, and Jane at Express Tempe, and Alex and Tim at Express Mesa. Change those offices anytime.

## Put it on the internet (Vercel)

You do not need to write code for this. Plan on about the time it takes to make a pot of coffee. You need a free [Vercel](https://vercel.com) account and this GitHub repo.

### 1. Create the shared memory (Upstash Redis)

Both offices have to read and write the same list. Redis is that shared list. The free tier is enough.

1. Go to [console.upstash.com](https://console.upstash.com) and sign in.
2. Click **Create Database**.
3. Give it a name like `express-orders`. Pick a region close to Arizona (US West is fine). Leave the type as Regional. Click **Create**.
4. Open the database, then the **REST API** section (sometimes called Connect).
5. Copy two values and keep the tab open:
   - **UPSTASH_REDIS_REST_URL**
   - **UPSTASH_REDIS_REST_TOKEN**

You can also add **Upstash Redis** from the Vercel Marketplace while you are in the project (step 3). If Vercel fills in the variables for you, you can skip the copying. This app accepts either of these pairs:

- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
- `KV_REST_API_URL` and `KV_REST_API_TOKEN`

### 2. Import the repo into Vercel

1. Go to [vercel.com/new](https://vercel.com/new).
2. Choose **Import Git Repository** and pick this repo.
3. Framework should say **Next.js**. Leave the build command and output directory alone.
4. Do not click Deploy yet if you still need to paste the Redis values. Open **Environment Variables** on that same screen.

### 3. Add the settings

Add these for **Production**:

| Name | Value |
| --- | --- |
| `TEAM_PASSCODE` | A short passcode the desks will share. Not a password you use anywhere else. Example shape: `tempe-mesa-42`. |
| `UPSTASH_REDIS_REST_URL` | From Upstash. Skip if the Vercel Upstash button already added it. |
| `UPSTASH_REDIS_REST_TOKEN` | From Upstash. Skip if the integration already added it. |
| `XAI_API_KEY` | For the Team assistant. From the xAI console. Leave blank until you have a key. |
| `ASSISTANT_PROVIDER` | Optional. `xai` (default) or `openai`. |
| `ASSISTANT_MODEL` | Optional. Defaults to `grok-4.7` for xAI, or `gpt-4.1` for OpenAI. |
| `OPENAI_API_KEY` | Only if `ASSISTANT_PROVIDER=openai`. |

`TEAM_PASSCODE` is only for adding and changing orders. The Battle TV does not need it.

### 4. Deploy

Click **Deploy** and wait until it says Ready. Open the site.

If you added the variables *after* the first deploy, they are not live yet. Go to **Deployments**, open the latest one, click **Redeploy**, and wait until it is Ready again.

### 5. Bookmark the right page

Replace `your-site` with the address Vercel gave you.

| Who | Bookmark |
| --- | --- |
| Office picker | `https://your-site.vercel.app/` |
| Tempe laptops and phones | `https://your-site.vercel.app/tempe` |
| Mesa laptops and phones | `https://your-site.vercel.app/mesa` |
| The office TV | `https://your-site.vercel.app/battle` |
| Wins / Hall of Fame | `https://your-site.vercel.app/wins` |
| Lost orders | `https://your-site.vercel.app/lost` |
| IEC interviews | `https://your-site.vercel.app/iec` |
| Tempe ZipRecruiter | `https://your-site.vercel.app/tempe/zip` |
| Mesa ZipRecruiter | `https://your-site.vercel.app/mesa/zip` |
| Tempe phone interviews | `https://your-site.vercel.app/tempe/interviews` |
| Mesa phone interviews | `https://your-site.vercel.app/mesa/interviews` |

On the TV, open the Battle page, tap the browser’s full-screen control, and leave it there. That page is view-only. It never shows **+1 Filled** or **Add order**, even if someone unlocks another computer.

## How the desks use it

1. Open the board. Use the **Tempe | Mesa** toggle next to the logo. Each office only shows its own orders, stats, wins, lost jobs, and Battle TV. IEC and texting stay on Mesa. The device remembers the last office. Each office starts on a photo screen. Tap **Open orders**, **Filled and saved jobs**, or **Lost** to pull the work up. Close the panel to return to the photo.
2. Tap **Unlock** and enter the team passcode. That browser remembers it until someone taps **Lock**.
3. Tap **+ Add order**. Fill in office, client, position, pay, shift, openings, how many are already filled, who opened it, date opened, and notes. **Upload logo** adds the client's logo from a PNG, JPG, WebP, SVG, or a phone photo. The phone photo is shrunk on the device before it is saved. **Replace logo** or **Remove** changes it later. If there is no logo, the card shows the client's initials. No extra storage setup is required. The picture is saved with the order.
4. On the card, tap **+1 Filled** each time a person is placed. A list of names comes up. Tap who placed that person. The person who opened the order is the big blue button at the top. Every screen, including the Battle TV, gets confetti and a line such as `🎉 Ivonne placed a Machine Operator at State Seal! 2 of 5 filled`. If you tap once too many, tap **Undo**. Undo removes the latest placement and that person's credit. Undo does not celebrate.
5. **Competitor filled**, on an open order card, is for when the client pulls the job because someone else filled it. Tap it, then confirm. The passcode is required, the same as a fill. The order leaves this board and the Open orders list. It does not celebrate, it does not land on Wins, and the openings still empty do not add heads or count as an order filled. Anyone already placed on that order keeps that head. The order stays under **Filled / Saved jobs**, marked **Competitor filled** with the date. **Undo** there, or the Undo on the notice that pops up, puts that same order back. **Reopen** makes a fresh copy, the same as a filled job, and the original pull stays on the Lost orders page. Each office's snapshot counts how many of its orders are competitor filled. The full list, with totals by office and by client, a month filter, and a CSV export, is on **Lost**.
6. When filled reaches openings, three things happen:
   - A bigger celebration, for example `🎉 Express Tempe filled Forklift Operator at ACME!`
   - The filled date is stamped automatically.
   - The order leaves the active board and shows up under Wins. It is saved, not deleted. The fill history stays with that order.
7. **Filled / Saved jobs**, on the Tempe page and the Mesa page, lists that office's finished orders and its competitor-filled orders. Search by client or position. **Reopen** puts a fresh copy back on the board: same office, client, position, pay, shift, notes, logo, recruiter, and number of openings, with filled reset to 0 and today's date. The original stays where it was: a win stays on Wins, and a competitor pull stays marked competitor filled. Heads already counted on the Battle page stay counted once. Filling the new copy counts only the new placements. Wins has the same **Reopen** button. It asks for the team passcode, the same way adding and editing do.
8. **Open orders** lists every open order: logo, client, position, how many are filled, and which office. Tap one to jump to that card. An order from the other office opens that office's board. Competitor-filled orders are not in that list. Cards stay compact until you tap **Details**.
9. Editing the filled count up celebrates once for that save, even if the number jumps by more than one. Editing it down does not celebrate.
10. Orders that have been open **14 days or more** get an **Aging** badge.
11. Use the filters for recruiter and shift. Sort by oldest or by most openings.
12. **Recruiters** lets you rename someone or move them to the other office. You cannot remove a recruiter who still has orders or placements. Moving someone does not rewrite heads they already placed.
13. **Sound off** is the default so a TV stays quiet. Tap **Sound on** on a laptop if you want a short chime with the confetti. Each browser remembers that choice. The browser may ignore sound until the page has been clicked.
14. **Add example order** puts one clearly labeled sample on the board (`EXAMPLE — Demo Client`). It is optional, there can be only one, and it is not a real job. Delete it when you are done looking.
15. **Team assistant** is the blue chat button at the bottom right, on every page except the Battle TV in full screen. Ask about open orders, fills, wins, lost jobs, or IEC interviews. Suggested prompts are in the drawer. A change such as adding an order, recording a fill, updating an IEC candidate, texting the IEC pipeline, or importing a spreadsheet shows a confirmation card first. Tap **Confirm** only after the desk is unlocked with the team passcode. Attach a CSV or XLSX to preview pipeline adds. Import never sends a text. The assistant cannot delete orders or change the site. If the chat says it is not configured yet, add `XAI_API_KEY` in Vercel and redeploy.

Changes show up for everyone within a few seconds. You do not need to refresh.

## IEC interview tracker

The **IEC** page tracks International Education Corporation candidates for Mesa. IEC interviews only on Tuesday, Thursday, and Friday. The main IEC view shows upcoming classes for today and later America/Phoenix dates, grouped by class date and time. Each class lists booked and confirmed counts, tap-to-call phones, confirmed / not confirmed / hired status, and a submitted-before flag. Checkboxes and **Select all** per class use the same selection bar and compose dialog as Zip, Inquiries, and Matches. **History** (`/iec/history`) holds past interviews with name or phone search, a class-date filter, pagination, and the same selection checkboxes. The **Pipeline** tab holds people spoken to but not yet scheduled. **IEC info** holds the interview address, contacts, pay, and start details the texts use. Add a candidate with the team passcode, then update confirmation, outcome, and hire start details from the person pop-up. Client copy lives in `lib/clientConfig.ts`. See `CLIENTS.md` to add another client later.

Texting stays off until `IEC_TEXTING_ENABLED=true`. Also set `WHIPPY_API_KEY`, `WHIPPY_CHANNEL_ID`, and `CRON_SECRET`. Optional `IEC_TEST_PHONE` redirects every send to that number. Register the Whippy webhook at `/api/iec/whippy-webhook` (signature, or `?secret=` matching `WHIPPY_WEBHOOK_SECRET`). Vercel Cron calls `/api/iec/cron` at 6:30 AM, 8:00 AM, and 9:00 AM Arizona time. Pipeline bulk texts use the same Mesa Whippy account, honor quiet hours, skip STOP and anyone texted in the last 24 hours, and wait for Confirm plus the team passcode. Selected-class texts use `{first name}` with a `Hi there` fallback. If `IEC_TEXTING_ENABLED` is not true, the selected-text button reads **IEC texting is off** and sends nothing. When it is on, those texts still follow `TEXTING_MODE` and the 8 AM–9 PM Phoenix window, and they go through the Mesa Whippy channel.

`POST /api/iec/import` loads historical candidates or pipeline rows from JSON or CSV. Auth is the team passcode or `Authorization: Bearer` with `IMPORT_TOKEN`. Import writes storage only and never sends a text. Candidate rows upsert by phone plus interview date and time, so repeat IEC submissions stay separate records. Imported candidates get `source: "import"` and `doNotAutoText: true`. Staff can still tap Send now.

## ZipRecruiter applicants

Each office has its own **ZipRecruiter** tab from the office home. Unlock with the team passcode. Tempe never sees Mesa applicants, and Mesa never sees Tempe applicants. The list shows name, phone, email, posting, job location, applied date, date pulled, and status. Filter by posting and applied date, search by name or phone, newest first. Checkboxes sit next to each name. **Select all** picks everyone currently shown. **Text selected** opens a compose box; nothing sends until you confirm. **Open ZipRecruiter** uses that office's URL in `lib/offices.ts`. Change `zipRecruiterUrl` there if an office later gets its own employer dashboard link.

`POST /api/zip/import` loads applicants with `Authorization: Bearer` and `ZIP_IMPORT_TOKEN`, or `IMPORT_TOKEN` if the Zip token is unset. Body: `{ office, applicants: [{ name, phone, email, jobId, jobTitle, location, appliedAt, candidateUrl }], dryRun }`. Name and phone are required. `candidateUrl` is optional. Rows upsert by phone plus job id. Import never sends a text. **Move to Inquiries** creates or updates that office's scheduler inquiry with `source: "ziprecruiter"`, the applicant name, phone, and job title, and a note when the desk has a staff name. The same phone updates the existing inquiry for that office. Tempe and Mesa inquiries never mix. The card then shows **In Inquiries** with a link to Interviews → Inquiries. Mesa call-center, admissions, customer service, and CSR applicants also get **Send to IEC**, which copies the person into the IEC pipeline with `source: "ziprecruiter"` and `doNotAutoText: true`. Industrial jobs stay out of that pipeline. Do not put real candidate data in the repo.

Selected Zip texts use that office's Whippy channel and `TEXTING_MODE`. The default Zip message is `Hi {first name}, Express {Office} here about your ZipRecruiter application. Still interested? Reply YES and we'll set up an interview.`

## Phone interviews

Each office has its own **Phone interviews** tab. Terry books slots with `Authorization: Bearer` and `SCHEDULER_TOKEN`. Tempe never sees Mesa bookings. Default hours are Monday–Friday, 9:00 AM–4:00 PM America/Phoenix, 15-minute slots, one booking per slot. Staff unlock with the team passcode to see today or this week, tap to call, and change hours, slot length, max bookings, and blackout dates. Terry's booking routes never send a text. Staff can select inquiries and text them after a confirm click.

- `GET /api/schedule/slots?office=mesa&days=3` returns the next open slots, with labels such as `Thu 12/31 10:15 AM`.
- `POST /api/schedule/book` needs `office`, `name`, `phone`, `source` (`ziprecruiter`, `online_app`, or `pipeline`), and `slotStart`. Optional `email`, `sourceRef`, and `notes`. The same phone and slot returns the existing booking. A full slot is rejected.
- `POST /api/schedule/cancel` and `POST /api/schedule/reschedule` take a booking id, or a phone plus slot.

Mesa **Move to in-person interview** adds the person to IEC interviews with `doNotAutoText: true` and does not send a text.

The **Inquiries** tab lists people who replied YES and are not booked yet. Texting bots add them with `POST /api/scheduler/inquiries` and `SCHEDULER_TOKEN`. Body: `{ office, firstName, lastName, phone, source, jobTitle?, orderId?, replyText?, repliedAt? }`. Source is `ziprecruiter`, `matched_list`, `online_app`, or `text_reply`. The same phone updates that office's inquiry and appends the reply. `GET /api/scheduler/inquiries?office=mesa` lists open inquiries. Staff can add Phoenix-time notes, book a slot, mark not interested or not a fit, or move the person to the pipeline. Notes carry onto the booked interview. Checkboxes, **Select all**, and **Text selected** work the same way as the Zip list.

## How the scoreboard works

The Battle page compares the offices in **Arizona time**. Weeks run Monday through Sunday.

- **Heads** are people placed. Each **+1 Filled** is one head for the person you tap, and for that person's office. The order card shows the split, such as **Ivonne 2 · Jane 2**. Undo removes the latest head.
- **Orders filled** still belong to the office that opened the order.
- **Fill rate** is orders closed during the period, divided by orders that office was working. An order counts as worked if it is still open, it was filled during the period, or a competitor filled it during the period. Orders finished before the period started do not count. A competitor pull is worked, not closed.
- The **trophy** goes to the office with more heads this month. If that is a tie, the office that closed more orders wins. If that is also a tie, the higher fill rate wins. If all of that matches, the board says the offices are tied.
- The recruiter leaderboard counts heads for the person who placed them, across both offices. On the Battle TV, tap a name to open that person's placements for this month: client and logo, position, office, how many they placed on that order, and the date. Newest order first. The rows add up to the number beside the name, including fills on a job that was later reopened or marked competitor filled. Tap the name again to close it. One name stays open at a time, and the board refreshing does not close it. Nothing on that list asks for the passcode.
- The ticker names everyone who placed someone on a filled order. A single fill celebrates the person who placed that one. The order-filled celebration still names everyone who placed someone on that order.
- **Opened by** is who opened the order. It is not who gets every head.
- **Reopen** copies a filled job, or a competitor-filled job, onto the board. It does not add heads, and it does not count as another filled order. The original win keeps its credit. A competitor pull stays on the Lost orders page. Only placements on the new copy are new.
- **Competitor filled** is not an order filled. It adds no heads for openings that were still empty. Heads already placed on that order stay with the people who placed them. For fill rate, the order still counts as worked during the Arizona month it was pulled, so the rate does not jump up, and it does not count as closed. After that month it drops out. Undo removes the pull from the Lost orders page and puts the same order back on the board. The Lost page lists every pull: date marked, office, client, position, how many were filled before the pull, who opened it, and days open. Filter by month and export CSV from that page.

Placements already on the board stay with the person who opened the order. Deleting an order removes those heads. Changing who opened an order does not move heads that were already placed.

## A note about the link

Anyone with the web address can **see** client names, pay, and notes. Only the passcode can change them. Do not post the link publicly. If the passcode gets out, change `TEAM_PASSCODE` in Vercel and redeploy. Old browsers will be asked to unlock again.

## If something looks wrong

- **“TEAM_PASSCODE is not set”** — add that variable in Vercel for Production, then redeploy.
- **“This deployment has no shared database yet”** — Redis is not connected. Add the Upstash variables (or connect the integration) and redeploy. On Vercel the board will not quietly save to the computer’s disk, because that would not be shared and would disappear.
- **Tempe cannot see Mesa’s order** — you are probably on two different `npm run dev` computers. Deploy with Redis so they share one board.
- **The passcode box shakes you off** — the value has to match exactly, including capitals.
- **The TV says Reconnecting** — check the office Wi‑Fi. The last orders stay on screen until the next successful check.
- **Confetti did not make a sound** — tap **Sound on** first. Browsers block audio until someone clicks the page.

## Run it on one computer (optional)

This is only for trying the board before it is online. Orders stay in a file on that computer (`data/board.json`). Other people will not see them.

1. Install [Node.js](https://nodejs.org) 20 or newer.
2. In this folder, run:

```bash
npm install
cp .env.example .env.local
```

3. Open `.env.local` and set `TEAM_PASSCODE` to anything you want. Leave the Redis lines blank unless you already have a database.
4. Start it:

```bash
npm run dev
```

5. Open [http://localhost:3000/tempe](http://localhost:3000/tempe). Battle TV is [http://localhost:3000/battle](http://localhost:3000/battle).

`npm test` checks the scoring, the fill/undo rules, and that two clicks at once cannot lose a fill. `npm run lint` and `npm run build` are the same checks Vercel runs.

## Match shortlists

Matchin' Mike (Tempe) and Mesa Mike (Mesa) can push each open order's top candidates to `POST /api/matches` with `Authorization: Bearer <MATCHES_PUSH_TOKEN>`. Q4 stays the master candidate record. The board only keeps that order's current shortlist, replies, and texted status.

Staff unlock the current office with the team passcode, then tap **Matches** on that office's card. The button and the candidate list stay hidden until the board is unlocked. Tempe only shows Tempe matches, and Mesa only shows Mesa matches. From the panel they can text one person or every no-reply, using that office's Whippy channel. They can also check names, **Select all** on the current reply tab, and **Text selected**. Tempe needs `WHIPPY_TEMPE_API_KEY` and `WHIPPY_TEMPE_CHANNEL_ID`. Mesa keeps the existing `WHIPPY_API_KEY` and `WHIPPY_CHANNEL_ID`. Texts follow `TEXTING_MODE` (`off`, `test`, or `live`) or the IEC texting flags, and they wait until 8 AM–9 PM Arizona time. Selected-list texts need `TEXTING_MODE` plus that office's Whippy keys. If those are missing, the button says **Texting not set up yet** and nothing sends. `IEC_TEXTING_ENABLED` is unchanged.

Bulk texts skip opted-out / do-not-text numbers and anyone texted in the last 24 hours unless the override box is checked. The compose box fills `{first name}` per person (`Hi there` when the first name is missing), counts characters, warns past 160, and blocks emoji. Each send stores `lastTextedAt`, the message, and the sender name, and the list shows a **Texted** time badge.

A candidate who replies STOP is marked do-not-text for every later send, including IEC.
