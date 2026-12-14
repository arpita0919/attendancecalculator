# Aero Attendance

A Frutiger Aero–styled student attendance calculator (Next.js App Router + TypeScript + Tailwind CSS 4).

**Live:** [attendancecalculator-six.vercel.app](https://attendancecalculator-six.vercel.app)

It reads a screenshot or photo of your **timetable** and your **ERP attendance page** — entirely in your browser,
with no account, API key or server — lets you fix anything it misread, and then tells you:

- how many lectures you need (and on which calendar date you'll be back at target),
- a day-by-day **recovery checklist** that walks your real timetable forward (skipping Sundays, optional Saturdays and your holidays),
- **safe bunk days**, the **safest individual lectures to skip**, and a live **what-if simulator**.

Everything is stored in `localStorage`; use **Export** / **Import** (on the Dashboard or Upload & Sync) to back up
your timetable, attendance, settings and streak as a JSON file. The app is fully static (no API routes).

## Screenshots

The Dashboard with the built-in sample semester, by day and by night (the sun/moon orb in the taskbar tray switches).

![Dashboard in day mode: Bliss sky, glass windows, Winamp overall meter and subject cards](docs/screenshots/dashboard-light.webp)

![Dashboard in night mode: navy starry sky, smoky glass, gunmetal Winamp with green LCD](docs/screenshots/dashboard-dark.webp)

## Run it

Needs Node.js 20.9 or newer.

```bash
npm install
npm run dev
```

No screenshot handy? Use **Load sample data** or **Enter data by hand**.

## Scanning images (free, on-device)

Both upload cards run [Tesseract.js](https://github.com/naptha/tesseract.js) in a Web Worker. Images are never uploaded.

1. **Clean-up** — `lib/image.ts › prepareForOcr` downscales to ~2000 px wide; `lib/ocrImage.ts` greyscales,
   applies an adaptive threshold (handles shadows, and white text on dark header bars), and erases table rules,
   which otherwise stop Tesseract reading ruled grids. It also builds a **grid probe** from the pixels: where the
   vertical/horizontal rules are, each cell's fill colour, and diagonal lines.
2. **OCR** — `lib/ocr.ts` dynamically imports `tesseract.js` the first time a scan starts and reports progress.
   The worker, WASM core and English model are served from `public/tesseract/`, copied from `node_modules` by
   `scripts/copy-tesseract-assets.mjs` (runs before `dev` and `build`; git-ignored), so no CDN is contacted.
   Timetables use sparse-text segmentation (isolated words in a grid); ERP tables use single-block.
3. **Parsing** — pure, unit-tested functions place words by their bounding boxes rather than reading lines:
   - `lib/timetableOcr.ts`: columns from the header (period numbers with the times under them, or time ranges;
     a missing period is re-inserted and its time inferred from its neighbours), rows from the day labels' positions
     (unreadable labels inferred from the row rhythm). Multi-line cells become text blocks; "(Lab)" blocks spanning
     2–3 periods become one weighted class (the probe confirms the span: no rule between periods, same colour);
     diagonally split cells are flagged with both subjects; shaded cells with no readable text are flagged.
     Also handles days-as-columns and list layouts.
   - `lib/erpOcr.ts`: finds the #, Study Period, Course Name, Group Name, Teacher Name, Lecture Attended,
     Lecture Delivered, Percentage columns by their headings and the empty gutters between them; joins wrapped
     course names; skips N/A and totals rows; checks attended ≤ delivered and that the percentage matches
     within 1 point, suggesting the likely misread digit when it doesn't.
   - `lib/ocrLayout.ts`: shared geometry (deskew, lines, cells).
4. **Colour-coded grids** (aSc Timetables exports and similar) take a cell-by-cell path instead
   (`lib/timetableScan.ts`), falling back to the steps above when no ruled grid is found (e.g. tilted photos):
   - `lib/gridDetect.ts` finds the table's horizontal/vertical lines from the rule maps; a line missing inside a
     row means a merged block (a lab over 2–3 periods). Rows map to days, columns to periods (times read from the
     header row; days across the top are supported too).
   - `lib/gridColour.ts` samples each cell's fill (text ignored), detects two-colour split cells (diagonal,
     horizontal or vertical divider) and clusters cells by colour.
   - `lib/cellImage.ts` crops each cell (or each half of a split cell), upscales 3×, greyscales, applies an Otsu
     threshold and cuts out the subject's text line; `lib/gridScan.ts` reads it with Tesseract's single-line mode
     (re-reading at 1× when confidence is low).
   - `lib/subjectSnap.ts` restricts reads to A–Z ( ) - after OCR (Tesseract's own whitelist drops spaces and
     zeroes its confidence) and snaps them to the closest known subject code by edit distance.
   - `lib/colourGrid.ts` groups cells by colour with a voted OCR guess. The user answers "Which subject is this
     colour?" once per colour; every cell is filled from that, adjacent same-colour cells become one
     multi-period class, and the result opens in the editable review grid.
5. **Review** — nothing is saved until you press Save. The timetable opens as an editable day × period grid;
   the ERP table as an editable list where each course is fuzzy-matched to an existing subject
   ("Structured Programming Concepts" → "SPC"); unsure matches must be confirmed. Saving goes through the existing
   store (`replaceData` for the timetable, `setSubjects` for attendance counts).

```bash
npm test          # vitest: parsers (fixtures are real Tesseract output), grid detection, colour clustering, snapping
npm run typecheck
npm run lint
```

## Artwork

The UI is skinned with the images in `reference/` (the Bliss wallpaper and two sticker-collage sheets; kept locally, not committed).
`scripts/slice-reference.py` cuts every sticker/widget into its own transparent PNG under
`public/reference/elements/` (stickers, icons and decorative pictures; the Win98 window chrome — title bars,
menus, tabs and buttons — is real HTML/CSS). Re-run it after changing the sheets:

```bash
python3 scripts/slice-reference.py reference public/reference
```

`lib/assets.ts` lists every element with its size and whether it is pixel art (`image-rendering: pixelated`) or glossy (smooth).

## Formulas

With `A` attended, `T` conducted and `P` the target as a decimal (lab slots count `lectureWeight` lectures):

- lectures needed: `x = max(0, ceil((P·T − A) / (1 − P)))`
- safe skips: `y = max(0, floor((A − P·T) / P))`

## Layout

| Path | What |
| --- | --- |
| `lib/attendance.ts` | formulas, calendar walk, recovery planner, skip advisor, simulator, fuzzy subject matching |
| `lib/store.tsx` | `localStorage` store, JSON import/export with schema validation |
| `lib/types.ts`, `lib/sample.ts` | app state types (timetable slots, subjects, settings); sample and empty states |
| `lib/buddy.ts`, `lib/streak.ts`, `lib/tips.ts` | MSN buddy mood per subject, Present/Absent streak (own `localStorage` key), the cat mascot's tips |
| `lib/sim.tsx` | what-if simulator state (up to 8 weeks ahead) |
| `lib/assets.ts` | generated list of artwork elements (see Artwork) |
| `lib/timetableOcr.ts`, `lib/erpOcr.ts`, `lib/ocrLayout.ts` | pure OCR parsers: timetable grid → draft, ERP table → counts + subject matching, shared geometry |
| `lib/ocrImage.ts`, `lib/image.ts`, `lib/ocr.ts`, `lib/ocrWorker.ts` | image clean-up + grid probe, image loading, lazy Tesseract wrapper (page and single-line readers), worker lifecycle guard so a cancelled scan can't hang |
| `lib/gridDetect.ts`, `lib/gridColour.ts`, `lib/cellImage.ts`, `lib/subjectSnap.ts`, `lib/gridScan.ts`, `lib/colourGrid.ts`, `lib/timetableScan.ts` | colour-coded grid scanning: lines → cells → colours → per-cell OCR → colour groups → grid |
| `components/aero/*` | glass windows, gel buttons, liquid tubes, taskbar + WMP target slider, desktop (bin, cat, eco orb) |
| `components/retro/*` | Help Topics frame, Purrr bunk dialog, Window reset dialog, Winamp meter, Sound Recorder streak |
| `components/views/*` | Dashboard, Upload & Setup (+ manual editor, timetable scan grid, ERP review), Timetable, Recovery Plan, Skip Advisor |
