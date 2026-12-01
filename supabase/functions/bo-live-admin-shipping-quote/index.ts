const preview = "https://beautifullyoffbeat-com.pages.dev";
const headers = {
  "Access-Control-Allow-Origin": preview,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body, status = 200) => Response.json(body, { status, headers });

function dimensions(row, prefix = "") {
  return ["length", "width", "height"].map(axis => Number(row[prefix + axis + "_in"]));
}

function chooseBox(products, boxes, cart) {
  const units = products.flatMap(product => Array.from({ length: cart[product.id] }, () => ({
    size: dimensions(product),
    weight: Number(product.weight_oz),
  })));
  if (units.some(unit => [...unit.size, unit.weight].some(value => !Number.isFinite(value) || value <= 0))) {
    return null;
  }
  const productWeight = units.reduce((total, unit) => total + unit.weight, 0);
  return boxes.map(box => ({ inside: dimensions(box), outside: dimensions(box, "outside_"), weight: productWeight + Number(box.weight_oz) }))
    .filter(box => box.outside.every((value, axis) => value >= box.inside[axis] && box.inside[axis] > 0) &&
      box.weight > productWeight && box.weight <= 1120 &&
      Math.max(...box.outside) + 2 * (box.outside.reduce((a, b) => a + b) - Math.max(...box.outside)) <= 130)
    .sort((a, b) => a.outside.reduce((x, y) => x * y) - b.outside.reduce((x, y) => x * y) || a.weight - b.weight)
    .find(box => [0, 1, 2].some(stackAxis => {
      // Pack in a straight stack along any box axis. Rotate each item to minimize its depth.
      const footprint = box.inside.filter((_, axis) => axis !== stackAxis).sort((a, b) => a - b);
      const depth = units.reduce((total, unit) => total + Math.min(...unit.size.filter((_, axis) => {
        const face = unit.size.filter((_, faceAxis) => faceAxis !== axis).sort((a, b) => a - b);
        return face.every((value, index) => value <= footprint[index]);
      })), 0);
      return depth <= box.inside[stackAxis] + 0.000001;
    }));
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply({ error: "Use POST." }, 405);
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: "Invalid quote request." }, 400);
    const decoder = new TextDecoder();
    let raw = "", bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 4096) {
        await reader.cancel();
        return reply({ error: "Cart is too large." }, 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    let body;
    try { body = JSON.parse(raw + decoder.decode()); } catch { return reply({ error: "Invalid quote request." }, 400); }
    const cart = body?.cart;
    const zip = body?.zip;
    
    if (!cart || typeof cart !== "object" || Array.isArray(cart) ||
      (typeof zip !== "string" || !/^\d{5}$/.test(zip))) {
      return reply({ error: "Enter a five-digit U.S. ZIP code for shipping." }, 400);
    }
    const entries = Object.entries(cart);
    if (!entries.length || entries.length > 25 || entries.some(([id, quantity]) =>
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
      typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) ||
      entries.reduce((total, [, quantity]) => total + Number(quantity), 0) > 50) {
      return reply({ error: "Adjust the cart to between 1 and 50 items." }, 400);
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const base = Deno.env.get("SUPABASE_URL");
    async function db(path, method = "GET", body?: unknown) {
      const response = await fetch(base + "/rest/v1/" + path, {
        method,
        headers: { apikey: serviceKey!, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error("Shipping database request failed");
      if (method !== "PATCH") return response.json();
    }
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return reply({ error: "Administrator sign-in required." }, 401);
    const auth = await fetch(base + "/auth/v1/user", {
      headers: { apikey: serviceKey!, Authorization: authorization }, signal: AbortSignal.timeout(5000),
    });
    if (!auth.ok) return reply({ error: "Administrator sign-in required." }, 401);
    const { id } = await auth.json();
    const admins = await db("bo_admin_users?select=user_id&user_id=eq." + encodeURIComponent(id));
    if (admins.length !== 1) return reply({ error: "Administrator access required." }, 403);

    const ids = entries.map(([id]) => id).join(",");
    const products = await db("bo_products?select=id,stock,price,weight_oz,length_in,width_in,height_in&published=is.true&id=in.(" + ids + ")");
    if (products.length !== entries.length || products.some(p => cart[p.id] > p.stock || !Number.isFinite(Number(p.price)) || Number(p.price) <= 0)) {
      return reply({ error: "A product or quantity is unavailable. Update your cart." }, 409);
    }
    const subtotalCents = products.reduce((sum, p) => sum + Math.round(Number(p.price) * 100) * cart[p.id], 0);

    const boxes = await db("bo_shipping_boxes?select=weight_oz,length_in,width_in,height_in,outside_length_in,outside_width_in,outside_height_in");
    const box = chooseBox(products, boxes, cart);
    if (!box) return reply({ error: "Shipping is unavailable for this cart. Try a smaller cart." }, 422);
    const token = Deno.env.get("BO_SHIPPO_LIVE_TOKEN");
    const origin = Deno.env.get("BO_SHIPPING_ORIGIN_ZIP")?.trim();
    if (!token?.startsWith("shippo_live_") || !origin || !/^\d{5}$/.test(origin)) {
      return reply({ error: "Live shipping is temporarily unavailable." }, 503);
    }
    const [length, width, height] = box.outside;
    const weight = Math.ceil(box.weight * 100 - 0.000001) / 100;
    const key = ["live", origin, zip, length, width, height, weight].join("-");
    const claim = await db("rpc/bo_claim_shipping_quote", "POST", { p_key: key });
    if (claim.status === "cached") return reply({ subtotalCents, rates: claim.rates, sandbox: false });
    if (claim.status !== "claimed") return reply({ error: claim.status === "pending" ? "A quote is in progress. Try again in a moment." : "Shipping requests are temporarily limited. Try again later." }, 429);

    const response = await fetch("https://api.goshippo.com/shipments/", {
      method: "POST",
      headers: { Authorization: "ShippoToken " + token, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        address_from: { zip: origin, country: "US" },
        address_to: { zip, country: "US" },
        parcels: [{ length: String(length), width: String(width), height: String(height), weight: String(weight), distance_unit: "in", mass_unit: "oz" }],
        async: false,
      }),
    });
    if (!response.ok) {
      console.warn("Shippo live shipment rejected", response.status);
      return reply({ error: "Shippo could not quote this shipment. Check the ZIP code or try again later." }, 502);
    }
    const shipment = await response.json();
    const serviceNames = { usps_ground_advantage: "USPS Ground Advantage", usps_priority: "USPS Priority Mail" };
    const options = new Map();
    for (const rate of shipment.rates ?? []) {
      const serviceToken = rate.servicelevel?.token;
      const service = serviceNames[serviceToken];
      const amountCents = Math.round(Number(rate.amount) * 100);
      if (rate.provider !== "USPS" || rate.currency !== "USD" || !Object.hasOwn(serviceNames, serviceToken) ||
        !Number.isSafeInteger(amountCents) || amountCents <= 0) continue;
      if (!options.has(serviceToken) || amountCents < options.get(serviceToken).amountCents) {
        options.set(serviceToken, { service, amountCents });
      }
    }
    const rates = [...options.values()].sort((a, b) => a.amountCents - b.amountCents);
    await db("bo_shipping_quote_cache?quote_key=eq." + key, "PATCH", {
      rates, expires_at: new Date(Date.now() + (rates.length ? 900000 : 60000)).toISOString(),
    });
    return reply({ subtotalCents, rates, sandbox: false });
  } catch {
    console.error("Beautifully Offbeat shipping request failed");
    return reply({ error: "Shipping is temporarily unavailable. Try again later." }, 503);
  }
});