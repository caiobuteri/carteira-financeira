import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { notificationsApi } from '../api/endpoints';

const POLL_INTERVAL_MS = 15_000;

interface UnreadCount {
  readonly count: number;
  readonly refresh: () => void;
}

const UnreadCountContext = createContext<UnreadCount>({ count: 0, refresh: () => undefined });

/**
 * Contador de notificações não lidas do menu. As notificações nascem no worker
 * (outbox → RabbitMQ → consumidor), segundos depois da operação; então o contador
 * atualiza ao navegar e a cada 15 s, só com a aba visível.
 */
export function UnreadCountProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();

  const refresh = useCallback(() => {
    notificationsApi.list({ limit: 1 }).then(
      (page) => setCount(page.unreadCount),
      () => undefined, // O contador é acessório: uma falha aqui não interrompe a tela.
    );
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, pathname]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(refreshIfVisible, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [refresh]);

  const value = useMemo(() => ({ count, refresh }), [count, refresh]);
  return <UnreadCountContext value={value}>{children}</UnreadCountContext>;
}

export const useUnreadCount = (): UnreadCount => use(UnreadCountContext);
