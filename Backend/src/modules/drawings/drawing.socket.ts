import type { Server, Socket } from 'socket.io';
import prisma from '../../lib/prisma.js';
import { verifyAccessToken } from '../../lib/jwt.js';

type DrawingSocket = Socket & {
  data: {
    userId?: string;
    userName?: string;
    avatarUrl?: string | null;
    drawingRoles?: Map<string, string>;
  };
};

const roomFor = (drawingId: string) => `drawing:${drawingId}`;

export function attachDrawingSockets(io: Server) {
  io.use(async (socket: DrawingSocket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') return next(new Error('Unauthorized'));
      const { userId } = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, avatarUrl: true },
      });
      if (!user) return next(new Error('Unauthorized'));
      socket.data.userId = user.id;
      socket.data.userName = user.name;
      socket.data.avatarUrl = user.avatarUrl;
      socket.data.drawingRoles = new Map();
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as DrawingSocket;
    const userId = socket.data.userId!;

    socket.on('drawing:join', async (drawingId: unknown, ack?: (result: unknown) => void) => {
      if (typeof drawingId !== 'string' || drawingId.length > 100) {
        ack?.({ error: 'Invalid drawing' });
        return;
      }
      try {
        const drawing = await prisma.drawing.findUnique({
          where: { id: drawingId },
          select: {
            id: true,
            workspaceId: true,
            title: true,
            elements: true,
            appState: true,
            archivedAt: true,
          },
        });
        if (!drawing || drawing.archivedAt) {
          ack?.({ error: 'Drawing not found' });
          return;
        }
        const membership = await prisma.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId: drawing.workspaceId, userId } },
        });
        if (!membership) {
          ack?.({ error: 'Forbidden' });
          return;
        }

        // A socket may switch drawings without reconnecting.
        for (const [joinedId] of socket.data.drawingRoles ?? []) {
          if (joinedId !== drawingId) {
            socket.leave(roomFor(joinedId));
            socket.data.drawingRoles?.delete(joinedId);
            socket.to(roomFor(joinedId)).emit('drawing:leave', socket.id);
          }
        }

        const room = roomFor(drawingId);
        await socket.join(room);
        socket.data.drawingRoles?.set(drawingId, membership.role);
        ack?.({
          drawing: { id: drawing.id, title: drawing.title, elements: drawing.elements ?? [] },
          collaborators: [...(io.sockets.adapter.rooms.get(room) ?? [])]
            .filter((id) => id !== socket.id)
            .map((id) => {
              const peer = io.sockets.sockets.get(id) as DrawingSocket | undefined;
              return peer ? {
                socketId: id,
                id: peer.data.userId,
                username: peer.data.userName,
                avatarUrl: peer.data.avatarUrl,
              } : null;
            }).filter(Boolean),
          readOnly: membership.role === 'GUEST',
        });
        socket.to(room).emit('drawing:join', {
          socketId: socket.id,
          id: socket.data.userId,
          username: socket.data.userName,
          avatarUrl: socket.data.avatarUrl,
        });
      } catch (error) {
        console.error('Drawing socket join failed:', error);
        ack?.({ error: 'Unable to join drawing' });
      }
    });

    socket.on('drawing:elements', (payload: { drawingId?: unknown; elements?: unknown }) => {
      const drawingId = payload?.drawingId;
      if (typeof drawingId !== 'string' || !Array.isArray(payload?.elements)) return;
      const role = socket.data.drawingRoles?.get(drawingId);
      if (!role || role === 'GUEST') return;
      // Bound payload size to avoid accidental or abusive oversized messages.
      if (JSON.stringify(payload.elements).length > 2_000_000) return;
      socket.to(roomFor(drawingId)).emit('drawing:elements', {
        socketId: socket.id,
        elements: payload.elements,
      });
    });

    socket.on('drawing:pointer', (payload: {
      drawingId?: unknown;
      pointer?: { x?: unknown; y?: unknown; tool?: unknown };
      button?: unknown;
    }) => {
      const drawingId = payload?.drawingId;
      const pointer = payload?.pointer;
      if (typeof drawingId !== 'string' || !socket.data.drawingRoles?.has(drawingId)) return;
      if (typeof pointer?.x !== 'number' || typeof pointer?.y !== 'number') return;
      socket.to(roomFor(drawingId)).volatile.emit('drawing:pointer', {
        socketId: socket.id,
        pointer: { x: pointer.x, y: pointer.y, tool: pointer.tool === 'laser' ? 'laser' : 'pointer' },
        button: payload.button === 'down' ? 'down' : 'up',
      });
    });

    socket.on('disconnecting', () => {
      for (const [drawingId] of socket.data.drawingRoles ?? []) {
        socket.to(roomFor(drawingId)).emit('drawing:leave', socket.id);
      }
    });
  });
}
