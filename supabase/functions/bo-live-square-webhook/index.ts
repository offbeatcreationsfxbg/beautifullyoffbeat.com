const endpoint = "https://stkhsfxtmeeiepxnzgym.supabase.co/functions/v1/bo-live-square-webhook";
const squareApi = "https://connect.squareup.com/v2";
const locationId = Deno.env.get("BO_SQUARE_LIVE_LOCATION_ID");
const encoder = new TextEncoder();

Deno.serve(async request => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = Deno.env.get("BO_SQUARE_LIVE_WEBHOOK_SIGNATURE_KEY");
  const token = Deno.env.get("BO_SQUARE_LIVE_ACCESS_TOKEN");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !token || !service) return new Response(null, { status: 503 });

  const signature = request.headers.get("x-square-hmacsha256-signature");
  if (!signature || !/^[A-Za-z0-9+/]{43}=$/.test(signature)) return new Response(null, { status: 401 });

  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const decoder = new TextDecoder();
    let raw = "";
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 262144) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();

    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
    );
    const verified = await crypto.subtle.verify(
      "HMAC", key, Uint8Array.from(atob(signature), character => character.charCodeAt(0)),
      encoder.encode(endpoint + raw),
    );
    if (!verified) return new Response(null, { status: 401 });

    const event = JSON.parse(raw);
    if (!["payment.created", "payment.updated"].includes(event.type)) return new Response(null, { status: 204 });
    const paymentId = event.data?.object?.payment?.id;
    if (typeof paymentId !== "string" || !/^[A-Za-z0-9_-]{1,192}$/.test(paymentId)) {
      return new Response(null, { status: 400 });
    }

    const square = await fetch(squareApi + "/payments/" + encodeURIComponent(paymentId), {
      headers: { Authorization: "Bearer " + token, "Square-Version": "2026-09-16" },
      signal: AbortSignal.timeout(5000),
    });
    if (!square.ok) return new Response(null, { status: 502 });
    const { payment } = await square.json();
    if (!payment || payment.id !== paymentId || payment.location_id !== locationId ||
        payment.status !== "COMPLETED" || !payment.order_id) {
      return new Response(null, { status: 204 });
    }
    const cents = payment.amount_money?.amount;
    if (payment.amount_money?.currency !== "USD" || !Number.isSafeInteger(cents) || cents <= 0) {
      return new Response(null, { status: 422 });
    }

    const base = Deno.env.get("SUPABASE_URL") + "/rest/v1/";
    const headers = { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json" };
    const params = new URLSearchParams({ square_order_id: "eq." + payment.order_id, select: "total_cents,status" });
    const search = await fetch(base + "bo_live_orders?" + params, { headers, signal: AbortSignal.timeout(5000) });
    if (!search.ok) return new Response(null, { status: 502 });
    const [order] = await search.json();
    if (!order) return new Response(null, { status: 204 });
    if (order.total_cents !== cents || order.status === "canceled") {
      console.warn("Beautifully Offbeat live payment requires reconciliation");
      return new Response(null, { status: 409 });
    }
    const confirmation = await fetch(base + "rpc/bo_confirm_live_order", {
      method: "POST", headers, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ p_square_order_id: payment.order_id, p_payment_id: payment.id, p_total_cents: cents }),
    });
    if (!confirmation.ok || await confirmation.json() !== true) return new Response(null, { status: 502 });
    return new Response(null, { status: 204 });
  } catch {
    console.error("Beautifully Offbeat live webhook processing failed");
    return new Response(null, { status: 500 });
  }
});
