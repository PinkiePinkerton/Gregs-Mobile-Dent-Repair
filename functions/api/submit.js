const DEFAULT_APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbz4cgiqO_mONIptb4heAvClyt6DBHVDWW98A0bPPBVoHtZy5nwD5SfJgqD8cH23urL9/exec";
const DEFAULT_MAKE_WEBHOOK_URL =
  "https://hook.us1.make.com/sxu9gmcplvynend1ca4aec8h53pyamhj";

async function signId(id, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(id));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function classifyLead(leadPayload, apiKey) {
  const description = (leadPayload.description || leadPayload["textarea-1"] || "").trim();
  const vehicle = (leadPayload.vehicle || leadPayload["text-1"] || "").trim();
  const combined = [vehicle ? `Vehicle: ${vehicle}` : "", description].filter(Boolean).join("\n");

  if (!combined || !apiKey) {
    return { verdict: "REAL_LEAD", reason: "No message text to flag" };
  }

  const prompt = [
    "Classify this website mobile dent repair estimate submission as REAL_LEAD or SPAM.",
    "SPAM = B2B sales pitch, business loans/MCA/funding/backing, partnerships or synergy,",
    "AI voice receptionist or chatbot sales pitch, SEO/marketing/lead generation/web design pitch,",
    "or asking who the right person is to talk to about a business offer.",
    "REAL_LEAD = vehicle owner, fleet manager, dealership, or driver asking about dent repair,",
    "hail damage, door dings, bumper dents, creases, pricing, or scheduling a mobile estimate.",
    "When in doubt, ALWAYS output REAL_LEAD.",
    'Reply ONLY with JSON: {"verdict": "REAL_LEAD" or "SPAM", "reason": "short 1-sentence reason"}.',
    "",
    `Name: ${leadPayload.name || leadPayload["name-1"] || ""}`,
    `Email: ${leadPayload.email || leadPayload["email-1"] || ""}`,
    `Submission:\n${combined}`
  ].join("\n");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 }
        })
      }
    );

    if (!res.ok) {
      return { verdict: "REAL_LEAD", reason: "Classifier API fallback" };
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText);
    if (parsed?.verdict === "SPAM") {
      return {
        verdict: "SPAM",
        reason: parsed.reason || "Flagged as B2B or sales pitch spam"
      };
    }
    return { verdict: "REAL_LEAD", reason: parsed?.reason || "Customer estimate inquiry" };
  } catch {
    return { verdict: "REAL_LEAD", reason: "Classifier fallback" };
  }
}

function buildQuarantineEmailHtml(leadPayload, reason, approveUrl) {
  const name = escapeHtml(leadPayload.name || leadPayload["name-1"] || "Unknown");
  const email = escapeHtml(leadPayload.email || leadPayload["email-1"] || "Not provided");
  const phone = escapeHtml(leadPayload.phone || leadPayload["phone-1"] || "Not provided");
  const vehicle = escapeHtml(leadPayload.vehicle || leadPayload["text-1"] || "Not provided");
  const desc = escapeHtml(leadPayload.description || leadPayload["textarea-1"] || "").replace(/\n/g, "<br>");
  const safeReason = escapeHtml(reason);

  return `
  <div style="font-family: system-ui, -apple-system, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a;">
    <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 18px 20px; margin-bottom: 18px;">
      <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #b91c1c;">
        Quarantined Lead: Greg's Mobile Dent Repair
      </div>
      <h2 style="margin: 6px 0 8px; font-size: 18px; color: #7f1d1d;">Paused Before Google Sheet &amp; Client Alert</h2>
      <p style="margin: 0; font-size: 14px; color: #7f1d1d;"><strong>AI Reason:</strong> ${safeReason}</p>
    </div>
    <table style="width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 20px;">
      <tr><td style="padding: 6px 0; color: #64748b; width: 110px;">Name</td><td style="padding: 6px 0; font-weight: 600;">${name}</td></tr>
      <tr><td style="padding: 6px 0; color: #64748b;">Phone</td><td style="padding: 6px 0;">${phone}</td></tr>
      <tr><td style="padding: 6px 0; color: #64748b;">Email</td><td style="padding: 6px 0;">${email}</td></tr>
      <tr><td style="padding: 6px 0; color: #64748b;">Vehicle</td><td style="padding: 6px 0;">${vehicle}</td></tr>
      <tr><td style="padding: 6px 0; color: #64748b; vertical-align: top;">Details</td><td style="padding: 6px 0;">${desc}</td></tr>
    </table>
    <div style="text-align: center; margin: 24px 0;">
      <a href="${approveUrl}" style="display: inline-block; background: #15803d; color: #ffffff; text-decoration: none; font-weight: 700; padding: 14px 26px; border-radius: 8px; font-size: 15px;">
        Approve &amp; Send Lead Through
      </a>
    </div>
    <p style="font-size: 12px; color: #64748b; text-align: center;">
      If this is real spam, ignore this email. It will expire automatically in 7 days.
    </p>
  </div>`;
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const leadPayload = await request.json();
    const classification = await classifyLead(leadPayload, env.GEMINI_API_KEY);
    const makeWebhook = env.MAKE_WEBHOOK_URL || DEFAULT_MAKE_WEBHOOK_URL;
    const appsScriptUrl = env.APPS_SCRIPT_WEBHOOK || DEFAULT_APPS_SCRIPT_URL;

    if (classification.verdict === "SPAM" && env.QUARANTINE_LEADS && env.APPROVE_SECRET) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const kvKey = `quarantine-${id}`;

      await env.QUARANTINE_LEADS.put(kvKey, JSON.stringify(leadPayload), {
        expirationTtl: 604800
      });

      const sig = await signId(id, env.APPROVE_SECRET);
      const origin = new URL(request.url).origin;
      const approveUrl = `${origin}/api/approve-lead?id=${encodeURIComponent(id)}&sig=${encodeURIComponent(sig)}`;

      const customerName = leadPayload.name || leadPayload["name-1"] || "Unknown";
      const vehicle = leadPayload.vehicle || leadPayload["text-1"] || "No vehicle";

      await fetch(makeWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spam_status: "SPAM",
          spam_reason: classification.reason,
          approve_url: approveUrl,
          subject: `[SPAM QUARANTINE] Greg's Dent Lead: ${customerName} (${vehicle})`,
          htmlBody: buildQuarantineEmailHtml(leadPayload, classification.reason, approveUrl),
          html: buildQuarantineEmailHtml(leadPayload, classification.reason, approveUrl)
        })
      });

      return new Response(JSON.stringify({ ok: true, status: "quarantined" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    const upstreamRes = await fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(leadPayload)
    });

    if (!upstreamRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: "Upstream forward failed" }), {
        status: 502,
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ ok: true, status: "forwarded" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err.message || "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }
}
