'use client';

import { createContext, useContext, useEffect, useRef, useState, useCallback, ReactNode } from 'react';
import { API_URL, API_KEY } from './config';

type MessageHandler = (data: any) => void;

interface WebSocketContextValue {
  isConnected: boolean;
  subscribe: (type: string, handler: MessageHandler) => () => void;
}

const WebSocketContext = createContext<WebSocketContextValue>({
  isConnected: false,
  subscribe: () => () => {},
});

export function useWebSocket() {
  return useContext(WebSocketContext);
}

/** Subscribe to a specific WebSocket message type. Re-subscribes when handler identity changes. */
export function useWSMessage(type: string, handler: MessageHandler) {
  const { subscribe } = useWebSocket();
  useEffect(() => {
    return subscribe(type, handler);
  }, [subscribe, type, handler]);
}

const WS_BASE = `${API_URL.replace(/^http/, 'ws')}/ws/logs`;
const WS_URL = API_KEY ? `${WS_BASE}?api_key=${encodeURIComponent(API_KEY)}` : WS_BASE;
const RECONNECT_DELAY = 3000;

export function WebSocketProvider({ children }: { children: ReactNode }) {
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Map<string, Set<MessageHandler>>>(new Map());
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connect = useCallback(() => {
    try {
      const ws = new WebSocket(WS_URL);

      ws.onopen = () => setIsConnected(true);

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          const handlers = listenersRef.current.get(message.type);
          if (handlers) {
            handlers.forEach((h) => h(message.data));
          }
        } catch {
          // Malformed JSON — ignore
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        wsRef.current = null;
        reconnectTimerRef.current = setTimeout(connect, RECONNECT_DELAY);
      };

      ws.onerror = () => {
        setIsConnected(false);
      };

      wsRef.current = ws;
    } catch {
      reconnectTimerRef.current = setTimeout(connect, RECONNECT_DELAY);
    }
  }, []);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const subscribe = useCallback((type: string, handler: MessageHandler) => {
    if (!listenersRef.current.has(type)) {
      listenersRef.current.set(type, new Set());
    }
    listenersRef.current.get(type)!.add(handler);
    return () => {
      listenersRef.current.get(type)?.delete(handler);
    };
  }, []);

  return (
    <WebSocketContext.Provider value={{ isConnected, subscribe }}>
      {children}
    </WebSocketContext.Provider>
  );
}
