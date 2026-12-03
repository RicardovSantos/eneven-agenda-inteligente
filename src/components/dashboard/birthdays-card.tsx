import { Cake } from "lucide-react";
import Link from "next/link";
import { birthdayWhen } from "@/components/clients/view";
import type { BirthdayItem } from "@/server/clients";

/** Aniversariantes dos próximos 7 dias na Visão geral. Só aparece quando há alguém. */
export function BirthdaysCard({ items }: { items: BirthdayItem[] }) {
  if (items.length === 0) return null;
  const shown = items.slice(0, 5);
  return (
    <section aria-label="Aniversariantes" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Cake className="size-[18px] text-primary" aria-hidden="true" />
          Aniversariantes da semana
        </h2>
        <Link href="/painel/clientes/aniversariantes" className="text-sm font-semibold text-primary hover:underline">
          Ver todos
        </Link>
      </div>
      <ul className="flex flex-col gap-1.5 text-[0.9375rem]">
        {shown.map((c) => (
          <li key={c.id} className="flex justify-between gap-3">
            <Link href={`/painel/clientes/${c.id}`} className="min-w-0 truncate font-medium hover:underline">
              {c.name}
            </Link>
            <span className="shrink-0 tabular-nums text-ink-muted">{birthdayWhen(c.daysUntil)}</span>
          </li>
        ))}
      </ul>
      {items.length > shown.length ? (
        <p className="text-sm text-ink-muted">e mais {items.length - shown.length}</p>
      ) : null}
    </section>
  );
}
