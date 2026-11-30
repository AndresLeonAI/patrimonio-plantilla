// Cifrado de aplicación: AES-256-GCM con la clave solo en el entorno del servidor (nunca en la base ni en el repositorio).
// Formato: "v1.<iv>.<etiqueta>.<texto cifrado>" en base64url. El ID del usuario va como dato autenticado (AAD):
// una fila copiada a otro usuario no se puede descifrar.
import crypto from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const unb64 = (s) => Buffer.from(s, 'base64url');

export function parseKey(raw, name = 'DATA_ENCRYPTION_KEY') {
  if (!raw) throw new Error(`Falta ${name}`);
  const k = Buffer.from(String(raw).trim(), 'base64');
  if (k.length !== 32) throw new Error(`${name} debe ser de 32 bytes en base64`);
  return k;
}
export const generateKey = () => crypto.randomBytes(32).toString('base64');

export function encrypt(obj, key, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  c.setAAD(Buffer.from(String(aad)));
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return `v1.${b64(iv)}.${b64(c.getAuthTag())}.${b64(ct)}`;
}

/** Descifra con la clave vigente y, si se rota, con la anterior (`keys` = [vigente, anterior?]). */
export function decrypt(payload, keys, aad) {
  const [v, iv, tag, ct] = String(payload).split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('Formato de datos cifrados no reconocido');
  for (const key of [].concat(keys).filter(Boolean)) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, unb64(iv), { authTagLength: 16 });
      d.setAAD(Buffer.from(String(aad)));
      d.setAuthTag(unb64(tag));
      return JSON.parse(Buffer.concat([d.update(unb64(ct)), d.final()]).toString('utf8'));
    } catch { /* probar la clave anterior */ }
  }
  throw new Error('No se pudieron descifrar los datos (clave incorrecta o datos alterados)');
}
