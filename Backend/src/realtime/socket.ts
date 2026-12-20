import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { verifyAccessToken, type AuthUserPayload } from '../lib/jwt.js';
import prisma from '../lib/prisma.js';

let ioInstance: Server | null = null;

// Track online sockets per user: userId -> Set<socketId>
const userSockets = new Map<string, Set<string>>();
// Track workspaces joined per socket: socketId -> Set<workspaceId>
const socketWorkspaces = new Map<string, Set<string>>();
// Track online users per workspace: workspaceId -> Set<userId>
const workspaceOnlineUsers = new Map<string, Set<string>>();

interface VoiceParticipant {
  userId: string;
  userName: string;
  socketId: string;
  workspaceId: string;
  isMuted: boolean;
}

// Track WebRTC voice rooms: roomId -> Map<socketId, VoiceParticipant>
const voiceRooms = new Map<string, Map<string, VoiceParticipant>>();
// Track which voice room a socket is currently in: socketId -> { roomId, workspaceId }
const socketVoiceRoom = new Map<string, { roomId: string; workspaceId: string }>();

export const getIO = (): Server | null => ioInstance;

export const getOnlineUsersInWorkspace = (workspaceId: string): string[] => {
  return Array.from(workspaceOnlineUsers.get(workspaceId) ?? []);
};

