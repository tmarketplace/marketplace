"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

const REASONS = [
  "Scam or fraud",
  "Item not as described",
  "Prohibited item",
  "Spam or duplicate ad",
  "Offensive content",
  "Something else",
];

/** Small "Report this ad" link that expands into a short form. */
export default function ReportButton({
  listingId,
  sellerId,
}: {
  listingId: string;
  sellerId: string;
}) {
  const { user, loading } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">(
    "idle",
  );
  const [error, setError] = useState("");

  if (loading) return null;

  // Owners can't report their own ads — keeps the moderation queue clean.
  if (user && user.id === sellerId) return null;

  if (state === "done") {
    return (
      <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
        ✅ Thanks — our team will review this ad.
      </p>
    );
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-4 text-xs font-medium text-zinc-500 hover:text-red-600"
      >
        🚩 Report this ad
      </button>
    );
  }

  if (!user) {
    return (
      <p className="mt-4 text-xs text-zinc-500">
        <a href="/signup" className="font-medium text-emerald-700">
          Sign up
        </a>{" "}
        to report this ad.
      </p>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError("");

    const { error: insertError } = await supabase.from("reports").insert({
      reporter_id: user!.id,
      listing_id: listingId,
      reported_user_id: sellerId,
      reason,
      details: details.trim() || null,
    });

    if (insertError) {
      setError(insertError.message);
      setState("error");
      return;
    }
    setState("done");
  }

  return (
    <form
      onSubmit={submit}
      className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3"
    >
      <p className="text-xs font-semibold text-red-800">Report this ad</p>

      <label className="mt-2 block text-xs text-red-900">
        Reason
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="mt-1 block w-full rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm text-zinc-900 outline-none"
        >
          {REASONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>

      <label className="mt-2 block text-xs text-red-900">
        More details (optional)
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={2000}
          rows={2}
          placeholder="What's wrong?"
          className="mt-1 block w-full rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm text-zinc-900 outline-none"
        />
      </label>

      {state === "error" && (
        <p className="mt-2 text-xs text-red-700">Failed: {error}</p>
      )}

      <div className="mt-2 flex gap-2">
        <button
          type="submit"
          disabled={state === "sending"}
          className="rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
        >
          {state === "sending" ? "Sending…" : "Submit report"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-full border border-red-300 px-4 py-1.5 text-xs font-medium text-red-800"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
