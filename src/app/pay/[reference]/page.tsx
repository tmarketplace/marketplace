"use client";

// /pay/<reference> — the payment hub for one priced order (manual bank
// transfer added 27 Dec; Paystack optional). Shows both ways to pay:
//   • bank transfer — account details from premium_settings (the public
//     pricing row), the exact amount, and the reference to use as the
//     narration. The admin settles it from /admin/payments.
//   • card — hands the SAME order to Paystack's hosted checkout when
//     GET /api/paystack/config says the key exists.
// While the order is pending the page polls every 10s; once it flips to
// success it bounces back to ?back=... with ?payment=success so the
// PaymentReturn banner on the origin page fires exactly like a Paystack
// return. Failed is terminal — the origin page can start a fresh order.

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { koboToNaira } from "@/lib/payments";
import { supabase } from "@/lib/supabase";

const PURPOSE_LABEL: Record<string, string> = {
  post_fee: "Posting fee",
  featured_ad: "Featured ad",
  pro_seller: "Pro seller",
  ad_allowance: "Ad pack",
  top_ad: "Top Ad boost",
  banner_ad: "Banner advertising",
};

type OrderRow = {
  reference: string;
  purpose: string;
  amount_kobo: number;
  status: string;
  category: string | null;
};

type BankDetails = {
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
};

export default function PayPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
          Loading payment…
        </div>
      }
    >
      <PayHub />
    </Suspense>
  );
}

/** ?back=... (open-redirect guarded) or the usual /my-ads. */
function backTo(): string {
  if (typeof window === "undefined") return "/my-ads";
  const b = new URLSearchParams(window.location.search).get("back");
  if (!b || !b.startsWith("/") || b.startsWith("//") || b.startsWith("/pay/")) {
    return "/my-ads";
  }
  return b;
}

