import type { Response } from 'express';
import prisma from '../../lib/prisma.js';
import type { WorkspaceRequest } from '../../middleware/rbac.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';

/**
 * GET /workspaces/:workspaceId/notes
 * List all active notes in a workspace, newest updated first
 */
export const listNotes = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const projectId =
      typeof req.query.projectId === 'string' && req.query.projectId
        ? req.query.projectId
        : undefined;

    const notes = await prisma.note.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        ...(projectId ? { projectId } : { projectId: null }),
      },
      select: {
        id: true,
        projectId: true,
        title: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        createdBy: {
          select: { id: true, name: true, avatarUrl: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.status(200).json({ notes });
  } catch (error) {
    console.error('Error in listNotes:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * POST /workspaces/:workspaceId/notes
 * Create a new note in a workspace
 */
export const createNote = async (req: WorkspaceRequest, res: Response): Promise<void> => {
  try {
    const workspaceId = req.params.workspaceId as string;
    const userId = req.user!.userId;
    const { title = 'Untitled', content = null, projectId } = req.body;

    let validProjectId: string | null = null;
    if (typeof projectId === 'string' && projectId.trim()) {
      const project = await prisma.project.findFirst({
        where: { id: projectId.trim(), workspaceId, archivedAt: null },
        select: { id: true },
      });
      if (!project) {
        res.status(404).json({ error: 'Project not found in this workspace' });
        return;
      }
      validProjectId = project.id;
    }

    const note = await prisma.note.create({
      data: {
        workspaceId,
        projectId: validProjectId,
        title: typeof title === 'string' && title.trim() ? title.trim() : 'Untitled',
        content,
        createdById: userId,
      },
      include: {
        createdBy: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    res.status(201).json({ note });
  } catch (error) {
    console.error('Error in createNote:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * GET /notes/:id
 * Get a single note
 */
export const getNote = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const noteId = req.params.id as string;
    const userId = req.user!.userId;

    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: {
        createdBy: { select: { id: true, name: true, avatarUrl: true } },
      },
    });

    if (!note || note.archivedAt) {
      res.status(404).json({ error: 'Note not found' });
      return;
    }

    const membership = await prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: note.workspaceId, userId },
      },
    });
  
    if (!membership) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    res.status(200).json({ note });
  } catch (error) {
    console.error('Error in getNote:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * PATCH /notes/:id
 * Auto-save note title and/or Tiptap JSON content
 */
export const updateNote = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const noteId = req.params.id as string;
    const userId = req.user!.userId;
    const { title, content } = req.body;

    const existing = await prisma.note.findUnique({
      where: { id: noteId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Note not found' });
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

    const data: { title?: string; content?: any } = {};
    if (typeof title === 'string') data.title = title;
    if (content !== undefined) data.content = content;

    const note = await prisma.note.update({
      where: { id: noteId },
      data,
    });

    res.status(200).json({ note });
  } catch (error) {
    console.error('Error in updateNote:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * DELETE /notes/:id
 * Soft-delete (archive) a note
 */
export const archiveNote = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const noteId = req.params.id as string;
    const userId = req.user!.userId;

    const existing = await prisma.note.findUnique({
      where: { id: noteId },
      select: { id: true, workspaceId: true, archivedAt: true },
    });

    if (!existing || existing.archivedAt) {
      res.status(404).json({ error: 'Note not found' });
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

    await prisma.note.update({
      where: { id: noteId },
      data: { archivedAt: new Date() },
    });

    res.status(200).json({ message: 'Note archived' });
  } catch (error) {
    console.error('Error in archiveNote:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
