import type { Response } from 'express';
import prisma from '../../lib/prisma.js';
import type { WorkspaceRequest } from '../../middleware/rbac.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { getIO, getOnlineUsersInWorkspace } from '../../realtime/socket.js';

const MESSAGE_INCLUDE = {
  author: {
    select: { id: true, name: true, email: true, avatarUrl: true },
  },
  reactions: {
    select: {
      id: true,
      emoji: true,
      userId: true,
      user: { select: { name: true } },
    },
  },
  attachments: {
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      url: true,
    },
  },
  _count: {
    select: { replies: true },
  },
} as const;

async function verifyChannelAccess(channelId: string, userId: string) {
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, workspaceId: true, isDirect: true, archivedAt: true },
  });

  if (!channel || channel.archivedAt) {
    return { error: 404 as const, channel: null };
  }

  if (channel.isDirect) {
    const dmMember = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId } },
    });
    if (!dmMember) return { error: 403 as const, channel: null };
  } else {
    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: channel.workspaceId, userId } },
    });
    if (!membership) return { error: 403 as const, channel: null };
  }

  return { error: null, channel };
}

/**
 * GET /workspaces/:workspaceId/channels
 * List public channels + user's DM channels, plus onlineUserIds.
 */
export const listChannels = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const userId = req.user!.userId;

    let publicChannels = await prisma.channel.findMany({
      where: { workspaceId, isDirect: false, archivedAt: null },
      orderBy: { createdAt: 'asc' },
      include: {
        _count: { select: { messages: true } },
      },
    });

    if (publicChannels.length === 0) {
      const general = await prisma.channel.create({
        data: {
          workspaceId,
          name: 'general',
          description: 'Teamspace general discussion',
          isDirect: false,
          createdById: userId,
        },
        include: {
          _count: { select: { messages: true } },
        },
      });
      publicChannels = [general];
    }

    const directChannels = await prisma.channel.findMany({
      where: {
        workspaceId,
        isDirect: true,
        archivedAt: null,
        members: { some: { userId } },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true, avatarUrl: true } },
          },
        },
        _count: { select: { messages: true } },
      },
    });

    res.status(200).json({
      channels: publicChannels,
      directChannels,
      onlineUserIds: getOnlineUsersInWorkspace(workspaceId),
    });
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
        isDirect: false,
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
 * POST /workspaces/:workspaceId/dm
 * Create or return an existing 1-on-1 Direct Message channel
 */
