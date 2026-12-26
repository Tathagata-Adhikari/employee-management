import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  MessageCircle,
  Send,
  Paperclip,
  Image,
  FileText,
  Trash2,
  User,
  AtSign,
  Clock,
  Check,
  CheckCheck,
  X,
} from 'lucide-react';
import {
  chatFetch,
  uploadChatFile,
  downloadProtectedFile,
  ApiError,
} from '../../lib/api';
import type { SessionUser, ToastMessage } from '../../types';
import { ImagePreviewModal } from './ImagePreviewModal';

interface ChatMessage {
  id: string;
  room_id: string;
  sender_id: string;
  sender_name: string;
  receiver_id: string | null;
  type: 'text' | 'file' | 'image';
  body: string;
  file_name: string | null;
  file_url: string | null;
  file_size: number | null;
  mime_type: string | null;
  mentions: string[];
  edited_at: string | null;
  deleted_at: string | null;
  read_by: string[];
  created_at: string;
  updated_at: string;
}

interface ChatRoom {
  id: string;
  name: string;
  type: 'org' | 'direct';
  created_by: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface MentionSuggestion {
  id: string;
  name: string;
}

const WS_PATH = '/api/chat/ws';
const MAX_FILE_MB = 25;

export interface ChatViewProps {
  user: SessionUser;
  onNotify: (kind: ToastMessage['kind'], message: string, color?: string) => void;
}

export function ChatView({ user, onNotify }: ChatViewProps): ReactNode {
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [currentRoomId, setCurrentRoomId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionSuggestions, setMentionSuggestions] = useState<MentionSuggestion[]>(
    []
  );
  const [mentionStart, setMentionStart] = useState(-1);
  const [uploading, setUploading] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewFileName, setPreviewFileName] = useState('');
  const [typingUsers, setTypingUsers] = useState<Map<string, string>>(new Map());
  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());
  const [unreadCount, setUnreadCount] = useState(0);
  const [fileInput, setFileInput] = useState<File | null>(null);

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const employeesRef = useRef<MentionSuggestion[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const roomIdRef = useRef('');
  const onMessageRef = useRef<(data: any) => void>(() => {});

  roomIdRef.current = currentRoomId;

  const wsSend = useCallback((payload: object) => {
    const socket = wsRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }, []);

  const myId = user.id;
  const myName = user.profile?.full_name || user.email;
  const myColor = getUserColor(myId);

  // ---------- Message / event handling ----------

  const handleWSMessage = (data: {
    type: string;
    [key: string]: unknown;
  }) => {
    switch (data.type) {
      case 'history': {
        const msgs = (data.messages as ChatMessage[] | undefined) ?? [];
        setMessages(msgs.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)));
        setUnreadCount(0);
        break;
      }
      case 'message': {
        const msg = data.message as ChatMessage;
        if (msg.room_id !== roomIdRef.current) return;
        setMessages((prev) => {
          const exists = prev.some((m) => m.id === msg.id);
          if (exists) return prev;
          return [...prev, msg].sort(
            (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)
          );
        });
        // Mark as read immediately on receipt
        void wsSend({ type: 'read', message_id: msg.id });
        break;
      }
      case 'typing': {
        const typingData = data as unknown as {
          user_id: string;
          user_name: string;
          is_typing: boolean;
        };
        const { user_id, user_name, is_typing } = typingData;
        if (user_id === myId) return;
        setTypingUsers((prev) => {
          const next = new Map(prev);
          if (is_typing) next.set(user_id, user_name);
          else next.delete(user_id);
          return next;
        });
        break;
      }
      case 'presence': {
        const presenceData = data as unknown as {
          user_id: string;
          user_name: string;
          online: boolean;
        };
        const { user_id, user_name, online } = presenceData;
        setOnlineUsers((prev) => {
          const next = new Set(prev);
          if (online) next.add(user_id);
          else next.delete(user_id);
          return next;
        });
        break;
      }
      case 'deleted': {
        setMessages((prev) => prev.filter((m) => m.id !== data.message_id));
        break;
      }
      default:
        break;
    }
  };

  onMessageRef.current = handleWSMessage; // always the latest version

  // ---------- HTTP helpers ----------

  const loadRooms = useCallback(async () => {
    try {
      const data = await chatFetch<{ items: ChatRoom[]; total: number }>(
        '/api/chat/rooms'
      );
      setRooms(data.items);
      const orgRoom = data.items.find((r) => r.type === 'org' && !r.deleted_at);
      if (orgRoom) {
        setCurrentRoomId(orgRoom.id);
        void loadMessages(orgRoom.id);
      }
    } catch (err) {
      console.error('[Chat] Failed to load rooms', err);
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${window.location.host}${WS_PATH}`);
      wsRef.current = socket;

      socket.onopen = () => void loadRooms();
      socket.onmessage = (event) => {
        try {
          onMessageRef.current(JSON.parse(event.data));
        } catch (err) {
          console.error('[Chat] Bad WS message', err);
        }
      };
      socket.onerror = () => socket.close();
      socket.onclose = () => {
        if (!stopped) timer = setTimeout(connect, 3000);
      };
    };

    connect();

    return () => {
      stopped = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [loadRooms]);

  const loadMessages = useCallback(
    async (roomId: string) => {
      try {
        const data = await chatFetch<{ items: ChatMessage[]; total: number }>(
          `/api/chat/messages?room_id=${encodeURIComponent(roomId)}&page=1&pageSize=100`
        );
        setMessages(
          data.items.sort(
            (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)
          )
        );
        setUnreadCount(0);
      } catch (err) {
        console.error('[Chat] Failed to load messages', err);
      }
    },
    []
  );

  const loadEmployees = useCallback(async () => {
    try {
      const data = await chatFetch<{ items: Array<{ id: string; full_name: string }>; total: number }>(
        '/api/employees'
      );
      employeesRef.current = data.items.map((e) => ({
        id: e.id,
        name: e.full_name,
      }));
    } catch {
      // silent — mentions still work with @all
    }
  }, []);

  // ---------- Input & mentions ----------

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = e.target.value;
      setInputValue(value);

      const atIndex = value.lastIndexOf('@');
      if (atIndex === -1 || atIndex === value.length - 1) {
        setMentionOpen(false);
        setMentionStart(-1);
        return;
      }

      const query = value.slice(atIndex + 1).toLowerCase();
      setMentionStart(atIndex);
      setMentionOpen(true);

      if (query === 'all' || query === '') {
        setMentionSuggestions([
          { id: '@all', name: '@all — notify everyone' },
          ...employeesRef.current.filter((e) => query === '' ? true : e.name.toLowerCase().includes(query)),
        ]);
      } else {
        setMentionSuggestions(
          employeesRef.current.filter((e) =>
            e.name.toLowerCase().includes(query)
          )
        );
      }
    },
    []
  );

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees]);

  const insertMention = useCallback((suggestion: MentionSuggestion) => {
    if (mentionStart === -1) return;
    const before = inputValue.slice(0, mentionStart);
    const after = inputValue.slice(inputValue.length);
    const mentionText = suggestion.id === '@all' ? '@all ' : `@${suggestion.name} `;
    setInputValue(`${before}${mentionText}${after}`);
    setMentionOpen(false);
    setMentionStart(-1);
  }, [inputValue, mentionStart]);

  const handleMentionClick = useCallback(
    (suggestion: MentionSuggestion) => {
      insertMention(suggestion);
    },
    [insertMention]
  );

  // ---------- Sending messages ----------

  const sendMessage = useCallback(async () => {
    if (!currentRoomId) return;
    const trimmed = inputValue.trim();
    if (!trimmed && !fileInput) return;

    // Collect mentioned user IDs from @mentions in body
    const mentionIds: string[] = [];
    const mentionRegex = /@([\w\s]+)/g;
    let match: RegExpExecArray | null;
    while ((match = mentionRegex.exec(trimmed)) !== null) {
      const name = match[1].trim();
      if (name === 'all') {
        mentionIds.push('@all');
      } else {
        const found = employeesRef.current.find((e) => e.name === name);
        if (found) mentionIds.push(found.id);
      }
    }

    let fileUrl: string | null = null;
    let fileName: string | null = null;
    let fileSize: number | null = null;
    let mimeType: string | null = null;
    let type: 'text' | 'file' | 'image' = 'text';

    if (fileInput) {
      setUploading(true);
      try {
        const uploaded = await uploadChatFile(fileInput);
        fileUrl = uploaded.fileUrl;
        fileName = uploaded.fileName;
        fileSize = uploaded.fileSize;
        mimeType = uploaded.mimeType;
        type = mimeType?.startsWith('image/') ? 'image' : 'file';
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Upload failed';
        onNotify('error', msg);
        setUploading(false);
        setFileInput(null);
        return;
      }
      setUploading(false);
      setFileInput(null);
    }

    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      onNotify('error', 'Chat is not connected. Please try again.');
      return;
    }

    wsSend({
      type: 'chat',
      type_msg: type,
      body: trimmed,
      file_name: fileName,
      file_url: fileUrl,
      file_size: fileSize,
      mime_type: mimeType,
      mentions: mentionIds,
    });
    setInputValue('');
  }, [currentRoomId, inputValue, fileInput, onNotify, wsSend]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void sendMessage();
      }
      if (mentionOpen) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (mentionSuggestions.length > 0) {
            void handleMentionClick(mentionSuggestions[0]);
          }
        }
        if (e.key === 'Escape') {
          setMentionOpen(false);
          setMentionStart(-1);
        }
      }
    },
    [mentionOpen, mentionSuggestions, handleMentionClick, sendMessage]
  );

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      onNotify('error', `File exceeds ${MAX_FILE_MB} MB limit.`);
      return;
    }
    setFileInput(file);
    e.target.value = '';
  }, [onNotify]);

  const removeSelectedFile = useCallback(() => {
    setFileInput(null);
  }, []);

  // ---------- Message actions ----------

  const deleteOwnMessage = useCallback(async (messageId: string) => {
    if (!window.confirm('Delete this message?')) return;
    try {
      await chatFetch(`/api/chat/messages/${messageId}`, { method: 'DELETE' });
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      onNotify('success', 'Message deleted.');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Delete failed';
      onNotify('error', msg);
    }
  }, [onNotify]);

  const markMessageRead = useCallback((messageId: string) => {
    void wsSend({ type: 'read', message_id: messageId });
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, read_by: [...new Set([...m.read_by, myId])] }
          : m
      )
    );
  }, [wsSend, myId]);

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      void wsSend({ type: 'typing', is_typing: isTyping });
    },
    [wsSend]
  );

  const handleInputTyping = useCallback(() => {
    sendTyping(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => sendTyping(false), 2000);
  }, [sendTyping]);

  // ---------- File preview ----------

  const isImage = (mime: string | null) => mime?.startsWith('image/') ?? false;
  const isPdf = (mime: string | null) => mime === 'application/pdf';

  const openFile = useCallback(
    (fileUrl: string, fileName: string, mimeType: string | null) => {
      if (isImage(mimeType)) {
        setPreviewSrc(fileUrl);
        setPreviewFileName(fileName);
      } else if (isPdf(mimeType)) {
        window.open(fileUrl, '_blank');
      } else {
        void downloadProtectedFile(fileUrl, fileName);
      }
    },
    []
  );

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return iso.slice(0, 16);
    }
  };

  const formatBytes = (bytes: number | null) => {
    if (!bytes) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const isMine = (msg: ChatMessage) => msg.sender_id === myId;
  const isDeleted = (msg: ChatMessage) => !!msg.deleted_at;
  const isMentionedMe = (msg: ChatMessage) =>
    msg.mentions.includes(myId) || msg.mentions.includes('@all');

  const renderMessageBubble = (msg: ChatMessage) => {
    const own = isMine(msg);
    const deleted = isDeleted(msg);
    const mentioned = isMentionedMe(msg);
    const showSender = !own;

    const bodyContent = deleted ? (
      <span className="text-[var(--text-muted)] italic">This message was deleted.</span>
    ) : (
      <div className="prose-sm text-[var(--text-main)] leading-relaxed whitespace-pre-wrap break-words">
        {renderMentionedBody(msg.body, msg.mentions)}
      </div>
    );

    const attachment = deleted ? null : (
      <>
        {msg.file_url && (
          <div
            className="mt-2 pt-2 border-t border-[var(--border-subtle)] cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              void openFile(msg.file_url!, msg.file_name ?? 'file', msg.mime_type);
            }}
          >
            {isImage(msg.mime_type) ? (
              <>
                <Image className="w-4 h-4 mr-2" />
                <span className="text-sm text-[var(--text-main)]">{msg.file_name}</span>
                <span className="text-[11px] text-[var(--text-muted)] ml-2">· click to preview</span>
              </>
            ) : (
              <>
                <FileText className="w-4 h-4 mr-2" />
                <span className="text-sm text-[var(--text-main)]">{msg.file_name}</span>
                <span className="text-[11px] text-[var(--text-muted)] ml-2">· {formatBytes(msg.file_size)}</span>
              </>
            )}
          </div>
        )}
      </>
    );

    const readStatus = own ? (
      msg.read_by.length > 1 ? (
        <CheckCheck className="w-3 h-3 text-[var(--accent-primary)] fill-current" />
      ) : (
        <Check className="w-3 h-3 text-[var(--text-muted)] fill-current" />
      )
    ) : null;

    return (
      <div
        key={msg.id}
        className={`flex flex-col ${
          own ? 'items-end' : 'items-start'
        } animate-in fade-in slide-in-from-right-4 duration-200`}
      >
        {showSender && !deleted && (
          <span className="text-[10px] text-[var(--text-muted)] mb-1 {own ? 'ml-auto' : ''}">
            {msg.sender_name}
          </span>
        )}
        <div
          className={`max-w-[80%] px-3 py-2 rounded-2xl break-words shadow-sm inline-block ${
            own
              ? 'bg-[var(--accent-primary)] text-white rounded-tr-none'
              : 'bg-[var(--bg-inset)] text-[var(--text-main)] rounded-tl-none'
          } ${mentioned ? 'ring-1 ring-[var(--accent-primary)]' : ''}`}
        >
          {bodyContent}
          {attachment}
          <div className="flex items-center gap-1 mt-1.5">
            <span className="text-[10px] text-[var(--text-muted)]">{formatTime(msg.created_at)}</span>
            {readStatus}
          </div>
          {own && !deleted && (
            <button
              type="button"
              onClick={() => void deleteOwnMessage(msg.id)}
              className="ml-2 text-[10px] text-[var(--status-danger)] hover:underline"
              aria-label="Delete message"
            >
              <Trash2 className="w-3 h-3 shrink-0" />
            </button>
          )}
        </div>
        {mentioned && !own && (
          <span className="text-[10px] text-[var(--accent-primary)] mt-1 flex items-center gap-1">
            <AtSign className="w-3 h-3 shrink-0" /> Mentioned you
          </span>
        )}
      </div>
    );
  };

  // ---------- Render ----------

  const currentRoom = rooms.find((r) => r.id === currentRoomId);
  const typingList = Array.from(typingUsers.values());
  const typingText =
    typingList.length === 0
      ? ''
      : typingList.length === 1
      ? `${typingList[0]} is typing…`
      : `${typingList.join(', ')} are typing…`;

  return (
    <div className="flex flex-col h-full bg-[var(--bg-main)]">
      {/* Header */}
      <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-4 flex items-center justify-between shrink-0 surface-glass">
        <div className="flex items-center gap-3">
          <MessageCircle className="w-5 h-5 text-[var(--accent-primary)]" />
          <div>
            <span className="text-sm font-semibold text-[var(--text-main)]">
              {currentRoom?.name || 'Organization Chat'}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {onlineUsers.size > 0 ? `${onlineUsers.size} online` : 'No one online'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {typingText && (
            <span className="text-xs italic text-[var(--text-muted)] bg-[var(--bg-inset)] px-2 py-0.5 rounded-full">
              <Clock className="w-3 h-3 shrink-0 mr-1" /> {typingText}
            </span>
          )}
        </div>
      </header>

      {/* Messages area */}
      <div
        className="max-h-[calc(100vh-280px)] overflow-y-auto p-4 sm:p-6 lg:p-8 flex flex-col space-y-4 min-h-[200px]"
        ref={(el) => {
          if (el) el.scrollTop = el.scrollHeight;
        }}
      >
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-[var(--text-secondary)] text-sm">
            No messages yet. Start the conversation.
          </div>
        ) : (
          <div className="flex flex-col space-y-4">
            {messages.map((msg) => (
              <div key={msg.id} className="w-full">
                {renderMessageBubble(msg)}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Composer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4 sm:p-6 shrink-0 surface-glass">
        <div className="flex flex-col sm:flex-row gap-3 max-w-[900px] mx-auto">
          <div className="relative flex-1">
            <AtSign
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none"
            />
            <textarea
              value={inputValue}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onInput={handleInputTyping}
              placeholder="Type a message… (@ to mention someone)"
              className="w-full pl-9 pr-10 py-2.5 text-sm text-[var(--text-main)] bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-xl focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)] resize-none"
              rows={1}
              style={{ minHeight: '40px' }}
            />
            {mentionOpen && (
              <div
                className="absolute z-20 w-64 bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-xl shadow-xl mt-1 overflow-hidden animate-in fade-in slide-in-from-top-2"
              >
                {mentionSuggestions.map((suggestion) => (
                  <button
                    key={suggestion.id}
                    type="button"
                    onClick={() => void handleMentionClick(suggestion)}
                    className="w-full text-left px-3 py-2 text-sm text-[var(--text-main)] hover:bg-[var(--accent-soft)] transition-colors border-b border-[var(--border-subtle)] last:border-0"
                  >
                    <User className="w-4 h-4 mr-2 shrink-0 text-[var(--text-muted)]" />
                    {suggestion.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {fileInput && (
            <div className="flex items-center gap-2 px-3 py-2 bg-[var(--bg-inset)] rounded-xl border border-[var(--border-subtle)]">
              <FileText className="w-4 h-4 text-[var(--text-secondary)]" />
              <span className="text-xs text-[var(--text-main)] truncate max-w-xs">{fileInput.name}</span>
              <span className="text-[10px] text-[var(--text-muted)] ml-1">{formatBytes(fileInput.size)}</span>
              <button
                type="button"
                onClick={removeSelectedFile}
                className="p-1 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 rounded"
                aria-label="Remove file"
              >
                <X className="w-3 h-3 shrink-0" />
              </button>
            </div>
          )}

          <label
            className="p-2.5 text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] rounded-xl transition-colors"
            title="Attach file"
          >
            <Paperclip className="w-4 h-4 shrink-0" />
            <input
              type="file"
              className="hidden"
              onChange={handleFileSelect}
              accept="*"
            />
          </label>

          <button
            type="button"
            onClick={sendMessage}
            disabled={(!inputValue.trim() && !fileInput) || uploading}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] text-white text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[var(--accent-primary)]/90 transition-colors"
          >
            <Send className="w-4 h-4 shrink-0" /> Send
          </button>
        </div>
        {uploading && (
          <div className="mx-auto mt-2 flex items-center gap-2 text-xs text-[var(--text-muted)]">
            Uploading file…
          </div>
        )}
      </footer>

      {previewSrc && (
        <ImagePreviewModal
          open={Boolean(previewSrc)}
          onClose={() => {
            setPreviewSrc(null);
            setPreviewFileName('');
          }}
          src={previewSrc}
          fileName={previewFileName}
        />
      )}
    </div>
  );
}

/**
 * Render message body with @mentions highlighted.
 * Wraps @name tokens in a colored span so they stand out.
 */
function renderMentionedBody(body: string, mentions: string[]): ReactNode {
  // Split on @tokens
  const parts = body.split(/(@\w+)/);
  return (
    <>
      {parts.map((part, i) => {
        const isMention = part.startsWith('@') && part.length > 1;
        if (!isMention) {
          return <span key={i}>{part}</span>;
        }
        const mentionName = part.slice(1);
        const color = getUserColor(mentionName);
        return (
          <span
            key={i}
            className="font-medium rounded px-1"
            style={{ color }}
          >
            {part}
          </span>
        );
      })}
    </>
  );
}

/**
 * Deterministic color for a user id / name, used for mention highlights and toasts.
 */
function getUserColor(id: string): string {
  const colors = [
    '#3B82F6', // blue
    '#EF4444', // red
    '#10B981', // emerald
    '#F59E0B', // amber
    '#8B5CF6', // violet
    '#EC4899', // pink
    '#06B6D4', // cyan
    '#84CC16', // lime
  ];
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = id.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}
