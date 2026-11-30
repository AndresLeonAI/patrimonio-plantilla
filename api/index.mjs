// Entrada de Vercel: una sola función atiende todo /api/* (ver vercel.json).
import { createProdHandler } from '../lib/prod.mjs';

const handler = createProdHandler();
export default handler;
