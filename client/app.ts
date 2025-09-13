// Collaborative Whiteboard Application
// Main TypeScript file for client-side functionality

import { 
  Point, 
  DrawingAction, 
  User, 
  DrawingTool, 
  DrawingState, 
  SocketEvents, 
  ToolConfig,
  CanvasConfig 
} from './types';

class CollaborativeWhiteboard {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private socket: any;
  private currentUser: User | null = null;
  private connectedUsers: Map<string, User> = new Map();
  private isDrawing: boolean = false;
  private lastPoint: Point | null = null;
  private toolConfig: ToolConfig = {
    tool: 'pen',
    color: '#000000',
    size: 8
  };
  private actionHistory: DrawingAction[] = [];
  private redoHistory: DrawingAction[] = [];
  private drawingActions: DrawingAction[] = [];
  private maxHistorySize = 50;
  private shapeStartPoint: Point | null = null;
  private tempCanvas: HTMLCanvasElement;
  private tempCtx: CanvasRenderingContext2D;

  constructor() {
    this.canvas = document.getElementById('whiteboard') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    
    // Create temporary canvas for shape previews
    this.tempCanvas = document.createElement('canvas');
    this.tempCanvas.width = this.canvas.width;
    this.tempCanvas.height = this.canvas.height;
    this.tempCtx = this.tempCanvas.getContext('2d')!;

    this.initializeCanvas();
    this.initializeEventListeners();
    this.initializeSocket();
    this.setupKeyboardShortcuts();
  }

  private initializeCanvas(): void {
    // Set up canvas properties
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    // Set up temporary canvas
    this.tempCtx.lineCap = 'round';
    this.tempCtx.lineJoin = 'round';
  }

