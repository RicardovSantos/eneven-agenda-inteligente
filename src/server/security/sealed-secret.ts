import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

export type Sealer = {
  /** Cifra autenticada (AES-256-GCM) presa ao `context` (ex.: id da linha): um valor copiado para outra linha não abre. */
  seal(context: string, value: string): string;
  open(context: string, sealed: string): string;
};

/**
 * Cifra para segredos guardados no banco (tokens de integrações). A chave é derivada do SESSION_SECRET com um
 * rótulo próprio por uso, então um segredo de uma integração nunca abre com a chave de outra.
 */
export function createSealer(label: string): Sealer {
  const key = (): Buffer => {
    const secret = process.env.SESSION_SECRET;
    if (!secret && (process.env.NODE_ENV === "production" || process.env.APP_URL?.startsWith("https://"))) throw new Error("SESSION_SECRET não definido.");
    return createHmac("sha256", secret || "segredo-de-teste-local").update(label).digest();
  };
  return {
    seal(context, value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key(), iv);
      cipher.setAAD(Buffer.from(context));
      const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
    },
    open(context, sealed) {
      const parts = sealed.split(".");
      if (parts.length !== 3) throw new Error("Segredo cifrado inválido.");
      const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, "base64url"));
      const decipher = createDecipheriv("aes-256-gcm", key(), iv);
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    },
  };
}
