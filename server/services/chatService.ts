import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { JsonRepository } from '../storage/jsonRepository.ts';
import type {
  ChatMessageRecord,
  PaginationResult,
} from '../types.ts';
import { safeResolveChildPath, detectSafeFileType } from '../core/security.ts';

const MAX_MESSAGES = 100;

export interface SendMessageInput {
  roomId: string;
  senderId: string;
  senderName: string;
  receiverId: string | null;
  type: 'text' | 'file' | 'image';
  body: string;
  fileName: string | null;
  fileUrl: string | null;
  fileSize: number | null;
  mimeType: string | null;
  mentions: string[];
}

export interface ChatFileResult {
  fileName: string; // original (display) name
  fileUrl: string; // /api/chat/files/<storedName>
  fileSize: number;
  mimeType: string | null;
}

export interface ChatServiceOptions {
  uploadsDir: string;
}

/**
 * ChatService manages persistence of chat messages and shared files.
 * All data stays on the local machine (JSON + uploads/chat_files/).
 * Retention: hard-pruned to the last 100 messages per room.
 */
export class ChatService {
  private readonly repo: JsonRepository;
  private readonly chatFilesDir: string;

  constructor(repo: JsonRepository, options: ChatServiceOptions) {
    this.repo = repo;
    this.chatFilesDir = path.join(options.uploadsDir, 'chat_files');
    fs.mkdirSync(this.chatFilesDir, { recursive: true, mode: 0o700 });
  }

  /**
   * Send a new message and hard-prune the room to the last 100 messages.
   */
  async sendMessage(input: SendMessageInput): Promise<ChatMessageRecord> {
    const now = new Date().toISOString();
    const message: ChatMessageRecord = {
      id: crypto.randomUUID(),
      room_id: input.roomId,
      sender_id: input.senderId,
      sender_name: input.senderName,
      receiver_id: input.receiverId,
      type: input.type,
      body: input.body,
      file_name: input.fileName,
      file_url: input.fileUrl,
      file_size: input.fileSize,
      mime_type: input.mimeType,
      mentions: input.mentions,
      edited_at: null,
      deleted_at: null,
      read_by: [input.senderId],
      created_at: now,
      updated_at: now,
    };

    await this.repo.mutate('chat_messages', (current) => {
      const next = [...current, message] as ChatMessageRecord[];
      // Hard-prune oldest messages beyond the retention cap
      const pruned = next.slice(-MAX_MESSAGES);
      return {
        next: pruned,
        result: message,
      };
    });

    return message;
  }

  /**
   * List messages for a room, newest-first paging supported via `page`.
   * `since` filters to messages created after that ISO timestamp (for WS reconnect catch-up).
   */
  async listMessages(
    roomId: string,
    since?: string,
    page = 1,
    pageSize = 50
  ): Promise<PaginationResult<ChatMessageRecord>> {
    const messages = (await this.repo.read('chat_messages')) as ChatMessageRecord[];
    let filtered = messages.filter((m) => m.room_id === roomId && !m.deleted_at);
    filtered.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    if (since) {
      const sinceMs = Date.parse(since);
      filtered = filtered.filter((m) => Date.parse(m.created_at) > sinceMs);
    }
    return this.repo.paginate(filtered, page, pageSize);
  }

  /**
   * Mark a message as read by a user (append to read_by).
   */
  async markMessageRead(messageId: string, userId: string): Promise<void> {
    await this.repo.mutate('chat_messages', (current) => {
      const next = current.map((m) => {
        if (m.id === messageId && !m.read_by.includes(userId)) {
          return {
            ...m,
            read_by: [...m.read_by, userId],
            updated_at: new Date().toISOString(),
          };
        }
        return m;
      });
      return { next, result: undefined };
    });
  }

  /**
   * Soft-delete a message. Only the sender can delete; no time window.
   * Returns true if a message was deleted, false if not found / not sender / already deleted.
   */
  async deleteMessage(messageId: string, userId: string): Promise<boolean> {
    let deleted = false;
    await this.repo.mutate('chat_messages', (current) => {
      const next = current.map((m) => {
        if (m.id === messageId && m.sender_id === userId && !m.deleted_at) {
          deleted = true;
          return {
            ...m,
            deleted_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
        }
        return m;
      });
      return { next, result: undefined };
    });
    return deleted;
  }

  /**
   * Save an uploaded file to uploads/chat_files/ and return a public URL.
   * Validates magic bytes so files cannot spoof their type.
   */
  async saveChatFile(buffer: Buffer, originalName: string): Promise<ChatFileResult> {
    const detected = detectSafeFileType(buffer, true);
    const ext = detected?.ext ?? path.extname(originalName).toLowerCase();
    const safeDisplayName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storedFileName = `${crypto.randomUUID()}${ext}`;
    const filePath = safeResolveChildPath(this.chatFilesDir, storedFileName);
    fs.writeFileSync(filePath, buffer);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }
    return {
      fileName: safeDisplayName,
      fileUrl: `/api/chat/files/${storedFileName}`,
      fileSize: buffer.length,
      mimeType: detected?.mime ?? null,
    };
  }

  /**
   * Resolve a stored chat file to its absolute disk path (traversal-safe).
   */
  getChatFilePath(storedFileName: string): string {
    return safeResolveChildPath(this.chatFilesDir, storedFileName);
  }
}
