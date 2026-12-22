"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false); // finished looking for a session
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The emailed link lands here with a recovery token in the URL hash.
  // The Supabase client exchanges it for a session automatically — we just
  // wait for that to happen (or decide the link is dead).
  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) {
        setHasSession(true);
        setReady(true);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!cancelled && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN")) {
        setHasSession(true);
        setReady(true);
      }
    });

    // If nothing arrives, the link expired or was opened directly.
    const timer = setTimeout(() => {
      if (!cancelled) setReady(true);
    }, 3000);

    return () => {
      cancelled = true;
      subscription.unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);

    if (error) {
      setError(error.message);
      return;
    }

    setDone(true);
    setTimeout(() => {
      router.push("/");
      router.refresh();
    }, 1500);
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Set a new password for your Tonlists account.
        </p>

        {error && (
          <div className="mt-4 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {done && (
          <div className="mt-4 rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
            ✅ Password updated — taking you to Tonlists…
          </div>
        )}

        {!ready && (
          <p className="mt-5 text-sm text-zinc-500">Checking your link…</p>
        )}

        {ready && !hasSession && !done && (
          <div className="mt-5 rounded-lg bg-amber-50 border border-amber-200 p-4 text-sm text-amber-800">
            This reset link is invalid or has expired.
            <p className="mt-3">
              <Link
                href="/forgot-password"
                className="font-medium text-emerald-700 underline"
              >
                Request a new link →
              </Link>
            </p>
          </div>
        )}

        {ready && hasSession && !done && (
          <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-3">
            <label className="text-sm font-medium">
              New password
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                placeholder="At least 6 characters"
              />
            </label>
            <label className="text-sm font-medium">
              Confirm new password
              <input
                type="password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                placeholder="Repeat the password"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}

        <p className="mt-4 text-center text-sm text-zinc-600">
          <Link href="/login" className="font-medium text-emerald-700">
            ← Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
