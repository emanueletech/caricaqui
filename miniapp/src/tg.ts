// The parts of the Telegram Mini App API used here (https://core.telegram.org/bots/webapps).
interface LocationData {
  latitude: number;
  longitude: number;
}

export interface WebApp {
  initData: string;
  colorScheme: 'light' | 'dark';
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  isVersionAtLeast(v: string): boolean;
  openLink(url: string): void;
  sendData(data: string): void;
  showAlert(message: string): void;
  openInvoice?(url: string, cb?: (status: 'paid' | 'cancelled' | 'failed' | 'pending') => void): void;
  onEvent(event: 'themeChanged' | 'deviceOrientationChanged' | 'fullscreenChanged' | 'fullscreenFailed', cb: () => void): void;
  platform: string;
  isFullscreen?: boolean;
  requestFullscreen?(): void;
  /** Bot API 8.0; angles in radians. */
  DeviceOrientation?: {
    alpha: number;
    beta: number;
    gamma: number;
    start(params: { refresh_rate?: number; need_absolute?: boolean }, cb?: (started: boolean) => void): void;
    stop(cb?: (stopped: boolean) => void): void;
  };
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: {
    notificationOccurred(type: 'success' | 'error' | 'warning'): void;
    selectionChanged(): void;
    impactOccurred?(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
  };
  LocationManager?: {
    isInited: boolean;
    isLocationAvailable: boolean;
    init(cb?: () => void): void;
    getLocation(cb: (data: LocationData | null) => void): void;
    openSettings(): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp: WebApp };
  }
}

export const tg = window.Telegram!.WebApp;

/** Telegram's own location permission when available (Bot API 8.0), else the browser's. */
export function locate(): Promise<[number, number] | null> {
  const lm = tg.LocationManager;
  if (lm && tg.isVersionAtLeast('8.0')) {
    return new Promise<[number, number] | null>((resolve) => {
      // A client that never answers init (outside Telegram, old apps) falls back to the browser.
      const timer = setTimeout(() => resolve(browserLocation()), 5_000);
      const get = () => {
        clearTimeout(timer);
        if (lm.isLocationAvailable) lm.getLocation((d) => resolve(d ? [d.latitude, d.longitude] : null));
        else resolve(browserLocation());
      };
      if (lm.isInited) get();
      else lm.init(get);
    });
  }
  return browserLocation();
}

function browserLocation(): Promise<[number, number] | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.latitude, p.coords.longitude]),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    ),
  );
}
