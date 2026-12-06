export function watchWebUpdate(onReady: (worker: ServiceWorker | null) => void) {
  const serviceWorker = navigator.serviceWorker;
  let registration: ServiceWorkerRegistration | undefined;
  let installing: ServiceWorker | null = null;
  let disposed = false;

  const report = () => onReady(serviceWorker.controller ? registration?.waiting ?? null : null);
  const watchInstall = () => {
    installing?.removeEventListener('statechange', report);
    installing = registration?.installing ?? null;
    installing?.addEventListener('statechange', report);
    report();
  };
  const check = () => { void registration?.update().catch(() => {}); };
  void serviceWorker.register('/sw.js').then(value => {
    if (disposed) return;
    registration = value;
    registration.addEventListener('updatefound', watchInstall);
    serviceWorker.addEventListener('controllerchange', report);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    watchInstall();
  }).catch(error => console.warn('No se pudo preparar el acceso sin conexión:', error));

  return () => {
    disposed = true;
    installing?.removeEventListener('statechange', report);
    registration?.removeEventListener('updatefound', watchInstall);
    serviceWorker.removeEventListener('controllerchange', report);
    window.removeEventListener('focus', check);
    window.removeEventListener('online', check);
  };
}

export function activateWebUpdate(worker: ServiceWorker): Promise<void> {
  const serviceWorker = navigator.serviceWorker;
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (error?: unknown) => {
      clearTimeout(timeout);
      port1.close();
      serviceWorker.removeEventListener('controllerchange', reload);
      if (error) reject(error);
      else resolve();
    };
    const reload = () => {
      if (serviceWorker.controller !== worker) return;
      finish();
      window.location.reload();
    };
    const timeout = setTimeout(() => finish(new Error('No se pudo activar la actualización. Reintenta.')), 15_000);
    port1.onmessage = event => {
      if (event.data === 'other-windows') finish(new Error('Cierra las otras pestañas o ventanas de la app y reintenta.'));
      else if (event.data === 'failed') finish(new Error('No se pudo activar la actualización. Reintenta.'));
    };
    serviceWorker.addEventListener('controllerchange', reload);
    try { worker.postMessage('ACTIVATE_UPDATE', [port2]); }
    catch (error) { port2.close(); finish(error); }
  });
}
