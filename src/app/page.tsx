'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useSocket } from '@/context/socket-context';

export default function Home() {
  const router = useRouter();
  const { socket, isConnected: socketConnected } = useSocket();
  const [username, setUsername] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleCreateRoom = async () => {
    if (!username.trim()) {
      setError('Please enter your name');
      return;
    }

    if (!socket?.connected) {
      setError('Not connected to server. Please refresh the page.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const response = await new Promise<{ success: boolean; room?: any; error?: string }>((resolve) => {
        socket.emit('create_room', { username }, (res: any) => {
          console.log('Create room response:', res);
          resolve(res);
        });
        
        // Timeout after 10 seconds
        setTimeout(() => {
          resolve({ success: false, error: 'Request timed out' });
        }, 10000);
      });

      if (response.success && response.room) {
        localStorage.setItem('username', username);
        localStorage.setItem('createdRoomId', response.room.roomId);
        // Navigate immediately as socket is persistent
        router.push(`/room/${response.room.roomId}`);
      } else {
        setError(response.error || 'Failed to create room');
      }
    } catch (err) {
      console.error('Create room error:', err);
      setError('Failed to create room. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async () => {
    if (!username.trim()) {
      setError('Please enter your name');
      return;
    }
    if (!roomCode.trim()) {
      setError('Please enter a room code');
      return;
    }

    if (!socket?.connected) {
      setError('Not connected to server. Please refresh the page.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const code = roomCode.toUpperCase();
      console.log('Attempting to join room:', code);
      const response = await new Promise<{ success: boolean; room?: any; error?: string }>((resolve) => {
        socket.emit('join_room', { roomId: code, username }, (res: any) => {
          console.log('Join room callback received:', res);
          resolve(res);
        });
        
        // Timeout after 10 seconds
        setTimeout(() => {
          console.log('Join room request timed out');
          resolve({ success: false, error: 'Request timed out' });
        }, 10000);
      });

      console.log('Join room processing response:', response);

      if (response.success && response.room) {
        console.log('Join success, setting localStorage and navigating...');
        localStorage.setItem('username', username);
        
        // Use a small delay to ensure localStorage is flushed and UI is ready
        setTimeout(() => {
          console.log('Navigating to:', `/room/${response.room.roomId}`);
          router.push(`/room/${response.room.roomId}`);
        }, 100);
      } else {
        console.error('Join failed:', response.error);
        setError(response.error || 'Failed to join room');
      }
    } catch (err) {
      console.error('Join room error caught:', err);
      setError('Failed to join room. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-sm sm:max-w-md">
        {/* Connection Status */}
        {!socketConnected && (
          <div className="mb-4 p-3 bg-yellow-900/30 border border-yellow-600 rounded-lg text-yellow-400 text-xs sm:text-sm text-center">
            Connecting to server...
          </div>
        )}

        {/* Title */}
        <div className="text-center mb-6 sm:mb-8">
          <h1 className="text-3xl sm:text-5xl font-bold text-white mb-2 sm:mb-4 tracking-wider">
            WHO IS THE SPY?
          </h1>
          <p className="text-gray-400 text-sm sm:text-lg">Find the spy before it's too late!</p>
        </div>

        {/* Main Card */}
        <div className="bg-gray-900 rounded-xl sm:rounded-2xl p-4 sm:p-8 border border-gray-800 shadow-2xl">
          {/* Username Input */}
          <div className="mb-4 sm:mb-6">
            <label className="block text-gray-300 text-xs sm:text-sm font-medium mb-1 sm:mb-2">
              Your Name
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your name"
              className="w-full px-3 py-2 sm:py-3 rounded-lg bg-black border border-gray-700 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent text-sm sm:text-base"
              maxLength={20}
            />
          </div>

          {/* Error Message */}
          {error && (
            <div className="mb-3 sm:mb-4 p-2 sm:p-3 bg-red-900/30 border border-red-800 rounded-lg text-red-400 text-xs sm:text-sm">
              {error}
            </div>
          )}

          {/* Create Room Button */}
          <button
            onClick={handleCreateRoom}
            disabled={loading || !socketConnected}
            className="w-full py-2.5 px-6 sm:py-3 bg-green-600 hover:bg-green-700 text-white font-semibold text-sm sm:text-base rounded-lg shadow-lg transform transition hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed mb-3 sm:mb-4"
          >
            {loading ? 'Creating...' : '+ Create New Room'}
          </button>

          {/* Divider */}
          <div className="flex items-center my-4 sm:my-6">
            <div className="flex-1 h-px bg-gray-700"></div>
            <span className="px-3 sm:px-4 text-gray-500 text-xs sm:text-sm">or</span>
            <div className="flex-1 h-px bg-gray-700"></div>
          </div>

          {/* Join Room Section */}
          <div className="space-y-3 sm:space-y-4">
            <div>
              <label className="block text-gray-300 text-xs sm:text-sm font-medium mb-1 sm:mb-2">
                Room Code
              </label>
              <input
                type="text"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="Enter 6-digit code"
                className="w-full px-3 py-2 sm:py-3 rounded-lg bg-black border border-gray-700 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent text-center text-base sm:text-xl tracking-widest font-mono"
                maxLength={6}
              />
            </div>

            <button
              onClick={handleJoinRoom}
              disabled={loading || !socketConnected}
              className="w-full py-2.5 px-6 sm:py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold text-sm sm:text-base rounded-lg shadow-lg transform transition hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Joining...' : 'Join Room'}
            </button>
          </div>
        </div>

        {/* Instructions */}
        <div className="mt-6 sm:mt-8 text-center text-gray-500 text-xs sm:text-sm">
          <p>Make sure to run the server first:</p>
          <p className="mt-1 font-mono">npm run dev</p>
        </div>
      </div>
    </div>
  );
}
