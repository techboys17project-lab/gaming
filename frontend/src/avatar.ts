const KEY = "warzone_avatar_v1";

export function loadAvatar(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveAvatar(dataUrl: string | null) {
  try {
    if (dataUrl) localStorage.setItem(KEY, dataUrl);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage quota exceeded or unavailable */
  }
}

// Resizes & center-crops any uploaded photo to a crisp 512x640 tactical portrait JPEG data URL.
export function processAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const tw = 512;
        const th = 640;
        const canvas = document.createElement("canvas");
        canvas.width = tw;
        canvas.height = th;
        const g = canvas.getContext("2d");
        if (!g) return reject(new Error("Canvas unavailable"));

        // Cover-crop centered slightly toward the top so faces stay framed cleanly.
        const srcRatio = img.width / img.height;
        const dstRatio = tw / th;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (srcRatio > dstRatio) {
          sw = img.height * dstRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / dstRatio;
          sy = Math.max(0, (img.height - sh) * 0.25);
        }
        g.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
