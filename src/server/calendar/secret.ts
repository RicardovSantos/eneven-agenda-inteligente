import { createSealer } from "@/server/security/sealed-secret";

/** Chave derivada do SESSION_SECRET (mesmo padrão do WhatsApp): sem nova variável de ambiente. */
const sealer = createSealer("google-calendar-token-v1");

/** Cifra autenticada (AES-256-GCM) presa ao `context` (ex.: id da conexão): um valor copiado para outra linha não abre. */
export const sealSecret = sealer.seal;
export const openSecret = sealer.open;