export const initSocketServer = (httpServer: HttpServer): Server => {
  const io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:3000',
      credentials: true,
    },
  });

  // Authenticate every socket connection via Bearer JWT
  io.use((socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string | undefined) ||
        socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

      if (!token) {
        return next(new Error('Unauthorized: Missing access token'));
      }

      const decoded = verifyAccessToken(token);
      socket.data.user = decoded;
      next();
    } catch {
      next(new Error('Unauthorized: Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as AuthUserPayload;
    socket.join(`user:${user.userId}`);

    if (!userSockets.has(user.userId)) {
      userSockets.set(user.userId, new Set());
    }
    userSockets.get(user.userId)!.add(socket.id);
    socketWorkspaces.set(socket.id, new Set());

    // Join workspace presence room
    socket.on('workspace:join', async (workspaceId: string) => {
      try {
        if (!workspaceId || typeof workspaceId !== 'string') return;

        const membership = await prisma.workspaceMember.findUnique({
          where: {
            workspaceId_userId: { workspaceId, userId: user.userId },
          },
        });
        if (!membership) return;

        socket.join(`workspace:${workspaceId}`);
        socketWorkspaces.get(socket.id)?.add(workspaceId);

        if (!workspaceOnlineUsers.has(workspaceId)) {
          workspaceOnlineUsers.set(workspaceId, new Set());
        }
        const onlineSet = workspaceOnlineUsers.get(workspaceId)!;
        const wasOffline = !onlineSet.has(user.userId);
        onlineSet.add(user.userId);

        // Send full online list to the joining socket
        socket.emit('presence:list', {
          workspaceId,
          onlineUserIds: Array.from(onlineSet),
        });

        // Notify others if user just came online
        if (wasOffline) {
          socket.to(`workspace:${workspaceId}`).emit('presence:update', {
            workspaceId,
            userId: user.userId,
            status: 'online',
          });
        }
      } catch (err) {
        console.error('Error in workspace:join:', err);
      }
    });

    socket.on('channel:join', async (channelId: string) => {
      try {
        if (!channelId || typeof channelId !== 'string') return;

        const channel = await prisma.channel.findUnique({
          where: { id: channelId },
          select: { id: true, workspaceId: true, isDirect: true, archivedAt: true },
        });
        if (!channel || channel.archivedAt) return;

        if (channel.isDirect) {
          const dmMember = await prisma.channelMember.findUnique({
            where: { channelId_userId: { channelId, userId: user.userId } },
          });
          if (!dmMember) return;
        } else {
          const membership = await prisma.workspaceMember.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId: channel.workspaceId,
                userId: user.userId,
              },
            },
          });
          if (!membership) return;
        }

        socket.join(`channel:${channelId}`);
      } catch (err) {
        console.error('Error joining channel room:', err);
      }
    });

    socket.on('channel:leave', (channelId: string) => {
      if (channelId && typeof channelId === 'string') {
        socket.leave(`channel:${channelId}`);
      }
    });

    socket.on(
      'channel:typing',
      (payload: { channelId: string; userName?: string; isTyping: boolean }) => {
        if (!payload?.channelId) return;
        socket.to(`channel:${payload.channelId}`).emit('channel:typing', {
          channelId: payload.channelId,
          userId: user.userId,
          userName: payload.userName || user.email,
          isTyping: Boolean(payload.isTyping),
        });
      }
    );

    // --------------------
    // WEBRTC VOICE SIGNALING
    // --------------------
    const leaveCurrentVoiceRoom = () => {
      const current = socketVoiceRoom.get(socket.id);
      if (!current) return;
      const { roomId, workspaceId } = current;
      socketVoiceRoom.delete(socket.id);
      socket.leave(`voice:${roomId}`);

      const room = voiceRooms.get(roomId);
      if (room) {
        room.delete(socket.id);
        if (room.size === 0) voiceRooms.delete(roomId);
      }

      socket.to(`voice:${roomId}`).emit('voice:user-left', {
        roomId,
        socketId: socket.id,
        userId: user.userId,
      });

      io.to(`workspace:${workspaceId}`).emit('voice:room-state', {
        roomId,
        participants: Array.from(voiceRooms.get(roomId)?.values() ?? []),
      });
    };

    socket.on(
      'voice:join',
      async (payload: { workspaceId: string; roomId: string; userName?: string }) => {
        try {
          const { workspaceId, roomId, userName } = payload || {};
          if (!workspaceId || !roomId) return;

          const membership = await prisma.workspaceMember.findUnique({
            where: { workspaceId_userId: { workspaceId, userId: user.userId } },
          });
          if (!membership) return;

          leaveCurrentVoiceRoom();

          if (!voiceRooms.has(roomId)) {
            voiceRooms.set(roomId, new Map());
          }
          const room = voiceRooms.get(roomId)!;
          const existingPeers = Array.from(room.values());

          const participant: VoiceParticipant = {
            userId: user.userId,
            userName: userName || user.email,
            socketId: socket.id,
            workspaceId,
            isMuted: false,
          };

          room.set(socket.id, participant);
          socketVoiceRoom.set(socket.id, { roomId, workspaceId });
          socket.join(`voice:${roomId}`);

          // Send existing peers to the newcomer so it can initiate WebRTC offers
          socket.emit('voice:peers', { roomId, peers: existingPeers });

          // Notify workspace members of updated room participants
          io.to(`workspace:${workspaceId}`).emit('voice:room-state', {
            roomId,
            participants: Array.from(room.values()),
          });
        } catch (err) {
          console.error('Error in voice:join:', err);
        }
      }
    );

    socket.on('voice:leave', () => {
      leaveCurrentVoiceRoom();
    });

    socket.on(
      'voice:offer',
      (payload: { toSocketId: string; offer: unknown; userName?: string }) => {
        if (!payload?.toSocketId || !payload?.offer) return;
        io.to(payload.toSocketId).emit('voice:offer', {
          fromSocketId: socket.id,
          fromUserId: user.userId,
          fromUserName: payload.userName || user.email,
          offer: payload.offer,
        });
      }
    );

    socket.on('voice:answer', (payload: { toSocketId: string; answer: unknown }) => {
      if (!payload?.toSocketId || !payload?.answer) return;
      io.to(payload.toSocketId).emit('voice:answer', {
        fromSocketId: socket.id,
        answer: payload.answer,
      });
    });

    socket.on(
      'voice:ice-candidate',
      (payload: { toSocketId: string; candidate: unknown }) => {
        if (!payload?.toSocketId || !payload?.candidate) return;
        io.to(payload.toSocketId).emit('voice:ice-candidate', {
          fromSocketId: socket.id,
          candidate: payload.candidate,
        });
      }
    );

    socket.on('voice:mute', (payload: { isMuted: boolean }) => {
      const current = socketVoiceRoom.get(socket.id);
      if (!current) return;
      const room = voiceRooms.get(current.roomId);
      const participant = room?.get(socket.id);
      if (!participant) return;

      participant.isMuted = Boolean(payload?.isMuted);
      io.to(`workspace:${current.workspaceId}`).emit('voice:room-state', {
        roomId: current.roomId,
        participants: Array.from(room!.values()),
      });
    });

    socket.on('disconnect', () => {
      leaveCurrentVoiceRoom();
      const sockets = userSockets.get(user.userId);
      sockets?.delete(socket.id);
      const stillHasOtherTabs = (sockets?.size ?? 0) > 0;
      if (!stillHasOtherTabs) {
        userSockets.delete(user.userId);
      }

      const joinedWorkspaces = socketWorkspaces.get(socket.id);
      socketWorkspaces.delete(socket.id);

      if (!stillHasOtherTabs && joinedWorkspaces) {
        for (const wsId of joinedWorkspaces) {
          const onlineSet = workspaceOnlineUsers.get(wsId);
          if (onlineSet) {
            onlineSet.delete(user.userId);
            io.to(`workspace:${wsId}`).emit('presence:update', {
              workspaceId: wsId,
              userId: user.userId,
              status: 'offline',
            });
          }
        }
      }
    });
  });

  ioInstance = io;
  return io;
};
