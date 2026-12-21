import { useCallback, useEffect, useState } from 'react';
import { asApiError, type ApiError } from '../api/http';
import type { Page } from '../api/types';

export interface Resource<T> {
  readonly data: T | undefined;
  readonly error: ApiError | undefined;
  readonly loading: boolean;
  readonly reload: () => void;
}

/**
 * Carrega um recurso da API. `load` precisa ter identidade estável (função de módulo
 * ou useCallback): quando ela muda, a busca refaz. A requisição é cancelada se o
 * componente sair da tela, e uma resposta atrasada nunca sobrescreve a mais nova.
 *
 * O resultado guarda de qual busca veio (`load` + tentativa): "carregando" é derivado
 * disso, sem setState síncrono dentro do efeito. Numa recarga, o dado anterior continua
 * na tela até o novo chegar.
 */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    readonly load: typeof load;
    readonly attempt: number;
    readonly data?: T;
    readonly error?: ApiError;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ load, attempt, data });
      },
      (reason: unknown) => {
        if (controller.signal.aborted) return;
        setResult((previous) => ({
          load,
          attempt,
          data: previous?.load === load ? previous.data : undefined,
          error: asApiError(reason),
        }));
      },
    );
    return () => controller.abort();
  }, [load, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  const sameSource = result?.load === load;
  const loading = !sameSource || result.attempt !== attempt;

  return {
    data: sameSource ? result.data : undefined,
    error: loading ? undefined : result?.error,
    loading,
    reload,
  };
}

export interface CursorList<T> {
  readonly items: readonly T[];
  readonly error: ApiError | undefined;
  /** Primeira página (ou recarga) em andamento. */
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly hasMore: boolean;
  readonly loadMore: () => void;
  readonly reload: () => void;
  /** Ajuste local depois de uma mutação, sem buscar tudo de novo. */
  readonly updateItems: (update: (items: readonly T[]) => readonly T[]) => void;
}

type PageLoader<T> = (cursor: string | null, signal: AbortSignal) => Promise<Page<T>>;

interface ListState<T> {
  readonly loadPage: PageLoader<T>;
  readonly attempt: number;
  readonly items: readonly T[];
  readonly nextCursor: string | null;
  readonly error?: ApiError;
}

/** Lista paginada por cursor (keyset), como o extrato e as notificações da API. */
export function useCursorList<T>(loadPage: PageLoader<T>): CursorList<T> {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ListState<T>>();
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    loadPage(null, controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setState({ loadPage, attempt, items: page.items, nextCursor: page.nextCursor });
      },
      (reason: unknown) => {
        if (controller.signal.aborted) return;
        setState({ loadPage, attempt, items: [], nextCursor: null, error: asApiError(reason) });
      },
    );
    return () => controller.abort();
  }, [loadPage, attempt]);

  const current = state?.loadPage === loadPage && state.attempt === attempt ? state : undefined;
  const nextCursor = current?.nextCursor ?? null;

  const loadMore = useCallback(() => {
    if (nextCursor === null || loadingMore) return;
    setLoadingMore(true);
    setState((previous) => previous && { ...previous, error: undefined });

    // Só acrescenta se a lista ainda for a mesma (o filtro pode ter mudado no meio).
    const isSameList = (previous: ListState<T> | undefined): previous is ListState<T> =>
      previous?.loadPage === loadPage && previous.attempt === attempt;

    loadPage(nextCursor, new AbortController().signal).then(
      (page) => {
        setState((previous) =>
          isSameList(previous)
            ? { ...previous, items: [...previous.items, ...page.items], nextCursor: page.nextCursor }
            : previous,
        );
        setLoadingMore(false);
      },
      (reason: unknown) => {
        setState((previous) =>
          isSameList(previous) ? { ...previous, error: asApiError(reason) } : previous,
        );
        setLoadingMore(false);
      },
    );
  }, [loadPage, attempt, nextCursor, loadingMore]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  const updateItems = useCallback(
    (update: (items: readonly T[]) => readonly T[]) =>
      setState((previous) => previous && { ...previous, items: update(previous.items) }),
    [],
  );

  return {
    items: current?.items ?? [],
    error: current?.error,
    loading: current === undefined,
    loadingMore,
    hasMore: nextCursor !== null,
    loadMore,
    reload,
    updateItems,
  };
}
