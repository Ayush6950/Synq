import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireWorkspaceRole } from '../../middleware/rbac.js';
import {
  listNotes,
  createNote,
  getNote,
  updateNote,
  archiveNote,
} from './note.controller.js';

const router = Router();

router.use(authenticateToken);

router.get('/workspaces/:workspaceId/notes', requireWorkspaceRole('GUEST'), listNotes);
router.post('/workspaces/:workspaceId/notes', requireWorkspaceRole('MEMBER'), createNote);

router.get('/notes/:id', getNote);
router.patch('/notes/:id', updateNote);
router.delete('/notes/:id', archiveNote);

export default router;
