"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import {
  myLastRead,
  otherUserId,
  type ChatListing,
  type Conversation,
  type Message,
} from "@/lib/chat";
import { formatPrice, listingImageUrl, timeAgo } from "@/lib/listings";

type Row = {
  conv: Conversation;
  listing: ChatListing | null;
  otherName: string;
  lastMessage: Message | null;
  unread: number;
};

export default function InboxPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    async function load() {
      const { data: convs, error } = await supabase
        .from("conversations")
        .select("*")
        .or(`buyer_id.eq.${user!.id},seller_id.eq.${user!.id}`)
        .order("updated_at", { ascending: false });

      if (cancelled) return;
      if (error || !convs || convs.length === 0) {
        setRows([]);
        setFetching(false);
        return;
      }

      const listingIds = [...new Set(convs.map((c: Conversation) => c.listing_id))];
      const otherIds = [
        ...new Set(convs.map((c: Conversation) => otherUserId(c, user!.id))),
      ];

      const [listingsRes, profilesRes] = await Promise.all([
        supabase.from("listings").select("*").in("id", listingIds),
        supabase.from("profiles").select("id, full_name").in("id", otherIds),
      ]);

      const listingMap = new Map(
        (listingsRes.data ?? []).map((l: ChatListing) => [l.id, l]),
      );
      const profileMap = new Map(
        (profilesRes.data ?? []).map((p: { id: string; full_name: string | null }) => [
          p.id,
          p.full_name || "User",
        ]),
      );

      const { data: messages } = await supabase
        .from("messages")
        .select("*")
        .in(
          "conversation_id",
          convs.map((c: Conversation) => c.id),
        )
        .order("created_at", { ascending: true });

      const rows: Row[] = convs.map((conv: Conversation) => {
        const convMsgs = (messages ?? []).filter(
          (m: Message) => m.conversation_id === conv.id,
        );
        const last = convMsgs[convMsgs.length - 1] ?? null;
        const readAt = myLastRead(conv, user!.id);
        const unread = convMsgs.filter(
          (m: Message) => m.sender_id !== user!.id && m.created_at > readAt,
        ).length;

        return {
          conv,
          listing: listingMap.get(conv.listing_id) ?? null,
          otherName: profileMap.get(otherUserId(conv, user!.id)) ?? "User",
          lastMessage: last,
          unread,
        };
      });

      if (!cancelled) {
        setRows(rows);
        setFetching(false);
      }
    }

    load();
    const interval = setInterval(load, 20_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user]);

  if (loading || !user) {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading…
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold">Messages</h1>

      {fetching && <p className="mt-6 text-sm text-zinc-500">Loading chats…</p>}

      {!fetching && rows.length === 0 && (
        <div className="mt-8 rounded-lg border border-dashed border-zinc-300 bg-white p-10 text-center">
          <p className="text-4xl">💬</p>
          <p className="mt-3 font-medium">No conversations yet</p>
          <p className="mt-1 text-sm text-zinc-600">
            Find an ad you like and tap{" "}
            <span className="font-medium text-emerald-700">
              Chat with seller
            </span>{" "}
            to start talking.
          </p>
          <Link
            href="/listings"
            className="mt-4 inline-block rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Browse ads
          </Link>
        </div>
      )}

      <ul className="mt-6 flex flex-col gap-2">
        {rows.map(({ conv, listing, otherName, lastMessage, unread }) => (
          <li key={conv.id}>
            <Link
              href={`/chat/${conv.id}`}
              className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm hover:border-emerald-600"
            >
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-100 flex items-center justify-center">
                {listing && listingImageUrl(listing.image_path) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={listingImageUrl(listing.image_path)!}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-xl">🏷️</span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">
                    {otherName}
                  </span>
                  <span className="shrink-0 text-xs text-zinc-400">
                    {lastMessage ? timeAgo(lastMessage.created_at) : ""}
                  </span>
                </div>
                <p className="truncate text-xs text-zinc-500">
                  {listing ? listing.title : "Deleted ad"}
                  {listing && ` · ${formatPrice(listing.price)}`}
                </p>
                <p
                  className={`truncate text-sm ${
                    unread > 0 ? "font-semibold text-zinc-900" : "text-zinc-600"
                  }`}
                >
                  {lastMessage
                    ? `${lastMessage.sender_id === user.id ? "You: " : ""}${lastMessage.body}`
                    : "No messages yet"}
                </p>
              </div>

              {unread > 0 && (
                <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">
                  {unread}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
