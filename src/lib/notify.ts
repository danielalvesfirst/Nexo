/** Avisos do sistema (Notification API). Só funcionam com o app aberto: não há push de servidor. */
export type NoticePermission = NotificationPermission | 'unsupported';

export const noticePermission = (): NoticePermission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export async function requestNoticePermission(): Promise<NoticePermission> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** Mostra um aviso do sistema. Devolve false se não deu (sem permissão ou sem suporte). */
export async function showSystemNotice(title: string, body: string, tag: string): Promise<boolean> {
  if (noticePermission() !== 'granted') return false;
  try {
    // no Android só o service worker consegue mostrar; no computador, o construtor serve de reserva
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, { body, tag, icon: '/icons/icon-192.png' });
      return true;
    }
  } catch {
    /* tenta o construtor */
  }
  try {
    new Notification(title, { body, tag });
    return true;
  } catch {
    return false;
  }
}
