'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { io, type Socket } from 'socket.io-client';
import type { Collaborator, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';

const Excalidraw = dynamic(
  async () => (await import('@excalidraw/excalidraw')).Excalidraw,
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-slate-400">
        Loading Excalidraw canvas...
      </div>
    ),
  }
);

interface ExcalidrawCanvasProps {
  drawingId: string;
  initialElements: unknown;
  initialAppState: unknown;
  onChange: (elements: readonly unknown[], appState: Record<string, unknown>) => void;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function ExcalidrawCanvas({
  drawingId,
  initialElements,
  initialAppState,
  onChange,
}: ExcalidrawCanvasProps) {
  const [collaborators, setCollaborators] = useState<Map<string, Collaborator>>(new Map());
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'offline' | 'error'>('connecting');
  const [readOnly, setReadOnly] = useState(false);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const suppressBroadcastRef = useRef(false);
  const pendingElementsRef = useRef<readonly unknown[] | null>(null);
  const emitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const token = localStorage.getItem('synq_access_token');
    if (!token) {
      setConnectionStatus('error');
      return;
    }

    const socket = io(API_BASE_URL, { auth: { token }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    const updateCollaborator = (socketId: string, update?: Collaborator) => {
      setCollaborators((previous) => {
        const next = new Map(previous);
        if (update) next.set(socketId, update);
        else next.delete(socketId);
        return next;
      });
    };

    socket.on('connect', () => {
      setConnectionStatus('connecting');
      socket.emit('drawing:join', drawingId, (result: {
        error?: string;
        drawing?: { elements?: unknown[] };
        collaborators?: Array<{ socketId: string; id: string; username: string; avatarUrl?: string | null }>;
        readOnly?: boolean;
      }) => {
        if (result?.error || !result?.drawing) {
          setConnectionStatus('error');
          return;
        }
        setReadOnly(Boolean(result.readOnly));
        setCollaborators(new Map((result.collaborators ?? []).map((peer) => [peer.socketId, {
          id: peer.id,
          username: peer.username,
          avatarUrl: peer.avatarUrl ?? undefined,
        }])));
        const api = apiRef.current;
        if (api && Array.isArray(result.drawing.elements)) {
          suppressBroadcastRef.current = true;
          api.updateScene({ elements: result.drawing.elements as never[] });
        }
        setConnectionStatus('connected');
      });
    });
    socket.on('disconnect', () => setConnectionStatus('offline'));
    socket.on('connect_error', () => setConnectionStatus('error'));
    socket.on('drawing:join', (peer: { socketId: string; id: string; username: string; avatarUrl?: string | null }) => {
      updateCollaborator(peer.socketId, { id: peer.id, username: peer.username, avatarUrl: peer.avatarUrl ?? undefined });
      const currentElements = apiRef.current?.getSceneElementsIncludingDeleted();
      if (currentElements) {
        socket.emit('drawing:elements', { drawingId, elements: currentElements });
      }
    });
    socket.on('drawing:leave', (socketId: string) => updateCollaborator(socketId));
    socket.on('drawing:elements', async (event: { elements: unknown[] }) => {
      const api = apiRef.current;
      if (!api || !Array.isArray(event?.elements)) return;
      // Excalidraw's package entry point accesses browser globals at module load,
      // so load its reconciliation helper only after this client effect runs.
      const { reconcileElements } = await import('@excalidraw/excalidraw');
      const localElements = api.getSceneElementsIncludingDeleted();
      const merged = reconcileElements(
        localElements,
        event.elements as never[],
        api.getAppState(),
      );
      suppressBroadcastRef.current = true;
      api.updateScene({ elements: merged });
    });
    socket.on('drawing:pointer', (event: {
      socketId: string;
      pointer: { x: number; y: number; tool: 'pointer' | 'laser' };
      button: 'down' | 'up';
    }) => {
      setCollaborators((previous) => {
        const next = new Map(previous);
        const existing = next.get(event.socketId) ?? {};
        next.set(event.socketId, {
          ...existing,
          pointer: { x: event.pointer.x, y: event.pointer.y, tool: event.pointer.tool },
          button: event.button,
        });
        return next;
      });
    });

    return () => {
      socket.emit('drawing:leave', drawingId);
      socket.disconnect();
      if (emitTimerRef.current) clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
      pendingElementsRef.current = null;
      socketRef.current = null;
      setCollaborators(new Map());
    };
  }, [drawingId]);

  useEffect(() => {
    apiRef.current?.updateScene({ collaborators: collaborators as never });
  }, [collaborators]);

  const safeAppState =
    initialAppState && typeof initialAppState === 'object'
      ? { ...(initialAppState as Record<string, unknown>), collaborators }
      : { collaborators };

  return (
    <div className="relative h-full w-full">
      <div className="absolute left-3 top-3 z-10 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-300">
        {connectionStatus === 'connected' ? `${collaborators.size + 1} here${readOnly ? ' · view only' : ''}` :
          connectionStatus === 'connecting' ? 'Connecting…' : connectionStatus === 'offline' ? 'Reconnecting…' : 'Collaboration unavailable'}
      </div>
      <Excalidraw
        key={drawingId}
        theme="dark"
        isCollaborating={connectionStatus === 'connected'}
        viewModeEnabled={readOnly}
        initialData={{
          elements: Array.isArray(initialElements) ? (initialElements as never[]) : [],
          appState: safeAppState as never,
        }}
        excalidrawAPI={(api) => { apiRef.current = api; }}
        onPointerUpdate={({ pointer, button }) => {
          socketRef.current?.volatile.emit('drawing:pointer', { drawingId, pointer, button });
        }}
        onChange={(elements, appState) => {
          onChangeRef.current(elements, {
            viewBackgroundColor: appState.viewBackgroundColor,
            zoom: appState.zoom,
            scrollX: appState.scrollX,
            scrollY: appState.scrollY,
          });
          if (suppressBroadcastRef.current) {
            suppressBroadcastRef.current = false;
            return;
          }
          pendingElementsRef.current = elements;
          if (!emitTimerRef.current) {
            emitTimerRef.current = setTimeout(() => {
              emitTimerRef.current = null;
              const latestElements = pendingElementsRef.current;
              pendingElementsRef.current = null;
              if (latestElements) {
                socketRef.current?.emit('drawing:elements', { drawingId, elements: latestElements });
              }
            }, 50);
          }
        }}
      />
    </div>
  );
}
