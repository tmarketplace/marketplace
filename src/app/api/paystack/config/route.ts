// GET /api/paystack/config — public payment capabilities for the /pay
// hub. Tells the browser whether card checkout exists; the secret itself
// never leaves the server. Reading request.url keeps this handler dynamic
// under cacheComponents so the answer is never baked in at build time
// (same trick as the callback route — one expected prerender bail-out
// log line during `next build`).

export async function GET(request: Request): Promise<Response> {
  void request.url; // request-time evaluation (see header comment)
  return Response.json({ card: Boolean(process.env.PAYSTACK_SECRET_KEY) });
}
