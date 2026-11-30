// Genera tus claves propias: la de cifrado de datos y el secreto del cron. Guárdalas en tu gestor de contraseñas;
// van solo a las variables de entorno de Vercel y a tu .env local (que no se sube a Git).
import crypto from 'node:crypto';

console.log('DATA_ENCRYPTION_KEY=' + crypto.randomBytes(32).toString('base64'));
console.log('CRON_SECRET=' + crypto.randomBytes(32).toString('hex'));
console.error('\nGuárdalas ahora. Si pierdes DATA_ENCRYPTION_KEY, los datos cifrados no se pueden recuperar.');
