import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import type { WorkspaceRequest } from '../../middleware/rbac.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';

/**
 * GET /workspaces/:workspaceId/drawings
 * List all active drawings in a workspace
 */
export const listDrawings = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;

    const drawings = await prisma.drawing.findMany({
      where: { workspaceId, archivedAt: null },
      select: {
        id: true,
        title: true,
        elements: true,
        appState: true,
        shareToken: true,
        shareRole: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true, avatarUrl: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.status(200).json({ drawings });
  } catch (error) {
    console.error('Error in listDrawings:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /workspaces/:workspaceId/drawings
 * Create a new Excalidraw drawing
 */
export const createDrawing = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const userId = req.user!.userId;
    const { title = 'Untitled Drawing', elements = [], appState = null } = req.body;

    const drawing = await prisma.drawing.create({
      data: {
        workspaceId,
        title: typeof title === 'string' && title.trim() ? title.trim() : 'Untitled Drawing',
        elements,
        appState,
        createdById: userId,
      },
      include: {
        createdBy: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    res.status(201).json({ drawing });
  } catch (error) {
    console.error('Error in createDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /drawings/:id
 * Fetch a single drawing
 */
export const getDrawing = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const drawingId = req.params.id as string;
    const userId = req.user!.userId;

    const drawing = await prisma.drawing.findUnique({
      where: { id: drawingId },
      include: {
        createdBy: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    if (!drawing || drawing.archivedAt) {
      res.status(404).json({ error: 'Drawing not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: drawing.workspaceId, userId },
      },
    });

    if (!membership) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    res.status(200).json({ drawing });
  } catch (error) {
    console.error('Error in getDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * PATCH /drawings/:id
 * Auto-save drawing title, elements, and/or appState
 */
export const updateDrawing = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const drawingId = req.params.id as string;
    const userId = req.user!.userId;
    const { title, elements, appState } = req.body;

    const existing = await prisma.drawing.findUnique({
      where: { id: drawingId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Drawing not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: existing.workspaceId, userId },
      },
    });

    if (!membership || membership.role === 'GUEST') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const data: { title?: string; elements?: any; appState?: any } = {};
    if (typeof title === 'string') data.title = title;
    if (elements !== undefined) data.elements = elements;
    if (appState !== undefined) data.appState = appState;

    const drawing = await prisma.drawing.update({
      where: { id: drawingId },
      data,
    });

    res.status(200).json({ drawing });
  } catch (error) {
    console.error('Error in updateDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * DELETE /drawings/:id
 * Soft-delete (archive) a drawing
 */
export const archiveDrawing = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const drawingId = req.params.id as string;
    const userId = req.user!.userId;

    const existing = await prisma.drawing.findUnique({
      where: { id: drawingId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Drawing not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: existing.workspaceId, userId },
      },
    });

    if (!membership || membership.role === 'GUEST') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    await prisma.drawing.update({
      where: { id: drawingId },
      data: { archivedAt: new Date() },
    });

    res.status(200).json({ message: 'Drawing archived' });
  } catch (error) {
    console.error('Error in archiveDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /drawings/:id/share
 * Enable or update a collaboration link for a drawing
 */
export const shareDrawing = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const drawingId = req.params.id as string;
    const userId = req.user!.userId;
    const shareRole = req.body?.shareRole === 'EDIT' ? 'EDIT' : 'VIEW';

    const existing = await prisma.drawing.findUnique({
      where: { id: drawingId },
      select: { id: true, workspaceId: true, shareToken: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Drawing not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: existing.workspaceId, userId } },
    });
    if (!membership || membership.role === 'GUEST') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const token = existing.shareToken || randomBytes(16).toString('hex');
    const updated = await prisma.drawing.update({
      where: { id: drawingId },
      data: { shareToken: token, shareRole },
      select: { id: true, shareToken: true, shareRole: true },
    });

    const frontend = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
    res.status(200).json({
      shareToken: updated.shareToken,
      shareRole: updated.shareRole,
      shareUrl: `${frontend}/share/draw/${updated.shareToken}`,
    });
  } catch (error) {
    console.error('Error in shareDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * DELETE /drawings/:id/share
 * Revoke a drawing's collaboration link
 */
export const revokeDrawingShare = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const drawingId = req.params.id as string;
    const userId = req.user!.userId;

    const existing = await prisma.drawing.findUnique({
      where: { id: drawingId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Drawing not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: existing.workspaceId, userId } },
    });
    if (!membership || membership.role === 'GUEST') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    await prisma.drawing.update({
      where: { id: drawingId },
      data: { shareToken: null },
    });

    res.status(200).json({ message: 'Share link revoked' });
  } catch (error) {
    console.error('Error in revokeDrawingShare:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /drawings/shared/:token (Public)
 * Load a shared drawing via its collaboration token
 */
export const getSharedDrawing = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = req.params.token as string;
    const drawing = await prisma.drawing.findFirst({
      where: { shareToken: token },
      select: {
        id: true,
        title: true,
        elements: true,
        appState: true,
        shareRole: true,
        archivedAt: true,
        updatedAt: true,
        createdBy: { select: { name: true } },
      },
    });

    if (!drawing || drawing.archivedAt) {
      res.status(404).json({ error: 'Shared drawing not found or link revoked' });
      return;
    }

    res.status(200).json({ drawing });
  } catch (error) {
    console.error('Error in getSharedDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * PATCH /drawings/shared/:token (Public when shareRole === 'EDIT')
 * Auto-save edits on a shared drawing
 */
export const updateSharedDrawing = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = req.params.token as string;
    const { title, elements, appState } = req.body;

    const existing = await prisma.drawing.findFirst({
      where: { shareToken: token },
      select: { id: true, shareRole: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Shared drawing not found or link revoked' });
      return;
    }

    if (existing.shareRole !== 'EDIT') {
      res.status(403).json({ error: 'This collaboration link is view-only' });
      return;
    }

    const data: { title?: string; elements?: any; appState?: any } = {};
    if (typeof title === 'string') data.title = title;
    if (elements !== undefined) data.elements = elements;
    if (appState !== undefined) data.appState = appState;

    const drawing = await prisma.drawing.update({
      where: { id: existing.id },
      data,
      select: { id: true, title: true, elements: true, appState: true, updatedAt: true },
    });

    res.status(200).json({ drawing });
  } catch (error) {
    console.error('Error in updateSharedDrawing:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
