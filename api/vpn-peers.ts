import { createClient } from '@supabase/supabase-js';

// Aplica los peers de la intranet en el servidor VPN que les corresponde, a través de vpn-api.
//   { action: 'apply',  peerId }    crea (o quita, si está en pending_remove) un peer
//   { action: 'apply',  tunnelId }  sincroniza todos los peers de un túnel
//   { action: 'detach', companyId } quita del servidor los peers de una empresa antes de borrarla
//   { action: 'test',   tunnelId }  comprueba la conexión con el servidor sin cambiar nada
//
// Variable de entorno VPN_API_SERVERS, indexada por el nombre del servidor en la intranet:
//   {"Servidor 38":{"url":"https://...","key":"..."}}

const PEER_FIELDS =
  'id, ip, public_key, status, sync_status, ' +
  'vpn_companies!inner(id, tunnel_id, vpn_tunnels!inner(auto_sync_server, vpn_servers(name)))';

interface ServerApi {
  url: string;
  key: string;
}

/** El servidor no contestó; no tiene sentido seguir intentando con los demás peers. */
class Unreachable extends Error {}

async function callServer(server: ServerApi, method: 'POST' | 'DELETE', body: object) {
  let response: Response;
  try {
    response = await fetch(`${server.url.replace(/\/+$/, '')}/peers`, {
      method,
      headers: { 'X-Agent-Key': server.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Unreachable('El servidor VPN no responde.');
  }
  if (response.ok) return;
  const data: any = await response.json().catch(() => null);
  if (!data?.error) throw new Unreachable(`El servidor VPN no responde (HTTP ${response.status}).`);
  throw new Error(data.error);
}

/** Consulta el estado de vpn-api (solo lectura) y explica en qué punto falla. */
async function testServer(server: ServerApi) {
  const start = Date.now();
  let response: Response;
  try {
    response = await fetch(`${server.url.replace(/\/+$/, '')}/status`, {
      headers: { 'X-Agent-Key': server.key },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, error: 'El servidor no responde. Revisa la dirección, cloudflared y que el servidor esté encendido.' };
  }
  const data: any = await response.json().catch(() => null);
  if (response.ok && data?.status === 'ok') {
    return { ok: true, interface: data.interface, peers: data.peers, ms: Date.now() - start };
  }
  if (response.status === 401) {
    return { ok: false, error: 'La clave configurada en Vercel no coincide con la del servidor.' };
  }
  if (data?.error) return { ok: false, error: `La API respondió, pero falló WireGuard: ${data.error}` };
  return { ok: false, error: `No se llegó a la API (HTTP ${response.status}). Revisa la tarea "VPN API" y cloudflared.` };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido.' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return res.status(500).json({ error: 'Configuración de Supabase no disponible en el servidor.' });
  }

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Sesión requerida.' });

  // Se consulta con la sesión del usuario, así que aplican las mismas políticas RLS.
  const supabase: any = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: auth } = await supabase.auth.getUser(token);
    if (!auth?.user) return res.status(401).json({ error: 'Sesión no válida o vencida.' });

    const { data: profile } = await supabase.from('users').select('role').eq('id', auth.user.id).single();
    const role = profile?.role;
    if (!['ADMIN', 'TECH', 'SOPORTE'].includes(role)) {
      return res.status(403).json({ error: 'No tienes permiso para gestionar la VPN.' });
    }
    const canRemove = role === 'ADMIN' || role === 'TECH';

    const { action, peerId, tunnelId, companyId } = req.body || {};
    if (action === 'test' && tunnelId) {
      const { data: tunnel, error: tunnelError } = await supabase
        .from('vpn_tunnels').select('vpn_servers(name)').eq('id', tunnelId).single();
      if (tunnelError) throw tunnelError;

      let configured: Record<string, ServerApi>;
      try {
        configured = JSON.parse(process.env.VPN_API_SERVERS || '{}');
      } catch {
        return res.status(200).json({ ok: false, error: 'VPN_API_SERVERS no es un JSON válido.' });
      }
      const name = tunnel.vpn_servers?.name;
      const target = configured[name];
      if (!target?.url || !target?.key) {
        return res.status(200).json({ ok: false, error: `El servidor "${name}" no está configurado en VPN_API_SERVERS.` });
      }
      return res.status(200).json(await testServer(target));
    }

    let query = supabase.from('vpn_peers').select(PEER_FIELDS);
    if (action === 'apply' && peerId) query = query.eq('id', peerId);
    else if (action === 'apply' && tunnelId) query = query.eq('vpn_companies.tunnel_id', tunnelId);
    else if (action === 'detach' && companyId) query = query.eq('company_id', companyId);
    else return res.status(400).json({ error: 'Petición no válida.' });

    if (action === 'detach' && !canRemove) {
      return res.status(403).json({ error: 'No tienes permiso para eliminar equipos.' });
    }

    const { data: peers, error } = await query;
    if (error) throw error;

    let servers: Record<string, ServerApi>;
    try {
      servers = JSON.parse(process.env.VPN_API_SERVERS || '{}');
    } catch {
      return res.status(500).json({ error: 'VPN_API_SERVERS no es un JSON válido.' });
    }

    const results: { peerId: string; ok: boolean; error?: string }[] = [];
    let unreachable = '';

    for (const peer of peers as any[]) {
      const tunnel = peer.vpn_companies.vpn_tunnels;
      const removing = action === 'detach' || peer.sync_status === 'pending_remove';
      if (!tunnel.auto_sync_server || !peer.public_key || !peer.ip) continue;
      if (!removing && peer.status !== 'Activo') continue;
      // Los manuales solo se registran si se pide uno por uno.
      if (!removing && tunnelId && peer.sync_status === 'manual') continue;

      const serverName = tunnel.vpn_servers?.name;
      const server = servers[serverName];
      let failure = '';

      // Un equipo manual en un servidor sin API no debe impedir borrar la empresa.
      if (action === 'detach' && peer.sync_status === 'manual' && !server?.url) continue;

      if (removing && !canRemove) {
        failure = 'Solo un administrador o técnico puede eliminar equipos.';
      } else if (!server?.url || !server?.key) {
        failure = `El servidor "${serverName}" no está configurado en VPN_API_SERVERS.`;
      } else if (unreachable) {
        failure = unreachable;
      } else {
        try {
          if (removing) await callServer(server, 'DELETE', { publicKey: peer.public_key });
          else await callServer(server, 'POST', { publicKey: peer.public_key, ip: peer.ip });
        } catch (err: any) {
          failure = err.message;
          if (err instanceof Unreachable) unreachable = failure;
        }
      }

      // Al desvincular una empresa no se toca la base: el borrado lo hace la intranet después.
      if (action === 'apply') {
        const table = supabase.from('vpn_peers');
        let change;
        if (removing && !failure) {
          change = table.delete();
        } else if (removing) {
          // Se conserva pending_remove para no perder la orden de borrado.
          change = table.update({ sync_error: failure });
        } else {
          change = table.update(
            failure
              ? { sync_status: 'error', sync_error: failure }
              : { sync_status: 'synced', sync_error: null, synced_at: new Date().toISOString() }
          );
        }
        const { error: saveError } = await change.eq('id', peer.id);
        if (saveError && !failure) failure = `No se pudo guardar el resultado: ${saveError.message}`;
      }

      results.push({ peerId: peer.id, ok: !failure, ...(failure && { error: failure }) });
    }

    return res.status(200).json({ results });
  } catch (err: any) {
    console.error('Error en vpn-peers:', err);
    return res.status(500).json({ error: err.message || 'Error interno del servidor.' });
  }
}
