// Persistencia en archivo local (modo desarrollo y respaldo): escritura atómica, copias y recuperación.
import fs from 'node:fs';
import path from 'node:path';
import { computeView } from './ledger.mjs';

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** Completa campos que versiones anteriores no tenían. `seedPath` es opcional (solo para la conciliación). */
export function migrate(s, seedPath) {
  if (!s.meta.reconciliation) {
    try { s.meta.reconciliation = JSON.parse(fs.readFileSync(seedPath, 'utf8')).meta.reconciliation ?? []; } catch { s.meta.reconciliation = []; }
  }
  s.settings ||= { display_currency: 'COP' };
  s.wealth ||= { unlocked: {} };
  s.quotes ||= {}; s.quote_history ||= []; s.snapshots ||= []; s.audit ||= [];
  s.fx.history ||= [];
  return s;
}

export class FileStore {
  sync = true;
  constructor({ dataDir, seedPath, now = () => new Date() }) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'patrimonio.json');
    this.backups = path.join(dataDir, 'backups');
    this.seedPath = seedPath;
    this.now = now;
    this.lastBackup = 0;
    fs.mkdirSync(this.backups, { recursive: true });
  }

  load() {
    const audit = (s, action, entity, id, detail) => s.audit.push({ ts: this.now().toISOString(), action, entity, id, detail: detail ?? null });
    if (fs.existsSync(this.file)) {
      try { return migrate(JSON.parse(fs.readFileSync(this.file, 'utf8')), this.seedPath); }
      catch (e) {
        const bad = this.file + `.corrupto-${stamp(this.now())}`;
        fs.copyFileSync(this.file, bad);
        const files = fs.readdirSync(this.backups).filter((f) => f.endsWith('.json')).sort().reverse();
        for (const last of files) {
          let s;
          try { s = migrate(JSON.parse(fs.readFileSync(path.join(this.backups, last), 'utf8')), this.seedPath); computeView(s); } catch { continue; } // copia inservible: probar la anterior
          audit(s, 'sistema.recuperar', 'archivo', 'patrimonio.json', { motivo: String(e.message), desde: last, copia_danada: path.basename(bad) });
          this.save(s, { backup: false });
          return s;
        }
        throw new Error('patrimonio.json está dañado y no hay copias: ' + e.message);
      }
    }
    const s = migrate(JSON.parse(fs.readFileSync(this.seedPath, 'utf8')), this.seedPath);
    const iso = this.now().toISOString();
    s.meta.created_at = iso;
    for (const m of s.movements) m.ts = iso;
    audit(s, 'sistema.importar', 'documento', s.meta.source_document.filename, { movimientos: s.movements.length, nota: 'Corte inicial importado sin alterar cantidades, costos, tasas ni plazos.' });
    this.save(s, { backup: false });
    return s;
  }

  save(state, { backup = true } = {}) {
    const t = this.now().getTime();
    if (backup && fs.existsSync(this.file) && (t - this.lastBackup > 3600_000 || backup === 'force')) {
      let valid = true;
      try { JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { valid = false; } // nunca guardar como copia un archivo dañado
      if (valid) {
        fs.copyFileSync(this.file, path.join(this.backups, `patrimonio-${stamp(this.now())}.json`));
        this.lastBackup = t;
      }
      const all = fs.readdirSync(this.backups).filter((f) => f.endsWith('.json')).sort();
      for (const f of all.slice(0, Math.max(0, all.length - 300))) fs.unlinkSync(path.join(this.backups, f));
    }
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, JSON.stringify(state, null, 1)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, this.file);
  }
}
