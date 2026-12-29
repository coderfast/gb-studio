// Cliente CDP mínimo sobre el WebSocket nativo de Node 24 (sin dependencias).
// Compatible con el puerto remoto de depuración de Electron (--remote-debugging-port).

export class CdpClient {
  constructor() { this.ws = null; this.id = 0; this.pending = new Map(); this.closed = false; }

  static async listTargets(port) {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (!res.ok) throw new Error(`CDP /json/list HTTP ${res.status}`);
    return res.json();
  }

  static async waitForPort(port, { attempts = 20, delayMs = 400 } = {}) {
    for (let i = 0; i < attempts; i++) {
      try { const t = await CdpClient.listTargets(port); if (t.length) return t; }
      catch { /* aún no levanta */ }
      await new Promise(r => setTimeout(r, delayMs));
    }
    throw new Error(`puerto ${port} no responde tras ${attempts} intentos`);
  }

  connect(wsUrl) {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(new Error(`WebSocket error: ${e.message || "fallo de conexión"}`));
      this.ws.onclose = () => { this.closed = true; for (const p of this.pending.values()) p.reject(new Error("CDP cerrado")); this.pending.clear(); };
      this.ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.id != null && this.pending.has(msg.id)) {
          const { resolve: r, reject: j } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) j(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          else r(msg.result);
        }
      };
    });
  }

  send(method, params = {}, timeoutMs = 15000) {
    if (!this.ws || this.closed) return Promise.reject(new Error("no conectado"));
    const id = ++this.id;
    const payload = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`timeout CDP ${method}`)); }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      this.ws.send(payload);
    });
  }

  close() { try { this.ws && this.ws.close(); } catch { /* ignore */ } this.ws = null; this.closed = true; }
}
