'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { Hash, MessageSquare, Plus, Send, Loader2 } from 'lucide-react';
import api from '../lib/api';

interface ChannelItem {
  id: string;
  name: string;
  description?: string | null;
}

interface ChatMessage {
  id: string;
  channelId: string;
  content: string;
  createdAt: string;
  author?: {
    id: string;
    name: string;
    email?: string;
    avatarUrl?: string | null;
  } | null;
}

interface TeamspaceChatProps {
  workspaceId: string;
  currentUser: { id: string; name: string };
}

export default function TeamspaceChat({ workspaceId, currentUser }: TeamspaceChatProps) {
  const queryClient = useQueryClient();
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});

  const socketRef = useRef<Socket | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Fetch workspace channels (auto-creates #general on backend)
  const { data: channels = [], isLoading: channelsLoading } = useQuery<ChannelItem[]>({
    queryKey: ['teamspace-channels', workspaceId],
    queryFn: async () => {
      const res = await api.get(`/workspaces/${workspaceId}/channels`);
      return res.data.channels || [];
    },
    enabled: !!workspaceId,
  });

  const activeChannel =
    channels.find((c) => c.id === selectedChannelId) || channels[0] || null;

  useEffect(() => {
    if (activeChannel && activeChannel.id !== selectedChannelId) {
      setSelectedChannelId(activeChannel.id);
    }
  }, [activeChannel?.id]);

  // Fetch messages for active channel
  const { data: messages, isLoading: messagesLoading } = useQuery<ChatMessage[]>({
    queryKey: ['channel-messages', activeChannel?.id],
    queryFn: async () => {
      const res = await api.get(`/channels/${activeChannel!.id}/messages`);
      return res.data.messages || [];
    },
    enabled: !!activeChannel?.id,
  });

  const liveMessages = messages ?? [];

  // Auto-scroll to newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [liveMessages.length]);

  // Connect Socket.io and subscribe to active channel
  useEffect(() => {
    if (!activeChannel?.id) return;

    const token =
      typeof window !== 'undefined' ? localStorage.getItem('synq_access_token') : null;
    if (!token) return;

    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5000';
    const socket = io(socketUrl, {
      auth: { token },
      withCredentials: true,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('channel:join', activeChannel.id);
    });

    socket.on('channel:message', (msg: ChatMessage) => {
      if (msg.channelId !== activeChannel.id) return;
      queryClient.setQueryData<ChatMessage[]>(
        ['channel-messages', activeChannel.id],
        (prev = []) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        }
      );
    });

    socket.on(
      'channel:typing',
      (payload: { channelId: string; userId: string; userName: string; isTyping: boolean }) => {
        if (payload.channelId !== activeChannel.id || payload.userId === currentUser.id) return;
        setTypingUsers((prev) => {
          const next = { ...prev };
          if (payload.isTyping) {
            next[payload.userId] = payload.userName;
          } else {
            delete next[payload.userId];
          }
          return next;
        });
      }
    );

    return () => {
      socket.emit('channel:leave', activeChannel.id);
      socket.disconnect();
      socketRef.current = null;
      setTypingUsers({});
    };
  }, [activeChannel?.id, currentUser.id]);

  const createChannelMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post(`/workspaces/${workspaceId}/channels`, { name });
      return res.data.channel as ChannelItem;
    },
    onSuccess: (channel) => {
      queryClient.invalidateQueries({ queryKey: ['teamspace-channels', workspaceId] });
      setSelectedChannelId(channel.id);
      setNewChannelName('');
      setShowNewChannel(false);
    },
  });

  const sendMessageMutation = useMutation({
    mutationFn: async (content: string) => {
      const res = await api.post(`/channels/${activeChannel!.id}/messages`, { content });
      return res.data.message as ChatMessage;
    },
    onSuccess: (msg) => {
      if (activeChannel?.id) {
        queryClient.setQueryData<ChatMessage[]>(
          ['channel-messages', activeChannel.id],
          (prev = []) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg])
        );
      }
      setMessageInput('');
      if (socketRef.current && activeChannel) {
        socketRef.current.emit('channel:typing', {
          channelId: activeChannel.id,
          userName: currentUser.name,
          isTyping: false,
        });
      }
    },
  });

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
        <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          Live Socket.io
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 h-[420px]">
        {/* Channels Sidebar */}
        <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-indigo-500/15 bg-[#0d1022]/80 p-3 flex flex-col">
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

          <div className="flex-1 overflow-y-auto space-y-1">
            {channelsLoading ? (
              <div className="text-xs text-slate-500 px-2">Loading channels...</div>
            ) : (
              channels.map((ch) => {
                const isSelected = activeChannel?.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    onClick={() => setSelectedChannelId(ch.id)}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition ${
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
        </aside>

        {/* Message Feed */}
        <div className="md:col-span-8 flex flex-col h-full min-h-0">
          {/* Channel Title */}
          <div className="px-4 py-2.5 border-b border-indigo-500/10 flex items-center gap-2 bg-[#0f1227]/60">
            <Hash className="h-4 w-4 text-indigo-400" />
            <span className="text-xs font-bold text-white">
              {activeChannel?.name || 'general'}
            </span>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messagesLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading messages...
              </div>
            ) : liveMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500">
                <MessageSquare className="h-8 w-8 text-indigo-500/30 mb-2" />
                Welcome to #{activeChannel?.name || 'general'}! Say hello to your team.
              </div>
            ) : (
              liveMessages.map((msg) => {
                const isMine = msg.author?.id === currentUser.id;
                const authorName = msg.author?.name || 'Teammate';
                return (
                  <div key={msg.id} className="flex items-start gap-2.5">
                    <div className="h-7 w-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-[10px] font-bold text-white shrink-0 mt-0.5">
                      {authorName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span
                          className={`text-xs font-semibold ${
                            isMine ? 'text-indigo-300' : 'text-white'
                          }`}
                        >
                          {authorName}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 mt-0.5 break-words">{msg.content}</p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Typing indicator & Input */}
          <div className="p-3 border-t border-indigo-500/15 bg-[#0d1022]/80 space-y-1.5">
            {typingNames.length > 0 && (
              <div className="text-[11px] text-indigo-300 px-1">
                {typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing...
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!messageInput.trim() || !activeChannel) return;
                sendMessageMutation.mutate(messageInput.trim());
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={messageInput}
                onChange={(e) => handleTyping(e.target.value)}
                placeholder={`Message #${activeChannel?.name || 'general'}...`}
                className="flex-1 rounded-xl bg-[#13162b] border border-indigo-500/20 px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!messageInput.trim() || sendMessageMutation.isPending}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 transition"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
