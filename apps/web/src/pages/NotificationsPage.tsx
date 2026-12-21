import { useCallback, useState } from 'react';
import { notificationsApi } from '../api/endpoints';
import { asApiError, type ApiError } from '../api/http';
import type { Notification } from '../api/types';
import { EmptyState, ErrorAlert, Spinner } from '../components/feedback';
import { formatDateTime } from '../lib/format';
import { useCursorList } from '../lib/use-resource';
import { useUnreadCount } from '../notifications/unread-count';

export function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [actionError, setActionError] = useState<ApiError>();
  const unread = useUnreadCount();

  const loadPage = useCallback(
    (cursor: string | null, signal: AbortSignal) => notificationsApi.list({ cursor, unreadOnly }, signal),
    [unreadOnly],
  );
  const list = useCursorList(loadPage);

  const markRead = (target: Notification) => {
    setActionError(undefined);
    notificationsApi.markRead(target.id).then(
      () => {
        const readAt = new Date().toISOString();
        list.updateItems((items) =>
          unreadOnly
            ? items.filter((item) => item.id !== target.id)
            : items.map((item) => (item.id === target.id ? { ...item, read: true, readAt } : item)),
        );
        unread.refresh();
      },
      (reason: unknown) => setActionError(asApiError(reason)),
    );
  };

  const markAllRead = () => {
    setActionError(undefined);
    notificationsApi.markAllRead().then(
      () => {
        list.reload();
        unread.refresh();
      },
      (reason: unknown) => setActionError(asApiError(reason)),
    );
  };

  return (
    <>
      <title>Notificações · Carteira</title>
      <div className="page-header">
        <h1 className="page-title">Notificações</h1>
        <button
          type="button"
          className="button button-small button-ghost"
          onClick={markAllRead}
          disabled={unread.count === 0}
        >
          Marcar todas como lidas
        </button>
      </div>

      <fieldset className="segmented">
        <legend className="visually-hidden">Filtrar notificações</legend>
        <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>
          Todas
        </button>
        <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>
          Não lidas{unread.count > 0 ? ` (${unread.count})` : ''}
        </button>
      </fieldset>

      <section className="card">
        {actionError && <ErrorAlert error={actionError} />}
        {list.loading ? (
          <Spinner />
        ) : list.items.length === 0 && !list.error ? (
          <EmptyState>{unreadOnly ? 'Nada novo por aqui.' : 'Você ainda não tem notificações.'}</EmptyState>
        ) : (
          <ul className="notifications">
            {list.items.map((item) => (
              <li key={item.id} className={item.read ? 'notification' : 'notification notification-unread'}>
                <div className="notification-body">
                  <p className="notification-title">
                    {!item.read && <span className="dot" aria-label="Não lida" />}
                    {item.title}
                  </p>
                  <p>{item.message}</p>
                  <p className="row-sub">{formatDateTime(item.createdAt)}</p>
                </div>
                {!item.read && (
                  <button
                    type="button"
                    className="button button-small button-ghost"
                    onClick={() => markRead(item)}
                  >
                    Marcar como lida
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {list.error && (
          <ErrorAlert error={list.error} onRetry={list.items.length > 0 ? list.loadMore : list.reload} />
        )}

        {list.hasMore && !list.loading && !list.error && (
          <button
            type="button"
            className="button button-ghost button-block"
            onClick={list.loadMore}
            disabled={list.loadingMore}
          >
            {list.loadingMore ? 'Carregando…' : 'Carregar mais'}
          </button>
        )}
      </section>
    </>
  );
}
