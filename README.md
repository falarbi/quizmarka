# QuizMarka

Lecturers set a quiz (with the marking scheme built in), students scan a QR code and answer on their phones with a timer, and every submission is marked automatically.

## How it works

- **Lecturer page** (`/`): write multiple choice and short-answer questions, set the time limit, publish. Shows a QR code, live results and a CSV download. Lecturers can be required to sign in with Google (set up below). Each quiz also gets a secret lecturer link (`/?quiz=ID&key=KEY`). Anyone with that link can see the results, so keep it private.
- **Student page** (`/q.html?id=ID`): name and index number, then one question at a time with a countdown. Answers are saved on the phone, and the quiz submits itself when time runs out.
- **Generate from slides**: upload a PDF or PowerPoint, or paste notes, and Workers AI drafts questions for the lecturer to check. Only the text is sent, and it is not saved. The free plan allows 10,000 neurons a day (roughly a dozen generations with the current model), and each lecturer can generate 10 times in 24 hours.
- **Time savers**: an unfinished quiz saves itself in the browser, per signed-in lecturer (not the class list or location). **Use again** copies an old quiz and its class list. **Show on projector** gives a full-screen QR code with live joined and submitted counts, without the lecturer link.
- **Marks book**: signed-in lecturers tick quizzes, choose "best N" and the total (for example 30), and get one mark per student, downloadable as CSV. Missed quizzes count as zero.
- **Import questions**: upload an Excel or CSV file with the columns Question, Option A to Option F, Answer and Marks. Leave the options empty for short answer, and separate accepted answers with `;`. A sample is at `/sample-questions.csv`.
- **Marking**: multiple choice is exact. Short answers ignore capital letters, punctuation and extra spaces, and any listed accepted answer counts.
- **Review and re-marking** (lecturer page): class summary and per-question statistics, accept another answer or option and re-mark everyone, give everyone the marks for a faulty question, and set one student's mark by hand (half marks allowed). Hand-set marks survive re-marking.
- **Class list** (optional): paste index numbers and names, or upload an Excel (.xlsx or .xls), PDF or CSV file. Excel and PDF files are read in the browser, and the list is shown for checking first. Scanned lists cannot be read. Only listed students can start, and the CSV download also shows who did not.
- **Location check** (optional): students must be within a chosen range of the classroom to start. Phone location can be imprecise indoors and can be faked, so treat it as a deterrent. Student positions are not stored.
- **Left the page**: the results show how often each student left the quiz page and for how long (leaving for under 2 seconds is ignored). It is a sign to look into, not proof of cheating: a phone call or notification can cause it, and it cannot see a second phone.
- **Answers never reach students.** The marking scheme stays on the server.
- One attempt per index number. A late submission (over a minute past the deadline) is flagged "Late" in the results.

## Stack

Cloudflare Worker (`src/worker.js`) + D1 database (`schema.sql`) + static pages in `public/`.

## Run it on your computer

```
npm install
npm run db:local
npm run dev        # http://localhost:8787
npm test
```

## Put it online (Cloudflare)

1. Create the database: `npx wrangler d1 create quizmarka`, then paste the `database_id` it prints into `wrangler.toml`.
2. Create the tables: `npm run db:remote`
3. Deploy: `npm run deploy`, or connect this repository in the Cloudflare dashboard (Workers & Pages, Create, Import a repository) so every push to `main` deploys.

## Turn on lecturer sign-in

1. In Google Cloud Console, open Google Auth Platform and create a **Web application** client. Add the site's address under **Authorised JavaScript origins**.
2. Put the **Client ID** in `GOOGLE_CLIENT_ID` in `wrangler.toml` and push. The Client ID is public. The client secret is not needed.

From then on only signed-in lecturers can create quizzes. Existing lecturer links keep working, and students never sign in.

## Updating an older database

`npx wrangler d1 execute quizmarka --remote --file=migrations/0002_overrides.sql`
`npx wrangler d1 execute quizmarka --remote --file=migrations/0003_sign_in.sql`
`npx wrangler d1 execute quizmarka --remote --file=migrations/0004_class_list.sql`
`npx wrangler d1 execute quizmarka --remote --file=migrations/0005_location.sql`
`npx wrangler d1 execute quizmarka --remote --file=migrations/0006_left_page.sql`
`npx wrangler d1 execute quizmarka --remote --file=migrations/0007_generate.sql`

## Not built yet

- Rate limiting for quiz taking
