"use client";

// Mobile bottom nav (Tony, 1 Jan): Home · Browse · Sell · Messages · Saved.
// Five tabs, so browsing is always one tap away on a phone — Profile lives
// in the header's menu instead of taking a sixth slot.
//
// Two things decide where it shows up, both CSS-free of the pathname so the
// static shell already contains the right markup:
//   * `sm:hidden`  — from 640px up the header nav does the job.
//   * `.pb-safe-bar` — the ad-detail page renders its own fixed contact bar
//     (Chat / Make an offer), so two fixed bars would stack. globals.css
//     hides this one and drops the page's bottom clearance there.
//
// Only the *active* highlight reads the URL, so it sits behind Suspense:
// the tab itself prerenders neutral and colours in as soon as the pathname
// resolves (Next 16.3 instant-navigation validation — see
// node_modules/next/dist/docs/messages/blocking-prerender-client-hook.md).
import Link from "next/link";
import { Suspense, type ComponentType } from "react";
import { usePathname } from "next/navigation";
import UnreadBadge from "@/components/UnreadBadge";

type Tab = {
  href: string;
  label: string;
  Icon: ComponentType<{ className?: string }>;
  /** Red unread counter (Messages only). */
  badge?: boolean;
};

function IconHome({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-5 w-5 ${className ?? ""}`}
      aria-hidden
    >
      <path d="M3 10.6 12 3.4l9 7.2" />
      <path d="M5.6 9.4V20a1 1 0 0 0 1 1H10v-5.6h4V21h3.4a1 1 0 0 0 1-1V9.4" />
    </svg>
  );
}

function IconBrowse({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className={`h-5 w-5 ${className ?? ""}`}
      aria-hidden
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20.5 20.5-4-4" />
    </svg>
  );
}

function IconSell({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className={`h-5 w-5 ${className ?? ""}`}
      aria-hidden
    >
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 8.4v7.2M8.4 12h7.2" />
    </svg>
  );
}

function IconChat({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-5 w-5 ${className ?? ""}`}
      aria-hidden
    >
      <path d="M20.5 11.6a8 8 0 0 1-8.6 8 8.7 8.7 0 0 1-3.3-.7L3.5 20.5l1.7-4.4a8 8 0 0 1 1.4-8.4 8 8 0 0 1 13.9 3.9Z" />
    </svg>
  );
}

function IconSaved({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-5 w-5 ${className ?? ""}`}
      aria-hidden
    >
      <path d="M12 20.3 4.9 13.2a4.5 4.5 0 0 1 0-6.4 4.5 4.5 0 0 1 6.4 0l.7.7.7-.7a4.5 4.5 0 0 1 6.4 0 4.5 4.5 0 0 1 0 6.4Z" />
    </svg>
  );
}

const TABS: Tab[] = [
  { href: "/", label: "Home", Icon: IconHome },
  { href: "/listings", label: "Browse", Icon: IconBrowse },
  { href: "/post", label: "Sell", Icon: IconSell },
  { href: "/chat", label: "Messages", Icon: IconChat, badge: true },
  { href: "/saved", label: "Saved", Icon: IconSaved },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function TabLink({ tab, active }: { tab: Tab; active: boolean }) {
  const { Icon } = tab;
  return (
    <Link
      href={tab.href}
      aria-current={active ? "page" : undefined}
      className={`flex h-full flex-col items-center justify-center gap-1 px-1 transition-colors ${
        active
          ? "font-semibold text-emerald-600"
          : "font-medium text-zinc-500 hover:text-emerald-700"
      }`}
    >
      <span className="relative">
        <Icon />
        {tab.badge ? <UnreadBadge /> : null}
      </span>
      <span className="text-[10px] leading-none">{tab.label}</span>
    </Link>
  );
}

/** The only part that reads the URL — kept behind Suspense (see file head). */
function ActiveTab({ tab }: { tab: Tab }) {
  const pathname = usePathname();
  return <TabLink tab={tab} active={isActive(pathname, tab.href)} />;
}

export default function BottomNav() {
  return (
    <nav
      aria-label="Primary"
      className="bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 backdrop-blur sm:hidden"
    >
      <ul className="mx-auto flex h-full max-w-lg list-none">
        {TABS.map((tab) => (
          <li key={tab.href} className="min-w-0 flex-1">
            <Suspense fallback={<TabLink tab={tab} active={false} />}>
              <ActiveTab tab={tab} />
            </Suspense>
          </li>
        ))}
      </ul>
    </nav>
  );
}
