import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Use",
  description:
    "The rules for using Tonlists: posting ads, chatting, and what's not allowed.",
};

export default function TermsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 text-sm leading-6 text-zinc-700">
      <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900">
        Terms of Use
      </h1>
      <p className="mt-1 text-xs text-zinc-500">Last updated: 21 December 2026</p>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">1. What this is</h2>
        <p className="mt-2">
          Tonlists is a free classifieds platform where people post ads and
          message each other about items. By using the site you agree to these
          terms.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">2. Your account</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>You must provide accurate information and be 13 or older.</li>
          <li>You&apos;re responsible for everything posted from your account.</li>
          <li>One person, one account — no fake or duplicate accounts.</li>
        </ul>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">3. What&apos;s not allowed</h2>
        <p className="mt-2">You may not post ads or messages that involve:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Fraud, scams, or asking others to pay in advance</li>
          <li>Illegal items or services</li>
          <li>Counterfeit, stolen, or dangerous goods</li>
          <li>Weapons, drugs, or anything prohibited by law</li>
          <li>Harassment, hate speech, or adult content</li>
          <li>Spam, duplicate ads, or impersonation</li>
        </ul>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">4. Ads &amp; content</h2>
        <p className="mt-2">
          You own what you post, but give Tonlists the right to display,
          moderate and remove it. We may remove any ad or message that breaks
          these rules or that we believe is scammy — with or without notice.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">5. Deals between users</h2>
        <p className="mt-2">
          Tonlists only connects buyers and sellers — we&apos;re not a party
          to any transaction. Inspect items before paying, meet in public, and
          never send money in advance. If something goes wrong between two
          users, that&apos;s between them.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">6. Our liability</h2>
        <p className="mt-2">
          The site is provided &quot;as is&quot;. To the extent permitted by law,
          we&apos;re not liable for losses arising from ads, messages, or
          transactions made through the site.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">7. Changes</h2>
        <p className="mt-2">
          We may update these terms as the site grows. Continuing to use
          Tonlists after changes means you accept them.
        </p>
      </section>

      <p className="mt-8">
        <Link href="/" className="font-medium text-emerald-700">
          ← Back to home
        </Link>
      </p>
    </div>
  );
}
