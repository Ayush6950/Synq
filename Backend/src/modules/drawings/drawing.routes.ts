import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireWorkspaceRole } from '../../middleware/rbac.js';
import {
  listDrawings,
  createDrawing,
  getDrawing,
  updateDrawing,
  archiveDrawing,
  shareDrawing,
  revokeDrawingShare,
  getSharedDrawing,
  updateSharedDrawing,
} from './drawing.controller.js';

const router = Router();

// Public collaboration link routes
router.get('/drawings/shared/:token', getSharedDrawing);
router.patch('/drawings/shared/:token', updateSharedDrawing);

router.use(authenticateToken);

router.get('/workspaces/:workspaceId/drawings', requireWorkspaceRole('GUEST'), listDrawings);
router.post('/workspaces/:workspaceId/drawings', requireWorkspaceRole('MEMBER'), createDrawing);

router.get('/drawings/:id', getDrawing);
router.patch('/drawings/:id', updateDrawing);
router.delete('/drawings/:id', archiveDrawing);
router.post('/drawings/:id/share', shareDrawing);
router.delete('/drawings/:id/share', revokeDrawingShare);

export default router;
