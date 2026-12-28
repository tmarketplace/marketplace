"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

type ExistingReview = { id: string; rating: number; body: string };

/**
 * Write (or edit, or remove) your review of a seller — 0025,
 * RUN-18. Eligibility is enforced by RLS (you must have a thread
 * with this seller, one review per pair); this form mirrors that
 * so the UI never offers an action the database would refuse:
 * nothing renders for guests, for the seller themselves, or for a
 * buyer who has never chatted — just a one-line hint explaining
 * how reviews work. Pre-RUN-18 the table doesn't exist: the
 * eligibility query errors and the whole form stays hidden.
 *
 * Writes refresh the server-rendered list via router.refresh().
 */
export default function ReviewForm({ sellerId }: { sellerId: string }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [ready, setReady] = useState(false);
  const [eligible, setEligible] = useState(false);
  const [mine, setMine] = useState<ExistingReview | null>(null);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    (async () => {
      // Guests and the seller themselves never see the form.
      if (!user || user.id === sellerId) return;

      const [threadRes, mineRes] = await Promise.all([
        supabase
          .from("conversations")
          .select("id", { count: "exact", head: true })
          .eq("seller_id", sellerId)
          .eq("buyer_id", user.id),
        supabase
          .from("reviews")
          .select("id, rating, body")
          .eq("seller_id", sellerId)
          .eq("reviewer_id", user.id)
          .maybeSingle(),
      ]);
      if (cancelled) return;

      // 0025 not run yet — hide rather than offer a form that
      // cannot save (same graceful-degradation pattern as SaveButton).
      if (mineRes.error && /does not exist|could not find/i.test(mineRes.error.message)) {
        return;
      }

      setEligible((threadRes.count ?? 0) > 0);
      setMine((mineRes.data as ExistingReview | null) ?? null);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, loading, sellerId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || rating < 1 || busy) return;
    setBusy(true);
    setError(null);

    const trimmed = body.trim();
    const { data: written, error: writeErr } = mine
      ? await supabase
          .from("reviews")
          .update({ rating, body: trimmed })
          .eq("id", mine.id)
          .select("id, rating, body")
          .maybeSingle()
      : await supabase
          .from("reviews")
          .insert({
            seller_id: sellerId,
            reviewer_id: user.id,
            rating,
            body: trimmed,
          })
          .select("id, rating, body")
          .single();

    if (writeErr) {
      // The friendliest of the possible RLS/constraint messages.
      setError(
        /duplicate|already/i.test(writeErr.message)
          ? "You've already reviewed this seller."
          : writeErr.message,
      );
    } else {
      setMine((written as ExistingReview | null) ?? null);
      setEditing(false);
      router.refresh(); // re-render the server list + average
    }
    setBusy(false);
  }

  async function remove() {
    if (!mine || busy) return;
    if (!window.confirm("Remove your review?")) return;
    setBusy(true);
    setError(null);
    const { error: delErr } = await supabase
      .from("reviews")
      .delete()
      .eq("id", mine.id);
    if (delErr) {
      setError(delErr.message);
    } else {
      setMine(null);
      setEditing(false);
      setRating(0);
      setBody("");
      router.refresh();
    }
    setBusy(false);
  }

  if (loading || !ready) return null;
  if (!user || user.id === sellerId) return null;

  // Signed in, not the seller, never chatted: explain the rule
  // instead of showing a form RLS would refuse.
  if (!mine && !eligible) {
    return (
      <p className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-3 text-xs text-zinc-500">
        Only buyers who have chatted with this seller can leave a review —
        it&apos;s what keeps ratings honest.
      </p>
    );
  }

  // Your existing review (edit / remove), until you hit Edit.
  if (mine && !editing) {
    return (
      <div className="card mt-4 p-4">
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-zinc-900">
            Your review
          </span>
          <span className="text-xs text-amber-500" aria-label={`${mine.rating} out of 5 stars`}>
            {"★".repeat(mine.rating)}
            <span className="text-zinc-300">{"★".repeat(5 - mine.rating)}</span>
          </span>
        </p>
        {mine.body && (
          <p className="mt-1.5 whitespace-pre-wrap text-sm text-zinc-700">
            {mine.body}
          </p>
        )}
        {error && (
          <p className="mt-2 text-xs text-red-600">{error}</p>
        )}
        <p className="mt-3 flex gap-4 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setRating(mine.rating);
              setBody(mine.body);
              setEditing(true);
              setError(null);
            }}
            className="text-emerald-700 hover:underline"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="text-zinc-500 hover:text-red-600 disabled:opacity-50"
          >
            {busy ? "…" : "Remove"}
          </button>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card mt-4 p-4">
      <p className="text-sm font-semibold text-zinc-900">
        {mine ? "Edit your review" : "Review this seller"}
      </p>

      <div className="mt-2.5 flex items-center gap-2">
        <div className="flex gap-1" role="group" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setRating(n)}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              className={`text-2xl leading-none transition ${
                n <= rating
                  ? "text-amber-400"
                  : "text-zinc-300 hover:text-amber-200"
              }`}
            >
              ★
            </button>
          ))}
        </div>
        <span className="text-xs text-zinc-500">
          {rating > 0 ? `${rating} of 5` : "Tap to rate"}
        </span>
      </div>

      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={2000}
        rows={3}
        placeholder="What was the seller like? (optional)"
        className="mt-3 w-full resize-none rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10"
      />

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      <div className="mt-3 flex items-center gap-3">
        <button
          type="submit"
          disabled={busy || rating < 1}
          className="btn btn-primary px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "…" : mine ? "Save changes" : "Post review"}
        </button>
        {editing && mine && (
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
            className="text-sm text-zinc-500 hover:text-zinc-700"
          >
            Cancel
          </button>
        )}
        <span className="text-xs text-zinc-400">
          Your name shows with your review.
        </span>
      </div>
    </form>
  );
}
