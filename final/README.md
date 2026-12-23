# Final exam

One page for the whole final exam: reading and listening are sections of the same page, shown as tabs.
Students move between them freely and submit once at the end; they then see their score.

- Student page: `https://albertcosmo.github.io/final/` (add `?c=84202` to show and record the class)
- Teacher page: `https://albertcosmo.github.io/teacher.html` (at the site root, so it can hold other teacher tools later). Its second tab, **Quizzes and exams**, shows every quiz and exam linked from the class pages with its content and answer key (see below)
- Preview page: `https://albertcosmo.github.io/preview.html` (linked from the teacher page): any quiz or exam with the answers, and any student's answers (see below)

What a student does:

1. **Student number.** With a roster, only listed numbers get in and the name comes from the roster; without one, the student also types their name.
2. **Headset check.** A short tune plays in the left ear, the right ear, then both. "I can hear it clearly" only works after the tune has played. "I cannot hear it" shows what to check.
3. **PIN.** The 6-digit PIN you show in class (teacher page, **Show large**).
4. **Check details, Start.** The exam gets one of the versions (A to D in the demo), at random but balanced within each class, and the clock starts.
5. **The exam.** Tabs for Reading and Listening, a clock, "All answers saved". The answers are saved to the server every 15 seconds and when the student changes section. Full screen; leaving the page (other tab, app or window, leaving full screen, reloading, closing the page) is recorded, and the third time the exam is submitted automatically (change this in Settings).
   With `"sequence": true` in the exam (see below), the exam is done one part at a time instead: each passage and each recording is its own tab (R1, R2, ... L1, L2, ...), in order. **Done** opens the next part, after the student confirms; any part already reached can be opened again (its tab, or the back button at the bottom) to check or change answers, but parts not reached yet cannot be opened. The clock is still one clock for the whole exam.
6. **Submit.** A summary lists unanswered questions; after submitting, the score is shown, in total and per section. When the time is up, the page submits by itself.

What you can do on the teacher page, for each student: **Pause**, **Resume**, **+5 min**, **Submit**, **Reopen** (a submitted exam comes back, paused) and **Reset** (start again from the beginning). Also **Pause everyone** / **Resume everyone** (for one class if a class is chosen), and **New PIN** / **Close**. Click a student's name to see their record. The page updates every 5 seconds.

## Previewing quizzes and exams (`preview.html`)

- **Weekly quizzes**: every quiz page of the class folders (`reading-quiz-*`, `listening-quiz-*`, `reading-test-*`; new ones are found by themselves) with the correct answers and the explanations. Type a student number to see that student's submitted answers, marked: for one quiz, or all their quizzes at once. The answers come from the quiz records (`89154/exam-reports.gs`), which must be the version with the lookup (from 9 December on).
- **Final and mock exams**: sign in with the Teacher passphrase. **Students** lists every student of the exam (rows taken out by **Reset** included); click one to see their paper with their answers, marked (an exam not submitted yet is marked on the page from the answers saved so far). **Paper and answers** shows each version with the correct answers and explanations, and plays the recordings. An earlier exam (not the one in Settings) shows its paper if the server kept its key (see the next section); otherwise type its Exam key, and without it the answers and marks are listed by question number.
- Because it shows answers, the server gives them only when the Teacher passphrase is **at least 12 characters** long. The Exam key alone (the second box on the sign-in screen) opens a paper with its answers, without the students.

## Quizzes and exams on the teacher page

Sign in on the teacher page and open the tab **Quizzes and exams: content and keys** (or go to `teacher.html#papers`).

