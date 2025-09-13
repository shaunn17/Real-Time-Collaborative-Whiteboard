// Type definitions for the collaborative whiteboard application

export interface Point {
  x: number;
  y: number;
}

export interface DrawingAction {
  id: string;
  type: 'draw' | 'erase' | 'rectangle' | 'circle' | 'line' | 'clear';
  tool: DrawingTool;
  points: Point[];
  color: string;
  size: number;
  userId: string;
  timestamp: number;
}

export interface User {
  id: string;
  name: string;
  color: string;
  cursorPosition?: Point;
  isActive: boolean;
}

export type DrawingTool = 'pen' | 'eraser' | 'rectangle' | 'circle' | 'line' | 'clear';

export interface DrawingState {
  actions: DrawingAction[];
  users: User[];
  lastActionId: string;
}

export interface SocketEvents {
  // Client to Server
  'user-join': { userName: string; userId: string };
  'user-drawing': DrawingAction;
  'user-cursor': { userId: string; position: Point };
  'user-leave': { userId: string };
  'request-state': void;
  
  // Server to Client
  'user-joined': User;
  'user-left': { userId: string };
  'drawing-update': DrawingAction;
  'cursor-update': { userId: string; position: Point };
  'state-sync': DrawingState;
  'user-count': number;
}

export interface ToolConfig {
  color: string;
  size: number;
  tool: DrawingTool;
}

export interface CanvasConfig {
  width: number;
  height: number;
}
