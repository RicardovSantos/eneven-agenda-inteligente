"use client";

import { Check, Copy, CreditCard, Loader2, QrCode } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cancelAction, depositStatusAction, retryDepositAction } from "@/app/agendamento/[token]/actions";
import { FormAlert } from "@/components/auth/form-alert";
import { ConfirmDialog } from "@/components/catalog/parts";
import { formatBRL } from "@/lib/format";
import type { DepositView } from "@/server/public/manage";
import type { BookingView } from "@/server/public/view";
import { BookingDetails } from "./booking-details";
import { brandButton, CompactBrand, outlineButton, textLink, type BookingTenant } from "./shell";

const POLL_MS = 4000;
/** Depois do prazo, continua conferindo um pouco (o pagamento pode ter sido feito no último minuto). */
const AFTER_DEADLINE_MS = 3 * 60_000;

function remaining(expiresAt: string, now: number): string {
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  const min = Math.floor(ms / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/**
 * Página de pagamento do sinal (`/agendamento/{token}` enquanto o agendamento espera o sinal). Pix com QR e
 * copia e cola, ou cartão pela página do Mercado Pago. Confere o status sozinha e, quando o pagamento é
 * confirmado (ou o prazo vence), recarrega para mostrar o resultado.
 */
export function DepositPayment({
  token,
  tenant,
  booking,
  deposit,
}: {
  token: string;
  tenant: BookingTenant;
  booking: BookingView;
  deposit: DepositView;
}) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"retry" | "cancel" | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const deadline = new Date(deposit.expiresAt).getTime();
  const expired = now >= deadline;
  const hasCharge = Boolean(deposit.pixQrCode || deposit.cardCheckoutUrl);
  const stopped = useRef(false);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    stopped.current = false;
    const poll = setInterval(async () => {
      if (stopped.current || Date.now() > deadline + AFTER_DEADLINE_MS) return;
      const result = await depositStatusAction(token).catch(() => null);
      if (result?.ok && result.status !== "awaiting_deposit") {
        stopped.current = true;
        router.refresh();
      }
    }, POLL_MS);
    return () => {
      stopped.current = true;
      clearInterval(poll);
    };
  }, [token, deadline, router]);

  async function copyPix() {
    if (!deposit.pixQrCode) return;
    try {
      await navigator.clipboard.writeText(deposit.pixQrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Não foi possível copiar. Selecione o código e copie.");
    }
  }

  async function retry() {
    setPending("retry");
    setError(null);
    const result = await retryDepositAction(token).catch(() => null);
    setPending(null);
    if (result?.ok) router.refresh();
    else setError(result && !result.ok ? result.error : "Não foi possível gerar o pagamento agora.");
  }

  async function giveUp() {
    setPending("cancel");
    setError(null);
    const result = await cancelAction(token).catch(() => null);
    setPending(null);
    setConfirmCancel(false);
    if (result?.ok) router.refresh();
    else setError(result && !result.ok ? result.error : "Não foi possível cancelar agora.");
  }

  return (
    <div className="flex min-h-dvh flex-col gap-6 px-5 pt-7 pb-5">
      <CompactBrand tenant={tenant} />

      <div className="flex flex-col gap-1.5">
        <h1 className="font-display text-[26px] font-semibold">Pague o sinal para confirmar</h1>
        <p className="m-0 text-[15px] text-ink-muted">
          Seu horário está reservado por{" "}
          <strong className="tabular-nums text-foreground" aria-live="off">{remaining(deposit.expiresAt, now)}</strong>.
          {" "}Depois do pagamento, ele é confirmado na hora.
        </p>
      </div>

      <div className="flex items-baseline justify-between rounded-panel border border-line p-[18px]">
        <span className="text-ink-muted">Sinal</span>
        <span className="text-2xl font-semibold tabular-nums">{formatBRL(deposit.amountCents)}</span>
      </div>

      {error ? <FormAlert>{error}</FormAlert> : null}

      {expired ? (
        <p role="status" className="m-0 flex items-center gap-2 rounded-xl bg-primary-soft px-4 py-3 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          O prazo terminou. Estamos conferindo se o pagamento chegou…
        </p>
      ) : !hasCharge ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm text-ink-muted">{deposit.chargeError ?? "Estamos preparando o pagamento…"}</p>
          <button type="button" onClick={retry} disabled={pending !== null} className={brandButton}>
            {pending === "retry" ? <Loader2 className="size-[18px] animate-spin" aria-hidden="true" /> : null}
            Gerar pagamento
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {deposit.pixQrCode ? (
            <section aria-labelledby="pix-title" className="flex flex-col gap-3">
              <h2 id="pix-title" className="flex items-center gap-2 text-lg font-semibold"><QrCode className="size-5" aria-hidden="true" />Pix</h2>
              {deposit.pixQrBase64 ? (
                // eslint-disable-next-line @next/next/no-img-element -- QR em data URI gerado pelo Mercado Pago
                <img src={`data:image/png;base64,${deposit.pixQrBase64}`} alt="QR Code do Pix" width={220} height={220} className="self-center rounded-xl bg-white p-2" />
              ) : null}
              <p className="m-0 text-sm text-ink-muted">No app do seu banco, escolha Pix copia e cola e cole o código abaixo.</p>
              <div className="flex items-stretch gap-2">
                <input readOnly value={deposit.pixQrCode} aria-label="Código Pix copia e cola" onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm" />
                <button type="button" onClick={copyPix} className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl bg-(--brand) px-4 font-semibold text-white">
                  {copied ? <Check className="size-[18px]" aria-hidden="true" /> : <Copy className="size-[18px]" aria-hidden="true" />}
                  {copied ? "Copiado" : "Copiar"}
                </button>
              </div>
            </section>
          ) : null}

          {deposit.cardCheckoutUrl ? (
            <section aria-labelledby="card-title" className="flex flex-col gap-3">
              <h2 id="card-title" className="flex items-center gap-2 text-lg font-semibold"><CreditCard className="size-5" aria-hidden="true" />Cartão</h2>
              <a href={deposit.cardCheckoutUrl} rel="noopener noreferrer" className={deposit.pixQrCode ? outlineButton : brandButton}>
                Pagar com cartão no Mercado Pago
              </a>
              <p className="m-0 text-xs text-ink-muted">Você vai para a página segura do Mercado Pago e volta para cá depois de pagar.</p>
            </section>
          ) : null}
        </div>
      )}

      <BookingDetails booking={booking} tenant={tenant} depositCents={deposit.amountCents} />

      <div className="mt-auto flex flex-col gap-2.5">
        <button type="button" onClick={() => setConfirmCancel(true)} disabled={pending !== null} className={textLink}>
          Desistir deste horário
        </button>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title="Desistir deste horário?"
        confirmLabel={pending === "cancel" ? "Desistindo…" : "Desistir"}
        onConfirm={giveUp}
        onCancel={() => setConfirmCancel(false)}
        pending={pending === "cancel"}
      >
        <p className="m-0">O horário volta a ficar livre. Se você já pagou, não desista: aguarde a confirmação.</p>
      </ConfirmDialog>
    </div>
  );
}
