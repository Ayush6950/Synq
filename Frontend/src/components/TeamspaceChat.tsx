'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import {
  Download,
  Hash,
  Loader2,
  MessageSquare,
  MessageSquareReply,
  Paperclip,
  Plus,
  Send,
  SmilePlus,
  X,
} from 'lucide-react';
import api from '../lib/api';
import TeamspaceVoice from './TeamspaceVoice';
import type { WorkspaceMember } from '../types';

interface ChannelItem {
  id: string;
  name: string;
  isDirect?: boolean;
  description?: string | null;
  members?: Array<{
    user: { id: string; name: string; email: string; avatarUrl?: string | null };
  }>;
}

interface ReactionItem {
  id: string;
  emoji: string;
  userId: string;
  user?: { name: string };
}

interface AttachmentItem {
  id?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

interface ChatMessage {
  id: string;
  channelId: string;
  parentId?: string | null;
  content: string;
  createdAt: string;
  author?: {
    id: string;
    name: string;
    email?: string;
    avatarUrl?: string | null;
  } | null;
  reactions?: ReactionItem[];
  attachments?: AttachmentItem[];
  _count?: { replies: number };
}

interface TeamspaceChatProps {
  workspaceId: string;
  currentUser: { id: string; name: string };
  members: WorkspaceMember[];
}

const QUICK_EMOJIS = ['👍', '❤️', '🚀', '😂', '🎉', '👀'];

export default function TeamspaceChat({
  workspaceId,
  currentUser,
  members,
}: TeamspaceChatProps) {
  const queryClient = useQueryClient();
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentItem[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [openPickerForMsgId, setOpenPickerForMsgId] = useState<string | null>(null);
  const [socketInstance, setSocketInstance] = useState<Socket | null>(null);

  // Thread state
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threadInput, setThreadInput] = useState('');

  const socketRef = useRef<Socket | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Fetch channels + DMs + initial online presence
  const { data: chatMeta, isLoading: channelsLoading } = useQuery<{
    channels: ChannelItem[];
    directChannels: ChannelItem[];
    onlineUserIds: string[];
  }>({
    queryKey: ['teamspace-channels', workspaceId],
    queryFn: async () => {
      const res = await api.get(`/workspaces/${workspaceId}/channels`);
      return res.data;
    },
    enabled: !!workspaceId,
  });

  const channels = chatMeta?.channels || [];
  const directChannels = chatMeta?.directChannels || [];

  useEffect(() => {
    if (chatMeta?.onlineUserIds) {
      setOnlineUserIds(chatMeta.onlineUserIds);
    }
  }, [chatMeta?.onlineUserIds]);

  const allChannels = useMemo(
    () => [...channels, ...directChannels],
    [channels, directChannels]
  );

  const activeChannel =
    allChannels.find((c) => c.id === selectedChannelId) || channels[0] || null;

  useEffect(() => {
    if (activeChannel && activeChannel.id !== selectedChannelId) {
      setSelectedChannelId(activeChannel.id);
    }
  }, [activeChannel?.id]);

  // Fetch messages for active channel
  const { data: messagesData, isLoading: messagesLoading } = useQuery<ChatMessage[]>({
    queryKey: ['channel-messages', activeChannel?.id],
    queryFn: async () => {
      const res = await api.get(`/channels/${activeChannel!.id}/messages`);
      return res.data.messages || [];
    },
    enabled: !!activeChannel?.id,
  });

  const liveMessages = messagesData ?? [];

  // Fetch active thread
  const { data: threadData, isLoading: threadLoading } = useQuery<{
    parent: ChatMessage;
    replies: ChatMessage[];
  }>({
    queryKey: ['message-thread', activeThreadId],
    queryFn: async () => {
      const res = await api.get(`/messages/${activeThreadId}/thread`);
      return res.data;
    },
    enabled: !!activeThreadId,
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [liveMessages.length]);

  // Connect Socket.io for presence, channel messages, threads, reactions, typing
  useEffect(() => {
    if (!workspaceId) return;

    const token =
      typeof window !== 'undefined' ? localStorage.getItem('synq_access_token') : null;
    if (!token) return;

    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5000';
    const socket = io(socketUrl, {
      auth: { token },
      withCredentials: true,
    });

    socketRef.current = socket;
    setSocketInstance(socket);

    socket.on('connect', () => {
      socket.emit('workspace:join', workspaceId);
      if (activeChannel?.id) {
        socket.emit('channel:join', activeChannel.id);
      }
    });

    socket.on(
      'presence:list',
      (payload: { workspaceId: string; onlineUserIds: string[] }) => {
        if (payload.workspaceId === workspaceId) {
          setOnlineUserIds(payload.onlineUserIds);
        }
      }
    );

    socket.on(
      'presence:update',
      (payload: { workspaceId: string; userId: string; status: 'online' | 'offline' }) => {
        if (payload.workspaceId !== workspaceId) return;
        setOnlineUserIds((prev) => {
          if (payload.status === 'online') {
            return prev.includes(payload.userId) ? prev : [...prev, payload.userId];
          }
          return prev.filter((id) => id !== payload.userId);
        });
      }
    );

    socket.on('channel:message', (msg: ChatMessage) => {
      queryClient.setQueryData<ChatMessage[]>(
        ['channel-messages', msg.channelId],
        (prev = []) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg])
      );
    });

    socket.on(
      'channel:thread_reply',
      (payload: { parentId: string; reply: ChatMessage }) => {
        // Update thread cache if open
        queryClient.setQueryData<{ parent: ChatMessage; replies: ChatMessage[] }>(
          ['message-thread', payload.parentId],
          (old) => {
            if (!old) return old;
            if (old.replies.some((r) => r.id === payload.reply.id)) return old;
            return { ...old, replies: [...old.replies, payload.reply] };
          }
        );

        // Increment reply counter on parent message in main feed
        queryClient.setQueryData<ChatMessage[]>(
          ['channel-messages', payload.reply.channelId],
          (prev = []) =>
            prev.map((m) =>
              m.id === payload.parentId
                ? { ...m, _count: { replies: (m._count?.replies ?? 0) + 1 } }
                : m
            )
        );
      }
    );

    socket.on(
      'channel:reaction',
      (payload: {
        channelId: string;
        messageId: string;
        parentId?: string | null;
        reactions: ReactionItem[];
      }) => {
        queryClient.setQueryData<ChatMessage[]>(
          ['channel-messages', payload.channelId],
          (prev = []) =>
            prev.map((m) =>
              m.id === payload.messageId ? { ...m, reactions: payload.reactions } : m
            )
        );

        if (payload.parentId || activeThreadId === payload.messageId) {
          const threadKey = payload.parentId || payload.messageId;
          queryClient.setQueryData<{ parent: ChatMessage; replies: ChatMessage[] }>(
            ['message-thread', threadKey],
            (old) => {
              if (!old) return old;
              return {
                parent:
                  old.parent.id === payload.messageId
                    ? { ...old.parent, reactions: payload.reactions }
                    : old.parent,
                replies: old.replies.map((r) =>
                  r.id === payload.messageId ? { ...r, reactions: payload.reactions } : r
                ),
              };
            }
          );
        }
      }
    );

    socket.on(
      'channel:typing',
      (payload: { channelId: string; userId: string; userName: string; isTyping: boolean }) => {
        if (payload.channelId !== activeChannel?.id || payload.userId === currentUser.id) return;
        setTypingUsers((prev) => {
          const next = { ...prev };
          if (payload.isTyping) next[payload.userId] = payload.userName;
          else delete next[payload.userId];
          return next;
        });
      }
    );

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setSocketInstance(null);
      setTypingUsers({});
    };
  }, [workspaceId, activeChannel?.id, currentUser.id, activeThreadId, queryClient]);

  const createChannelMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post(`/workspaces/${workspaceId}/channels`, { name });
      return res.data.channel as ChannelItem;
    },
    onSuccess: (channel) => {
      queryClient.invalidateQueries({ queryKey: ['teamspace-channels', workspaceId] });
      setSelectedChannelId(channel.id);
      setActiveThreadId(null);
      setNewChannelName('');
      setShowNewChannel(false);
    },
  });

  const openDmMutation = useMutation({
    mutationFn: async (targetUserId: string) => {
      const res = await api.post(`/workspaces/${workspaceId}/dm`, { targetUserId });
      return res.data.channel as ChannelItem;
    },
    onSuccess: (dmChannel) => {
      queryClient.invalidateQueries({ queryKey: ['teamspace-channels', workspaceId] });
      setSelectedChannelId(dmChannel.id);
      setActiveThreadId(null);
    },
  });

  const sendMessageMutation = useMutation({
    mutationFn: async (payload: {
      content: string;
      parentId?: string;
      attachments?: AttachmentItem[];
    }) => {
      const res = await api.post(`/channels/${activeChannel!.id}/messages`, payload);
      return res.data.message as ChatMessage;
    },
    onSuccess: (msg, variables) => {
      if (variables.parentId) {
        queryClient.setQueryData<{ parent: ChatMessage; replies: ChatMessage[] }>(
          ['message-thread', variables.parentId],
          (old) => {
            if (!old) return old;
            if (old.replies.some((r) => r.id === msg.id)) return old;
            return { ...old, replies: [...old.replies, msg] };
          }
        );
        setThreadInput('');
      } else {
        queryClient.setQueryData<ChatMessage[]>(
          ['channel-messages', activeChannel!.id],
          (prev = []) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg])
        );
        setMessageInput('');
        setPendingAttachments([]);
      }
      if (socketRef.current && activeChannel) {
        socketRef.current.emit('channel:typing', {
          channelId: activeChannel.id,
          userName: currentUser.name,
          isTyping: false,
        });
      }
    },
  });

  const reactionMutation = useMutation({
    mutationFn: async ({ messageId, emoji }: { messageId: string; emoji: string }) => {
      const res = await api.post(`/messages/${messageId}/reactions`, { emoji });
      return { messageId, reactions: res.data.reactions as ReactionItem[] };
    },
    onSuccess: ({ messageId, reactions }) => {
      if (activeChannel?.id) {
        queryClient.setQueryData<ChatMessage[]>(
          ['channel-messages', activeChannel.id],
          (prev = []) =>
            prev.map((m) => (m.id === messageId ? { ...m, reactions } : m))
        );
      }
      setOpenPickerForMsgId(null);
    },
  });

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      if (file.size > 5 * 1024 * 1024) {
        alert(`"${file.name}" exceeds 5MB limit.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPendingAttachments((prev) => [
            ...prev,
            {
              fileName: file.name,
              mimeType: file.type || 'application/octet-stream',
              sizeBytes: file.size,
              url: reader.result as string,
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleTyping = (value: string) => {
    setMessageInput(value);
    if (!socketRef.current || !activeChannel) return;

    socketRef.current.emit('channel:typing', {
      channelId: activeChannel.id,
      userName: currentUser.name,
      isTyping: value.trim().length > 0,
    });

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socketRef.current?.emit('channel:typing', {
        channelId: activeChannel.id,
        userName: currentUser.name,
        isTyping: false,
      });
    }, 1500);
  };

  const getChannelDisplayName = (ch: ChannelItem | null) => {
    if (!ch) return 'general';
    if (!ch.isDirect) return ch.name;
    const other = ch.members?.find((m) => m.user.id !== currentUser.id)?.user;
    return other ? other.name : `${currentUser.name} (You)`;
  };

  const groupReactions = (reactions: ReactionItem[] = []) => {
    const map = new Map<string, { emoji: string; count: number; byMe: boolean }>();
    for (const r of reactions) {
      const existing = map.get(r.emoji) || { emoji: r.emoji, count: 0, byMe: false };
      existing.count += 1;
      if (r.userId === currentUser.id) existing.byMe = true;
      map.set(r.emoji, existing);
    }
    return Array.from(map.values());
  };

  const typingNames = Object.values(typingUsers);

  return (
    <div className="rounded-2xl bg-[#111326]/95 border border-indigo-500/15 overflow-hidden shadow-xl">
      {/* Header */}
      <div className="px-6 py-3.5 border-b border-indigo-500/15 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-indigo-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Communication
          </span>
          <span className="text-slate-600">/</span>
          <span className="text-xs font-semibold text-white">Chat</span>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="text-slate-400">{onlineUserIds.length} online</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Live Socket.io
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 h-[500px]">
        {/* Channels & Direct Messages Sidebar */}
        <aside className="md:col-span-3 border-b md:border-b-0 md:border-r border-indigo-500/15 bg-[#0d1022]/80 p-3 flex flex-col overflow-y-auto space-y-5">
          {/* Channels Section */}
          <div>
            <div className="flex items-center justify-between px-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Channels
              </span>
              <button
                type="button"
                onClick={() => setShowNewChannel((v) => !v)}
                title="Create Channel"
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-indigo-500/20 transition"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {showNewChannel && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newChannelName.trim()) createChannelMutation.mutate(newChannelName.trim());
                }}
                className="mb-2 flex gap-1.5"
              >
                <input
                  type="text"
                  placeholder="channel-name"
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-indigo-500/30 px-2.5 py-1 text-xs text-white placeholder-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={createChannelMutation.isPending}
                  className="rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
                >
                  Add
                </button>
              </form>
            )}

            <div className="space-y-1">
              {channelsLoading ? (
                <div className="text-xs text-slate-500 px-2">Loading...</div>
              ) : (
                channels.map((ch) => {
                  const isSelected = activeChannel?.id === ch.id;
                  return (
                    <button
                      key={ch.id}
                      onClick={() => {
                        setSelectedChannelId(ch.id);
                        setActiveThreadId(null);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium transition ${
                        isSelected
                          ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                      }`}
                    >
                      <Hash className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
                      <span className="truncate">{ch.name}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Direct Messages & Member Presence */}
          <div>
            <div className="px-2 mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Direct Messages
            </div>
            <div className="space-y-1">
              {members.map((m) => {
                const isOnline = onlineUserIds.includes(m.userId);
                const isSelf = m.userId === currentUser.id;
                const activeDm =
                  activeChannel?.isDirect &&
                  activeChannel.members?.some((cm) => cm.user.id === m.userId) &&
                  (isSelf
                    ? activeChannel.members.every((cm) => cm.user.id === currentUser.id)
                    : true);

                return (
                  <button
                    key={m.id}
                    onClick={() => openDmMutation.mutate(m.userId)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium transition ${
                      activeDm
                        ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/30'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                        }`}
                        title={isOnline ? 'Online' : 'Offline'}
                      />
                      <span className="truncate">
                        {m.name} {isSelf && <span className="text-slate-500">(you)</span>}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* WebRTC Voice Channels */}
          <TeamspaceVoice
            workspaceId={workspaceId}
            currentUser={currentUser}
            socket={socketInstance}
          />
        </aside>

        {/* Main Message Feed */}
        <div
          className={`${
            activeThreadId ? 'md:col-span-5' : 'md:col-span-9'
          } flex flex-col h-full min-h-0`}
        >
          {/* Channel / DM Header */}
          <div className="px-4 py-2.5 border-b border-indigo-500/10 flex items-center gap-2 bg-[#0f1227]/60">
            {activeChannel?.isDirect ? (
              <span className="h-2.5 w-2.5 rounded-full bg-indigo-400" />
            ) : (
              <Hash className="h-4 w-4 text-indigo-400" />
            )}
            <span className="text-xs font-bold text-white">
              {getChannelDisplayName(activeChannel)}
            </span>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {messagesLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading messages...
              </div>
            ) : liveMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500">
                <MessageSquare className="h-8 w-8 text-indigo-500/30 mb-2" />
                No messages yet in {activeChannel?.isDirect ? '' : '#'}
                {getChannelDisplayName(activeChannel)}. Start the conversation!
              </div>
            ) : (
              liveMessages.map((msg) => {
                const authorName = msg.author?.name || 'Teammate';
                const grouped = groupReactions(msg.reactions);
                const replyCount = msg._count?.replies ?? 0;

                return (
                  <div
                    key={msg.id}
                    className="group relative flex items-start gap-2.5 rounded-xl p-1.5 hover:bg-indigo-500/5 transition"
                  >
                    <div className="h-8 w-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-[10px] font-bold text-white shrink-0 mt-0.5">
                      {authorName.slice(0, 2).toUpperCase()}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-semibold text-white">{authorName}</span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {msg.content && (
                        <p className="text-xs text-slate-200 mt-0.5 break-words">{msg.content}</p>
                      )}

                      {/* Attachments */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {msg.attachments.map((att, idx) =>
                            att.mimeType.startsWith('image/') ? (
                              <a
                                key={att.id || idx}
                                href={att.url}
                                download={att.fileName}
                                className="block overflow-hidden rounded-xl border border-indigo-500/20 max-w-[220px]"
                              >
                                <img
                                  src={att.url}
                                  alt={att.fileName}
                                  className="max-h-36 object-cover"
                                />
                              </a>
                            ) : (
                              <a
                                key={att.id || idx}
                                href={att.url}
                                download={att.fileName}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#161a36] border border-indigo-500/20 px-2.5 py-1.5 text-[11px] text-indigo-200 hover:bg-indigo-500/20"
                              >
                                <Download className="h-3 w-3" />
                                {att.fileName}
                              </a>
                            )
                          )}
                        </div>
                      )}

                      {/* Reactions & Thread Count */}
                      {(grouped.length > 0 || replyCount > 0) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {grouped.map((g) => (
                            <button
                              key={g.emoji}
                              onClick={() =>
                                reactionMutation.mutate({ messageId: msg.id, emoji: g.emoji })
                              }
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition ${
                                g.byMe
                                  ? 'bg-indigo-500/25 border-indigo-400/50 text-indigo-200'
                                  : 'bg-[#161a36] border-indigo-500/15 text-slate-300 hover:border-indigo-400/40'
                              }`}
                            >
                              <span>{g.emoji}</span>
                              <span>{g.count}</span>
                            </button>
                          ))}

                          {replyCount > 0 && (
                            <button
                              onClick={() => setActiveThreadId(msg.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] text-indigo-300 hover:bg-indigo-500/15 transition"
                            >
                              <MessageSquareReply className="h-3 w-3" />
                              {replyCount} {replyCount === 1 ? 'reply' : 'replies'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Hover Actions: React & Reply in Thread */}
                    <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 bg-[#161a36] border border-indigo-500/20 rounded-lg px-1 py-0.5 transition">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenPickerForMsgId((id) => (id === msg.id ? null : msg.id))
                        }
                        title="Add reaction"
                        className="p-1 text-slate-400 hover:text-white"
                      >
                        <SmilePlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveThreadId(msg.id)}
                        title="Reply in thread"
                        className="p-1 text-slate-400 hover:text-white"
                      >
                        <MessageSquareReply className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {openPickerForMsgId === msg.id && (
                      <div className="absolute right-2 top-8 z-20 flex items-center gap-1 rounded-xl bg-[#161a36] border border-indigo-500/30 p-1.5 shadow-xl">
                        {QUICK_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            onClick={() =>
                              reactionMutation.mutate({ messageId: msg.id, emoji })
                            }
                            className="p-1 rounded hover:bg-indigo-500/20 text-sm"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Typing, Pending Attachments & Input */}
          <div className="p-3 border-t border-indigo-500/15 bg-[#0d1022]/80 space-y-2">
            {typingNames.length > 0 && (
              <div className="text-[11px] text-indigo-300 px-1">
                {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing...
              </div>
            )}

            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {pendingAttachments.map((att, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-1 text-[11px] text-indigo-200"
                  >
                    {att.fileName}
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if ((!messageInput.trim() && pendingAttachments.length === 0) || !activeChannel) {
                  return;
                }
                sendMessageMutation.mutate({
                  content: messageInput.trim(),
                  attachments: pendingAttachments,
                });
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach file or image"
                className="p-2 rounded-xl bg-[#13162b] border border-indigo-500/20 text-slate-400 hover:text-white transition"
              >
                <Paperclip className="h-4 w-4" />
              </button>

              <input
                type="text"
                value={messageInput}
                onChange={(e) => handleTyping(e.target.value)}
                placeholder={`Message ${activeChannel?.isDirect ? '' : '#'}${getChannelDisplayName(activeChannel)}...`}
                className="flex-1 rounded-xl bg-[#13162b] border border-indigo-500/20 px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  (!messageInput.trim() && pendingAttachments.length === 0) ||
                  sendMessageMutation.isPending
                }
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 transition"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>

        {/* Thread Side Panel */}
        {activeThreadId && (
          <aside className="md:col-span-4 border-t md:border-t-0 md:border-l border-indigo-500/15 bg-[#0d1022]/90 flex flex-col h-full min-h-0">
            <div className="px-4 py-2.5 border-b border-indigo-500/15 flex items-center justify-between">
              <span className="text-xs font-bold text-white">Thread</span>
              <button
                onClick={() => setActiveThreadId(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {threadLoading ? (
                <div className="text-xs text-slate-500">Loading thread...</div>
              ) : threadData ? (
                <>
                  <div className="rounded-xl bg-[#13162b] border border-indigo-500/20 p-3">
                    <div className="text-xs font-semibold text-indigo-300">
                      {threadData.parent.author?.name || 'Teammate'}
                    </div>
                    <p className="text-xs text-slate-200 mt-1">{threadData.parent.content}</p>
                  </div>

                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-1">
                    {threadData.replies.length}{' '}
                    {threadData.replies.length === 1 ? 'Reply' : 'Replies'}
                  </div>

                  {threadData.replies.map((reply) => (
                    <div key={reply.id} className="flex items-start gap-2 px-1">
                      <div className="h-6 w-6 rounded-full bg-indigo-600/60 flex items-center justify-center text-[9px] font-bold text-white shrink-0 mt-0.5">
                        {(reply.author?.name || 'T').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-white">
                          {reply.author?.name || 'Teammate'}
                        </div>
                        <p className="text-xs text-slate-300 break-words">{reply.content}</p>
                      </div>
                    </div>
                  ))}
                </>
              ) : null}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!threadInput.trim() || !activeChannel || !activeThreadId) return;
                sendMessageMutation.mutate({
                  content: threadInput.trim(),
                  parentId: activeThreadId,
                });
              }}
              className="p-3 border-t border-indigo-500/15 flex items-center gap-2"
            >
              <input
                type="text"
                value={threadInput}
                onChange={(e) => setThreadInput(e.target.value)}
                placeholder="Reply in thread..."
                className="flex-1 rounded-xl bg-[#13162b] border border-indigo-500/20 px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!threadInput.trim() || sendMessageMutation.isPending}
                className="rounded-xl bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                Reply
              </button>
            </form>
          </aside>
        )}
      </div>
    </div>
  );
}
