import { Router } from 'express';
import { authenticateToken } from '../../middleware/auth.js';
import { requireBoardRole } from '../../middleware/boardRbac.js';
import {
  connectGoogleCalendar,
  createPlannerEvent,
  deletePlannerEvent,
  disconnectGoogleCalendar,
  getPlannerData,
  googleCalendarCallback,
  googleCalendarStatus,
  getGoogleSyncJobStatus,
  syncPlannerWithGoogle,
  updatePlannerTaskSchedule,
  updatePlannerEvent,
} from './planner.controller.js';

const router = Router();

// Google redirects here after consent; OAuth state is validated against the database.
router.get('/google/callback', googleCalendarCallback);

router.use(authenticateToken);
router.get('/', getPlannerData);
router.post('/events', createPlannerEvent);
router.patch('/events/:id', updatePlannerEvent);
router.delete('/events/:id', deletePlannerEvent);
router.patch('/tasks/:id/schedule', requireBoardRole('EDITOR'), updatePlannerTaskSchedule);
router.get('/google/connect', connectGoogleCalendar);
router.get('/google/status', googleCalendarStatus);
router.post('/google/sync', syncPlannerWithGoogle);
router.get('/google/sync/:jobId', getGoogleSyncJobStatus);
router.post('/google/disconnect', disconnectGoogleCalendar);

export default router;
