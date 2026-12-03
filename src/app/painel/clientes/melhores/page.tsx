import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/db/client";
import { EmptyState } from "@/components/catalog/parts";
import { ClientsTabs } from "@/components/clients/clients-tabs";
import { dmy } from "@/components/clients/view";
import { formatBRL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { localDateOf } from "@/server/agenda/time";
import { listTopClients, TOP_CLIENTS_LIMIT, type TopClientPeriod, type TopClientSort } from "@/server/clients";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Melhores clientes" };

const PERIODS: Array<{ param: string; period: TopClientPeriod; label: string }> = [
  { param: "90d", period: "90d", label: "90 dias" },
  { param: "12m", period: "12m", label: "12 meses" },
  { param: "tudo", period: "all", label: "Tudo" },
];
const SORTS: Array<{ param: string; sort: TopClientSort; label: string }> = [
  { param: "gasto", sort: "total", label: "Mais gastaram" },
  { param: "visitas", sort: "visits", label: "Mais vieram" },
];

const chip = (on: boolean) =>
  cn(
    "flex min-h-9 items-center rounded-full border px-3 text-[0.8125rem]",
    on
      ? "border-primary bg-primary-soft font-semibold text-primary"
      : "border-line bg-surface font-medium text-foreground hover:bg-primary-soft/60",
  );

export default async function MelhoresClientesPage({ searchParams }: PageProps<"/painel/clientes/melhores">) {
  const data = await requirePanelRole(["owner", "reception"]);
  const params = await searchParams;
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const period = PERIODS.find((p) => p.param === pick(params.periodo)) ?? PERIODS[0];
  const sort = SORTS.find((s) => s.param === pick(params.ordem)) ?? SORTS[0];
  const href = (p: string, o: string) => `/painel/clientes/melhores?periodo=${p}&ordem=${o}`;

  const items = await listTopClients(
    await getDb(),
    { tenantId: data.session.tenantId, userId: data.session.userId, role: data.session.role! },
    { period: period.period, sort: sort.sort },
  );

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-4">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-[1.375rem] font-semibold lg:text-[1.75rem]">Melhores clientes</h1>
        <ClientsTabs active="melhores" />
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <div role="group" aria-label="Período" className="flex flex-wrap gap-2">
            {PERIODS.map((p) => (
              <Link key={p.param} href={href(p.param, sort.param)} aria-current={p === period ? "true" : undefined} className={chip(p === period)}>
                {p.label}
              </Link>
            ))}
          </div>
          <div role="group" aria-label="Ordenar por" className="flex flex-wrap gap-2">
            {SORTS.map((s) => (
              <Link key={s.param} href={href(period.param, s.param)} aria-current={s === sort ? "true" : undefined} className={chip(s === sort)}>
                {s.label}
              </Link>
            ))}
          </div>
        </div>
      </header>

      {items.length === 0 ? (
        <EmptyState
          title="Ainda não há atendimentos concluídos neste período."
          text="O ranking usa só atendimentos marcados como “Atendido”. Faltas e cancelamentos não contam."
        />
      ) : (
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[560px] border-collapse text-[0.9375rem]">
            <thead>
              <tr className="text-left text-[0.8125rem] text-ink-muted">
                <th scope="col" className="border-b border-line px-4 py-3 font-semibold">#</th>
                <th scope="col" className="border-b border-line px-3 py-3 font-semibold">Cliente</th>
                <th scope="col" className="border-b border-line px-3 py-3 text-right font-semibold">Visitas</th>
                <th scope="col" className="border-b border-line px-3 py-3 text-right font-semibold">Total gasto</th>
                <th scope="col" className="border-b border-line px-3 py-3 text-right font-semibold">Ticket médio</th>
                <th scope="col" className="border-b border-line px-4 py-3 text-right font-semibold">Última visita</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c, i) => (
                <tr key={c.id}>
                  <td className="border-b border-line/60 px-4 py-3 tabular-nums text-ink-muted">{i + 1}</td>
                  <td className="border-b border-line/60 px-3 py-3">
                    <Link href={`/painel/clientes/${c.id}`} className="font-semibold text-foreground hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="border-b border-line/60 px-3 py-3 text-right tabular-nums">{c.visits}</td>
                  <td className="border-b border-line/60 px-3 py-3 text-right tabular-nums">{formatBRL(c.totalCents)}</td>
                  <td className="border-b border-line/60 px-3 py-3 text-right tabular-nums">{formatBRL(c.averageTicketCents)}</td>
                  <td className="border-b border-line/60 px-4 py-3 text-right tabular-nums">{dmy(localDateOf(c.lastVisitAt, data.timezone))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-sm text-ink-muted">
        Conta só atendimentos marcados como “Atendido”, pelo valor do agendamento. Mostra até {TOP_CLIENTS_LIMIT} clientes.
      </p>
    </div>
  );
}
