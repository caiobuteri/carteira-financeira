import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Metrics } from './metrics.js';

/**
 * Mede cada requisição HTTP. O rótulo de rota é o template casado pelo roteador
 * (/api/v1/transfers/:id/reversal), nunca a URL crua: com ids na URL, cada
 * requisição criaria uma série nova no Prometheus. Rotas inexistentes (scanners,
 * 404) ficam todas em "unmatched".
 */
export function httpMetricsMiddleware(metrics: Metrics): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/health')) return next();

    const stopTimer = metrics.httpRequestDuration.startTimer();
    res.once('finish', () => {
      const template = (req.route as { path?: unknown } | undefined)?.path;
      stopTimer({
        method: req.method,
        route: typeof template === 'string' ? `${req.baseUrl}${template}` : 'unmatched',
        status_code: String(res.statusCode),
      });
    });
    next();
  };
}
