import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket as WSWebSocket } from 'ws';
import { getLanAddresses, loadConfig } from './server/config.ts';
import { createEmsApp } from './server/app.ts';
import { ChatService } from './server/services/chatService.ts';
import { hashToken } from './server/core/security.ts';

async function startServer() {
  const config = loadConfig();
  const { app, repo, shutdown } = createEmsApp(config);
  const chatService = new ChatService(repo, { uploadsDir: config.uploadsDir });

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(config.port, config.host, () => {
    const lans = getLanAddresses();
    console.log(`Meridian EMS running at http://localhost:${config.port}`);
    if (lans.length > 0 && config.host === '0.0.0.0') {
      console.log(`LAN access available at: ${lans.map((ip) => `http://${ip}:${config.port}`).join(', ')}`);
    }
  });

  // ---------- WebSocket chat server (same HTTP port, no extra port) ----------
  const { WebSocket } = await import('ws');
  const wss = new WebSocketServer({ server, path: '/api/chat/ws' });

  interface ChatClient {
    ws: WSWebSocket;
    userId: string;
    userName: string;
    roomId: string;
  }
  const clients = new Map<WSWebSocket, ChatClient>();

  function extractSessionToken(req: { headers: Record<string, string | string[] | undefined> }): string | null {
    const cookie = req.headers.cookie;
    if (!cookie) return null;
    const match = String(cookie).match(/(?:^|;\s*)ems_sid=([^;]+)/);
    return match ? match[1] : null;
  }

  function broadcast(roomId: string, payload: unknown, excludeWs?: WSWebSocket): void {
    const msg = JSON.stringify(payload);
    for (const [ws, client] of clients) {
      if (client.roomId !== roomId) continue;
      if (excludeWs && ws === excludeWs) continue;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
  }

  // Tell all chat clients when a message is deleted via HTTP DELETE
  server.on('request', (req, res) => {
    const match = req.url?.match(/^\/api\/chat\/messages\/([^/?]+)/);
    if (req.method !== 'DELETE' || !match) return;

    res.on('finish', () => {
      console.log('[Chat] DELETE status', res.statusCode);
      if (res.statusCode >= 300) return;
      const payload = JSON.stringify({ type: 'deleted', message_id: match[1] });
      for (const ws of clients.keys()) {
        if (ws.readyState === WebSocket.OPEN) ws.send(payload);
      }
    });
  });

  wss.on('connection', async (ws, req) => {
    const token = extractSessionToken(req as { headers: Record<string, string | string[] | undefined> });
    if (!token) {
      ws.close(1008, 'Authentication required');
      return;
    }

    const session = await (async () => {
      const sessions = await repo.read('sessions');
      const tokenHash = hashToken(token);
      return sessions.find((s) => s.token_hash === tokenHash && !s.revoked_at && !s.deleted_at);
    })();

    if (!session) {
      ws.close(1008, 'Invalid or expired session');
      return;
    }

    const now = Date.now();
    const expiresMs = Date.parse(session.expires_at);
    if (Number.isNaN(expiresMs) || expiresMs <= now) {
      ws.close(1008, 'Session expired');
      return;
    }

    const users = await repo.read('users');
    const user = users.find((u) => u.id === session.user_id && !u.deleted_at);
    if (!user || user.status !== 'active') {
      ws.close(1008, 'Account inactive');
      return;
    }

    const profiles = await repo.read('employee_profiles');
    const profile = user.employee_id ? profiles.find((p) => p.id === user.employee_id && !p.deleted_at) || null : null;
    const userName = profile?.full_name || user.email;

    // Default to the org-wide room
    const rooms = (await repo.read('chat_rooms')) as Array<{ id: string; type: string; deleted_at: string | null }>;
    const orgRoom = rooms.find((r) => r.type === 'org' && !r.deleted_at);
    if (!orgRoom) {
      ws.close(1011, 'No chat room available');
      return;
    }

    clients.set(ws, { ws, userId: user.id, userName, roomId: orgRoom.id });

    // Send recent history on connect
    const history = await chatService.listMessages(orgRoom.id, undefined, 1, 50);
    ws.send(JSON.stringify({ type: 'history', messages: history.items.reverse() }));

    // Announce presence
    broadcast(orgRoom.id, { type: 'presence', user_id: user.id, user_name: userName, online: true }, ws);

    ws.on('message', async (raw) => {
      try {
        const data = JSON.parse(String(raw));
        const client = clients.get(ws);
        if (!client) return;

        if (data.type === 'chat') {
          const message = await chatService.sendMessage({
            roomId: client.roomId,
            senderId: client.userId,
            senderName: client.userName,
            receiverId: data.receiver_id ?? null,
            type: data.type_msg || 'text',
            body: String(data.body || ''),
            fileName: data.file_name ?? null,
            fileUrl: data.file_url ?? null,
            fileSize: data.file_size ?? null,
            mimeType: data.mime_type ?? null,
            mentions: Array.isArray(data.mentions) ? data.mentions : [],
          });
          broadcast(client.roomId, { type: 'message', message });
        } else if (data.type === 'typing') {
          broadcast(client.roomId, {
            type: 'typing',
            user_id: client.userId,
            user_name: client.userName,
            is_typing: Boolean(data.is_typing),
          }, ws);
        } else if (data.type === 'read') {
          await chatService.markMessageRead(data.message_id, client.userId);
        }
      } catch {
        // ignore malformed WS messages
      }
    });

    ws.on('close', () => {
      const client = clients.get(ws);
      if (client) {
        broadcast(client.roomId, { type: 'presence', user_id: client.userId, user_name: client.userName, online: false });
        clients.delete(ws);
      }
    });
  });
  // --------------------------------------------------------------------------

  const handleShutdown = async (signal: string) => {
    console.log(`Received ${signal}; draining pending storage writes...`);
    wss.close();
    server.close(async () => {
      await shutdown();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8_000).unref();
  };

  process.on('SIGINT', () => void handleShutdown('SIGINT'));
  process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start Meridian EMS server:', err);
  process.exit(1);
});
