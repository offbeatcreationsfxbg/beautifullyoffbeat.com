import { validateDate } from "../../../checkout/date-validation.mjs";
import { demoCatalog } from "../../../checkout/demo-catalog.mjs";
import catalogSeed from "../../../date-builder-config.json" with { type: "json" };
import mixedItems from "./mixed-fixture.json" with { type: "json" };

const origin = "https://beautifullyoffbeat-com.pages.dev";
const previewOrigin = "https://blind-date-builder.beautifullyoffbeat-com.pages.dev";
const previewCatalog = demoCatalog(catalogSeed);
const locationId = "LWTXH8QE9XYEA";
const project = "https://stkhsfxtmeeiepxnzgym.supabase.co";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

Deno.serve(async request => {
  const fromPreview = request.headers.get("Origin") === previewOrigin;
  const responseHeaders = fromPreview ? { ...headers, "Access-Control-Allow-Origin": previewOrigin } : headers;
  const reply = (body, status = 200) => Response.json(body, { headers: responseHeaders, status });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: responseHeaders });
  if (request.method !== "POST") return reply({ error: "Use POST." }, 405);
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const token = Deno.env.get("BO_SQUARE_SANDBOX_ACCESS_TOKEN");
  if (!service || !token || !Deno.env.get("BO_SQUARE_SANDBOX_WEBHOOK_SIGNATURE_KEY")) {
    return reply({ error: "Sandbox checkout is temporarily unavailable." }, 503);
  }
  const authorization = request.headers.get("Authorization");
  const cleanupToken = request.headers.get("X-BO-Cleanup-Token");
  if (!cleanupToken && !authorization?.startsWith("Bearer ")) return reply({ error: "Sign in to test checkout." }, 401);

  async function db(path, method = "GET", body?: unknown) {
    const response = await fetch(project + "/rest/v1/" + path, {
      method, signal: AbortSignal.timeout(5000),
      headers: { apikey: service!, Authorization: "Bearer " + service, "Content-Type": "application/json", Prefer: "return=representation" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: response.ok, data: await response.json() };
  }
  async function square(path, method = "GET", body?: unknown) {
    const response = await fetch("https://connect.squareupsandbox.com/v2/" + path, {
      method, signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + token, "Square-Version": "2026-09-16", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { ok: response.ok, data: await response.json() };
  }
  const money = amount => ({ amount, currency: "USD" });

  async function provision(order) {
    const result = await square("online-checkout/payment-links", "POST", {
      idempotency_key: order.id,
      order: {
        location_id: locationId,
        reference_id: order.id,
        pricing_options: { auto_apply_taxes: false, auto_apply_discounts: false },
        line_items: order.items.map(item => ({
          name: item.name, quantity: String(item.quantity), base_price_money: money(item.unitCents),
        })),
        service_charges: [{
          name: order.shipping_service,
          amount_money: money(order.shipping_cents),
          calculation_phase: "TOTAL_PHASE",
          taxable: false,
        }],
        taxes: order.tax_basis_points ? [{
          name: "Virginia Sales Tax", type: "ADDITIVE", scope: "ORDER",
          percentage: String(order.tax_basis_points / 100),
        }] : [],
      },
      checkout_options: { ask_for_shipping_address: false },
    });
    const link = result.data.payment_link;
    if (!result.ok || !link?.id || !link.order_id) throw new Error("Square could not create the link");
    const saved = await db("bo_sandbox_orders?id=eq." + order.id + "&status=eq.reserved", "PATCH", {
      square_link_id: link.id, square_order_id: link.order_id,
    });
    if (!saved.ok || saved.data.length !== 1) throw new Error("Could not attach the Square link");
    return { link, squareOrder: result.data.related_resources?.orders?.find(row => row.id === link.order_id) };
  }

  async function expireReservations() {
    const cutoff = encodeURIComponent(new Date().toISOString());
    const expired = await db("bo_sandbox_orders?status=eq.reserved&expires_at=lt." + cutoff + "&order=expires_at&limit=3");
    if (!expired.ok) throw new Error("Could not check expired reservations");
    let released = 0;
    for (const order of expired.data) {
      let linkId = order.square_link_id;
      let orderId = order.square_order_id;
      if (!linkId) {
        // Recover a timed-out link creation using the same Square idempotency key.
        const { link } = await provision(order);
        linkId = link.id;
        orderId = link.order_id;
      }
      const current = await square("orders/" + encodeURIComponent(orderId));
      if (!current.ok) throw new Error("Could not verify Square order state");
      if (current.data.order?.state === "DRAFT") {
        const deleted = await square("online-checkout/payment-links/" + encodeURIComponent(linkId), "DELETE");
        if (!deleted.ok || deleted.data.cancelled_order_id !== orderId) continue;
      }
      const check = await square("orders/" + encodeURIComponent(orderId));
      if (check.ok && check.data.order?.state === "CANCELED" && !check.data.order?.tenders?.length) {
        const canceled = await db("rpc/bo_cancel_sandbox_order", "POST", { p_id: order.id, p_square_order_id: orderId });
        if (!canceled.ok) throw new Error("Could not release canceled stock");
        if (canceled.data === true) released++;
      }
    }
    return released;
  }

  try {
    if (cleanupToken) {
      if (!/^[0-9a-f]{64}$/.test(cleanupToken)) return reply({ error: "Unauthorized." }, 401);
      const check = await db("rpc/bo_verify_sandbox_cleanup_token", "POST", { p_token: cleanupToken });
      if (!check.ok || check.data !== true) return reply({ error: "Unauthorized." }, 401);
      return reply({ released: await expireReservations() });
    }
    const auth = await fetch(project + "/auth/v1/user", {
      headers: { apikey: service, Authorization: authorization! }, signal: AbortSignal.timeout(5000),
    });
    if (!auth.ok) return reply({ error: "Sign in to test checkout." }, 401);
    const { id: userId } = await auth.json();
    const admin = await db("bo_admin_users?select=user_id&user_id=eq." + encodeURIComponent(userId));
    if (!admin.ok || admin.data.length !== 1) return reply({ error: "Administrator access is required." }, 403);

    const reader = request.body?.getReader();
    if (!reader) return reply({ error: "Invalid request." }, 400);
    const decoder = new TextDecoder();
    let size = 0, raw = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) {
        await reader.cancel();
        return reply({ error: "Invalid request." }, 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
    let body;
    try { body = JSON.parse(raw + decoder.decode()); } catch { return reply({ error: "Invalid request." }, 400); }

    if (body?.action === "releaseExpired") return reply({ released: await expireReservations() });
    const { attempt, cart, service: shippingService } = body ?? {};
    if (typeof attempt !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(attempt)) {
      return reply({ error: "Invalid checkout attempt." }, 400);
    }
    if (body.action === "mixedFixture" || body.action === "mixedCart") {
      if (!fromPreview) return reply({ error: "Open the branch preview to run this test." }, 403);
      const builtCart = body.action === "mixedCart";
      const label = builtCart ? "Mixed Cart Sandbox Test" : "Mixed Sandbox Test";
      let items = mixedItems;
      if (builtCart) {
        const products = body.products;
        const dates = body.dates;
        if (!products || typeof products !== "object" || Array.isArray(products) ||
            !Array.isArray(dates) || dates.length < 1 || dates.length > 5) {
          return reply({ error: "Add a demo box and a store product to the test cart." }, 400);
        }
        const entries = Object.entries(products);
        if (entries.length < 1 || entries.length > 10 || entries.some(([id, qty]) =>
          id === "sandbox-sample-soap" ? qty !== 1 : !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
          typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > 10)) {
          return reply({ error: "Check the products and quantities in your test cart." }, 400);
        }
        let boxes;
        try {
          boxes = dates.map(date => validateDate(previewCatalog, date));
        } catch (error) {
          return reply({ error: error instanceof Error ? error.message : "Check your box selections." }, 400);
        }
        const actualEntries = entries.filter(([id]) => id !== "sandbox-sample-soap");
        const result = actualEntries.length ? await db("bo_products?select=id,name,price&published=eq.true&id=in.(" +
          actualEntries.map(([id]) => id).join(",") + ")") : { ok: true, data: [] };
        if (!result.ok) throw new Error("Could not read the product catalog");
        if (result.data.length !== actualEntries.length) return reply({ error: "A product is unavailable." }, 409);
        const productsById = new Map<string, { name: string; price: number }>(
          result.data.map(product => [product.id, product]),
        );
        items = [...entries.map(([id, quantity]) => {
          if (id === "sandbox-sample-soap") return mixedItems[0];
          const product = productsById.get(id)!;
          const unitCents = Math.round(product.price * 100);
          if (!Number.isSafeInteger(unitCents) || unitCents <= 0) throw new Error("Invalid product price");
          return { name: product.name, quantity: Number(quantity), unitCents };
        }), ...boxes];
      }
      const existing = await db("bo_sandbox_orders?id=eq." + attempt);
      if (!existing.ok) throw new Error("Could not find the sandbox test");
      let [order] = existing.data;
      if (!order) {
        const inserted = await db("bo_sandbox_orders?on_conflict=id", "POST", {
          id: attempt,
          cart: {},
          items,
          shipping_address: { name: label, city: "Fredericksburg", state: "VA", zip: "22401" },
          shipping_service: "USPS Ground Advantage",
          shipping_cents: 600,
          subtotal_cents: items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0),
          tax_cents: 0,
          tax_basis_points: 0,
        });
        if (!inserted.ok) return reply({ error: "Retry the same sandbox attempt." }, 409);
        [order] = inserted.data;
      }
      if (order.shipping_address?.name !== label || order.status !== "reserved" ||
          Date.parse(order.expires_at) <= Date.now()) {
        return reply({ error: "Start a new sandbox attempt." }, 409);
      }
      const { link, squareOrder } = await provision(order);
      const url = new URL(link.url);
      if (url.origin !== "https://sandbox.square.link" || squareOrder?.total_money?.currency !== "USD" ||
          squareOrder.total_money.amount !== order.total_cents) throw new Error("Sandbox totals did not match");
      return reply({ url: url.href, orderId: order.id, totalCents: order.total_cents });
    }
    if (fromPreview) return reply({ error: "Use the mixed order test in this preview." }, 403);
    const address = {};
    for (const key of ["name", "email", "street1", "street2", "city", "state", "zip"]) {
      const value = body.address?.[key] ?? "";
      if (typeof value !== "string" || value.length > 150 || (key !== "street2" && !value.trim())) {
        return reply({ error: "Enter a complete test shipping address." }, 400);
      }
      address[key] = value.trim();
    }
    if (!/^\d{5}$/.test(address.zip) || !/^[A-Z]{2}$/.test(address.state) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.email)) {
      return reply({ error: "Check the state, ZIP code, and email." }, 400);
    }

    const existing = await db("bo_sandbox_orders?id=eq." + attempt);
    if (!existing.ok) throw new Error("Could not find the reservation");
    let [order] = existing.data;
    if (order && (order.status !== "reserved" || Date.parse(order.expires_at) <= Date.now())) {
      return reply({ error: "This checkout attempt expired or was completed. Refresh for another test." }, 409);
    }
    if (!order) {
      const shippoToken = Deno.env.get("BO_SHIPPO_TEST_TOKEN");
      if (!shippoToken?.startsWith("shippo_test_")) {
        return reply({ error: "Sandbox address verification is unavailable." }, 503);
      }
      const checked = await fetch("https://api.goshippo.com/addresses/", {
        method: "POST",
        headers: { Authorization: "ShippoToken " + shippoToken, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          street1: address.street1, street2: address.street2,
          city: address.city, state: address.state, zip: address.zip,
          country: "US", validate: true,
        }),
      });
      if (!checked.ok) return reply({ error: "Address verification is temporarily unavailable." }, 503);
      const verified = await checked.json();
      if (verified.validation_results?.is_valid !== true ||
          verified.country !== "US" || !verified.street1 || !verified.city ||
          !/^\d{5}(?:-\d{4})?$/.test(verified.zip || "")) {
        return reply({ error: "Shipping address could not be verified. Check the street, unit, city, state, and ZIP." }, 422);
      }
      if (verified.state !== address.state || verified.zip.slice(0, 5) !== address.zip) {
        return reply({ error: "The verified address has a different state or ZIP. Correct the address and get a new shipping quote." }, 409);
      }
      address.street1 = verified.street1;
      address.street2 = verified.street2 || address.street2;
      address.city = verified.city;
      address.state = verified.state;
      address.zip = verified.zip;
      await expireReservations();
      const quote = await fetch(project + "/functions/v1/bo-sandbox-shipping-quote", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(18000),
        body: JSON.stringify({ zip: address.zip.slice(0, 5), cart }),
      });
      const rates = await quote.json();
      if (!quote.ok) return reply({ error: rates.error || "Unable to get a shipping quote." }, 422);
      const rate = rates.rates.find(option => option.service === shippingService);
      if (!rate || rate.amountCents !== body.expectedShippingCents) {
        return reply({ error: "Shipping rates changed. Request a fresh quote." }, 409);
      }
      const reserved = await db("rpc/bo_reserve_sandbox_order", "POST", {
        p_id: attempt, p_cart: cart, p_address: address,
        p_service: rate.service, p_shipping_cents: rate.amountCents,
      });
      if (!reserved.ok) return reply({ error: "Unable to reserve the products. Check quantity and address." }, 409);
      order = reserved.data;
    }

    const { link, squareOrder } = await provision(order);
    if (squareOrder?.total_money?.currency !== "USD" || squareOrder.total_money.amount !== order.total_cents ||
        squareOrder.total_tax_money?.amount !== order.tax_cents ||
        squareOrder.total_service_charge_money?.amount !== order.shipping_cents) {
      throw new Error("Square totals did not match");
    }
    const url = new URL(link.url);
    if (url.origin !== "https://sandbox.square.link") throw new Error("Square did not return a sandbox link");
    return reply({
      url: url.href, subtotalCents: order.subtotal_cents, taxCents: order.tax_cents,
      shippingCents: order.shipping_cents, totalCents: order.total_cents,
    });
  } catch {
    console.error("Beautifully Offbeat admin sandbox checkout failed");
    return reply({ error: "Sandbox checkout could not be completed. Retry the same test attempt." }, 503);
  }
});
