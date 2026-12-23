// POST /api/notify — sends Tonlists transactional emails.
//
// Called by the browser right after a successful save, with the caller's own
// Supabase session token. The server re-checks everything (who you are, what
// you own, admin rights), so a forged request can't mail anyone.
//
// Events:
//   message           → "you have a new message" to the other participant
//   listing_approved  → "your ad is live" to the ad's owner   (admin only)
//   listing_rejected  → "your ad needs a change"              (admin only)
//
// Skips return HTTP 200 with { sent: false, reason } — they are expected
// outcomes (already read, burst of messages, stale retry), not errors.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  approvedEmail,
  emailConfigured,
  rejectedEmail,
  messageEmail,
  sendEmail,
} from "@/lib/email";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

type NotifyBody = {
  event?: string;
  message_id?: string;
  listing_id?: string;
};

type Actor = {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
};

type ListingRow = {
  id: string;
  title: string;
  user_id: string;
  status: string;
};

type ConversationRow = {
  id: string;
  buyer_id: string;
  seller_id: string;
  listing_id: string;
  buyer_last_read: string | null;
  seller_last_read: string | null;
  listings: { title: string } | null;
};

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

// Best-effort duplicate guard: a replayed request for the same message or
// decision within 15 minutes doesn't mail anyone twice. (Per-instance memory
// is enough at launch — real spam would need a valid session anyway.)
const recentlyMailed = new Map<string, number>();
const MAIL_TTL_MS = 15 * 60_000;

function wasMailed(key: string): boolean {
  const now = Date.now();
  for (const [k, exp] of recentlyMailed) {
    if (exp <= now) recentlyMailed.delete(k);
  }
  return (recentlyMailed.get(key) ?? 0) > now;
}

function markMailed(key: string): void {
  recentlyMailed.set(key, Date.now() + MAIL_TTL_MS);
}

