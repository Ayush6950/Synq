import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireWorkspaceRole } from '../../middleware/rbac.js';
import {
  listNotes,
  createNote,
  getNote,
  updateNote,
  archiveNote,
  shareNote,
  revokeNoteShare,
  getSharedNote,
  updateSharedNote,
} from './note.controller.js';

const router = Router();

// Public collaboration link routes
router.get('/notes/shared/:token', getSharedNote);
router.patch('/notes/shared/:token', updateSharedNote);

router.use(authenticateToken);

router.get('/workspaces/:workspaceId/notes', requireWorkspaceRole('GUEST'), listNotes);
router.post('/workspaces/:workspaceId/notes', requireWorkspaceRole('MEMBER'), createNote);

router.get('/notes/:id', getNote);
router.patch('/notes/:id', updateNote);
router.delete('/notes/:id', archiveNote);
router.post('/notes/:id/share', shareNote);
router.delete('/notes/:id/share', revokeNoteShare);

export default router;
