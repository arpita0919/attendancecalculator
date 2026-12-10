# Aero Attendance

A Frutiger Aero–styled student attendance calculator (Next.js App Router + TypeScript + Tailwind CSS 4).

It reads a screenshot of your **timetable** and your **ERP attendance page** with a vision model, lets you fix
anything it misread, and then tells you:

- how many lectures you need (and on which calendar date you'll be back at target),
- a day-by-day **recovery checklist** that walks your real timetable forward (skipping Sundays, optional Saturdays and your holidays),
- **safe bunk days**, the **safest individual lectures to skip**, and a live **what-if simulator**.

Everything is stored in `localStorage`; use Export / Import JSON on the Upload & Setup screen to back it up.

## Run it

```bash
npm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY to enable screenshot reading
npm run dev
```

No key? Use **Load sample data** or **Enter data by hand**: every feature except screenshot reading works without one.

## Artwork

The UI is skinned with the images in `reference:/` (the Bliss wallpaper and two sticker-collage sheets).
`scripts/slice-reference.py` cuts every sticker/widget into its own transparent PNG under
`public/reference/elements/` (75 elements, plus blanked versions of the Winamp, Sound Recorder and "Window"
dialogs so live text can sit on them). Re-run it after changing the sheets:

```bash
python3 scripts/slice-reference.py "reference:" public/reference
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
| `app/api/parse-image/route.ts` | `POST { type: "timetable" \| "erp_attendance", image (base64), mediaType }` → strict JSON via Claude structured outputs |
| `components/aero/*` | glass windows, gel buttons, liquid tubes, taskbar + WMP target slider, desktop (bin, cat, eco orb) |
| `components/retro/*` | Help Topics frame, Purrr bunk dialog, Window reset dialog, Winamp meter, Sound Recorder streak |
| `components/views/*` | Dashboard, Upload & Setup (+ review modal), Timetable, Recovery Plan, Skip Advisor |
