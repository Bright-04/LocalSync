import type { ReactNode } from 'react';

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-white/5 p-6">
      <h2 className="font-semibold text-white">{title}</h2>
      <div className="mt-2 text-sm text-slate-400">{children}</div>
    </section>
  );
}
