import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { DAYS, type ParseResult } from "@/lib/types";

/* ───────── request validation ───────── */

const MAX_BASE64_CHARS = 14_000_000; // ≈10 MB image

const RequestSchema = z.object({
  type: z.enum(["timetable", "erp_attendance"]),
  image: z.string().min(100).max(MAX_BASE64_CHARS),
  mediaType: z.enum(["image/png", "image/jpeg", "image/webp"]).default("image/jpeg"),
});

/* ───────── model output schemas ───────── */

const TimetableOut = z.object({
  entries: z.array(
    z.object({
      day: z.enum(DAYS),
      subject: z.string(),
      startTime: z.string().describe("24-hour HH:MM"),
      endTime: z.string().describe("24-hour HH:MM"),
      lectureWeight: z.number().int().describe("1 for a normal lecture; 2 or 3 for multi-hour labs/practicals"),
    }),
  ),
  notes: z.string().nullable().describe("Anything ambiguous the student should double-check, or null"),
});

const ErpOut = z.object({
  subjects: z.array(
    z.object({
      subject: z.string(),
      attended: z.number().int(),
      total: z.number().int(),
      currentPercentage: z.number().nullable(),
    }),
  ),
  notes: z.string().nullable().describe("Anything ambiguous the student should double-check, or null"),
});

const PROMPTS = {
  timetable: `This image is a student's weekly college timetable (a screenshot or a photo).
Extract every recurring class as one entry.

- day: one of Mon, Tue, Wed, Thu, Fri, Sat, Sun.
- subject: the subject's full name as printed. If the grid only shows a code or abbreviation and a legend on the image maps it to a name, use the full name. Drop room numbers, teacher initials and batch labels from the name, but keep "Lab" / "Practical" when the slot is a lab.
- startTime / endTime: 24-hour HH:MM. Infer afternoon times sensibly (a "2:00" slot after a noon break is 14:00).
- lectureWeight: 1 for a normal lecture. For a lab or practical that spans several periods, use the number of periods it covers (usually 2 or 3).

When a merged cell spans several periods, emit one entry covering the whole span. Skip breaks, lunch, library and free periods. If the same subject appears twice in a day, emit both.`,
  erp_attendance: `This image is a screenshot of a college ERP / student portal attendance page.
Extract one row per subject.

- subject: the subject name as printed (prefer the full name over the code if both are shown).
- attended: lectures attended (sometimes labelled "Present", "Attended" or "P").
- total: lectures conducted (sometimes "Delivered", "Held", "Total" or "Conducted").
- currentPercentage: the percentage shown on screen as a number (e.g. 72.5), or null if none is shown.

Ignore summary/total rows. If a value is unreadable, make your best reading and say so in notes.`,
} as const;

const SYSTEM =
  "You read screenshots and photos of student documents and transcribe them into structured data. Transcribe what is actually in the image; never invent subjects or numbers that are not visible.";

/* ───────── handler ───────── */

export async function POST(req: Request) {
  let body: z.infer<typeof RequestSchema>;
  try {
    body = RequestSchema.parse(await req.json());
  } catch (err) {
    const msg = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : "Body must be JSON";
    return Response.json({ error: `Invalid request — ${msg}` }, { status: 400 });
  }

  const client = new Anthropic();
  const model = process.env.VISION_MODEL || "claude-opus-5-5";
  const format = body.type === "timetable" ? betaZodOutputFormat(TimetableOut) : betaZodOutputFormat(ErpOut);

  try {
    const response = await client.beta.messages.parse({
      model,
      max_tokens: 16000,
      output_config: { effort: "medium", format },
      // If a safety classifier declines, retry on the API's default fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: body.mediaType, data: body.image } },
            { type: "text", text: PROMPTS[body.type] },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return Response.json({ error: "The model declined to read this image. Try a clearer screenshot." }, { status: 422 });
    }
    if (response.stop_reason === "max_tokens") {
      return Response.json({ error: "The image had more rows than could be read in one pass. Try cropping it." }, { status: 422 });
    }
    const parsed = response.parsed_output;
    if (!parsed) {
      return Response.json({ error: "Couldn't turn that image into structured data. Try a sharper or tighter crop." }, { status: 422 });
    }

    return Response.json(sanitize(body.type, parsed));
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: "The ANTHROPIC_API_KEY on the server was rejected.", code: "bad_api_key" }, { status: 502 });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return Response.json({ error: "Rate limited by the AI provider — wait a moment and try again." }, { status: 429 });
    }
    if (err instanceof Anthropic.BadRequestError) {
      return Response.json({ error: `The AI provider rejected the request: ${err.message}` }, { status: 400 });
    }
    if (err instanceof Anthropic.APIError) {
      return Response.json({ error: `AI provider error (${err.status ?? "network"}). Please retry.` }, { status: 502 });
    }
    if (err instanceof Anthropic.AnthropicError) {
      // No API key / profile resolved on the server.
      return Response.json(
        {
          error:
            "Image reading isn't configured: set ANTHROPIC_API_KEY in .env.local and restart the dev server. Meanwhile, use “Load sample data” or enter your data by hand.",
          code: "no_api_key",
        },
        { status: 503 },
      );
    }
    console.error("parse-image failed", err);
    return Response.json({ error: "Unexpected server error while reading the image." }, { status: 500 });
  }
}

/* ───────── output clean-up: never trust model numbers blindly ───────── */

const TIME_RE = /^(\d{1,2}):(\d{2})/;

function normTime(t: string): string {
  const m = TIME_RE.exec(t.trim());
  if (!m) return "09:00";
  const h = Math.min(23, Number(m[1]));
  const min = Math.min(59, Number(m[2]));
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function sanitize(type: "timetable" | "erp_attendance", out: unknown): ParseResult {
  if (type === "timetable") {
    const t = out as z.infer<typeof TimetableOut>;
    return {
      type: "timetable",
      entries: t.entries
        .filter((e) => e.subject.trim())
        .map((e) => ({
          day: e.day,
          subject: e.subject.trim(),
          startTime: normTime(e.startTime),
          endTime: normTime(e.endTime),
          lectureWeight: Math.min(6, Math.max(1, Math.round(e.lectureWeight || 1))),
        })),
      notes: t.notes,
    };
  }
  const e = out as z.infer<typeof ErpOut>;
  return {
    type: "erp_attendance",
    subjects: e.subjects
      .filter((s) => s.subject.trim())
      .map((s) => {
        const total = Math.max(0, Math.round(s.total));
        return {
          subject: s.subject.trim(),
          total,
          attended: Math.min(total, Math.max(0, Math.round(s.attended))),
          currentPercentage: s.currentPercentage,
        };
      }),
    notes: e.notes,
  };
}
