import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireWorkspaceRole } from '../../middleware/rbac.js';
import {
  listDrawings,
  createDrawing,
  getDrawing,
  updateDrawing,
  archiveDrawing,
} from './drawing.controller.js';

const router = Router();

router.use(authenticateToken);

router.get('/workspaces/:workspaceId/drawings', requireWorkspaceRole('GUEST'), listDrawings);
router.post('/workspaces/:workspaceId/drawings', requireWorkspaceRole('MEMBER'), createDrawing);

router.get('/drawings/:id', getDrawing);
router.patch('/drawings/:id', updateDrawing);
router.delete('/drawings/:id', archiveDrawing);

export default router;
