'use client';

import React from 'react';
import dynamic from 'next/dynamic';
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

export default function ExcalidrawCanvas({
  drawingId,
  initialElements,
  initialAppState,
  onChange,
}: ExcalidrawCanvasProps) {
  const safeAppState =
    initialAppState && typeof initialAppState === 'object'
      ? { ...(initialAppState as Record<string, unknown>), collaborators: new Map() }
      : undefined;

  return (
    <div className="h-full w-full">
      <Excalidraw
        key={drawingId}
        theme="dark"
        initialData={{
          elements: Array.isArray(initialElements) ? (initialElements as never[]) : [],
          appState: safeAppState as never,
        }}
        onChange={(elements, appState) => {
          onChange(elements, {
            viewBackgroundColor: appState.viewBackgroundColor,
            zoom: appState.zoom,
            scrollX: appState.scrollX,
            scrollY: appState.scrollY,
          });
        }}
      />
    </div>
  );
}