  private initializeEventListeners(): void {
    // Join modal
    const joinBtn = document.getElementById('joinBtn') as HTMLButtonElement;
    const userNameInput = document.getElementById('userName') as HTMLInputElement;
    const userColorPreview = document.getElementById('userColorPreview') as HTMLDivElement;

    joinBtn.addEventListener('click', () => this.handleUserJoin());
    userNameInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.handleUserJoin();
    });

    // Tool buttons
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tool = (e.currentTarget as HTMLElement).dataset.tool as DrawingTool;
        this.selectTool(tool);
      });
    });

    // Color picker
    const colorPicker = document.getElementById('colorPicker') as HTMLInputElement;
    colorPicker.addEventListener('change', (e) => {
      this.toolConfig.color = (e.target as HTMLInputElement).value;
    });

    // Color presets
    document.querySelectorAll('.color-preset').forEach(preset => {
      preset.addEventListener('click', (e) => {
        const color = (e.currentTarget as HTMLElement).dataset.color!;
        this.toolConfig.color = color;
        colorPicker.value = color;
      });
    });

    // Brush sizes
    document.querySelectorAll('.size-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const size = parseInt((e.currentTarget as HTMLElement).dataset.size!);
        this.toolConfig.size = size;
        this.updateActiveSizeButton(size);
      });
    });

    // Size slider
    const sizeSlider = document.getElementById('sizeSlider') as HTMLInputElement;
    sizeSlider.addEventListener('input', (e) => {
      const size = parseInt((e.target as HTMLInputElement).value);
      this.toolConfig.size = size;
    });

    // Action buttons
    document.getElementById('undoBtn')?.addEventListener('click', () => this.undo());
    document.getElementById('redoBtn')?.addEventListener('click', () => this.redo());
    document.getElementById('exportBtn')?.addEventListener('click', () => this.exportCanvas());

    // Canvas events
    this.setupCanvasEvents();

    // Window events
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('beforeunload', () => this.handleBeforeUnload());
  }

  private setupCanvasEvents(): void {
    // Mouse events
    this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
    this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
    this.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(e));
    this.canvas.addEventListener('mouseout', (e) => this.handleMouseOut(e));

    // Touch events for mobile
    this.canvas.addEventListener('touchstart', (e) => this.handleTouchStart(e), { passive: false });
    this.canvas.addEventListener('touchmove', (e) => this.handleTouchMove(e), { passive: false });
    this.canvas.addEventListener('touchend', (e) => this.handleTouchEnd(e), { passive: false });

    // Prevent context menu
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private setupKeyboardShortcuts(): void {
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) {
        switch (e.key) {
          case 'z':
            e.preventDefault();
            if (e.shiftKey) {
              this.redo();
            } else {
              this.undo();
            }
            break;
          case 'y':
            e.preventDefault();
            this.redo();
            break;
          case 's':
            e.preventDefault();
            this.exportCanvas();
            break;
        }
      }
    });
  }

  private handleUserJoin(): void {
    const userNameInput = document.getElementById('userName') as HTMLInputElement;
    const userName = userNameInput.value.trim();
    
    if (!userName) {
      alert('Please enter your name');
      return;
    }

    const userId = this.generateUserId();
    const userColor = this.generateUserColor();
    
    this.currentUser = {
      id: userId,
      name: userName,
      color: userColor,
      isActive: true
    };

    // Hide modal and show app
    document.getElementById('joinModal')!.style.display = 'none';
    document.getElementById('app')!.style.display = 'flex';
    
    // Update UI
    (document.getElementById('userName') as HTMLSpanElement).textContent = userName;
    (document.getElementById('userColor') as HTMLDivElement).style.backgroundColor = userColor;
    (document.getElementById('userColorPreview') as HTMLDivElement).style.backgroundColor = userColor;

    // Connect to socket
    this.connectToSocket();
  }

  private connectToSocket(): void {
    if (!this.currentUser) return;

    this.socket = io();
    
    this.socket.on('connect', () => {
      console.log('Connected to server');
      this.updateConnectionStatus(true);
      this.socket.emit('user-join', {
        userName: this.currentUser!.name,
        userId: this.currentUser!.id
      });
    });

    this.socket.on('disconnect', () => {
      console.log('Disconnected from server');
      this.updateConnectionStatus(false);
    });

    this.socket.on('user-joined', (user: User) => {
      this.addUser(user);
      this.showNotification(`${user.name} joined the whiteboard`);
    });

    this.socket.on('user-left', (data: { userId: string }) => {
      this.removeUser(data.userId);
      const user = this.connectedUsers.get(data.userId);
      if (user) {
        this.showNotification(`${user.name} left the whiteboard`);
      }
    });

    this.socket.on('drawing-update', (action: DrawingAction) => {
      this.receiveDrawingAction(action);
    });

    this.socket.on('cursor-update', (data: { userId: string; position: Point }) => {
      this.updateUserCursor(data.userId, data.position);
    });

    this.socket.on('state-sync', (state: DrawingState) => {
      this.syncDrawingState(state);
    });

    this.socket.on('user-count', (count: number) => {
      this.updateUserCount(count);
    });
  }

  private initializeSocket(): void {
    // Socket initialization is handled in connectToSocket()
  }

  private handleMouseDown(e: MouseEvent): void {
    if (!this.currentUser) return;
    
    const point = this.getCanvasPoint(e.clientX, e.clientY);
    this.startDrawing(point);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.currentUser) return;
    
    const point = this.getCanvasPoint(e.clientX, e.clientY);
    
    // Send cursor position
    this.sendCursorPosition(point);
    
    if (this.isDrawing) {
      this.continueDrawing(point);
    } else if (this.toolConfig.tool === 'rectangle' || this.toolConfig.tool === 'circle' || this.toolConfig.tool === 'line') {
      this.previewShape(point);
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (!this.currentUser || !this.isDrawing) return;
    
    const point = this.getCanvasPoint(e.clientX, e.clientY);
    this.finishDrawing(point);
  }

  private handleMouseOut(e: MouseEvent): void {
    if (this.isDrawing) {
      this.finishDrawing(this.lastPoint!);
    }
  }

  private handleTouchStart(e: TouchEvent): void {
    e.preventDefault();
    if (!this.currentUser || e.touches.length !== 1) return;
    
    const touch = e.touches[0];
    const point = this.getCanvasPoint(touch.clientX, touch.clientY);
    this.startDrawing(point);
  }

  private handleTouchMove(e: TouchEvent): void {
    e.preventDefault();
    if (!this.currentUser || e.touches.length !== 1) return;
    
    const touch = e.touches[0];
    const point = this.getCanvasPoint(touch.clientX, touch.clientY);
    
    this.sendCursorPosition(point);
    
    if (this.isDrawing) {
      this.continueDrawing(point);
    }
  }

  private handleTouchEnd(e: TouchEvent): void {
    e.preventDefault();
    if (!this.currentUser || !this.isDrawing) return;
    
    if (this.lastPoint) {
      this.finishDrawing(this.lastPoint);
    }
  }

  private startDrawing(point: Point): void {
    this.isDrawing = true;
    this.lastPoint = point;
    this.shapeStartPoint = point;
    
    if (this.toolConfig.tool === 'clear') {
      this.clearCanvas();
      return;
    }

    if (this.toolConfig.tool === 'pen' || this.toolConfig.tool === 'eraser') {
      this.drawPoint(point);
    }
  }

  private continueDrawing(point: Point): void {
    if (!this.isDrawing || !this.lastPoint) return;

    if (this.toolConfig.tool === 'pen' || this.toolConfig.tool === 'eraser') {
      this.drawLine(this.lastPoint, point);
      this.lastPoint = point;
    }
  }

  private finishDrawing(point: Point): void {
    if (!this.isDrawing || !this.shapeStartPoint) return;

    this.isDrawing = false;

    if (this.toolConfig.tool === 'rectangle' || this.toolConfig.tool === 'circle' || this.toolConfig.tool === 'line') {
      this.drawShape(this.shapeStartPoint, point);
    }

    this.shapeStartPoint = null;
    this.lastPoint = null;
    this.clearTempCanvas();
  }

  private drawPoint(point: Point): void {
    this.ctx.beginPath();
    this.ctx.arc(point.x, point.y, this.toolConfig.size / 2, 0, Math.PI * 2);
    this.ctx.fillStyle = this.toolConfig.tool === 'eraser' ? 'white' : this.toolConfig.color;
    this.ctx.fill();

    // Create and send action
    const action: DrawingAction = {
      id: this.generateActionId(),
      type: this.toolConfig.tool === 'eraser' ? 'erase' : 'draw',
      tool: this.toolConfig.tool,
      points: [point],
      color: this.toolConfig.color,
      size: this.toolConfig.size,
      userId: this.currentUser!.id,
      timestamp: Date.now()
    };

    this.sendDrawingAction(action);
  }

  private drawLine(from: Point, to: Point): void {
    this.ctx.beginPath();
    this.ctx.moveTo(from.x, from.y);
    this.ctx.lineTo(to.x, to.y);
    this.ctx.strokeStyle = this.toolConfig.tool === 'eraser' ? 'white' : this.toolConfig.color;
    this.ctx.lineWidth = this.toolConfig.size;
    this.ctx.stroke();

    // Create and send action
    const action: DrawingAction = {
      id: this.generateActionId(),
      type: this.toolConfig.tool === 'eraser' ? 'erase' : 'draw',
      tool: this.toolConfig.tool,
      points: [from, to],
      color: this.toolConfig.color,
      size: this.toolConfig.size,
      userId: this.currentUser!.id,
      timestamp: Date.now()
    };

    this.sendDrawingAction(action);
  }

  private drawShape(start: Point, end: Point): void {
    const action: DrawingAction = {
      id: this.generateActionId(),
      type: this.toolConfig.tool,
      tool: this.toolConfig.tool,
      points: [start, end],
      color: this.toolConfig.color,
      size: this.toolConfig.size,
      userId: this.currentUser!.id,
      timestamp: Date.now()
    };

    this.applyDrawingAction(action);
    this.sendDrawingAction(action);
  }

  private previewShape(point: Point): void {
    if (!this.shapeStartPoint) return;

    this.clearTempCanvas();
    this.tempCtx.strokeStyle = this.toolConfig.color;
    this.tempCtx.lineWidth = this.toolConfig.size;

    switch (this.toolConfig.tool) {
      case 'rectangle':
        const rectWidth = point.x - this.shapeStartPoint.x;
        const rectHeight = point.y - this.shapeStartPoint.y;
        this.tempCtx.strokeRect(this.shapeStartPoint.x, this.shapeStartPoint.y, rectWidth, rectHeight);
        break;
      case 'circle':
        const radius = Math.sqrt(
          Math.pow(point.x - this.shapeStartPoint.x, 2) + 
          Math.pow(point.y - this.shapeStartPoint.y, 2)
        );
        this.tempCtx.beginPath();
        this.tempCtx.arc(this.shapeStartPoint.x, this.shapeStartPoint.y, radius, 0, Math.PI * 2);
        this.tempCtx.stroke();
        break;
      case 'line':
        this.tempCtx.beginPath();
        this.tempCtx.moveTo(this.shapeStartPoint.x, this.shapeStartPoint.y);
        this.tempCtx.lineTo(point.x, point.y);
        this.tempCtx.stroke();
        break;
    }

    // Draw temp canvas onto main canvas
    this.ctx.drawImage(this.tempCanvas, 0, 0);
  }

  private clearTempCanvas(): void {
    this.tempCtx.clearRect(0, 0, this.tempCanvas.width, this.tempCanvas.height);
  }

  private applyDrawingAction(action: DrawingAction): void {
    this.ctx.save();

    switch (action.type) {
      case 'draw':
      case 'erase':
        if (action.points.length === 1) {
          this.ctx.beginPath();
          this.ctx.arc(action.points[0].x, action.points[0].y, action.size / 2, 0, Math.PI * 2);
          this.ctx.fillStyle = action.type === 'erase' ? 'white' : action.color;
          this.ctx.fill();
        } else if (action.points.length === 2) {
          this.ctx.beginPath();
          this.ctx.moveTo(action.points[0].x, action.points[0].y);
          this.ctx.lineTo(action.points[1].x, action.points[1].y);
          this.ctx.strokeStyle = action.type === 'erase' ? 'white' : action.color;
          this.ctx.lineWidth = action.size;
          this.ctx.stroke();
        }
        break;

      case 'rectangle':
        if (action.points.length === 2) {
          const [start, end] = action.points;
          const width = end.x - start.x;
          const height = end.y - start.y;
          this.ctx.strokeStyle = action.color;
          this.ctx.lineWidth = action.size;
          this.ctx.strokeRect(start.x, start.y, width, height);
        }
        break;

      case 'circle':
        if (action.points.length === 2) {
          const [start, end] = action.points;
          const radius = Math.sqrt(
            Math.pow(end.x - start.x, 2) + Math.pow(end.y - start.y, 2)
          );
          this.ctx.beginPath();
          this.ctx.arc(start.x, start.y, radius, 0, Math.PI * 2);
          this.ctx.strokeStyle = action.color;
          this.ctx.lineWidth = action.size;
          this.ctx.stroke();
        }
        break;

      case 'line':
        if (action.points.length === 2) {
          this.ctx.beginPath();
          this.ctx.moveTo(action.points[0].x, action.points[0].y);
          this.ctx.lineTo(action.points[1].x, action.points[1].y);
          this.ctx.strokeStyle = action.color;
          this.ctx.lineWidth = action.size;
          this.ctx.stroke();
        }
        break;

      case 'clear':
        this.ctx.fillStyle = 'white';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        break;
    }

    this.ctx.restore();
  }

  private sendDrawingAction(action: DrawingAction): void {
    if (this.socket && this.currentUser) {
      this.socket.emit('user-drawing', action);
      this.addToHistory(action);
    }
  }

  private receiveDrawingAction(action: DrawingAction): void {
    // Don't apply our own actions
    if (action.userId === this.currentUser?.id) return;

    this.applyDrawingAction(action);
    this.drawingActions.push(action);
  }

  private sendCursorPosition(point: Point): void {
    if (this.socket && this.currentUser) {
      this.socket.emit('user-cursor', {
        userId: this.currentUser.id,
        position: point
      });
    }
  }

  private updateUserCursor(userId: string, position: Point): void {
    let cursor = document.getElementById(`cursor-${userId}`) as HTMLDivElement;
    
    if (!cursor) {
      cursor = document.createElement('div');
      cursor.id = `cursor-${userId}`;
      cursor.className = 'cursor';
      cursor.style.color = this.connectedUsers.get(userId)?.color || '#000000';
      cursor.setAttribute('data-name', this.connectedUsers.get(userId)?.name || 'Unknown');
      document.getElementById('cursorsContainer')!.appendChild(cursor);
    }

    cursor.style.left = `${position.x}px`;
    cursor.style.top = `${position.y}px`;
  }

  private syncDrawingState(state: DrawingState): void {
    // Clear canvas
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Apply all actions
    this.drawingActions = state.actions;
    state.actions.forEach(action => {
      this.applyDrawingAction(action);
    });

    // Update users
    this.connectedUsers.clear();
    state.users.forEach(user => {
      this.connectedUsers.set(user.id, user);
    });

    this.updateUsersList();
  }

  private selectTool(tool: DrawingTool): void {
    this.toolConfig.tool = tool;
    this.updateActiveToolButton(tool);
    
    // Update cursor
    if (tool === 'clear') {
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }
  }

  private updateActiveToolButton(tool: DrawingTool): void {
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    
    const activeBtn = document.querySelector(`[data-tool="${tool}"]`);
    if (activeBtn) {
      activeBtn.classList.add('active');
    }
  }

  private updateActiveSizeButton(size: number): void {
    document.querySelectorAll('.size-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    
    const activeBtn = document.querySelector(`[data-size="${size}"]`);
    if (activeBtn) {
      activeBtn.classList.add('active');
    }

    // Update slider
    (document.getElementById('sizeSlider') as HTMLInputElement).value = size.toString();
  }

  private clearCanvas(): void {
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const action: DrawingAction = {
      id: this.generateActionId(),
      type: 'clear',
      tool: 'clear',
      points: [],
      color: 'white',
      size: 0,
      userId: this.currentUser!.id,
      timestamp: Date.now()
    };

    this.sendDrawingAction(action);
  }

  private undo(): void {
    if (this.actionHistory.length === 0) return;

    const lastAction = this.actionHistory.pop()!;
    this.redoHistory.push(lastAction);

    // Redraw everything except the last action
    this.redrawCanvas();

    // Update undo/redo buttons
    this.updateActionButtons();
  }

  private redo(): void {
    if (this.redoHistory.length === 0) return;

    const action = this.redoHistory.pop()!;
    this.actionHistory.push(action);

    this.applyDrawingAction(action);

    // Update undo/redo buttons
    this.updateActionButtons();
  }

  private redrawCanvas(): void {
    // Clear canvas
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Redraw all actions in history
    this.actionHistory.forEach(action => {
      this.applyDrawingAction(action);
    });
  }

  private addToHistory(action: DrawingAction): void {
    this.actionHistory.push(action);
    this.redoHistory = []; // Clear redo history when new action is added

    // Limit history size
    if (this.actionHistory.length > this.maxHistorySize) {
      this.actionHistory = this.actionHistory.slice(-this.maxHistorySize);
    }

    this.updateActionButtons();
  }

  private updateActionButtons(): void {
    const undoBtn = document.getElementById('undoBtn') as HTMLButtonElement;
    const redoBtn = document.getElementById('redoBtn') as HTMLButtonElement;

    undoBtn.disabled = this.actionHistory.length === 0;
    redoBtn.disabled = this.redoHistory.length === 0;
  }

  private exportCanvas(): void {
    const link = document.createElement('a');
    link.download = `whiteboard-${new Date().toISOString().slice(0, 19)}.png`;
    link.href = this.canvas.toDataURL();
    link.click();
  }

  private getCanvasPoint(clientX: number, clientY: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  private addUser(user: User): void {
    this.connectedUsers.set(user.id, user);
    this.updateUsersList();
  }

  private removeUser(userId: string): void {
    this.connectedUsers.delete(userId);
    
    // Remove cursor
    const cursor = document.getElementById(`cursor-${userId}`);
    if (cursor) {
      cursor.remove();
    }

    this.updateUsersList();
  }

  private updateUsersList(): void {
    const usersList = document.getElementById('usersList')!;
    usersList.innerHTML = '';

    this.connectedUsers.forEach(user => {
      const userItem = document.createElement('div');
      userItem.className = 'user-item';
      userItem.innerHTML = `
        <div class="user-item-color" style="background-color: ${user.color}"></div>
        <span class="user-item-name">${user.name}</span>
        <div class="user-item-status"></div>
      `;
      usersList.appendChild(userItem);
    });
  }

  private updateConnectionStatus(connected: boolean): void {
    const indicator = document.getElementById('connectionIndicator')!;
    const text = document.getElementById('connectionText')!;

    if (connected) {
      indicator.className = 'status-indicator connected';
      text.textContent = 'Connected';
    } else {
      indicator.className = 'status-indicator disconnected';
      text.textContent = 'Disconnected';
    }
  }

  private updateUserCount(count: number): void {
    const userCountElement = document.getElementById('userCount')!;
    userCountElement.textContent = count.toString();
  }

  private showNotification(message: string): void {
    // Simple notification system
    const notification = document.createElement('div');
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: rgba(0, 0, 0, 0.8);
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      z-index: 1000;
      font-size: 14px;
      animation: slideIn 0.3s ease-out;
    `;
    notification.textContent = message;
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
      notification.style.animation = 'slideOut 0.3s ease-out';
      setTimeout(() => notification.remove(), 300);
    }, 3000);
  }

  private handleResize(): void {
    // Handle canvas resize if needed
  }

  private handleBeforeUnload(): void {
    if (this.socket && this.currentUser) {
      this.socket.emit('user-leave', { userId: this.currentUser.id });
    }
  }

  private generateUserId(): string {
    return 'user_' + Math.random().toString(36).substr(2, 9);
  }

  private generateUserColor(): string {
    const colors = [
      '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FECA57',
      '#FF9FF3', '#54A0FF', '#5F27CD', '#00D2D3', '#FF9F43',
      '#EE5A24', '#0ABDE3', '#006BA6', '#8E44AD', '#E74C3C'
    ];
    return colors[Math.floor(Math.random() * colors.length)];
  }

  private generateActionId(): string {
    return 'action_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  }
}

// Initialize the application when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  new CollaborativeWhiteboard();
});

// Add CSS animations
const style = document.createElement('style');
style.textContent = `
  @keyframes slideIn {
    from {
      opacity: 0;
      transform: translateX(100%);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes slideOut {
    from {
      opacity: 1;
      transform: translateX(0);
    }
    to {
      opacity: 0;
      transform: translateX(100%);
    }
  }
`;
document.head.appendChild(style);
