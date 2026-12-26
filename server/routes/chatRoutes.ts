import type { Express, RequestHandler } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import type { AppConfig } from '../config.ts';
import type { JsonRepository } from '../storage/jsonRepository.ts';
import { ChatService, type SendMessageInput } from '../services/chatService.ts';
import { safeResolveChildPath, detectSafeFileType } from '../core/security.ts';
import type { ChatMessageRecord } from '../types.ts';

const PREVIEWABLE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

/**
 * Registers chat HTTP routes on the Express app.
 * All routes require an active session (requireAuth).
 */
export function registerChatRoutes(
  app: Express,
  repo: JsonRepository,
  config: AppConfig,
  requireAuth: RequestHandler
): void {
  const chatService = new ChatService(repo, { uploadsDir: config.uploadsDir });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.chatMaxUploadBytes },
  });

  // List rooms (org-wide room is seeded on first-run setup)
  app.get('/api/chat/rooms', requireAuth, async (_req, res, next) => {
    try {
      const rooms = (await repo.read('chat_rooms')) as Array<{
        id: string;
        name: string;
        type: string;
        created_by: string;
        created_at: string;
        updated_at: string;
        deleted_at: string | null;
      }>;
      const active = rooms.filter((r) => !r.deleted_at);
      res.json({ items: active, total: active.length });
    } catch (err) {
      next(err);
    }
  });

  // Unread message count for the current user (messages not in read_by)
  app.get('/api/chat/unread', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const messages = (await repo.read('chat_messages')) as ChatMessageRecord[];
      const unread = messages.filter(
        (m) => !m.deleted_at && m.sender_id !== auth.user.id && !m.read_by.includes(auth.user.id)
      ).length;
      res.json({ unreadCount: unread });
    } catch (err) {
      next(err);
    }
  });

  // List messages for a room
  app.get('/api/chat/messages', requireAuth, async (req, res, next) => {
    try {
      const { room_id, since, page, pageSize } = req.query;
      if (!room_id || typeof room_id !== 'string') {
        res.status(400).json({ error: 'room_id is required' });
        return;
      }
      const result = await chatService.listMessages(
        room_id,
        typeof since === 'string' ? since : undefined,
        typeof page === 'string' ? parseInt(page, 10) || 1 : 1,
        typeof pageSize === 'string' ? parseInt(pageSize, 10) || 50 : 50
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Send a text or file message
  app.post('/api/chat/messages', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const {
        room_id,
        receiver_id,
        type = 'text',
        body = '',
        file_name = null,
        file_url = null,
        file_size = null,
        mime_type = null,
        mentions = [],
      } = req.body || {};

      if (!room_id || typeof room_id !== 'string') {
        res.status(400).json({ error: 'room_id is required' });
        return;
      }
      if (!['text', 'file', 'image'].includes(type)) {
        res.status(400).json({ error: 'Invalid message type' });
        return;
      }

      const input: SendMessageInput = {
        roomId: room_id,
        senderId: auth.user.id,
        senderName: auth.profile?.full_name || auth.user.email,
        receiverId: receiver_id ?? null,
        type: type as 'text' | 'file' | 'image',
        body: String(body),
        fileName: file_name ?? null,
        fileUrl: file_url ?? null,
        fileSize: file_size ?? null,
        mimeType: mime_type ?? null,
        mentions: Array.isArray(mentions) ? mentions : [],
      };

      const message = await chatService.sendMessage(input);
      res.status(201).json(message);
    } catch (err) {
      next(err);
    }
  });

  // Upload a file for chat sharing (max 25 MB)
  app.post(
    '/api/chat/upload',
    requireAuth,
    upload.single('file'),
    async (req, res, next) => {
      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'No file uploaded' });
          return;
        }

        const result = await chatService.saveChatFile(file.buffer, file.originalname);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Serve or download a shared file
  app.get('/api/chat/files/:filename', requireAuth, async (req, res, next) => {
    try {
      const { filename } = req.params;
      if (!filename || filename.includes('..') || filename.includes('/')) {
        res.status(400).json({ error: 'Invalid filename' });
        return;
      }

      const filePath = chatService.getChatFilePath(filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'File not found' });
        return;
      }

      const stat = fs.statSync(filePath);
      const buffer = fs.readFileSync(filePath);

      // Detect MIME for content-type header
      let mimeType = 'application/octet-stream';
      const detected = detectSafeFileType(buffer, true);
      if (detected) mimeType = detected.mime;

      const isPreviewable = PREVIEWABLE_MIMES.has(mimeType);
      const disposition = isPreviewable ? 'inline' : 'attachment';

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // Mark a message as read by the current user
  app.post(
    '/api/chat/messages/:id/read',
    requireAuth,
    async (req, res, next) => {
      try {
        await chatService.markMessageRead(req.params.id, req.auth!.user.id);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // Delete own message (sender only, no time window)
  app.delete('/api/chat/messages/:id', requireAuth, async (req, res, next) => {
    try {
      const deleted = await chatService.deleteMessage(req.params.id, req.auth!.user.id);
      if (!deleted) {
        res.status(404).json({ error: 'Message not found or you are not the sender' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
}
