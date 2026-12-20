import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireWorkspaceRole } from '../../middleware/rbac.js';
import {
  listChannels,
  createChannel,
  listChannelMessages,
  sendChannelMessage,
} from './chat.controller.js';

const router = Router();

router.use(authenticateToken);

router.get('/workspaces/:workspaceId/channels', requireWorkspaceRole('GUEST'), listChannels);
router.post('/workspaces/:workspaceId/channels', requireWorkspaceRole('MEMBER'), createChannel);

router.get('/channels/:channelId/messages', listChannelMessages);
router.post('/channels/:channelId/messages', sendChannelMessage);

export default router;
