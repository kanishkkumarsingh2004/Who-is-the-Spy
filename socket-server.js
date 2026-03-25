const { createServer } = require('http');
const { Server } = require('socket.io');

const PORT = process.env.SOCKET_PORT || 3001;

// Word pairs for the game
const WORD_PAIRS = [
  ['Apple', 'Mango'],
  ['Coffee', 'Tea'],
  ['Sun', 'Moon'],
  ['Cat', 'Dog'],
  ['Car', 'Bike'],
  ['Book', 'Magazine'],
  ['Beach', 'Mountain'],
  ['Winter', 'Summer'],
  ['Music', 'Movie'],
  ['Gold', 'Silver'],
  ['Cake', 'Pie'],
  ['Ocean', 'Lake'],
  ['Rain', 'Snow'],
  ['Rose', 'Lotus'],
  ['Train', 'Bus'],
  ['Phone', 'Laptop'],
  ['Chair', 'Table'],
  ['Bread', 'Rice'],
  ['Diamond', 'Pearl'],
  ['Lion', 'Tiger'],
];

// Game states
const GameState = {
  LOBBY: 'LOBBY',
  ASSIGN: 'ASSIGN',
  DISCUSSION: 'DISCUSSION',
  VOTING: 'VOTING',
  RESULT: 'RESULT',
};

// Room storage
const rooms = {};

// Generate unique room ID
function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Get public room data (without sensitive info)
function getPublicRoomData(roomId) {
  const room = rooms[roomId];
  if (!room) return null;
  
  return {
    roomId: room.roomId,
    host: room.host,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      isReady: p.isReady,
      score: p.score || 0
    })),
    state: room.state,
    maxPlayers: room.maxPlayers,
    currentRound: room.currentRound || 1,
  };
}

// Assign roles and words
function assignRolesAndWords(room) {
  const playerCount = room.players.length;
  if (playerCount < 2) return;

  // Reset previous assignments
  room.spy = null;
  room.words = {};
  room.votes = {};
  room.voteTimes = {};
  
  // Select random spy
  const spyIndex = Math.floor(Math.random() * playerCount);
  const spyPlayer = room.players[spyIndex];
  room.spy = spyPlayer.id;
  room.spyName = spyPlayer.name;

  // Select word pair
  const wordPairIndex = Math.floor(Math.random() * WORD_PAIRS.length);
  const [normalWord, spyWord] = WORD_PAIRS[wordPairIndex];
  room.wordPair = [normalWord, spyWord];

  // Assign words to each player
  room.players.forEach(player => {
    if (player.id === room.spy) {
      room.words[player.id] = spyWord;
    } else {
      room.words[player.id] = normalWord;
    }
    room.votes[player.id] = null;
  });
}

// Calculate voting results
function calculateResults(room, io) {
  const roomId = room.roomId;
  
  // Count votes
  const voteCounts = {};
  Object.values(room.votes).forEach(targetId => {
    if (targetId) {
      voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
    }
  });

  // Find player with most votes
  let maxVotes = 0;
  let accusedId = null;
  Object.entries(voteCounts).forEach(([id, count]) => {
    if (count > maxVotes) {
      maxVotes = count;
      accusedId = id;
    }
  });

  // Check if spy was caught
  const spyCaught = accusedId === room.spy;
  let resultMessage = '';
  let winners = [];

  if (spyCaught) {
    resultMessage = `The spy (${room.spyName}) was caught! Players win!`;
    // Award points to non-spy players
    room.players.forEach(player => {
      if (player.id !== room.spy) {
        player.score += 1;
      }
    });
    winners = room.players.filter(p => p.id !== room.spy).map(p => p.id);
  } else {
    if (accusedId) {
      resultMessage = `Wrong accusation! The spy (${room.spyName}) wins!`;
    } else {
      resultMessage = `No votes cast! The spy (${room.spyName}) wins!`;
    }
    // Award points to spy
    const spyPlayer = room.players.find(p => p.id === room.spy);
    if (spyPlayer) {
      spyPlayer.score += 2;
    }
    winners = room.spy ? [room.spy] : [];
  }

  room.state = GameState.RESULT;

  // Send result to all
  io.to(roomId).emit('results', {
    spyId: room.spy,
    spyName: room.spyName || 'Unknown',
    accusedId: accusedId,
    accusedName: accusedId ? (room.players.find(p => p.id === accusedId)?.name || 'Unknown') : null,
    voteCounts: voteCounts,
    spyWord: room.wordPair[1],
    normalWord: room.wordPair[0],
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      score: p.score,
      isSpy: p.id === room.spy,
    })),
    message: resultMessage,
    winners: winners,
  });

  io.to(roomId).emit('room_update', getPublicRoomData(roomId));
}

