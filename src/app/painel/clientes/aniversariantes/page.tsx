import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { EmptyState } from "@/components/catalog/parts";
import { ClientsTabs } from "@/components/clients/clients-tabs";
import { birthdayLabel, birthdayWhen } from "@/components/clients/view";
import { birthdayText, buildWhatsAppLink } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";
import { listBirthdays, type BirthdayWindow } from "@/server/clients";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Aniversariantes" };

const WINDOWS: Array<{ param: string; window: BirthdayWindow; label: string; empty: string }> = [
  { param: "hoje", window: "today", label: "Hoje", empty: "Ninguém faz aniversário hoje." },
  { param: "semana", window: "week", label: "Próximos 7 dias", empty: "Ninguém faz aniversário nos próximos 7 dias." },
  { param: "mes", window: "month", label: "Este mês", empty: "Ninguém faz aniversário neste mês." },
];

export default async function AniversariantesPage({ searchParams }: PageProps<"/painel/clientes/aniversariantes">) {
  const data = await requirePanelRole(["owner", "reception"]);
  const raw = (await searchParams).quando;
  const param = Array.isArray(raw) ? raw[0] : raw;
  const current = WINDOWS.find((w) => w.param === param) ?? WINDOWS[1];
  const { items, business } = await listBirthdays(
    await getDb(),
    { tenantId: data.session.tenantId, userId: data.session.userId, role: data.session.role! },
    { window: current.window },
  );

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-[1.375rem] font-semibold lg:text-[1.75rem]">Aniversariantes</h1>
        <ClientsTabs active="aniversariantes" />
        <div role="group" aria-label="Período" className="flex flex-wrap gap-2">
          {WINDOWS.map((w) => (
            <Link
              key={w.param}
              href={`/painel/clientes/aniversariantes?quando=${w.param}`}
              aria-current={w === current ? "true" : undefined}
              className={cn(
                "flex min-h-9 items-center rounded-full border px-3 text-[0.8125rem]",
                w === current
                  ? "border-primary bg-primary-soft font-semibold text-primary"
                  : "border-line bg-surface font-medium text-foreground hover:bg-primary-soft/60",
              )}
            >
              {w.label}
            </Link>
          ))}
        </div>
      </header>

      {items.length === 0 ? (
        <EmptyState
          title={current.empty}
          text="Para aparecer aqui, cadastre o dia e o mês do aniversário na ficha do cliente (Editar dados)."
        />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface">
          {items.map((c) => (
            <li key={c.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
              <Link href={`/painel/clientes/${c.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5 text-foreground">
                <span className="truncate text-base font-semibold">{c.name}</span>
                <span className={cn("truncate text-[0.8125rem] tabular-nums", c.daysUntil === 0 ? "font-semibold text-primary" : "text-ink-muted")}>
                  {birthdayLabel(c.birthDay, c.birthMonth)} · {birthdayWhen(c.daysUntil)}
                </span>
              </Link>
              <a
                href={buildWhatsAppLink(c.phone, birthdayText(c.name, business))}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Enviar parabéns a ${c.name} pelo WhatsApp`}
                className="flex min-h-11 shrink-0 items-center gap-2 rounded-field border border-line px-3.5 text-sm font-semibold text-primary hover:bg-primary-soft"
              >
                <MessageCircle className="size-[18px]" aria-hidden="true" />
                Parabéns
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-ink-muted">
        O botão abre o WhatsApp com a mensagem pronta. Você confere, edita se quiser e envia: nada sai sozinho.
      </p>
    </div>
  );
}
