import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireWorkspaceRole } from '../../middleware/rbac.js';
import {
  listChannels,
  createChannel,
  createOrGetDirectMessage,
  listChannelMessages,
  sendChannelMessage,
  getThread,
  toggleReaction,
  listWorkspaceFiles,
} from './chat.controller.js';

const router = Router();

router.use(authenticateToken);

router.get('/workspaces/:workspaceId/channels', requireWorkspaceRole('GUEST'), listChannels);
router.post('/workspaces/:workspaceId/channels', requireWorkspaceRole('MEMBER'), createChannel);
router.post('/workspaces/:workspaceId/dm', requireWorkspaceRole('GUEST'), createOrGetDirectMessage);

router.get('/channels/:channelId/messages', listChannelMessages);
router.post('/channels/:channelId/messages', sendChannelMessage);

router.get('/messages/:messageId/thread', getThread);
router.post('/messages/:messageId/reactions', toggleReaction);
router.get('/workspaces/:workspaceId/files', requireWorkspaceRole('GUEST'), listWorkspaceFiles);

export default router;
