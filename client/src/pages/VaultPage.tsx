import type { ReactNode } from 'react';
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 text-sm text-slate-700 min-w-0">
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      {children}
    </section>
  );
}
