const DEFAULT_APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbz4cgiqO_mONIptb4heAvClyt6DBHVDWW98A0bPPBVoHtZy5nwD5SfJgqD8cH23urL9/exec";

async function verifySig(id, sig, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(id));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return sig && expected && sig.toLowerCase() === expected.toLowerCase();
}

function htmlPage(title, message, isSuccess = true) {
  const color = isSuccess ? "#15803d" : "#b91c1c";
  return new Response(
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #fff; border-radius: 12px; padding: 32px; max-width: 460px; width: 100%; box-shadow: 0 4px 20px rgba(0,0,0,0.08); text-align: center; }
    h1 { color: ${color}; font-size: 1.4rem; margin: 0 0 12px; }
    p { color: #475569; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`,
    {
      status: isSuccess ? 200 : 400,
      headers: { "Content-Type": "text/html; charset=utf-8" }
    }
  );
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const sig = url.searchParams.get("sig") || "";

  if (!id || !sig || !env.APPROVE_SECRET || !env.QUARANTINE_LEADS) {
    return htmlPage("Invalid Link", "Missing or invalid approval parameters.", false);
  }

  const valid = await verifySig(id, sig, env.APPROVE_SECRET);
  if (!valid) {
    return htmlPage("Unauthorized", "This approval link signature is invalid.", false);
  }

  const kvKey = `quarantine-${id}`;
  const stored = await env.QUARANTINE_LEADS.get(kvKey);
  if (!stored) {
    return htmlPage(
      "Already Processed or Expired",
      "This quarantined lead was already approved or expired after 7 days.",
      false
    );
  }

  const leadPayload = JSON.parse(stored);
  const appsScriptUrl = env.APPS_SCRIPT_WEBHOOK || DEFAULT_APPS_SCRIPT_URL;

  const res = await fetch(appsScriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(leadPayload)
  });

  if (!res.ok) {
    return htmlPage("Forward Failed", "Google Apps Script returned an error. Please try again.", false);
  }

  await env.QUARANTINE_LEADS.delete(kvKey);

  const name = (leadPayload.name || leadPayload["name-1"] || "This lead").trim();
  return htmlPage(
    "Lead Approved & Sent",
    `${name} has been forwarded to Greg's Mobile Dent Repair (Google Sheet, Drive, and Email Alert).`,
    true
  );
}
