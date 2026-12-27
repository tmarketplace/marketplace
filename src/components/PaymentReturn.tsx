"use client";

// Reacts to coming back from Paystack (?payment=success|failed): strips the
// params so a refresh can't replay the banner, shows one line, refreshes
// server components, and lets the page refresh its own client state (post
// form gate, My ads list) through onReturn. Mount one per page that can be
// a checkout returnTo target.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function PaymentReturn({
  message,
  onReturn,
}: {
  message?: string;
  onReturn?: (payment: "success" | "failed") => void;
}) {
  const router = useRouter();
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    (async () => {
      // Yield once: the banner state should land after the first paint, not
      // synchronously inside the effect.
      await Promise.resolve();
      const payment = new URLSearchParams(window.location.search).get("payment");
      if (payment !== "success" && payment !== "failed") return;
      onReturn?.(payment);
      history.replaceState(null, "", window.location.pathname);
      setNote(
        payment === "success"
          ? { text: message ?? "✅ Payment received — thanks!", ok: true }
          : {
              text: "⚠️ The payment didn't go through — you haven't been charged.",
              ok: false,
            },
      );
      router.refresh();
    })();
  }, [message, onReturn, router]);

  if (!note) return null;
  return (
    <div
      className={`mb-4 rounded-xl border p-3 text-sm ${
        note.ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      {note.text}
    </div>
  );
}