export const createOrGetDirectMessage = async (
  req: WorkspaceRequest,
  res: Response
): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const userId = req.user!.userId;
    const { targetUserId } = req.body;

    if (!targetUserId || typeof targetUserId !== 'string') {
      res.status(400).json({ error: 'targetUserId is required' });
      return;
    }

    const targetMember = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      include: { user: { select: { id: true, name: true } } },
    });

    if (!targetMember) {
      res.status(404).json({ error: 'Target user is not a member of this workspace' });
      return;
    }

    const sortedIds = [userId, targetUserId].sort();
    const dmKey = sortedIds.join('_');

    let dm = await prisma.channel.findFirst({
      where: { workspaceId, dmKey, isDirect: true, archivedAt: null },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true, avatarUrl: true } },
          },
        },
      },
    });

    if (!dm) {
      const uniqueParticipants = Array.from(new Set([userId, targetUserId]));
      dm = await prisma.channel.create({
        data: {
          workspaceId,
          name: `dm-${dmKey}`,
          isDirect: true,
          dmKey,
          createdById: userId,
          members: {
            create: uniqueParticipants.map((uid) => ({ userId: uid })),
          },
        },
        include: {
          members: {
            include: {
              user: { select: { id: true, name: true, email: true, avatarUrl: true } },
            },
          },
        },
      });
    }

    res.status(200).json({ channel: dm });
  } catch (error) {
    console.error('Error in createOrGetDirectMessage:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /channels/:channelId/messages
 * Fetch top-level messages in a channel (with reactions, attachments, reply count)
 */
export const listChannelMessages = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const channelId = req.params.channelId as string;
    const userId = req.user!.userId;

    const access = await verifyChannelAccess(channelId, userId);
    if (access.error === 404) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    if (access.error === 403) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const messages = await prisma.channelMessage.findMany({
      where: { channelId, parentId: null, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: MESSAGE_INCLUDE,
    });

    res.status(200).json({ messages });
  } catch (error) {
    console.error('Error in listChannelMessages:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /channels/:channelId/messages
 * Persist a message (or thread reply) with optional attachments and broadcast via Socket.io
 */
export const sendChannelMessage = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const channelId = req.params.channelId as string;
    const userId = req.user!.userId;
    const { content = '', parentId, attachments } = req.body;

    const cleanContent = typeof content === 'string' ? content.trim() : '';
    const validAttachments = Array.isArray(attachments)
      ? attachments.filter(
          (a) =>
            a &&
            typeof a.fileName === 'string' &&
            typeof a.mimeType === 'string' &&
            typeof a.url === 'string'
        )
      : [];

    if (!cleanContent && validAttachments.length === 0) {
      res.status(400).json({ error: 'Message content or an attachment is required' });
      return;
    }

    const access = await verifyChannelAccess(channelId, userId);
    if (access.error === 404 || !access.channel) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    if (access.error === 403) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    let validParentId: string | null = null;
    if (typeof parentId === 'string' && parentId.trim()) {
      const parent = await prisma.channelMessage.findFirst({
        where: { id: parentId.trim(), channelId, deletedAt: null },
        select: { id: true },
      });
      if (!parent) {
        res.status(404).json({ error: 'Parent thread message not found' });
        return;
      }
      validParentId = parent.id;
    }

    const message = await prisma.channelMessage.create({
      data: {
        workspaceId: access.channel.workspaceId,
        channelId,
        parentId: validParentId,
        authorId: userId,
        content: cleanContent,
        ...(validAttachments.length > 0
          ? {
              attachments: {
                create: validAttachments.map((a) => ({
                  fileName: a.fileName,
                  mimeType: a.mimeType,
                  sizeBytes: Number(a.sizeBytes) || 0,
                  url: a.url,
                })),
              },
            }
          : {}),
      },
      include: MESSAGE_INCLUDE,
    });

    const io = getIO();
    if (io) {
      if (validParentId) {
        io.to(`channel:${channelId}`).emit('channel:thread_reply', {
          parentId: validParentId,
          reply: message,
        });
      } else {
        io.to(`channel:${channelId}`).emit('channel:message', message);
      }
    }

    res.status(201).json({ message });
  } catch (error) {
    console.error('Error in sendChannelMessage:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /messages/:messageId/thread
 * Fetch a parent message and all its thread replies
 */
export const getThread = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const messageId = req.params.messageId as string;
    const userId = req.user!.userId;

    const parent = await prisma.channelMessage.findUnique({
      where: { id: messageId },
      include: MESSAGE_INCLUDE,
    });

    if (!parent || parent.deletedAt) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }

    const access = await verifyChannelAccess(parent.channelId, userId);
    if (access.error) {
      res.status(access.error).json({ error: 'Forbidden' });
      return;
    }

    const replies = await prisma.channelMessage.findMany({
      where: { parentId: messageId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: MESSAGE_INCLUDE,
    });

    res.status(200).json({ parent, replies });
  } catch (error) {
    console.error('Error in getThread:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /messages/:messageId/reactions
 * Toggle an emoji reaction on a message and broadcast via Socket.io
 */
export const toggleReaction = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const messageId = req.params.messageId as string;
    const userId = req.user!.userId;
    const { emoji } = req.body;

    if (!emoji || typeof emoji !== 'string' || !emoji.trim()) {
      res.status(400).json({ error: 'Emoji is required' });
      return;
    }

    const cleanEmoji = emoji.trim().slice(0, 16);

    const message = await prisma.channelMessage.findUnique({
      where: { id: messageId },
      select: { id: true, channelId: true, parentId: true, deletedAt: true },
    });

    if (!message || message.deletedAt) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }

    const access = await verifyChannelAccess(message.channelId, userId);
    if (access.error) {
      res.status(access.error).json({ error: 'Forbidden' });
      return;
    }

    const existing = await prisma.messageReaction.findUnique({
      where: {
        messageId_userId_emoji: { messageId, userId, emoji: cleanEmoji },
      },
    });

    if (existing) {
      await prisma.messageReaction.delete({ where: { id: existing.id } });
    } else {
      await prisma.messageReaction.create({
        data: { messageId, userId, emoji: cleanEmoji },
      });
    }

    const reactions = await prisma.messageReaction.findMany({
      where: { messageId },
      select: {
        id: true,
        emoji: true,
        userId: true,
        user: { select: { name: true } },
      },
    });

    const io = getIO();
    if (io) {
      io.to(`channel:${message.channelId}`).emit('channel:reaction', {
        channelId: message.channelId,
        messageId,
        parentId: message.parentId,
        reactions,
      });
    }

    res.status(200).json({ reactions });
  } catch (error) {
    console.error('Error in toggleReaction:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /workspaces/:workspaceId/files
 * List all attachments shared across Teamspace chat channels
 */
export const listWorkspaceFiles = async (
  req: WorkspaceRequest,
  res: Response
): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;

    const attachments = await prisma.messageAttachment.findMany({
      where: {
        message: {
          workspaceId,
          deletedAt: null,
          channel: { isDirect: false, archivedAt: null },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        message: {
          select: {
            id: true,
            createdAt: true,
            author: { select: { id: true, name: true } },
            channel: { select: { id: true, name: true } },
          },
        },
      },
    });

    res.status(200).json({ files: attachments });
  } catch (error) {
    console.error('Error in listWorkspaceFiles:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
