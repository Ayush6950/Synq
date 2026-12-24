export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

export interface WorkspaceMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  joinedAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role?: string;
  myRole?: string;
  memberCount?: number;
  projectCount?: number;
  projects?: Project[];
  members?: WorkspaceMember[];
  createdAt: string;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  taskCount?: number;
  boardCount?: number;
  createdAt: string;
  boards?: Board[];
}

export interface Board {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  visibility: 'PRIVATE' | 'WORKSPACE';
  position: string;
  columns?: Column[];
}

export interface Column {
  id: string;
  boardId: string;
  name: string;
  position: string;
  wipLimit?: number | null;
  isDone: boolean;
  totalTasks?: number;
  hasMore?: boolean;
  nextCursor?: string | null;
  tasks?: Task[];
}

export interface Task {
  id: string;
  number: number;
  taskKey?: string;
  title: string;
  description?: string | null;
  priority: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  position: string;
  columnId: string;
  completedAt?: string | null;
  dueDate?: string | null;
  startDate?: string | null;
  version: number;
  commentCount?: number;
  assignees?: Array<{
    user: User;
  }>;
  labels?: Array<{
    label: {
      id: string;
      name: string;
      color: string;
    };
  }>;
}