- **The list** (left): every quiz page and every exam linked from the class pages (84202, 44201, 19203, 89154, advanced, intermediate, sophomore-english, and any new five-digit class folder), by class and week, as the class pages show them. The class pages are read each time the tab opens (**Read again** reads them again), so a quiz linked next week shows up by itself. A link to only some passages of a test (for example `reading-test-10.html#passage-1` in 84202, Week 11) says so, and opens those passages; **Show all passages** shows the rest. Quiz pages and exams on the site that no class page links are listed at the end.
- **The paper** (right): the passages, recordings and questions with the correct answers and the explanations, as on the preview page. **Open all passages**, **Print** (prints the paper only).
- **Any link**: paste a link from a class page (a quiz, `final/?c=44201`, a class page) into the box at the top.
- **Exams.** The exam page (`final/`) gives whatever exam is in Settings, so the link of a class is shown as the exam folder with the class in its name (`mock-44201`, `final-19203`; "mock" or "final" as the link's text says), or as the exam in Settings if there is none. An exam paper is encrypted; the page opens it with its Exam key, which the server gives for the exam in Settings and for any exam with an **Exam key &lt;exam&gt;** row in the Settings tab (below). For any other exam, the page asks for the key once (it is kept until the browser tab is closed).
- **Exam keys of earlier exams.** The server writes the key of the exam in Settings to a row **Exam key &lt;exam&gt;** of the Settings tab by itself (when the teacher page is open), so that after Settings moves on to the next exam the earlier one can still be shown here and on the preview page. A key from before this was added can be put in by hand: a new row with `Exam key mock-44201` in the first column and the key in the second. These rows are as private as the Exam key itself.
- Like the preview page, the server gives Exam keys only when the Teacher passphrase is **at least 12 characters** long. Students' answers are on the preview page (linked at the top of the tab).
- The paper viewer (reading quiz pages, opening exams, drawing the questions with the answers) is shared with the preview page: `../assets/papers.js` and `../assets/papers.css`.

This needs the version of `final-exam.gs` from 17 December (the `key` request and the kept keys). With an older server, the tab still works, but asks for the key of every exam except the one in Settings.

## Activity record and exam analysis

For research on how students take the exam: which questions and passages are hard or easy, and how students use the highlighter, the passages and the recordings.

- **The student agrees first.** The rules before **Start the exam** say that the student's activity is recorded and may be studied later, and the student must tick **I understand that my answers and my activity in this exam are recorded and may be studied for educational and academic purposes** before Start works. The Events column of the Attempts tab then says `started, version B; agreed to the data notice`.
- **What is recorded** (`activity.js`, which documents the record in full): each question's first answer, last change, number of changes, order of first answers, and seconds on screen; each answer with the time and the seconds left; each highlight (the words, the paragraph, and the question last answered), each highlight removed or cleared; the seconds each paragraph of each passage was on screen, and the scroll path (the first paragraph on screen, each time it changes); the time on each part; the recordings: play, pause, ended, **Back 5 seconds**, the slider (from where to where; one drag is one move), the volume, the seconds heard, and the seconds heard of each 5-second segment of each recording (so the parts heard again show), and for each answer to a listening question, where the recording was and whether it was playing; periods of 60 seconds or more without any input; reloads; the screen and window size, touch screen, and browser. From 18 December 2026 also typing in the answer boxes of the gap questions (the keys and deletions, the time of the first and the last key, and the spellings tried: the text in the box at each pause of 2 seconds or more) and the mouse or pen pointer over the options of the choice questions (stays of 0.2 seconds or more on an option, each counted at most 10 seconds; nothing from a finger on a touch screen). Time is counted only while the exam runs and the exam page is in front. Nothing is recorded from the keyboard outside the answer boxes, and nothing from the camera or the microphone.
- **Where it goes.** The record is kept on the student's computer and sent with the answers about every 45 seconds and with the submission (one request, as before). The server keeps it in the hidden **Activity** column (28) of the Attempts tab: one JSON record for each computer the student used, so that a move to another computer keeps both. A record is at most about 24,000 characters (if it grows longer, the pointer data are left out first, and the record says `cutmo`; then the scroll paths and the oldest events, and it says `cut`). The record can never stop a save or a submission: if anything goes wrong with it, the answers go without it. It never goes in a web address: if the browser cannot read the server's answer to a POST, the page sends requests as GET for 2 minutes and then tries POST again, and a request with the record always tries POST first (the server keeps what a POST brings even when the browser cannot read the answer).
- **The analysis** is the teacher page's **Exam analysis** tab (`../assets/exam-analysis.js`; it needs a Teacher passphrase of at least 12 characters, like the preview page). Choose the exam, then any of: a **class**, a **version** (versions can have different passages, so each question is counted by version and number), a **student**, a **passage or recording**, a **question type** (from the paper: True/False, Multiple choice, Gap fill, Word box, Matching...) and a **question**. Hover over a chart for its numbers; each chart has a table below it.
  - **All students**: score distribution; share right by question type and by passage or recording; time on each passage or recording; share right and time to answer for each question; reliability (Cronbach's alpha / KR-20) of each section; the students' table. The questions' table gives the type, the question, difficulty *p*, discrimination *r*, blanks, time to answer and on screen, changes, answered first in the part, rapid answers, the recording position at the answer, and the answers given with the correct one marked.
  - **A passage**: seconds on each paragraph, highlights in each paragraph, the words highlighted most, times scrolled back up, share of paragraphs read. **A recording**: how many times each 5 seconds was heard (over 1 = heard again), where each question was answered, plays, Back 5 seconds, slider moves, seconds heard.
  - **A question**: its text, type and correct answer, the answers given (a bar for each), and the times to answer.
  - **A student**: score, time used, active and idle time, highlights, computers; share right and time for each part beside the group (a tick marks the group's mean or median); a timeline of when each question was first answered, ✓ or ✗; the highlights with their words; for a chosen part, the seconds on each paragraph or the seconds heard of each 5 seconds of the recording; and every answer with its times.

  Reliability and discrimination need 5 or more students who submitted. Statistics use submitted exams only (not reset ones).
- **Download all data (ZIP)** gives everything collected for the exam, whatever the filters: `students.csv`, `answers-and-times.csv` (one row per student and question, with every measure), `questions.csv`, `passages-and-recordings.csv`, `reliability.csv`, `events.csv` (every event with its time), `paragraphs.csv`, `recordings.csv` (5 seconds at a time), `raw-data.json` (everything the server keeps: answers, marks, events, departures, the activity records) and `README.txt` (what each file holds). CSV files are UTF-8, for Excel, R or SPSS. Tick **Downloads without names** to have students as S001, S002, &hellip; in every file. The Exam key is never in a download.

- **Measures derived from the record** (in the ZIP; they need no change to the exam page, so they also apply to exams already taken):
  - *Answer changes by direction* (choice questions): `answer_path` (each answer a question had, in order, e.g. `A > C > B`), `first_answer_right`, and `wrong_to_right`, `right_to_wrong`, `wrong_to_wrong` in `answers-and-times.csv` and, summed, in `students.csv`; for each question, `first_wrong_final_right` and `first_right_final_wrong` (students) in `questions.csv`. This is the "should students change their first answer?" question (Kruger, Wirtz & Miller, 2005). Typed answers get the path but no direction: they are recorded a word at a time, so their earlier states are not whole answers.
  - *Listening preview*: `recording_preview_s`, the seconds from opening a recording's part to the first play (time spent reading the questions first; question preview: Sherman, 1997), its median for each recording in `passages-and-recordings.csv`, and `answered_before_first_play`.
  - *Reading*: `paragraph_in_view_at_answer`, the paragraph at the top of the screen when a question was first answered (from the scroll path): roughly where the student was looking for the answer, a screen-based stand-in for eye-tracking studies of reading tests (Bax, 2013).
  - A record shortened on the student's computer (`record_shortened` = 1) lost its oldest events: these measures are left blank for it.
  - *Typing* (gap questions; records from 18 December 2026): `keys`, `deletions`, `typing_s` (first key to last), `spellings_n` and `spellings_tried` ("rihgt > right"), with means for each question and totals for each student. Deletions and the spellings tried show spelling and word-form problems that the final answer hides (keystroke logging: Leijten & Van Waes, 2013; Révész, Michel & Lee, 2019).
  - *The pointer over the options* (choice questions with option buttons; records from 18 December 2026): `hover_visits`, `options_hovered`, `hover_s`, `hover_on_answer_s`, `hover_on_correct_s` and `hover_by_option`, and for each question `hover_on_correct_share`: hesitation between options, and a pull towards the correct one even when another was chosen (Freeman & Ambady, 2010). Only for a mouse or pen; blank for a record without any pointer data (a touch screen), and for a record so long that the pointer data were left out first (`cutmo` in the raw record).

This needs the exam page and `final-exam.gs` of 18 December. With an older server, the exam works as before but nothing is recorded, and the tab says so. Try it on the demo exam before a real one.

**Recording more, for a later exam.** These would need the exam page changed, a trial run, and a matching line in the notice students agree to:

- *A full keystroke log* (every key with its time, for pause analysis): today's typing data are a compact summary; the full log would need a larger record and a change to the exam server.
- *Full mouse trajectories* (mouse tracking; Freeman & Ambady, 2010): today only the stays on each option are kept; trajectories are a large amount of data, and desktop only.
- *A confidence rating after each answer*, for metacognition (Vandergrift, Goh, Mareschal & Tafaghodtari, 2006, for listening). This adds a step for the student and changes the test.

References: Bax (2013), *Language Testing* 30(4), doi:10.1177/0265532212473244. Freeman & Ambady (2010), *Behavior Research Methods* 42(1), doi:10.3758/BRM.42.1.226. Goldhammer et al. (2014), *Journal of Educational Psychology* 106(3), doi:10.1037/a0034716 (time on task). Kroehne & Goldhammer (2018), *Behaviormetrika* 45(2), doi:10.1007/s41237-018-0063-y (log data). Kruger, Wirtz & Miller (2005), *Journal of Personality and Social Psychology* 88(5), doi:10.1037/0022-3514.88.5.725. Leijten & Van Waes (2013), *Written Communication* 30(3), doi:10.1177/0741088313491692. Révész, Michel & Lee (2019), *Studies in Second Language Acquisition* 41(3), doi:10.1017/S027226311900024X. Sherman (1997), *Language Testing* 14(2), doi:10.1177/026553229701400204. Vandergrift et al. (2006), *Language Learning* 56(3), doi:10.1111/j.1467-9922.2006.00373.x. Wise (2006), *Applied Measurement in Education* 19(2), doi:10.1207/s15324818ame1902_2 (rapid guessing).

## Exam attendance in the Roll Call app (`rollcall/`)

In Roll Call, choose the class and the exam day, then press **Final exam** and type the Teacher passphrase (kept only until the app is closed). The teacher page links to Roll Call too (**attendance in Roll Call**, at the top).

- A student counts as having taken the exam if they **started it on that day**, matched by student number (spaces, letter case and leading zeros do not matter). A student whose exam was reset counts too.
- **Mark present** ticks everyone who took it. Marks can still be changed by hand.
- Each time **Final exam** is opened, the records are taken again, so students who started since are counted (and **Refresh** does the same). The view says when the records were taken.
- The report (**Show absent**, and the saved CSV) then shows each student's exam status (submitted, in the exam, paused, reset), and flags anyone marked absent who took the exam, or marked present with no exam record. Students who took it with this class but are not on its roll call list are listed separately. The report says when the exam records were taken. If some students were still in the exam then, opening the report takes the records again (at most once a minute, while the passphrase is still known), so that the report and the CSV show who has submitted since. Offline, it keeps the records it has.
- With a passphrase of 12 characters or more, any exam can be chosen (as in the preview page), and reset rows count. With a shorter one, only the exam in Settings, without reset rows.
- An exam server set up before 15 December (an older `final-exam.gs`) also gives only the exam in Settings, without reset rows; Roll Call says so. Update the script (see [Setting up, once](#setting-up-once)) to choose any exam.
- Students of the class who started the exam on other days are shown as dates; press one to go to that day.

## Moving a student to another computer

1. Press **Pause** on the student's row. Their clock stops. If their computer still works, wait until the row says **answers saved**.
2. On the new computer, the student opens the exam page and types their student number, checks the headset and types the PIN. The exam opens there, still paused, with the same version, all their answers and the same time left. (If the student does this before you press Pause, that page waits and continues by itself once you pause.)
3. The row now shows **PCs 2**. Press **Resume**. The old computer's page closes the exam by itself.

A reload on the same computer needs no PIN: the exam reopens with the answers (including any not yet sent), and the reload is recorded as leaving the page.

**One exam per student.** After the exam is submitted, signing in again with the same student number (on any computer) only says *Already submitted: it cannot be opened again*. The score is not shown again, so nobody else can see it with the student's number and the PIN. Only the teacher can let the student continue: **Reopen** on the teacher page. Opening an exam that is still running on another computer waits until the teacher presses **Pause** (see above).

## Setting up, once

You need about 15 minutes. Use the Google account that should own the results.

1. Make a new Google Sheet, for example **Final exam**.
2. **Extensions > Apps Script.** Delete what is in `Code.gs` and paste the whole of [`final-exam.gs`](final-exam.gs). Save.
3. In the toolbar, choose the function **setup** and press **Run**. Allow access when Google asks (the script needs this spreadsheet, and to read the exam's answer file from the website). The Sheet now has the tabs **Settings**, **Roster** and **Attempts**.
4. In **Settings**, fill in at least **Teacher passphrase** (a long phrase students cannot guess). To try the demo, also see below.
5. **Deploy > New deployment.** Select type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy, and copy the **Web app URL** (it ends in `/exec`).
6. Paste that URL into [`config.js`](config.js), between the quotes after `api:`, and publish it (commit and push). GitHub Pages may take a few minutes to show the change.
7. Open the teacher page, type the passphrase, and check that the box says **Exam key OK**.

Updating the script later (for example after a change to `final-exam.gs`): paste the new code, save, then **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**. The URL stays the same.

### Settings tab

| Setting | Meaning |
|---|---|
| PIN | The PIN students type. Set it with **New PIN** on the teacher page. Blank = closed: nobody can start or move computers; students already in the exam carry on. |
| Exam | Which exam: a folder name under `final/exams/` (the demo is `demo`). |
| Exam key | The key printed when the exam was built. Keep it private. |
| Exam key &lt;exam&gt; | (Rows added by the server, or by hand.) The key of an earlier exam, e.g. `Exam key mock-44201`, so that the teacher pages can still show its paper and answers. Keep them private. |
| Minutes | Exam length. Blank = the length in the exam itself (30 in the demo). Changing it changes everyone's time. |
| Departures allowed | Leaving the page this many times submits automatically. Default 3. 0 = record only. |
| Versions | Which versions to hand out, e.g. `A,B`. Blank = all. |
| Teacher passphrase | Opens the teacher page. 10 wrong tries lock it for 10 minutes. |
| Site | Where the exam files are. Leave it. |

Changes reach the pages within about half a minute.

### Roster tab (optional)

Columns: **Class**, **Student no.**, **Name**, one student per row (paste from your class lists). When the roster has students, only they can start, with these names and classes. When it is empty, anyone with the PIN can start and types their own name.

### Attempts tab

One row per student: version, status, score, section scores, start and submit times, time used, computers used, events (started, paused, moved, resumed, submitted and why), question results (`1 ✓, 2 ✗, 6-7 1/2, ...`), departures and their log, the answers, and the activity record (column 28, **Activity**, added by itself the first time a record comes; see [Activity record and exam analysis](#activity-record-and-exam-analysis)). Some internal columns are hidden. **Do not sort, delete or move rows during an exam** (use a filter view or a copy of the tab). A reset keeps the old row, renamed `demo (reset ...)`.

## Trying the demo

The demo reuses the reading and listening quizzes of Weeks 12 to 14: each of the four versions has one reading quiz (questions 1 to 10) and one listening quiz (11 to 20), 30 minutes in all.

In **Settings**: Exam `demo`, Exam key

```
b832ff34f81f7d5612eacb08d96f86e2d5dd70102618c8fba664dbf3a3174b71
```

This key is public: the demo answers are already in the quiz pages. Never use it for a real exam (building a new exam makes a new key).

Then on the teacher page press **New PIN**, open the student page in another browser (or a private window), and try it, including Pause, moving to another browser and Resume.

## Putting in the real exam

The exam is written as one JSON file. [`tools/demo/exam.json`](tools/demo/exam.json) is a complete example; copy it and change it. Then build it:

```
node final/tools/build.mjs path/to/exam.json
```

This writes `final/exams/<exam>/` and prints a new **Exam key**. Put the exam name and the key in the Settings tab, and publish the new folder (commit and push). Keep `exam.json` and the key private (not in the repository); the published files are encrypted.

To rebuild after a correction, pass the same key so that the Settings stay valid:

```
node final/tools/build.mjs path/to/exam.json --key <the Exam key>
```

If the source is lost, it can be recovered from the published files with the key:

```
node final/tools/build.mjs --unpack final/exams/<exam> --key <the Exam key> --to <folder>
```

Do not rebuild an exam while students are taking it.

### The source format

```json
{
  "exam": "final-2026",
  "title": "Final Exam",
  "minutes": 60,
  "versions": {
    "A": { "sections": [ { "title": "Reading", "parts": [ ... ] }, { "title": "Listening", "parts": [ ... ] } ] },
    "B": { ... }, "C": { ... }, "D": { ... }
  }
}
```

- `exam`: the folder name, lower-case letters, digits and hyphens.
- `sequence` (optional): `true` to give the exam one part at a time, in order (each passage, then each recording). Students can go back to any part they have reached, but cannot open a later one before pressing **Done** (until 23 December 2026 a finished part could not be opened again). The lock is in the student page, as are the other exam rules (full screen, leaving the page).
- `versions`: one entry per version, named with capital letters (A, B, C, D). Each version has its own `sections`.
- A **section** is a tab: `title`, optional `kind` (`reading` or `listening`; a title containing "listen" means listening), optional `intro` (HTML), and `parts`.
- A **part**: optional `label` (e.g. "Passage") and `title`; for reading, `text` (the passage, HTML); for listening, `audio` (`{ "src": "path/to/file.mp3", "label": "Recording 1" }`, path relative to the JSON file; mp3, m4a, aac, ogg, wav or webm). Then `groups`.
- A **group** of questions: optional `h` (heading, e.g. "Questions 1–6"), `ins` (instructions, HTML), `guide` (`TF`, `TFNG` or `YNG` for the usual explanation box, or your own HTML), `list` (for `sel` questions: `[["i", "First heading"], ["ii", "Second heading"]]`), `words` (a word box for `box` questions), and `qs`, the questions. When a student chooses the same word (`box`) or the same item of the list (`sel`) for two or more questions of a group, a note under each of them says so, e.g. *You also chose **light** for question 5.* The answers stay as they are. There is no note when the group's `ins` or `h` says that an answer can be used *more than once*.
- Pictures: `<img src="picture.png">` in any text is put inside the encrypted paper.

Each **question** has `n` (its number; a range like `"6–7"` for a choose-two question), `t` (its type) and the answer:

| `t` | What the student does | Fields |
|---|---|---|
| `mcq` | chooses one option | `q`, `o` (2 to 10 options), `a` (letter, e.g. `"B"`) |
| `tf` | TRUE / FALSE | `q`, `a` (`"TRUE"` or `"FALSE"`) |
| `tfng` | TRUE / FALSE / NOT GIVEN | `q`, `a` |
| `yng` | YES / NO / NOT GIVEN | `q`, `a` |
| `multi` | chooses several letters | `q`, `o`, `a` (list of letters); with `pick: 2`, "choose TWO": one mark per correct letter; without `pick`, "choose all": all or nothing |
| `sel` | picks from a dropdown (headings, matching) | `q`, `a` (a key of the group's `list`, or of the question's own `list`) |
| `box` | picks a word from the word box | `pre`, `post` (text before and after the blank) or `q`, `a` (one of the `words`) |
| `gap` | types the answer | `pre`, `post` or `q`, `acc` (accepted answers), optional `lim` (word limit) |

Optional on any question: `marks` (default 1), `ex` (an explanation, kept only in the encrypted source).

Typed answers are compared without regard to capitals, accents, punctuation, extra spaces, curly or straight apostrophes, or a leading "the", "a" or "an". The word limit counts every word typed, as in the quizzes: "the stylists" is two words.

## How it works, and what it protects

- `index.html` and `exam.js`: the student page. `../teacher.html`: the teacher page. `../preview.html`: the preview page. `../assets/papers.js`: the paper viewer both use. `config.js`: the server address. `final-exam.gs`: the server (Apps Script). `tools/build.mjs`: builds an exam. `exams/<name>/`: the built exams.
- The clock and the answers live on the server, which is what makes pausing and moving computers possible.
- The papers are encrypted (AES-256-GCM). The server gives a student the key to their own version only, after the PIN. Before the PIN, nobody can read the questions, even from the website's files.
- The correct answers never reach the students' computers: the server marks the exam. The answer file on the website holds only keyed hashes of the answers, useless without the Exam key.
- Copying, pasting, the right-click menu and printing are blocked (`../assets/no-copy.js`), as in the quizzes. A web page cannot stop photos of the screen.
- The recordings can be played as often as the student wants, as in the quizzes.
- Google limits how many requests one script handles at the same moment (about 30 for one account). Each page talks to the server every 15 seconds for well under a second, so a few classes at once are fine; if a request fails, the page tries again and keeps the answers on the computer meanwhile.

## Tests

The server runs on stand-ins for the Google services, so everything can be tested without a Google account:

```
node final/tools/test/api.mjs          # the server: marking, PIN, pause and move, time, reopen, reset, roster, activity records
node final/tools/test/e2e.mjs          # the pages in Chromium (needs Playwright): the whole flow above, the activity record and the analysis
node final/tools/test/preview.mjs      # the preview page in Chromium: every quiz page, students' answers, exam papers
node final/tools/test/teacher-papers.mjs   # the teacher page's Quizzes and exams tab in Chromium: the linked quizzes and exams, keys
node final/tools/test/analysis.mjs     # the measures the exam analysis derives from the record (answer changes, listening preview, paragraph in view)
node final/tools/test/rollcall.mjs     # Roll Call's Final exam link in Chromium: matching, marking present, the report and CSV, records taken again, older servers
```

The tests build the demo and a small exam with every question type into a temporary folder, with test keys.