let serviceClient: SupabaseClient | null = null;
function svc(): SupabaseClient {
  if (!serviceClient) {
    serviceClient = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return serviceClient;
}

/** Resolve the caller from their Supabase access token. */
async function verifyActor(token: string): Promise<Actor | null> {
  if (!SUPABASE_URL || !PUBLISHABLE_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as Actor;
  } catch {
    return null;
  }
}

/** Look up an account's email + name via the GoTrue admin API. */
async function getUserInfo(id: string): Promise<{
  email?: string;
  name?: string;
} | null> {
  try {
    const { data, error } = await svc().auth.admin.getUserById(id);
    if (error || !data?.user) return null;
    const meta = data.user.user_metadata as
      | { full_name?: string }
      | undefined;
    return {
      email: data.user.email ?? undefined,
      name: meta?.full_name || undefined,
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SERVICE_ROLE_KEY) {
      return json(500, { sent: false, error: "server not configured" });
    }
    if (!emailConfigured()) {
      return json(500, { sent: false, error: "email not configured" });
    }

    const body = (await request.json().catch(() => null)) as NotifyBody | null;
    if (!body?.event) {
      return json(400, { sent: false, error: "missing event" });
    }

    const header = request.headers.get("authorization") ?? "";
    const token = header.replace(/^Bearer\s+/i, "");
    if (!token) {
      return json(401, { sent: false, error: "missing token" });
    }
    const actor = await verifyActor(token);
    if (!actor?.id) {
      return json(401, { sent: false, error: "invalid token" });
    }

    switch (body.event) {
      case "message":
        return handleMessage(actor, body.message_id);
      case "listing_approved":
      case "listing_rejected":
        return handleListing(actor, body.listing_id, body.event);
      default:
        return json(400, { sent: false, error: "unknown event" });
    }
  } catch (err) {
    console.error("notify: unexpected error", err);
    return json(500, { sent: false, error: "server error" });
  }
}

async function handleMessage(actor: Actor, messageId?: string): Promise<Response> {
  if (!messageId) {
    return json(400, { sent: false, error: "missing message_id" });
  }

  const { data: msg, error } = await svc()
    .from("messages")
    .select("id, conversation_id, sender_id, body, created_at")
    .eq("id", messageId)
    .single();
  if (error || !msg) {
    return json(404, { sent: false, error: "message not found" });
  }
  if (msg.sender_id !== actor.id) {
    return json(403, { sent: false, error: "not your message" });
  }

  // Only recent messages may trigger mail (blocks stale replays).
  const age = Date.now() - Date.parse(msg.created_at);
  if (!Number.isFinite(age) || age < 0 || age > 5 * 60_000) {
    return json(200, { sent: false, reason: "stale" });
  }
  if (wasMailed(`message:${msg.id}`)) {
    return json(200, { sent: false, reason: "duplicate" });
  }

  const { data: conv } = await svc()
    .from("conversations")
    .select(
      "id, buyer_id, seller_id, listing_id, buyer_last_read, seller_last_read, listings (title)",
    )
    .eq("id", msg.conversation_id)
    .single();
  if (!conv) {
    return json(200, { sent: false, reason: "conversation missing" });
  }

  const c = conv as unknown as ConversationRow;
  const recipientId = c.buyer_id === actor.id ? c.seller_id : c.buyer_id;
  const recipientLastRead =
    c.buyer_id === recipientId ? c.buyer_last_read : c.seller_last_read;

  // They've already opened the thread — no email needed.
  if (
    recipientLastRead &&
    Date.parse(recipientLastRead) >= Date.parse(msg.created_at)
  ) {
    return json(200, { sent: false, reason: "already read" });
  }

  // Burst guard: this sender already triggered an email for this thread in
  // the last 10 minutes, so a chat back-and-forth doesn't fill inboxes.
  const since = new Date(Date.parse(msg.created_at) - 10 * 60_000).toISOString();
  const { data: recent } = await svc()
    .from("messages")
    .select("id")
    .eq("conversation_id", c.id)
    .eq("sender_id", actor.id)
    .gt("created_at", since)
    .lt("created_at", msg.created_at)
    .limit(1);
  if (recent && recent.length > 0) {
    return json(200, { sent: false, reason: "burst" });
  }

  const recipient = await getUserInfo(recipientId);
  if (!recipient?.email) {
    return json(200, { sent: false, reason: "no email" });
  }

  const senderName =
    (actor.user_metadata?.full_name as string | undefined) || "Someone";
  const listingTitle = c.listings?.title ?? "your ad";
  const preview = msg.body.slice(0, 400);

  const mail = messageEmail({
    recipientName: recipient.name,
    senderName,
    listingTitle,
    preview,
    conversationId: c.id,
  });

  const result = await sendEmail({
    to: recipient.email,
    toName: recipient.name,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  if (result.ok) markMailed(`message:${msg.id}`);

  return json(result.ok ? 200 : 502, {
    sent: result.ok,
    brevoId: result.id,
    error: result.error,
  });
}

async function handleListing(
  actor: Actor,
  listingId: string | undefined,
  event: "listing_approved" | "listing_rejected",
): Promise<Response> {
  if (!listingId) {
    return json(400, { sent: false, error: "missing listing_id" });
  }

  // Only admins may trigger owner emails about approval state.
  const { data: adminRow } = await svc()
    .from("admin_users")
    .select("user_id")
    .eq("user_id", actor.id)
    .maybeSingle();
  if (!adminRow) {
    return json(403, { sent: false, error: "not admin" });
  }
  if (wasMailed(`listing:${event}:${listingId}`)) {
    return json(200, { sent: false, reason: "duplicate" });
  }

  const { data: listing, error } = await svc()
    .from("listings")
    .select("id, title, user_id, status")
    .eq("id", listingId)
    .single();
  if (error || !listing) {
    return json(404, { sent: false, error: "listing not found" });
  }
  const l = listing as unknown as ListingRow;

  // Guard against mismatched event/status pairs.
  if (event === "listing_approved" && l.status !== "active") {
    return json(200, { sent: false, reason: "not active" });
  }
  if (event === "listing_rejected" && l.status === "active") {
    return json(200, { sent: false, reason: "still active" });
  }

  const owner = await getUserInfo(l.user_id);
  if (!owner?.email) {
    return json(200, { sent: false, reason: "no email" });
  }

  const mail =
    event === "listing_approved"
      ? approvedEmail({
          recipientName: owner.name,
          listingTitle: l.title,
          listingId: l.id,
        })
      : rejectedEmail({
          recipientName: owner.name,
          listingTitle: l.title,
          listingId: l.id,
        });

  const result = await sendEmail({
    to: owner.email,
    toName: owner.name,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  if (result.ok) markMailed(`listing:${event}:${listingId}`);

  return json(result.ok ? 200 : 502, {
    sent: result.ok,
    brevoId: result.id,
    error: result.error,
  });
}
