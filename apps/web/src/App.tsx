export function App() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <h1 className="text-lg font-semibold tracking-tight">StrataTriage</h1>
          <span className="text-sm text-slate-500">AI-assisted ticket triage</span>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-4 p-4 md:grid-cols-[280px_1fr]">
        <aside
          aria-label="Tickets"
          className="rounded-lg border border-slate-200 bg-white p-4"
        >
          <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-slate-500">
            Tickets
          </h2>
          <p className="text-sm text-slate-400">No tickets in this session yet.</p>
        </aside>

        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-base font-semibold">Submit a ticket</h2>
          <p className="text-sm text-slate-500">
            The ticket form, live triage stream and draft editor will live here.
          </p>
        </section>
      </main>
    </div>
  );
}
