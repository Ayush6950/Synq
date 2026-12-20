import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { verifyAccessToken, type AuthUserPayload } from '../lib/jwt.js';
import prisma from '../lib/prisma.js';

let ioInstance: Server | null = null;

export const getIO = (): Server | null => ioInstance;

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

    socket.on('channel:join', async (channelId: string) => {
      try {
        if (!channelId || typeof channelId !== 'string') return;

        const channel = await prisma.channel.findUnique({
          where: { id: channelId },
          select: { id: true, workspaceId: true, archivedAt: true },
        });
        if (!channel || channel.archivedAt) return;

        const membership = await prisma.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId: channel.workspaceId,
              userId: user.userId,
            },
          },
        });
        if (!membership) return;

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
  });

  ioInstance = io;
  return io;
};