// Create HTTP server and Socket.IO
const server = createServer();
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
  },
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Socket.IO event handlers
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Create room
  socket.on('create_room', (data, callback) => {
    const { username } = data;
    const roomId = generateRoomId();
    
    const room = {
      roomId,
      host: socket.id,
      players: [{
        id: socket.id,
        name: username || 'Host',
        isReady: false,
        score: 0,
      }],
      state: GameState.LOBBY,
      spy: null,
      words: {},
      votes: {},
      voteTimes: {},
      maxPlayers: 8,
      currentRound: 1,
      wordPair: [],
      timer: null,
      discussionTime: 60,
      votingTime: 30,
    };

    rooms[roomId] = room;
    socket.join(roomId);
    
    console.log(`Room created: ${roomId} by ${socket.id}`);
    
    callback({ success: true, room: getPublicRoomData(roomId) });
  });

  // Join room
  socket.on('join_room', (data, callback) => {
    const { roomId, username } = data;
    const room = rooms[roomId];

    if (!room) {
      callback({ success: false, error: 'Room not found' });
      return;
    }

    if (room.players.length >= room.maxPlayers) {
      callback({ success: false, error: 'Room is full' });
      return;
    }

    // Check if game is already in progress
    if (room.state !== GameState.LOBBY) {
      callback({ success: false, error: 'Game already in progress' });
      return;
    }

    // Check if player is already in the room
    const existingPlayerIndex = room.players.findIndex(p => p.id === socket.id);
    if (existingPlayerIndex !== -1) {
      // Update name if changed
      if (username) room.players[existingPlayerIndex].name = username;
      console.log(`Player ${socket.id} already in room ${roomId}, skipping addition`);
    } else {
      // Add player
      room.players.push({
        id: socket.id,
        name: username || `Player${room.players.length + 1}`,
        isReady: false,
        score: 0,
      });
      console.log(`Player ${socket.id} joined room ${roomId}`);
    }

    socket.join(roomId);
    
    // Broadcast to all players in room
    io.to(roomId).emit('room_update', getPublicRoomData(roomId));
    
    callback({ success: true, room: getPublicRoomData(roomId) });
  });

  // Start game
  socket.on('start_game', (data, callback) => {
    const { roomId } = data;
    const room = rooms[roomId];

    if (!room) {
      callback({ success: false, error: 'Room not found' });
      return;
    }

    if (room.host !== socket.id) {
      callback({ success: false, error: 'Only host can start the game' });
      return;
    }

    if (room.players.length < 2) {
      callback({ success: false, error: 'Need at least 2 players to start' });
      return;
    }

    // Assign roles and words
    assignRolesAndWords(room);
    room.state = GameState.DISCUSSION;
    room.timer = setTimeout(() => {
      // Transition to voting after discussion time
      room.state = GameState.VOTING;
      io.to(roomId).emit('room_update', getPublicRoomData(roomId));
      io.to(roomId).emit('voting_started', { 
        time: room.votingTime,
        message: 'Time to vote! Who is the spy?' 
      });
      
      // Auto transition from voting to result
      room.timer = setTimeout(() => {
        calculateResults(room, io);
      }, room.votingTime * 1000);
    }, room.discussionTime * 1000);

    // Send private words to each player
    room.players.forEach(player => {
      io.to(player.id).emit('your_word', {
        word: room.words[player.id],
        isSpy: player.id === room.spy,
      });
    });

    // Broadcast game started
    io.to(roomId).emit('game_started', {
      discussionTime: room.discussionTime,
      message: 'Game started! Discuss and find the spy!',
    });

    io.to(roomId).emit('room_update', getPublicRoomData(roomId));
    
    callback({ success: true });
  });

  // Submit vote
  socket.on('submit_vote', (data, callback) => {
    const { roomId, targetId } = data;
    const room = rooms[roomId];

    if (!room) {
      callback({ success: false, error: 'Room not found' });
      return;
    }

    if (room.state !== GameState.VOTING) {
      callback({ success: false, error: 'Voting not active' });
      return;
    }

    // Record vote
    room.votes[socket.id] = targetId;
    
    // Check if all players have voted
    const votedPlayers = Object.keys(room.votes).filter(id => room.votes[id] !== null);
    
    // Broadcast vote update (just showing who voted, not what they voted)
    io.to(roomId).emit('vote_update', {
      votedPlayers: votedPlayers.length,
      totalPlayers: room.players.length,
    });

    // If all voted, calculate results immediately
    if (votedPlayers.length === room.players.length) {
      clearTimeout(room.timer);
      calculateResults(room, io);
    }

    callback({ success: true });
  });

  // Reset game (back to lobby)
  socket.on('reset_game', (data, callback) => {
    const { roomId } = data;
    const room = rooms[roomId];

    if (!room) {
      callback({ success: false, error: 'Room not found' });
      return;
    }

    if (room.host !== socket.id) {
      callback({ success: false, error: 'Only host can reset the game' });
      return;
    }

    // Clear timer
    if (room.timer) {
      clearTimeout(room.timer);
    }

    // Reset room state
    room.state = GameState.LOBBY;
    room.spy = null;
    room.words = {};
    room.votes = {};
    room.voteTimes = {};
    room.currentRound = 1;
    room.wordPair = [];
    room.timer = null;

    io.to(roomId).emit('room_update', getPublicRoomData(roomId));
    io.to(roomId).emit('game_reset', { message: 'Game reset to lobby' });

    callback({ success: true });
  });

  // Toggle ready status
  socket.on('toggle_ready', (data, callback) => {
    const { roomId } = data;
    const room = rooms[roomId];

    if (!room) {
      callback({ success: false, error: 'Room not found' });
      return;
    }

    const player = room.players.find(p => p.id === socket.id);
    if (player) {
      player.isReady = !player.isReady;
      io.to(roomId).emit('room_update', getPublicRoomData(roomId));
    }

    callback({ success: true });
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);

    // Find and handle player removal from rooms
    Object.keys(rooms).forEach(roomId => {
      const room = rooms[roomId];
      const playerIndex = room.players.findIndex(p => p.id === socket.id);

      if (playerIndex !== -1) {
        const wasHost = room.host === socket.id;
        const playerName = room.players[playerIndex]?.name || 'Unknown';
        
        // Remove player
        room.players.splice(playerIndex, 1);

        // If no players left, delete room
        if (room.players.length === 0) {
          // If host was the last player, delete immediately
          if (wasHost) {
            delete rooms[roomId];
            console.log(`Room ${roomId} deleted (host left, no players)`);
          } else {
            delete rooms[roomId];
            console.log(`Room ${roomId} deleted (no players)`);
          }
          return;
        }

        // If host left, assign new host immediately
        if (wasHost) {
          room.host = room.players[0].id;
          io.to(roomId).emit('new_host', { newHostId: room.host, playerName });
          console.log(`New host assigned in ${roomId}: ${room.host}`);
        }

        // If game in progress, handle accordingly
        if (room.state !== GameState.LOBBY) {
          // End game if not enough players
          if (room.players.length < 2) {
            if (room.timer) clearTimeout(room.timer);
            room.state = GameState.LOBBY;
            io.to(roomId).emit('game_ended', { reason: 'Not enough players' });
          }
        }

        io.to(roomId).emit('room_update', getPublicRoomData(roomId));
      }
    });
  });
});

server.listen(PORT, () => {
  console.log(`> Socket server running on port ${PORT}`);
});
