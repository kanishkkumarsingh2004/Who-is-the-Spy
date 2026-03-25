'use client';

import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSocket } from '@/context/socket-context';

interface Player {
  id: string;
  name: string;
  isReady: boolean;
  score: number;
  isSpy?: boolean;
}

interface Room {
  roomId: string;
  host: string;
  players: Player[];
  state: string;
  maxPlayers: number;
  currentRound: number;
}

interface GameResult {
  spyId: string;
  spyName: string;
  accusedId: string | null;
  accusedName: string | null;
  voteCounts: Record<string, number>;
  spyWord: string;
  normalWord: string;
  players: Player[];
  message: string;
  winners: string[];
}

const GameState = {
  LOBBY: 'LOBBY',
  DISCUSSION: 'DISCUSSION',
  VOTING: 'VOTING',
  RESULT: 'RESULT',
};

export default function Room() {
  const params = useParams();
  const router = useRouter();
  const roomId = params.id as string;
  
  const { socket, isConnected: socketConnected } = useSocket();
  const [room, setRoom] = useState<Room | null>(null);
  const [myWord, setMyWord] = useState<string | null>(null);
  const [isSpy, setIsSpy] = useState(false);
  const [gameResult, setGameResult] = useState<GameResult | null>(null);
  const [gameStarted, setGameStarted] = useState(false);
  const [discussionTimeLeft, setDiscussionTimeLeft] = useState(60);
  const [votingTimeLeft, setVotingTimeLeft] = useState(30);
  const [hasVoted, setHasVoted] = useState(false);
  const [votedCount, setVotedCount] = useState(0);
  const [error, setError] = useState('');
  const [isHost, setIsHost] = useState(false);
  const [newHost, setNewHost] = useState<string | null>(null);
  
  const discussionTimerRef = useRef<NodeJS.Timeout | null>(null);
  const votingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const joinedRef = useRef(false);

  useEffect(() => {
    const storedUsername = localStorage.getItem('username');
    if (!storedUsername) {
      router.push('/');
      return;
    }

    if (!socket || joinedRef.current) return;
    joinedRef.current = true;

    console.log('Room component joining room:', roomId);
    socket.emit('join_room', { roomId, username: storedUsername }, (response: any) => {
      console.log('Room component join response:', response);
      if (response.success) {
        setRoom(response.room);
        setIsHost(response.room.host === socket.id);
      } else {
        console.error('Room component join failed:', response.error);
        setError(response.error || 'Failed to join room');
        // Only redirect back if the error is serious (like room not found)
        if (response.error === 'Room not found' || response.error === 'Room is full') {
          setTimeout(() => router.push('/'), 3000);
        }
      }
    });

    socket.on('room_update', (updatedRoom: Room) => {
      setRoom(updatedRoom);
      setIsHost(updatedRoom.host === socket.id);
      
      if (updatedRoom.state === GameState.LOBBY) {
        setGameStarted(false);
        setMyWord(null);
        setIsSpy(false);
        setGameResult(null);
        setHasVoted(false);
        setVotedCount(0);
      }
    });

    socket.on('your_word', (data: { word: string; isSpy: boolean }) => {
      setMyWord(data.word);
      setIsSpy(data.isSpy);
      setGameStarted(true);
    });

    socket.on('game_started', (data: { discussionTime: number; message: string }) => {
      setGameStarted(true);
      setDiscussionTimeLeft(data.discussionTime);
      setVotingTimeLeft(30);
      setHasVoted(false);
      setVotedCount(0);
    });

    socket.on('voting_started', (data: { time: number; message: string }) => {
      setVotingTimeLeft(data.time);
      setHasVoted(false);
    });

    socket.on('vote_update', (data: { votedPlayers: number; totalPlayers: number }) => {
      setVotedCount(data.votedPlayers);
    });

    socket.on('results', (result: GameResult) => {
      setGameResult(result);
    });

    socket.on('new_host', (data: { newHostId: string }) => {
      setNewHost(data.newHostId);
      setTimeout(() => setNewHost(null), 3000);
    });

    socket.on('game_ended', (data: { reason: string }) => {
      setError(data.reason);
      setGameStarted(false);
    });

    socket.on('game_reset', () => {
      setGameStarted(false);
      setMyWord(null);
      setIsSpy(false);
      setGameResult(null);
      setHasVoted(false);
      setVotedCount(0);
    });

    socket.on('connect_error', (err) => {
      console.error('Socket connection error in room:', err.message);
      setError('Connection error. Please check your internet.');
    });

    return () => {
      socket.off('room_update');
      socket.off('your_word');
      socket.off('game_started');
      socket.off('voting_started');
      socket.off('vote_update');
      socket.off('results');
      socket.off('new_host');
      socket.off('game_ended');
      socket.off('game_reset');
      socket.off('connect_error');
    };
  }, [roomId, router, socket]);

  useEffect(() => {
    if (room?.state === GameState.DISCUSSION && gameStarted) {
      discussionTimerRef.current = setInterval(() => {
        setDiscussionTimeLeft((prev) => {
          if (prev <= 1) {
            clearInterval(discussionTimerRef.current!);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => {
      if (discussionTimerRef.current) clearInterval(discussionTimerRef.current);
    };
  }, [room?.state, gameStarted]);

  useEffect(() => {
    if (room?.state === GameState.VOTING) {
      votingTimerRef.current = setInterval(() => {
        setVotingTimeLeft((prev) => {
          if (prev <= 1) {
            clearInterval(votingTimerRef.current!);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => {
      if (votingTimerRef.current) clearInterval(votingTimerRef.current);
    };
  }, [room?.state]);

  const handleStartGame = () => {
    if (!socket) return;
    socket.emit('start_game', { roomId }, (response: any) => {
      if (!response.success) {
        setError(response.error);
        setTimeout(() => setError(''), 3000);
      }
    });
  };

  const handleVote = (targetId: string) => {
    if (!socket || hasVoted) return;
    socket.emit('submit_vote', { roomId, targetId }, (response: any) => {
      if (response.success) {
        setHasVoted(true);
      }
    });
  };

  const handleResetGame = () => {
    if (!socket) return;
    socket.emit('reset_game', { roomId }, (response: any) => {
      if (!response.success) {
        setError(response.error);
        setTimeout(() => setError(''), 3000);
      }
    });
  };

  const handleLeaveRoom = () => {
    // Clear the created room ID when leaving
    localStorage.removeItem('createdRoomId');
    router.push('/');
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomId);
  };

  if (!room) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-3">
        <div className="text-gray-400 text-sm">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black p-2 sm:p-4">
      {/* Error Toast */}
      {error && (
        <div className="fixed top-2 left-1/2 transform -translate-x-1/2 z-50 bg-red-600 text-white px-4 py-2 rounded-lg shadow-lg text-xs sm:text-sm">
          {error}
        </div>
      )}

      {/* New Host Toast */}
      {newHost && (
        <div className="fixed top-2 left-1/2 transform -translate-x-1/2 z-50 bg-yellow-600 text-white px-4 py-2 rounded-lg shadow-lg text-xs sm:text-sm">
          You are now the host!
        </div>
      )}

      {/* Room Header */}
      <div className="max-w-4xl mx-auto mb-3 sm:mb-6">
        <div className="bg-gray-900 rounded-lg sm:rounded-xl p-3 sm:p-4 flex items-center justify-between border border-gray-800">
          <div>
            <h2 className="text-gray-400 text-xs sm:text-lg font-semibold">Room Code</h2>
            <p className="text-white text-xl sm:text-3xl font-mono tracking-widest">{roomId}</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={copyRoomCode}
              className="px-2 sm:px-4 py-1.5 sm:py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg transition border border-gray-700 text-xs sm:text-sm"
            >
              📋 Copy
            </button>
            <button
              onClick={handleLeaveRoom}
              className="px-2 sm:px-4 py-1.5 sm:py-2 bg-red-900 hover:bg-red-800 text-white rounded-lg transition border border-red-800 text-xs sm:text-sm"
            >
              Leave
            </button>
          </div>
        </div>
      </div>

      {/* Game Content */}
      <div className="max-w-4xl mx-auto">
        {/* Lobby State */}
        {room.state === GameState.LOBBY && !gameStarted && (
          <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-8 border border-gray-800">
            <h2 className="text-xl sm:text-2xl font-bold text-white text-center mb-4 sm:mb-6">🎮 Lobby</h2>
            
            {/* Players List */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 mb-4 sm:mb-8">
              {room.players.map((player) => (
                <div
                  key={player.id}
                  className={`p-2 sm:p-4 rounded-lg sm:rounded-xl text-center border ${
                    player.id === room.host
                      ? 'bg-yellow-900/30 border-yellow-600'
                      : 'bg-gray-800 border-gray-700'
                  }`}
                >
                  <div className="text-xl sm:text-2xl mb-1 sm:mb-2">
                    {player.id === socket?.id ? '👤' : '👥'}
                  </div>
                  <div className="text-white font-medium text-xs sm:text-sm">
                    {player.name}
                    {player.id === room.host && ' 👑'}
                  </div>
                  <div className="text-gray-500 text-xs">
                    {player.score > 0 ? `Score: ${player.score}` : 'Waiting...'}
                  </div>
                </div>
              ))}
            </div>

            {/* Start Button (Host Only) */}
            {isHost ? (
              <button
                onClick={handleStartGame}
                disabled={room.players.length < 2}
                className="w-full py-3 sm:py-4 px-6 bg-green-600 hover:bg-green-700 text-white font-bold text-sm sm:text-xl rounded-xl shadow-lg transform transition hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {room.players.length < 2 
                  ? 'Need at least 2 players' 
                  : '🎮 Start Game'}
              </button>
            ) : (
              <div className="text-center text-gray-500 py-3 sm:py-4 text-xs sm:text-sm">
                Waiting for host to start the game...
              </div>
            )}
          </div>
        )}

        {/* Game Started - Show Word */}
        {gameStarted && myWord && room.state !== GameState.RESULT && (
          <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-8 mb-4 sm:mb-6 border border-gray-800">
            <div className="text-center">
              {isSpy ? (
                <>
                  <div className="text-4xl sm:text-6xl mb-2 sm:mb-4">🕵️</div>
                  <h2 className="text-lg sm:text-2xl font-bold text-red-400 mb-1 sm:mb-2">You are the SPY!</h2>
                  <p className="text-gray-400 text-xs sm:text-sm mb-3 sm:mb-4">Try to guess the word and blend in!</p>
                  <div className="bg-red-900/30 border-2 border-red-600 rounded-lg sm:rounded-xl p-4 sm:p-6">
                    <p className="text-gray-400 text-xs sm:text-sm mb-1 sm:mb-2">Your secret word:</p>
                    <p className="text-2xl sm:text-3xl font-bold text-white">{myWord}</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-4xl sm:text-6xl mb-2 sm:mb-4">🔍</div>
                  <h2 className="text-lg sm:text-2xl font-bold text-green-400 mb-1 sm:mb-2">Find the SPY!</h2>
                  <p className="text-gray-400 text-xs sm:text-sm mb-3 sm:mb-4">Give hints without revealing the word!</p>
                  <div className="bg-green-900/30 border-2 border-green-600 rounded-lg sm:rounded-xl p-4 sm:p-6">
                    <p className="text-gray-400 text-xs sm:text-sm mb-1 sm:mb-2">Your word:</p>
                    <p className="text-2xl sm:text-3xl font-bold text-white">{myWord}</p>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Discussion Phase */}
        {room.state === GameState.DISCUSSION && gameStarted && (
          <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-8 mb-4 sm:mb-6 border border-gray-800">
            <div className="text-center mb-4 sm:mb-6">
              <h2 className="text-lg sm:text-2xl font-bold text-white mb-1 sm:mb-2">💬 Discussion</h2>
              <p className="text-gray-400 text-xs sm:text-sm">Talk with other players and find the spy!</p>
            </div>
            
            {/* Timer */}
            <div className="flex justify-center mb-4 sm:mb-6">
              <div className="bg-blue-900/30 border-2 border-blue-600 rounded-lg sm:rounded-xl px-6 sm:px-8 py-3 sm:py-4">
                <p className="text-gray-400 text-xs sm:text-sm">Time Remaining</p>
                <p className="text-2xl sm:text-4xl font-bold text-white">
                  {Math.floor(discussionTimeLeft / 60)}:{(discussionTimeLeft % 60).toString().padStart(2, '0')}
                </p>
              </div>
            </div>

            {/* Timer Bar */}
            <div className="w-full bg-gray-700 rounded-full h-2 sm:h-4 mb-4 sm:mb-6">
              <div
                className="bg-blue-600 h-2 sm:h-4 rounded-full transition-all duration-1000"
                style={{ width: `${(discussionTimeLeft / 60) * 100}%` }}
              />
            </div>

            {/* Players (for reference) */}
            <div className="text-center text-gray-500 text-xs sm:text-sm">
              <p>Discuss with: {room.players.map(p => p.name).join(', ')}</p>
            </div>
          </div>
        )}

        {/* Voting Phase */}
        {room.state === GameState.VOTING && gameStarted && (
          <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-8 mb-4 sm:mb-6 border border-gray-800">
            <div className="text-center mb-4 sm:mb-6">
              <h2 className="text-lg sm:text-2xl font-bold text-white mb-1 sm:mb-2">🗳️ Voting</h2>
              <p className="text-gray-400 text-xs sm:text-sm">Who do you think is the spy?</p>
            </div>
            
            {/* Timer */}
            <div className="flex justify-center mb-4 sm:mb-6">
              <div className="bg-orange-900/30 border-2 border-orange-600 rounded-lg sm:rounded-xl px-6 sm:px-8 py-3 sm:py-4">
                <p className="text-gray-400 text-xs sm:text-sm">Time Remaining</p>
                <p className="text-2xl sm:text-4xl font-bold text-white">
                  {Math.floor(votingTimeLeft / 60)}:{(votingTimeLeft % 60).toString().padStart(2, '0')}
                </p>
              </div>
            </div>

            {/* Vote Count */}
            <div className="text-center text-gray-500 text-xs sm:text-sm mb-4 sm:mb-6">
              {votedCount} / {room.players.length} votes cast
            </div>

            {/* Vote Buttons */}
            {!hasVoted ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4">
                {room.players.filter(p => p.id !== socket?.id).map((player) => (
                  <button
                    key={player.id}
                    onClick={() => handleVote(player.id)}
                    className="p-2 sm:p-4 bg-gray-800 hover:bg-gray-700 border-2 border-gray-700 hover:border-purple-500 rounded-lg sm:rounded-xl transition-all transform hover:scale-105"
                  >
                    <div className="text-2xl sm:text-3xl mb-1 sm:mb-2">👤</div>
                    <div className="text-white font-medium text-xs sm:text-sm">{player.name}</div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-center text-white py-6 sm:py-8">
                <div className="text-3xl sm:text-4xl mb-2 sm:mb-4">✅</div>
                <p className="text-base sm:text-xl">Vote submitted!</p>
                <p className="text-gray-400 text-xs sm:text-sm">Waiting for other players...</p>
              </div>
            )}
          </div>
        )}

        {/* Result Phase */}
        {room.state === GameState.RESULT && gameResult && (
          <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-8 mb-4 sm:mb-6 border border-gray-800">
            <div className="text-center mb-4 sm:mb-6">
              <h2 className="text-xl sm:text-3xl font-bold text-white mb-2 sm:mb-4">🏆 Results</h2>
              <p className="text-sm sm:text-xl text-purple-400">{gameResult.message}</p>
            </div>

            {/* Reveal */}
            <div className="grid grid-cols-2 gap-3 sm:gap-6 mb-6 sm:mb-8">
              <div className="bg-red-900/20 border-2 border-red-600 rounded-lg sm:rounded-xl p-3 sm:p-6 text-center">
                <div className="text-2xl sm:text-4xl mb-1 sm:mb-2">🕵️</div>
                <p className="text-gray-400 text-xs sm:text-sm mb-1">The Spy Was</p>
                <p className="text-lg sm:text-2xl font-bold text-white">{gameResult.spyName}</p>
              </div>
              <div className="bg-yellow-900/20 border-2 border-yellow-600 rounded-lg sm:rounded-xl p-3 sm:p-6 text-center">
                <div className="text-2xl sm:text-4xl mb-1 sm:mb-2">👆</div>
                <p className="text-gray-400 text-xs sm:text-sm mb-1">Most Voted</p>
                <p className="text-lg sm:text-2xl font-bold text-white">
                  {gameResult.accusedName || 'No votes'}
                </p>
              </div>
            </div>

            {/* Words Reveal */}
            <div className="bg-gray-800 rounded-lg sm:rounded-xl p-4 sm:p-6 mb-6 sm:mb-8">
              <h3 className="text-sm sm:text-lg font-bold text-white text-center mb-3 sm:mb-4">🔑 The Words Were</h3>
              <div className="flex justify-center gap-6 sm:gap-8">
                <div className="text-center">
                  <p className="text-gray-400 text-xs sm:text-sm">Normal Players</p>
                  <p className="text-lg sm:text-2xl font-bold text-green-400">{gameResult.normalWord}</p>
                </div>
                <div className="text-center">
                  <p className="text-gray-400 text-xs sm:text-sm">The Spy</p>
                  <p className="text-lg sm:text-2xl font-bold text-red-400">{gameResult.spyWord}</p>
                </div>
              </div>
            </div>

            {/* Scoreboard */}
            <div className="bg-gray-800 rounded-lg sm:rounded-xl p-4 sm:p-6 mb-6 sm:mb-8">
              <h3 className="text-sm sm:text-lg font-bold text-white text-center mb-3 sm:mb-4">📊 Scoreboard</h3>
              <div className="space-y-1 sm:space-y-2">
                {gameResult.players
                  .sort((a, b) => b.score - a.score)
                  .map((player, index) => (
                    <div
                      key={player.id}
                      className={`flex justify-between items-center p-2 sm:p-3 rounded-lg ${
                        gameResult.winners.includes(player.id)
                          ? 'bg-yellow-900/20 border border-yellow-600'
                          : 'bg-gray-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 sm:gap-3">
                        <span className="text-gray-500 text-xs sm:text-sm">#{index + 1}</span>
                        <span className="text-white font-medium text-xs sm:text-sm">{player.name}</span>
                        {player.isSpy && <span className="text-red-400">🕵️</span>}
                      </div>
                      <span className="text-lg sm:text-xl font-bold text-yellow-400">{player.score}</span>
                    </div>
                  ))}
              </div>
            </div>

            {/* Reset Button (Host Only) */}
            {isHost && (
              <button
                onClick={handleResetGame}
                className="w-full py-3 sm:py-4 px-6 bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm sm:text-xl rounded-xl shadow-lg transform transition hover:scale-[1.02] active:scale-[0.98]"
              >
                🔄 Play Again
              </button>
            )}
          </div>
        )}

        {/* Player List (always visible in lobby) */}
        {room.state === GameState.LOBBY && (
          <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-6 border border-gray-800">
            <h3 className="text-sm sm:text-xl font-bold text-white mb-3 sm:mb-4">👥 Players ({room.players.length}/{room.maxPlayers})</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
              {room.players.map((player) => (
                <div
                  key={player.id}
                  className={`p-2 sm:p-3 rounded-lg text-center ${
                    player.id === socket?.id
                      ? 'bg-purple-900/30 border border-purple-600'
                      : 'bg-gray-800 border border-gray-700'
                  }`}
                >
                  <span className="text-white text-xs sm:text-sm">{player.name}</span>
                  {player.id === room.host && <span className="ml-1">👑</span>}
                </div>
              ))}
              {Array.from({ length: room.maxPlayers - room.players.length }).map((_, i) => (
                <div
                  key={`empty-${i}`}
                  className="p-2 sm:p-3 rounded-lg text-center bg-gray-800/50 border border-gray-700/50 border-dashed"
                >
                  <span className="text-gray-600 text-xs sm:text-sm">Empty</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}