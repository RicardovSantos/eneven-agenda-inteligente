// Gera public/app-icons/calendar-v1-monochrome.png: silhueta branca opaca sobre fundo transparente,
// usada como ícone pequeno das notificações no Android (o sistema só olha o canal alfa).
// Uso: node scripts/pwa/make-monochrome-icon.mjs   (o resultado é versionado no Git)
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = path.join(root, "public/app-icons/calendar-v1-512.png");
const target = path.join(root, "public/app-icons/calendar-v1-monochrome.png");

const SIZE = 512;
const INNER = 400; // margem de ~11% de cada lado
const LUMINANCE_CUT = 170; // abaixo disso é traço do símbolo; acima é fundo

const { data, info } = await sharp(source).flatten({ background: "#ffffff" }).grayscale().raw().toBuffer({ resolveWithObject: true });
const alpha = Buffer.alloc(info.width * info.height);
for (let i = 0; i < alpha.length; i += 1) alpha[i] = data[i] < LUMINANCE_CUT ? 255 : 0;

// Máscara binária suavizada só nas bordas (borrão leve + novo corte) para não serrilhar.
const mask = await sharp(alpha, { raw: { width: info.width, height: info.height, channels: 1 } })
  .blur(0.8)
  .threshold(128)
  .resize(INNER, INNER, { fit: "contain", background: "#000000" })
  .extend({ top: (SIZE - INNER) / 2, bottom: (SIZE - INNER) / 2, left: (SIZE - INNER) / 2, right: (SIZE - INNER) / 2, background: "#000000" })
  .removeAlpha()
  .grayscale()
  .raw()
  .toBuffer({ resolveWithObject: true });
if (mask.info.channels !== 1 || mask.info.width !== SIZE || mask.info.height !== SIZE) throw new Error("máscara com formato inesperado");

const rgba = Buffer.alloc(SIZE * SIZE * 4);
for (let i = 0; i < SIZE * SIZE; i += 1) {
  rgba[i * 4] = 255; rgba[i * 4 + 1] = 255; rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = mask.data[i] > 127 ? 255 : 0;
}
await sharp(rgba, { raw: { width: SIZE, height: SIZE, channels: 4 } }).png({ compressionLevel: 9 }).toFile(target);
console.log("gerado:", path.relative(root, target));
