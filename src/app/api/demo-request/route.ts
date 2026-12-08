import { createHash } from "node:crypto";
import { z } from "zod";

const recipient = "hello@asksocial.ai";
const maxBodyBytes = 12_000;
const rateWindow = 10 * 60_000;
const recentRequests = new Map<string, { count: number; expires: number }>();

const demoRequest = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).email(),
  company: z.string().trim().min(1).max(150),
  message: z.string().trim().max(2000),
  website: z.string().max(200).optional(),
}).strict();

function limitReached(key: string) {
  const now = Date.now();
  const current = recentRequests.get(key);
  if (current && current.expires > now) {
    current.count += 1;
    return current.count > 5;
  }
  if (recentRequests.size >= 1000) {
    for (const [address, entry] of recentRequests) {
      if (entry.expires <= now) recentRequests.delete(address);
    }
    if (recentRequests.size >= 1000) return true;
  }
  recentRequests.set(key, { count: 1, expires: now + rateWindow });
  return false;
}

export async function POST(request: Request) {
  const requestUrl = new URL(request.url);
  if (request.headers.get("origin") !== requestUrl.origin) {
    return Response.json({ error: "Open the form from the AskSocial homepage." }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return Response.json({ error: "Submit the form from the AskSocial homepage." }, { status: 415 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.ASKSOCIAL_DEMO_FROM_EMAIL || process.env.PV_SPONSOR_FROM_EMAIL || "AskSocial <hello@asksocial.ai>";
  if (!apiKey) {
    return Response.json({ error: "The form is temporarily unavailable. You can email your request below." }, { status: 503 });
  }

  if (Number(request.headers.get("content-length")) > maxBodyBytes) {
    return Response.json({ error: "Please shorten your request and try again." }, { status: 413 });
  }

  let input: unknown;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) > maxBodyBytes) {
      return Response.json({ error: "Please shorten your request and try again." }, { status: 413 });
    }
    input = JSON.parse(body);
  } catch {
    return Response.json({ error: "Check your details and try again." }, { status: 400 });
  }

  const result = demoRequest.safeParse(input);
  if (!result.success) {
    return Response.json({ error: "Enter your name, email, and organization. The message can be up to 2,000 characters." }, { status: 400 });
  }

  const { name, email, company, message, website } = result.data;
  if (website) return Response.json({ ok: true });

  const clientIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim();
  if (limitReached(clientIp || email.toLowerCase())) {
    return Response.json({ error: "Too many requests. Try again in a few minutes or email us below." }, {
      status: 429, headers: { "Retry-After": String(rateWindow / 1000) },
    });
  }

  const text = `Name: ${name}\nEmail: ${email}\nOrganization: ${company}\n\n${message || "No additional details."}`;
  const idempotencyKey = createHash("sha256").update(text).digest("hex");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `asksocial-demo-${idempotencyKey}`,
      },
      body: JSON.stringify({ from, to: [recipient], reply_to: email, subject: "AskSocial demo request", text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return Response.json({ ok: true });
    console.error("AskSocial demo email rejected", { status: response.status });
  } catch {
    console.error("AskSocial demo email request failed");
  }

  return Response.json({ error: "We couldn’t confirm your request. Try again or email us below." }, { status: 502 });
}
