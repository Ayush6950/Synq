'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { Mic, MicOff, PhoneOff, Volume2 } from 'lucide-react';

interface VoiceParticipant {
  userId: string;
  userName: string;
  socketId: string;
  isMuted: boolean;
}

interface TeamspaceVoiceProps {
  workspaceId: string;
  currentUser: { id: string; name: string };
  socket: Socket | null;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
    }
  }, [stream]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

export default function TeamspaceVoice({
  workspaceId,
  currentUser,
  socket,
}: TeamspaceVoiceProps) {
  const voiceChannels = [
    { id: `voice:${workspaceId}:lounge`, name: 'Voice Lounge' },
    { id: `voice:${workspaceId}:standup`, name: 'Standup Room' },
  ];

  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [roomParticipants, setRoomParticipants] = useState<
    Record<string, VoiceParticipant[]>
  >({});
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({});

  const cleanupVoice = () => {
    Object.values(peerConnectionsRef.current).forEach((pc) => pc.close());
    peerConnectionsRef.current = {};

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }

    setRemoteStreams({});
    setActiveRoomId(null);
    setIsMuted(false);
  };

  const createPeerConnection = (remoteSocketId: string, sock: Socket) => {
    if (peerConnectionsRef.current[remoteSocketId]) {
      return peerConnectionsRef.current[remoteSocketId];
    }

    const pc = new RTCPeerConnection(ICE_SERVERS);
    peerConnectionsRef.current[remoteSocketId] = pc;

    // Attach local mic tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sock.emit('voice:ice-candidate', {
          toSocketId: remoteSocketId,
          candidate: event.candidate,
        });
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) {
        setRemoteStreams((prev) => ({ ...prev, [remoteSocketId]: stream }));
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[remoteSocketId];
          return next;
        });
      }
    };

    return pc;
  };

  useEffect(() => {
    if (!socket) return;

    const handleRoomState = (payload: {
      roomId: string;
      participants: VoiceParticipant[];
    }) => {
      setRoomParticipants((prev) => ({
        ...prev,
        [payload.roomId]: payload.participants,
      }));
    };

    const handlePeers = async (payload: {
      roomId: string;
      peers: VoiceParticipant[];
    }) => {
      for (const peer of payload.peers) {
        if (peer.socketId === socket.id) continue;
        const pc = createPeerConnection(peer.socketId, socket);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('voice:offer', {
          toSocketId: peer.socketId,
          offer,
          userName: currentUser.name,
        });
      }
    };

    const handleOffer = async (payload: {
      fromSocketId: string;
      offer: RTCSessionDescriptionInit;
    }) => {
      const pc = createPeerConnection(payload.fromSocketId, socket);
      await pc.setRemoteDescription(new RTCSessionDescription(payload.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('voice:answer', {
        toSocketId: payload.fromSocketId,
        answer,
      });
    };

    const handleAnswer = async (payload: {
      fromSocketId: string;
      answer: RTCSessionDescriptionInit;
    }) => {
      const pc = peerConnectionsRef.current[payload.fromSocketId];
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.answer));
      }
    };

    const handleIceCandidate = async (payload: {
      fromSocketId: string;
      candidate: RTCIceCandidateInit;
    }) => {
      const pc = peerConnectionsRef.current[payload.fromSocketId];
      if (pc && payload.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch (err) {
          console.error('Error adding ICE candidate:', err);
        }
      }
    };

    const handleUserLeft = (payload: { socketId: string }) => {
      const pc = peerConnectionsRef.current[payload.socketId];
      if (pc) {
        pc.close();
        delete peerConnectionsRef.current[payload.socketId];
      }
      setRemoteStreams((prev) => {
        const next = { ...prev };
        delete next[payload.socketId];
        return next;
      });
    };

    socket.on('voice:room-state', handleRoomState);
    socket.on('voice:peers', handlePeers);
    socket.on('voice:offer', handleOffer);
    socket.on('voice:answer', handleAnswer);
    socket.on('voice:ice-candidate', handleIceCandidate);
    socket.on('voice:user-left', handleUserLeft);

    return () => {
      socket.off('voice:room-state', handleRoomState);
      socket.off('voice:peers', handlePeers);
      socket.off('voice:offer', handleOffer);
      socket.off('voice:answer', handleAnswer);
      socket.off('voice:ice-candidate', handleIceCandidate);
      socket.off('voice:user-left', handleUserLeft);
    };
  }, [socket, currentUser.name]);

  useEffect(() => {
    return () => {
      cleanupVoice();
    };
  }, [workspaceId]);

  const joinVoiceChannel = async (roomId: string) => {
    if (!socket) return;
    setVoiceError('');

    try {
      if (activeRoomId === roomId) return;
      if (activeRoomId) {
        socket.emit('voice:leave');
        cleanupVoice();
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setActiveRoomId(roomId);
      setIsMuted(false);

      socket.emit('voice:join', {
        workspaceId,
        roomId,
        userName: currentUser.name,
      });
    } catch {
      setVoiceError('Microphone permission denied or unavailable.');
    }
  };

  const leaveVoiceChannel = () => {
    socket?.emit('voice:leave');
    cleanupVoice();
  };

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    const nextMuted = !isMuted;
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    socket?.emit('voice:mute', { isMuted: nextMuted });
  };

  return (
    <div className="space-y-3">
      {/* Remote WebRTC audio streams */}
      {Object.entries(remoteStreams).map(([sockId, stream]) => (
        <RemoteAudio key={sockId} stream={stream} />
      ))}

      <div>
        <div className="px-2 mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Voice Channels
        </div>

        {voiceError && (
          <div className="mb-2 rounded-lg bg-rose-500/15 border border-rose-500/30 px-2.5 py-1.5 text-[11px] text-rose-300">
            {voiceError}
          </div>
        )}

        <div className="space-y-1.5">
          {voiceChannels.map((vc) => {
            const isJoined = activeRoomId === vc.id;
            const participants = roomParticipants[vc.id] || [];

            return (
              <div key={vc.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => joinVoiceChannel(vc.id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs font-medium transition ${
                    isJoined
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{vc.name}</span>
                  </div>
                  {participants.length > 0 && (
                    <span className="text-[10px] text-slate-400">{participants.length}</span>
                  )}
                </button>

                {participants.length > 0 && (
                  <div className="pl-6 space-y-1">
                    {participants.map((p) => (
                      <div
                        key={p.socketId}
                        className="flex items-center justify-between text-[11px] text-slate-300"
                      >
                        <span className="truncate">{p.userName}</span>
                        {p.isMuted ? (
                          <MicOff className="h-3 w-3 text-rose-400 shrink-0" />
                        ) : (
                          <Mic className="h-3 w-3 text-emerald-400 shrink-0" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Voice Call Controls Bar */}
      {activeRoomId && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-emerald-300">Voice Connected</div>
            <div className="text-[10px] text-slate-400 truncate">
              {voiceChannels.find((c) => c.id === activeRoomId)?.name}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              title={isMuted ? 'Unmute' : 'Mute'}
              className={`p-1.5 rounded-lg border transition ${
                isMuted
                  ? 'bg-rose-500/20 border-rose-500/30 text-rose-300'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={leaveVoiceChannel}
              title="Disconnect"
              className="p-1.5 rounded-lg bg-rose-500/20 border border-rose-500/30 text-rose-300 hover:bg-rose-500/30 transition"
            >
              <PhoneOff className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
