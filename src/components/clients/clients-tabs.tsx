import Link from "next/link";
import { cn } from "@/lib/utils";

export type ClientsTab = "todos" | "aniversariantes" | "melhores";

const TABS: Array<{ id: ClientsTab; label: string; href: string }> = [
  { id: "todos", label: "Todos", href: "/painel/clientes" },
  { id: "aniversariantes", label: "Aniversariantes", href: "/painel/clientes/aniversariantes" },
  { id: "melhores", label: "Melhores clientes", href: "/painel/clientes/melhores" },
];

/** Abas da área de clientes. Só aparecem para quem pode ver aniversários e ranking (não para o profissional). */
export function ClientsTabs({ active }: { active: ClientsTab }) {
  return (
    <nav aria-label="Clientes" className="flex gap-2 overflow-x-auto">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === active ? "page" : undefined}
          className={cn(
            "flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-sm",
            tab.id === active
              ? "border-primary bg-primary-soft font-semibold text-primary"
              : "border-line bg-surface font-medium text-foreground hover:bg-primary-soft/60",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
