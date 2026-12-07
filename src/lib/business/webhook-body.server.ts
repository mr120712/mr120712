// @polsia:user-owned — corpo GREZZO di un webhook, con limite di dimensione (la firma Stripe si
// calcola sui byte esatti ricevuti: niente JSON.parse prima della verifica).
import 'server-only';

export const WEBHOOK_MAX_BYTES = 256 * 1024;

export async function readRawBodyLimited(
  request: Request,
  maxBytes = WEBHOOK_MAX_BYTES,
): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
