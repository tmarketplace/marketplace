"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import {
  otherUserId,
  type ChatListing,
  type Conversation,
  type Message,
} from "@/lib/chat";
import { listingCoverImage, priceLabel, timeAgo } from "@/lib/listings";
import { chatQuickMessages } from "@/lib/quick-messages";

// Mark a thread read using the SERVER clock (mark_conversation_read, added
// in 0008_chat_read_clock.sql). Message created_at uses the same clock, so a
// device with a lagging clock can't leave the unread badge stuck. Falls back
// to the legacy client-clock write if the migration hasn't been run yet.
async function markConversationRead(
  conversationId: string,
  side: "buyer" | "seller",
) {
  const { error } = await supabase.rpc("mark_conversation_read", {
    p_conversation_id: conversationId,
  });
  if (error && /does not exist|could not find the function/i.test(error.message)) {
    await supabase
      .from("conversations")
      .update({ [`${side}_last_read`]: new Date().toISOString() })
      .eq("id", conversationId);
  }
}

export default function ThreadPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
          Loading conversation…
        </div>
      }
    >
      <ThreadContent />
    </Suspense>
  );
}

function ThreadContent() {
  const params = useParams<{ id: string }>();
  const conversationId = params.id;
  const { user, session, loading } = useAuth();
  const router = useRouter();

  const [conv, setConv] = useState<Conversation | null>(null);
  const [listing, setListing] = useState<ChatListing | null>(null);
  const [otherName, setOtherName] = useState("User");
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "denied">(
    "loading",
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isBuyerRef = useRef(false);

  // Redirect guests to login
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  // Load conversation + messages once
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      const { data: conversation, error: convError } = await supabase
        .from("conversations")
        .select("*")
        .eq("id", conversationId)
        .maybeSingle();

      if (cancelled) return;

      if (convError || !conversation) {
        setStatus("denied");
        return;
      }

      // RLS already restricts to participants; double-check anyway
      if (
        conversation.buyer_id !== user!.id &&
        conversation.seller_id !== user!.id
      ) {
        setStatus("denied");
        return;
      }

      isBuyerRef.current = conversation.buyer_id === user!.id;

      const otherId = otherUserId(conversation, user!.id);

      const [listingRes, profileRes, messagesRes] = await Promise.all([
        supabase
          .from("listings")
          .select("id, title, price, image_path, image_paths, user_id")
          .eq("id", conversation.listing_id)
          .maybeSingle(),
        supabase
          .from("profiles")
          .select("full_name")
          .eq("id", otherId)
          .maybeSingle(),
        supabase
          .from("messages")
          .select("*")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: true })
          .limit(500),
      ]);

      if (cancelled) return;

      setConv(conversation);
      setListing(listingRes.data ?? null);
      setOtherName(profileRes.data?.full_name || "User");
      setMessages(messagesRes.data ?? []);
      setStatus("ready");

      // Mark as read (server clock — see markConversationRead)
      const side = conversation.buyer_id === user!.id ? "buyer" : "seller";
      await markConversationRead(conversationId, side);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [user, conversationId]);

  // Realtime: listen for new messages in this thread
  useEffect(() => {
    if (!user || status !== "ready") return;

    const channel = supabase
      .channel(`thread:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const incoming = payload.new as Message;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
          );

          // Keep my read pointer fresh while the thread is open
          const side = isBuyerRef.current ? "buyer" : "seller";
          markConversationRead(conversationId, side);
        },
      )
      .on(
        "postgres_changes",
        {
          // 0025 — the other side's read pointer moving (they opened
          // the thread) is what flips "Seen ✓" on live. conversations
          // joined the realtime publication in 0025 too.
          event: "UPDATE",
          schema: "public",
          table: "conversations",
          filter: `id=eq.${conversationId}`,
        },
        (payload) => {
          setConv(payload.new as Conversation);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, status, conversationId]);

  // Auto-scroll to newest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || !user || sending) return;

    setSending(true);
    setError(null);
    const tempId = `temp-${Date.now()}`;
    const optimistic: Message = {
      id: tempId,
      conversation_id: conversationId,
      sender_id: user.id,
      body,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setText("");

    const { data, error: sendError } = await supabase
      .from("messages")
      .insert({ conversation_id: conversationId, sender_id: user.id, body })
      .select("*")
      .single();

    if (sendError) {
      setError(sendError.message);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setText(body);
    } else if (data) {
      // Tell the other person by email (fire-and-forget — never blocks the
      // chat; /api/notify re-verifies ownership server-side).
      if (session?.access_token) {
        fetch("/api/notify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ event: "message", message_id: data.id }),
        }).catch(() => {});
      }
      // Replace optimistic copy with the real row (realtime may beat us to it)
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        return withoutTemp.some((m) => m.id === data.id)
          ? withoutTemp
          : [...withoutTemp, data];
      });
    }

    setSending(false);
  }

  if (loading || status === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading conversation…
      </div>
    );
  }

  if (status === "denied") {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-24 text-center">
        <p className="text-4xl">🔒</p>
        <h1 className="mt-3 text-xl font-bold">Conversation not found</h1>
        <p className="mt-2 text-sm text-zinc-600">
          This chat doesn&apos;t exist or you&apos;re not part of it.
        </p>
        <Link href="/chat" className="btn btn-primary mt-5">
          ← Back to messages
        </Link>
      </div>
    );
  }

  // 0025 — "Seen ✓": my messages are seen once the OTHER side's read
  // pointer (kept live by the conversations UPDATE subscription)
  // passes their timestamp. Optimistic temp rows are excluded —
  // their created_at is the device clock, not the server's.
  const otherLastRead =
    conv && user
      ? conv.buyer_id === user.id
        ? conv.seller_last_read
        : conv.buyer_last_read
      : null;

  return (
    <div className="mx-auto flex h-[calc(100dvh-8.5rem)] min-h-[420px] w-full max-w-2xl flex-col px-3 py-3 sm:px-4 sm:py-4">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-zinc-200 pb-3">
        <Link
          href="/chat"
          aria-label="Back to messages"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-sm text-zinc-600 transition hover:border-emerald-500 hover:text-emerald-700"
        >
          ←
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-zinc-900">{otherName}</p>
          {listing ? (
            <Link
              href={`/listings/${listing.id}`}
              className="block truncate text-xs text-zinc-500 hover:text-emerald-700"
            >
              {listing.title} · {priceLabel(listing)}
            </Link>
          ) : (
            <p className="text-xs text-zinc-500">Deleted ad</p>
          )}
        </div>
        {listing && listingCoverImage(listing) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={listingCoverImage(listing)!}
            alt=""
            className="h-11 w-11 shrink-0 rounded-xl border border-zinc-200 object-cover"
          />
        )}
      </div>

      {/* Safety notice */}
      <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
        ⚠️ Keep chat on-platform. Never send money before meeting and checking
        the item.
      </p>

      {/* Messages */}
      <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto pb-2">
        {messages.length === 0 && (
          <p className="py-10 text-center text-sm text-zinc-500">
            No messages yet — say hello 👋
          </p>
        )}

        {messages.map((m) => {
          const mine = m.sender_id === user?.id;
          const seen =
            mine &&
            otherLastRead !== null &&
            !m.id.startsWith("temp-") &&
            Date.parse(m.created_at) <= Date.parse(otherLastRead);
          return (
            <div
              key={m.id}
              className={`flex ${mine ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                  mine
                    ? "rounded-br-md bg-emerald-600 text-white"
                    : "rounded-bl-md border border-zinc-200 bg-white text-zinc-900"
                }`}
              >
                <p className="whitespace-pre-wrap break-words leading-relaxed">
                  {m.body}
                </p>
                <p
                  className={`mt-1 text-[10px] ${
                    mine ? "text-emerald-100" : "text-zinc-400"
                  }`}
                >
                  {timeAgo(m.created_at)}
                  {seen && <span className="font-medium"> · Seen ✓</span>}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mb-2 rounded-xl border border-red-200 bg-red-50 p-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Composer */}
      <form onSubmit={send} className="border-t border-zinc-200 pt-3">
        {/* Quick messages (0024) — the buyer's one-tap starters,
            directly above the input (Tony's ask). Tapping fills the
            box so the message can still be edited before sending. */}
        {conv && conv.buyer_id === user?.id && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {chatQuickMessages(listing?.price).map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setText(q.text)}
                className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:border-emerald-300 hover:text-emerald-700"
              >
                {q.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={5000}
            placeholder="Type a message…"
            className="min-w-0 flex-1 rounded-full border border-zinc-200 bg-white px-4 py-2.5 text-sm outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="btn btn-primary shrink-0 px-5 py-2.5 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? "…" : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
