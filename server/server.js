const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const fs = require('fs-extra');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const PORT = process.env.PORT || 3000;
const DRAWING_STATE_FILE = path.join(__dirname, 'drawingState.json');

// Middleware
app.use(cors());
app.use(express.static(path.join(__dirname, '../client')));
app.use(express.json());

// In-memory storage for real-time data
let connectedUsers = new Map();
let drawingActions = [];
let userCount = 0;

// Available colors for users
const userColors = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FECA57',
  '#FF9FF3', '#54A0FF', '#5F27CD', '#00D2D3', '#FF9F43',
  '#EE5A24', '#0ABDE3', '#006BA6', '#8E44AD', '#E74C3C'
];

// Load initial drawing state
async function loadDrawingState() {
  try {
    if (await fs.pathExists(DRAWING_STATE_FILE)) {
      const data = await fs.readJson(DRAWING_STATE_FILE);
      drawingActions = data.actions || [];
      console.log(`Loaded ${drawingActions.length} drawing actions`);
    }
  } catch (error) {
    console.error('Error loading drawing state:', error);
    drawingActions = [];
  }
}

// Save drawing state
async function saveDrawingState() {
  try {
    const state = {
      actions: drawingActions,
      lastUpdated: new Date().toISOString()
    };
    await fs.writeJson(DRAWING_STATE_FILE, state, { spaces: 2 });
  } catch (error) {
    console.error('Error saving drawing state:', error);
  }
}

// Get available user color
function getAvailableUserColor() {
  const usedColors = Array.from(connectedUsers.values()).map(user => user.color);
  return userColors.find(color => !usedColors.includes(color)) || userColors[0];
}

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);
  userCount++;

  // Handle user join
  socket.on('user-join', async (data) => {
    const { userName, userId } = data;
    const userColor = getAvailableUserColor();
    
    const user = {
      id: userId || socket.id,
      name: userName || `User ${userCount}`,
      color: userColor,
      isActive: true
    };

    connectedUsers.set(user.id, user);
    
    // Send current state to the new user
    socket.emit('state-sync', {
      actions: drawingActions,
      users: Array.from(connectedUsers.values()),
      lastActionId: drawingActions.length > 0 ? drawingActions[drawingActions.length - 1].id : null
    });

    // Notify all users about the new user
    socket.broadcast.emit('user-joined', user);
    io.emit('user-count', connectedUsers.size);
    
    console.log(`User ${user.name} joined with color ${user.color}`);
  });

  // Handle drawing actions
  socket.on('user-drawing', async (data) => {
    const action = {
      ...data,
      id: uuidv4(),
      timestamp: Date.now()
    };

    drawingActions.push(action);
    
    // Limit actions to last 1000 for performance
    if (drawingActions.length > 1000) {
      drawingActions = drawingActions.slice(-1000);
    }

    // Broadcast to all other users
    socket.broadcast.emit('drawing-update', action);
    
    // Save state periodically (every 10 actions)
    if (drawingActions.length % 10 === 0) {
      await saveDrawingState();
    }
  });

  // Handle cursor movements
  socket.on('user-cursor', (data) => {
    const { userId, position } = data;
    const user = connectedUsers.get(userId);
    if (user) {
      user.cursorPosition = position;
      socket.broadcast.emit('cursor-update', data);
    }
  });

  // Handle user leave
  socket.on('user-leave', (data) => {
    const { userId } = data;
    const user = connectedUsers.get(userId);
    if (user) {
      connectedUsers.delete(userId);
      socket.broadcast.emit('user-left', { userId });
      io.emit('user-count', connectedUsers.size);
      console.log(`User ${user.name} left`);
    }
  });

  // Handle state request
  socket.on('request-state', () => {
    socket.emit('state-sync', {
      actions: drawingActions,
      users: Array.from(connectedUsers.values()),
      lastActionId: drawingActions.length > 0 ? drawingActions[drawingActions.length - 1].id : null
    });
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    userCount--;
    const user = connectedUsers.get(socket.id);
    if (user) {
      connectedUsers.delete(socket.id);
      socket.broadcast.emit('user-left', { userId: socket.id });
      io.emit('user-count', connectedUsers.size);
      console.log(`User ${user.name} disconnected`);
    }
    console.log(`User disconnected: ${socket.id}`);
  });
});

// API Routes
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    users: connectedUsers.size,
    actions: drawingActions.length 
  });
});

app.get('/api/state', (req, res) => {
  res.json({
    actions: drawingActions,
    users: Array.from(connectedUsers.values()),
    userCount: connectedUsers.size
  });
});

// Serve the main page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Start server
async function startServer() {
  await loadDrawingState();
  
  server.listen(PORT, () => {
    console.log(`🚀 Collaborative Whiteboard Server running on port ${PORT}`);
    console.log(`📊 Loaded ${drawingActions.length} drawing actions`);
    console.log(`🌐 Access the app at: http://localhost:${PORT}`);
  });
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🔄 Saving drawing state before shutdown...');
  await saveDrawingState();
  console.log('✅ Drawing state saved successfully');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🔄 Saving drawing state before shutdown...');
  await saveDrawingState();
  console.log('✅ Drawing state saved successfully');
  process.exit(0);
});

startServer().catch(console.error);