function PayHub() {
  const { reference } = useParams<{ reference: string }>();
  const router = useRouter();

  const [order, setOrder] = useState<OrderRow | null>(null);
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [card, setCard] = useState(false);
  const [phase, setPhase] = useState<"loading" | "missing" | "ready">(
    "loading",
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [copied, setCopied] = useState(false);

  /** Send a settled order back to where it started, banner intact. */
  const finish = useCallback(() => {
    const to = backTo();
    router.replace(`${to}${to.includes("?") ? "&" : "?"}payment=success`);
  }, [router]);

  const load = useCallback(async () => {
    const [rowRes, settingsRes, cfg] = await Promise.all([
      supabase
        .from("payments")
        .select("reference, purpose, amount_kobo, status, category")
        .eq("reference", reference)
        .maybeSingle(),
      supabase
        .from("premium_settings")
        .select("bank_name, bank_account_number, bank_account_name")
        .maybeSingle(),
      fetch("/api/paystack/config")
        .then((r) => r.json())
        .catch(() => ({ card: false })) as Promise<{ card?: boolean }>,
    ]);

    // RLS: a stranger (or signed-out visitor) reads no row — the same
    // "not found" answer as a bogus reference, so existence never leaks.
    if (!rowRes.data) {
      setPhase("missing");
      return;
    }
    setBank(settingsRes.data as BankDetails | null);
    setCard(Boolean(cfg.card));
    setOrder(rowRes.data as OrderRow);
    setPhase("ready");
    if (rowRes.data.status === "success") finish();
  }, [reference, finish]);

  // First load; `load` is stable, so this runs once.
  useEffect(() => {
    (async () => {
      await load();
    })();
  }, [load]);

  // Pending → poll so an admin's "Mark as received" shows up by itself.
  useEffect(() => {
    if (phase !== "ready" || order?.status !== "pending") return;
    const t = setInterval(() => {
      void load();
    }, 10_000);
    return () => clearInterval(t);
  }, [phase, order?.status, load]);

  async function payWithCard() {
    setBusy(true);
    setNotice(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setNotice("Sign in to continue.");
        return;
      }
      const res = await fetch("/api/paystack/initialize", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          reference,
          method: "paystack",
          returnTo: backTo(),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        status?: string;
        url?: string;
        error?: string;
      } | null;
      if (
        res.ok &&
        body?.status === "checkout" &&
        typeof body.url === "string"
      ) {
        window.location.assign(body.url); // Paystack hosts the form
        return;
      }
      if (body?.status === "unavailable") {
        setNotice(
          "Card payments aren't set up yet — use bank transfer instead.",
        );
        setCard(false);
        return;
      }
      setNotice(body?.error ?? "Couldn't start checkout — try again.");
    } catch {
      setNotice("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  function copyAccount() {
    const n = bank?.bank_account_number;
    if (!n) return;
    void navigator.clipboard.writeText(n).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (phase === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center py-24 text-sm text-zinc-500">
        Loading payment…
      </div>
    );
  }

  if (phase === "missing" || !order) {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-16 text-center">
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
          <h1 className="text-base font-semibold">Payment not found</h1>
          <p className="mt-2 text-sm text-zinc-500">
            This link is invalid, already finished, or belongs to another
            account.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
          >
            Back to Tonlists
          </Link>
        </div>
      </div>
    );
  }

  const label = PURPOSE_LABEL[order.purpose] ?? order.purpose;

  if (order.status === "failed") {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-10">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-red-700">
            Payment didn&apos;t go through
          </h1>
          <p className="mt-2 text-sm text-zinc-500">
            This order was closed — you weren&apos;t charged. Start a fresh
            payment from the page you came from.
          </p>
          <Link
            href={backTo()}
            className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
          >
            Back
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-10">
      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h1 className="text-lg font-semibold">
          Pay {koboToNaira(order.amount_kobo)}
        </h1>
        <p className="mt-0.5 text-sm text-zinc-500">
          {label}
          {order.category ? ` · ${order.category}` : ""}
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs">
          <span className="text-zinc-500">
            Reference{" "}
            <code className="font-mono text-zinc-700">{order.reference}</code>
          </span>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
            {order.status === "pending" ? "Awaiting payment" : order.status}
          </span>
        </div>

        {bank?.bank_account_number ? (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
            <p className="font-semibold text-amber-900">
              Pay by bank transfer
            </p>
            <p className="mt-1 text-amber-800">
              Transfer exactly <strong>{koboToNaira(order.amount_kobo)}</strong>{" "}
              to:
            </p>
            <dl className="mt-2 space-y-1 text-amber-900">
              <div className="flex justify-between gap-3">
                <dt className="text-amber-700">Bank</dt>
                <dd className="font-medium">{bank.bank_name ?? "—"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-amber-700">Account number</dt>
                <dd className="flex items-center gap-2">
                  <span className="font-mono text-base font-semibold">
                    {bank.bank_account_number}
                  </span>
                  <button
                    type="button"
                    onClick={copyAccount}
                    className="rounded border border-amber-300 px-1.5 py-0.5 text-[11px] text-amber-800 hover:bg-amber-100"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-amber-700">Account name</dt>
                <dd className="font-medium">{bank.bank_account_name ?? "—"}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-amber-800">
              Use <strong className="font-mono">{order.reference}</strong> as
              the narration / transfer description so we can match your
              payment.
            </p>
            {claimed ? (
              <p className="mt-3 rounded-lg border border-green-200 bg-green-50 p-2 text-xs text-green-800">
                Thanks — we&apos;ll confirm shortly. This page checks the
                status every 10 seconds; keep it open or come back later.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setClaimed(true)}
                className="mt-3 w-full rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                I&apos;ve sent the transfer
              </button>
            )}
          </div>
        ) : null}

        {card ? (
          <>
            <div className="my-4 flex items-center gap-3 text-xs text-zinc-400">
              <div className="h-px flex-1 bg-zinc-200" />
              or
              <div className="h-px flex-1 bg-zinc-200" />
            </div>
            <button
              type="button"
              onClick={() => void payWithCard()}
              disabled={busy}
              className="w-full rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50"
            >
              {busy ? "Opening checkout…" : "Pay with card / instant transfer"}
            </button>
          </>
        ) : null}

        {!bank?.bank_account_number && !card ? (
          <p className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-500">
            No payment method is configured yet — please contact support to
            pay.
          </p>
        ) : null}

        {notice ? (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {notice}
          </p>
        ) : null}

        <p className="mt-4 text-center text-xs text-zinc-400">
          Once payment is confirmed your purchase unlocks automatically.{" "}
          <Link href={backTo()} className="underline">
            Back
          </Link>
        </p>
      </div>
    </div>
  );
}
