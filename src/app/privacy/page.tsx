import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Tonlists collects, uses and protects your information when you browse, post ads, or chat.",
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 text-sm leading-6 text-zinc-700">
      <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900">
        Privacy Policy
      </h1>
      <p className="mt-1 text-xs text-zinc-500">Last updated: 21 December 2026</p>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">What we collect</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong>Account details</strong> — your email address and the name
            you choose on your profile.
          </li>
          <li>
            <strong>Your ads</strong> — titles, descriptions, prices, locations
            and photos you upload.
          </li>
          <li>
            <strong>Messages</strong> — chat content between buyers and sellers,
            kept so conversations work.
          </li>
          <li>
            <strong>Reports</strong> — if you report an ad or user, we keep that
            report to review it.
          </li>
        </ul>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">How we use it</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>To run the site: showing ads, delivering messages, accounts.</li>
          <li>To keep the site safe: reviewing reported ads and abuse.</li>
          <li>We do <strong>not</strong> sell your personal data to anyone.</li>
        </ul>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">Your data and the public</h2>
        <p className="mt-2">
          Your ads are public — anyone can see them. Your email, chats and
          reports are <strong>not</strong>: only you (and the person you&apos;re
          chatting with) can see conversations. Access is enforced at the
          database level, not just hidden in the interface.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">Cookies &amp; storage</h2>
        <p className="mt-2">
          We use your browser&apos;s local storage to keep you signed in. No
          advertising or tracking cookies are set by us.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">Your rights</h2>
        <p className="mt-2">
          You can delete your ads at any time from <em>My ads</em>. To have your
          account and data removed, contact us and we&apos;ll delete it.
        </p>
      </section>

      <section className="mt-6">
        <h2 className="font-semibold text-zinc-900">Children</h2>
        <p className="mt-2">
          Tonlists is not directed at children under 13.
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
