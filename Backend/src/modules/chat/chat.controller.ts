import type { Response } from 'express';
import prisma from '../../lib/prisma.js';
import type { WorkspaceRequest } from '../../middleware/rbac.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { getIO } from '../../realtime/socket.js';

/**
 * GET /workspaces/:workspaceId/channels
 * List all active channels in a Teamspace; auto-creates #general if empty.
 */
export const listChannels = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const userId = req.user!.userId;

    let channels = await prisma.channel.findMany({
      where: { workspaceId, archivedAt: null },
      orderBy: { createdAt: 'asc' },
      include: {
        _count: { select: { messages: true } },
      },
    });

    if (channels.length === 0) {
      const general = await prisma.channel.create({
        data: {
          workspaceId,
          name: 'general',
          description: 'Teamspace general discussion',
          createdById: userId,
        },
        include: {
          _count: { select: { messages: true } },
        },
      });
      channels = [general];
    }

    res.status(200).json({ channels });
  } catch (error) {
    console.error('Error in listChannels:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /workspaces/:workspaceId/channels
 * Create a new Teamspace chat channel
 */
export const createChannel = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const userId = req.user!.userId;
    const { name, description } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Channel name is required' });
      return;
    }

    const cleanName = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
      .slice(0, 32);

    if (!cleanName) {
      res.status(400).json({ error: 'Invalid channel name' });
      return;
    }

    const existing = await prisma.channel.findUnique({
      where: { workspaceId_name: { workspaceId, name: cleanName } },
    });

    if (existing && !existing.archivedAt) {
      res.status(409).json({ error: `Channel #${cleanName} already exists` });
      return;
    }

    const channel = await prisma.channel.create({
      data: {
        workspaceId,
        name: cleanName,
        description: description?.trim() || null,
        createdById: userId,
      },
    });

    res.status(201).json({ channel });
  } catch (error) {
    console.error('Error in createChannel:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /channels/:channelId/messages
 * Fetch messages in a channel
 */
export const listChannelMessages = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const channelId = req.params.channelId as string;
    const userId = req.user!.userId;

    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!channel || channel.archivedAt) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: channel.workspaceId, userId },
      },
    });

    if (!membership) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const messages = await prisma.channelMessage.findMany({
      where: { channelId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        author: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    res.status(200).json({ messages });
  } catch (error) {
    console.error('Error in listChannelMessages:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /channels/:channelId/messages
 * Persist a message and broadcast it via Socket.io to channel:{channelId}
 */
export const sendChannelMessage = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const channelId = req.params.channelId as string;
    const userId = req.user!.userId;
    const { content } = req.body;

    if (!content || typeof content !== 'string' || !content.trim()) {
      res.status(400).json({ error: 'Message content is required' });
      return;
    }

    const channel = await prisma.channel.findUnique({
      where: { id: channelId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!channel || channel.archivedAt) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: channel.workspaceId, userId },
      },
    });

    if (!membership) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const message = await prisma.channelMessage.create({
      data: {
        workspaceId: channel.workspaceId,
        channelId,
        authorId: userId,
        content: content.trim(),
      },
      include: {
        author: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    const io = getIO();
    if (io) {
      io.to(`channel:${channelId}`).emit('channel:message', message);
    }

    res.status(201).json({ message });
  } catch (error) {
    console.error('Error in sendChannelMessage:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
