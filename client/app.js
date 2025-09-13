// Collaborative Whiteboard Application
// Main JavaScript file for client-side functionality

class CollaborativeWhiteboard {
  constructor() {
    this.canvas = document.getElementById('whiteboard');
    this.ctx = this.canvas.getContext('2d');
    
    // Create temporary canvas for shape previews
    this.tempCanvas = document.createElement('canvas');
    this.tempCanvas.width = this.canvas.width;
    this.tempCanvas.height = this.canvas.height;
    this.tempCtx = this.tempCanvas.getContext('2d');

    this.currentUser = null;
    this.connectedUsers = new Map();
    this.isDrawing = false;
    this.lastPoint = null;
    this.toolConfig = {
      tool: 'pen',
      color: '#000000',
      size: 8
    };
    this.actionHistory = [];
    this.redoHistory = [];
    this.drawingActions = [];
    this.maxHistorySize = 50;
    this.shapeStartPoint = null;

    this.initializeCanvas();
    this.initializeEventListeners();
  }

  initializeCanvas() {
    // Set up canvas properties
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    // Set up temporary canvas
    this.tempCtx.lineCap = 'round';
    this.tempCtx.lineJoin = 'round';
  }

  initializeEventListeners() {
    // Join modal
    const joinBtn = document.getElementById('joinBtn');
    const userNameInput = document.getElementById('userName');
    const userColorPreview = document.getElementById('userColorPreview');

    joinBtn.addEventListener('click', () => this.handleUserJoin());
    userNameInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.handleUserJoin();
    });

    // Tool buttons
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tool = e.currentTarget.dataset.tool;
        this.selectTool(tool);
      });
    });

    // Color picker
    const colorPicker = document.getElementById('colorPicker');
    colorPicker.addEventListener('change', (e) => {
      this.toolConfig.color = e.target.value;
    });

    // Color presets
    document.querySelectorAll('.color-preset').forEach(preset => {
      preset.addEventListener('click', (e) => {
        const color = e.currentTarget.dataset.color;
        this.toolConfig.color = color;
        colorPicker.value = color;
      });
    });

    // Brush sizes
    document.querySelectorAll('.size-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const size = parseInt(e.currentTarget.dataset.size);
        this.toolConfig.size = size;
        this.updateActiveSizeButton(size);
      });
    });

    // Size slider
    const sizeSlider = document.getElementById('sizeSlider');
    sizeSlider.addEventListener('input', (e) => {
      const size = parseInt(e.target.value);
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

    // Keyboard shortcuts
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

  setupCanvasEvents() {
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

  handleUserJoin() {
    const userNameInput = document.getElementById('userName');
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
    document.getElementById('joinModal').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
    
    // Update UI
    document.getElementById('userName').textContent = userName;
    document.getElementById('userColor').style.backgroundColor = userColor;
    document.getElementById('userColorPreview').style.backgroundColor = userColor;

    // Connect to socket
    this.connectToSocket();
  }

  connectToSocket() {
    if (!this.currentUser) return;

    this.socket = io();
    
    this.socket.on('connect', () => {
      console.log('Connected to server');
      this.updateConnectionStatus(true);
      this.socket.emit('user-join', {
        userName: this.currentUser.name,
        userId: this.currentUser.id
      });
    });

    this.socket.on('disconnect', () => {
      console.log('Disconnected from server');
      this.updateConnectionStatus(false);
    });

    this.socket.on('user-joined', (user) => {
      this.addUser(user);
      this.showNotification(`${user.name} joined the whiteboard`);
    });

    this.socket.on('user-left', (data) => {
      this.removeUser(data.userId);
      const user = this.connectedUsers.get(data.userId);
      if (user) {
        this.showNotification(`${user.name} left the whiteboard`);
      }
    });

    this.socket.on('drawing-update', (action) => {
      this.receiveDrawingAction(action);
    });

    this.socket.on('cursor-update', (data) => {
      this.updateUserCursor(data.userId, data.position);
    });

    this.socket.on('state-sync', (state) => {
      this.syncDrawingState(state);
    });

    this.socket.on('user-count', (count) => {
      this.updateUserCount(count);
    });
  }

  handleMouseDown(e) {
    if (!this.currentUser) return;
    
    const point = this.getCanvasPoint(e.clientX, e.clientY);
    this.startDrawing(point);
  }

  handleMouseMove(e) {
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

  handleMouseUp(e) {
    if (!this.currentUser || !this.isDrawing) return;
    
    const point = this.getCanvasPoint(e.clientX, e.clientY);
    this.finishDrawing(point);
  }

  handleMouseOut(e) {
    if (this.isDrawing) {
      this.finishDrawing(this.lastPoint);
    }
  }

  handleTouchStart(e) {
    e.preventDefault();
    if (!this.currentUser || e.touches.length !== 1) return;
    
    const touch = e.touches[0];
    const point = this.getCanvasPoint(touch.clientX, touch.clientY);
    this.startDrawing(point);
  }

  handleTouchMove(e) {
    e.preventDefault();
    if (!this.currentUser || e.touches.length !== 1) return;
    
    const touch = e.touches[0];
    const point = this.getCanvasPoint(touch.clientX, touch.clientY);
    
    this.sendCursorPosition(point);
    
    if (this.isDrawing) {
      this.continueDrawing(point);
    }
  }

  handleTouchEnd(e) {
    e.preventDefault();
    if (!this.currentUser || !this.isDrawing) return;
    
    if (this.lastPoint) {
      this.finishDrawing(this.lastPoint);
    }
  }

  startDrawing(point) {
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

  continueDrawing(point) {
    if (!this.isDrawing || !this.lastPoint) return;

    if (this.toolConfig.tool === 'pen' || this.toolConfig.tool === 'eraser') {
      this.drawLine(this.lastPoint, point);
      this.lastPoint = point;
    }
  }

  finishDrawing(point) {
    if (!this.isDrawing || !this.shapeStartPoint) return;

    this.isDrawing = false;

    if (this.toolConfig.tool === 'rectangle' || this.toolConfig.tool === 'circle' || this.toolConfig.tool === 'line') {
      this.drawShape(this.shapeStartPoint, point);
    }

    this.shapeStartPoint = null;
    this.lastPoint = null;
    this.clearTempCanvas();
  }

  drawPoint(point) {
    this.ctx.beginPath();
    this.ctx.arc(point.x, point.y, this.toolConfig.size / 2, 0, Math.PI * 2);
    this.ctx.fillStyle = this.toolConfig.tool === 'eraser' ? 'white' : this.toolConfig.color;
    this.ctx.fill();

    // Create and send action
    const action = {
      id: this.generateActionId(),
      type: this.toolConfig.tool === 'eraser' ? 'erase' : 'draw',
      tool: this.toolConfig.tool,
      points: [point],
      color: this.toolConfig.color,
      size: this.toolConfig.size,
      userId: this.currentUser.id,
      timestamp: Date.now()
    };

    this.sendDrawingAction(action);
  }

  drawLine(from, to) {
    this.ctx.beginPath();
    this.ctx.moveTo(from.x, from.y);
    this.ctx.lineTo(to.x, to.y);
    this.ctx.strokeStyle = this.toolConfig.tool === 'eraser' ? 'white' : this.toolConfig.color;
    this.ctx.lineWidth = this.toolConfig.size;
    this.ctx.stroke();

    // Create and send action
    const action = {
      id: this.generateActionId(),
      type: this.toolConfig.tool === 'eraser' ? 'erase' : 'draw',
      tool: this.toolConfig.tool,
      points: [from, to],
      color: this.toolConfig.color,
      size: this.toolConfig.size,
      userId: this.currentUser.id,
      timestamp: Date.now()
    };

    this.sendDrawingAction(action);
  }

  drawShape(start, end) {
    const action = {
      id: this.generateActionId(),
      type: this.toolConfig.tool,
      tool: this.toolConfig.tool,
      points: [start, end],
      color: this.toolConfig.color,
      size: this.toolConfig.size,
      userId: this.currentUser.id,
      timestamp: Date.now()
    };

    this.applyDrawingAction(action);
    this.sendDrawingAction(action);
  }

  previewShape(point) {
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

  clearTempCanvas() {
    this.tempCtx.clearRect(0, 0, this.tempCanvas.width, this.tempCanvas.height);
  }

  applyDrawingAction(action) {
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

  sendDrawingAction(action) {
    if (this.socket && this.currentUser) {
      this.socket.emit('user-drawing', action);
      this.addToHistory(action);
    }
  }

  receiveDrawingAction(action) {
    // Don't apply our own actions
    if (action.userId === this.currentUser?.id) return;

    this.applyDrawingAction(action);
    this.drawingActions.push(action);
  }

  sendCursorPosition(point) {
    if (this.socket && this.currentUser) {
      this.socket.emit('user-cursor', {
        userId: this.currentUser.id,
        position: point
      });
    }
  }

  updateUserCursor(userId, position) {
    let cursor = document.getElementById(`cursor-${userId}`);
    
    if (!cursor) {
      cursor = document.createElement('div');
      cursor.id = `cursor-${userId}`;
      cursor.className = 'cursor';
      cursor.style.color = this.connectedUsers.get(userId)?.color || '#000000';
      cursor.setAttribute('data-name', this.connectedUsers.get(userId)?.name || 'Unknown');
      document.getElementById('cursorsContainer').appendChild(cursor);
    }

    cursor.style.left = `${position.x}px`;
    cursor.style.top = `${position.y}px`;
  }

  syncDrawingState(state) {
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

  selectTool(tool) {
    this.toolConfig.tool = tool;
    this.updateActiveToolButton(tool);
    
    // Update cursor
    if (tool === 'clear') {
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = 'crosshair';
    }
  }

  updateActiveToolButton(tool) {
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    
    const activeBtn = document.querySelector(`[data-tool="${tool}"]`);
    if (activeBtn) {
      activeBtn.classList.add('active');
    }
  }

  updateActiveSizeButton(size) {
    document.querySelectorAll('.size-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    
    const activeBtn = document.querySelector(`[data-size="${size}"]`);
    if (activeBtn) {
      activeBtn.classList.add('active');
    }

    // Update slider
    document.getElementById('sizeSlider').value = size.toString();
  }

  clearCanvas() {
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const action = {
      id: this.generateActionId(),
      type: 'clear',
      tool: 'clear',
      points: [],
      color: 'white',
      size: 0,
      userId: this.currentUser.id,
      timestamp: Date.now()
    };

    this.sendDrawingAction(action);
  }

  undo() {
    if (this.actionHistory.length === 0) return;

    const lastAction = this.actionHistory.pop();
    this.redoHistory.push(lastAction);

    // Redraw everything except the last action
    this.redrawCanvas();

    // Update undo/redo buttons
    this.updateActionButtons();
  }

  redo() {
    if (this.redoHistory.length === 0) return;

    const action = this.redoHistory.pop();
    this.actionHistory.push(action);

    this.applyDrawingAction(action);

    // Update undo/redo buttons
    this.updateActionButtons();
  }

  redrawCanvas() {
    // Clear canvas
    this.ctx.fillStyle = 'white';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Redraw all actions in history
    this.actionHistory.forEach(action => {
      this.applyDrawingAction(action);
    });
  }

  addToHistory(action) {
    this.actionHistory.push(action);
    this.redoHistory = []; // Clear redo history when new action is added

    // Limit history size
    if (this.actionHistory.length > this.maxHistorySize) {
      this.actionHistory = this.actionHistory.slice(-this.maxHistorySize);
    }

    this.updateActionButtons();
  }

  updateActionButtons() {
    const undoBtn = document.getElementById('undoBtn');
    const redoBtn = document.getElementById('redoBtn');

    undoBtn.disabled = this.actionHistory.length === 0;
    redoBtn.disabled = this.redoHistory.length === 0;
  }

  exportCanvas() {
    const link = document.createElement('a');
    link.download = `whiteboard-${new Date().toISOString().slice(0, 19)}.png`;
    link.href = this.canvas.toDataURL();
    link.click();
  }

  getCanvasPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  addUser(user) {
    this.connectedUsers.set(user.id, user);
    this.updateUsersList();
  }

  removeUser(userId) {
    this.connectedUsers.delete(userId);
    
    // Remove cursor
    const cursor = document.getElementById(`cursor-${userId}`);
    if (cursor) {
      cursor.remove();
    }

    this.updateUsersList();
  }

  updateUsersList() {
    const usersList = document.getElementById('usersList');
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

  updateConnectionStatus(connected) {
    const indicator = document.getElementById('connectionIndicator');
    const text = document.getElementById('connectionText');

    if (connected) {
      indicator.className = 'status-indicator connected';
      text.textContent = 'Connected';
    } else {
      indicator.className = 'status-indicator disconnected';
      text.textContent = 'Disconnected';
    }
  }

  updateUserCount(count) {
    const userCountElement = document.getElementById('userCount');
    userCountElement.textContent = count.toString();
  }

  showNotification(message) {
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

  handleResize() {
    // Handle canvas resize if needed
  }

  handleBeforeUnload() {
    if (this.socket && this.currentUser) {
      this.socket.emit('user-leave', { userId: this.currentUser.id });
    }
  }

  generateUserId() {
    return 'user_' + Math.random().toString(36).substr(2, 9);
  }

  generateUserColor() {
    const colors = [
      '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FECA57',
      '#FF9FF3', '#54A0FF', '#5F27CD', '#00D2D3', '#FF9F43',
      '#EE5A24', '#0ABDE3', '#006BA6', '#8E44AD', '#E74C3C'
    ];
    return colors[Math.floor(Math.random() * colors.length)];
  }

  generateActionId() {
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
