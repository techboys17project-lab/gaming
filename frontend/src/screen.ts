export function isFullscreen(): boolean {
  const doc = document as any;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function lockLandscape(): Promise<boolean> {
  try {
    const orient = screen.orientation as any;
    if (orient?.lock) {
      await orient.lock("landscape");
      return true;
    }
  } catch {
    // Unsupported (e.g. iOS Safari or desktop browsers) or requires fullscreen first.
  }
  return false;
}

export async function enterFullscreenLandscape(): Promise<boolean> {
  const el = document.documentElement as any;
  try {
    if (!isFullscreen()) {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: "hide" });
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
    await lockLandscape();
    return isFullscreen();
  } catch {
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  const doc = document as any;
  try {
    if (doc.fullscreenElement && doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Ignore errors when already exited.
  }
  try {
    (screen.orientation as any)?.unlock?.();
  } catch {
    // Unsupported.
  }
}

export async function toggleFullscreenLandscape(): Promise<boolean> {
  if (isFullscreen()) {
    await exitFullscreen();
    return false;
  }
  return enterFullscreenLandscape();
}
