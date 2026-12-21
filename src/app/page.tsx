const CATEGORIES = [
  "Mobile Phones",
  "Electronics",
  "Cars & Vehicles",
  "Furniture",
  "Fashion",
  "Jobs",
  "Real Estate",
  "Services",
];

export default function Home() {
  return (
    <div className="flex flex-col min-h-screen bg-zinc-50 text-zinc-900">
      {/* Header */}
      <header className="bg-white border-b border-zinc-200">
        <div className="mx-auto max-w-6xl px-4 py-4 flex items-center justify-between gap-4">
          <span className="text-xl font-bold tracking-tight">
            Marketplace<span className="text-emerald-600">.</span>
          </span>
          <nav className="flex items-center gap-3 text-sm font-medium">
            <a href="#" className="hidden sm:inline text-zinc-600 hover:text-zinc-900">
              Sign in
            </a>
            <a
              href="#"
              className="rounded-full bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700"
            >
              Post an Ad — Free
            </a>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="bg-white border-b border-zinc-200">
          <div className="mx-auto max-w-6xl px-4 py-14 text-center">
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
              Buy &amp; sell near you. <span className="text-emerald-600">Free.</span>
            </h1>
            <p className="mt-4 text-lg text-zinc-600">
              Post an ad in minutes, no fees. Chat directly with buyers and sellers.
            </p>
            <div className="mt-8 mx-auto flex max-w-xl items-center gap-2 rounded-full border border-zinc-300 bg-white p-2 shadow-sm">
              <input
                type="search"
                placeholder="Search for anything…"
                className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm outline-none"
              />
              <button className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
                Search
              </button>
            </div>
          </div>
        </section>

        {/* Categories */}
        <section className="mx-auto max-w-6xl px-4 py-10">
          <h2 className="text-lg font-semibold">Browse categories</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CATEGORIES.map((cat) => (
              <li key={cat}>
                <a
                  href="#"
                  className="block rounded-lg border border-zinc-200 bg-white px-4 py-5 text-center text-sm font-medium shadow-sm hover:border-emerald-600 hover:text-emerald-700"
                >
                  {cat}
                </a>
              </li>
            ))}
          </ul>
        </section>

        {/* Latest ads placeholder */}
        <section className="mx-auto max-w-6xl px-4 pb-14">
          <h2 className="text-lg font-semibold">Latest ads</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="rounded-lg border border-dashed border-zinc-300 bg-white p-4 text-center text-sm text-zinc-400"
              >
                Ad #{i + 1}
              </div>
            ))}
          </div>
          <p className="mt-4 text-center text-sm text-zinc-500">
            Ads will appear here once the database is connected.
          </p>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-6 text-center text-sm text-zinc-500">
          Marketplace — Phase 1 build in progress.
        </div>
      </footer>
    </div>
  );
}
