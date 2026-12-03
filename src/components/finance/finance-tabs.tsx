"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export type FinanceTab = { href: string; label: string };

/** Abas do Financeiro (Resumo · Despesas · Comissões). Mantém o mês escolhido ao trocar de aba. */
export function FinanceTabs({ tabs }: { tabs: FinanceTab[] }) {
  const pathname = usePathname();
  const mes = useSearchParams().get("mes");
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="Seções do financeiro" className="flex gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={mes ? `${t.href}?mes=${mes}` : t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:min-h-10",
              active ? "bg-primary text-primary-foreground" : "text-ink-muted hover:bg-primary-soft hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
