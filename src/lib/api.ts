// Security: CSRF token is held strictly in JS memory, never in localStorage or sessionStorage.
let memoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  memoryCsrfToken = token;
}

export class ApiError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'MeridianEMS');
  if (memoryCsrfToken) {
    headers.set('X-CSRF-Token', memoryCsrfToken);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const body = await res.json();
        if (body?.error) errMsg = String(body.error);
      } catch {
        // fallback to status message
      }
    }
    throw new ApiError(res.status, errMsg);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadProtectedFile(url: string, fallbackName: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'MeridianEMS');
  if (memoryCsrfToken) headers.set('X-CSRF-Token', memoryCsrfToken);
  const res = await fetch(url, { headers, credentials: 'include' });
  if (!res.ok) {
    let msg = 'Download failed';
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const match = /filename="?([^"]+)"?/.exec(cd);
  const filename = match?.[1] || fallbackName;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
}

/** Chat-specific helpers (reuse memoryCsrfToken + credentials: 'include'). */
export async function chatFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'MeridianEMS');
  if (memoryCsrfToken) headers.set('X-CSRF-Token', memoryCsrfToken);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const body = await res.json();
        if (body?.error) errMsg = String(body.error);
      } catch {
        // fallback to status message
      }
    }
    throw new ApiError(res.status, errMsg);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export interface UploadedFile {
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string | null;
}

export async function uploadChatFile(file: File): Promise<UploadedFile> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/api/chat/upload', {
    method: 'POST',
    headers: {
      'X-Requested-With': 'MeridianEMS',
      ...(memoryCsrfToken ? { 'X-CSRF-Token': memoryCsrfToken } : {}),
    },
    credentials: 'include',
    body: formData,
  });
  if (!res.ok) {
    let msg = 'Upload failed';
    try {
      const body = await res.json();
      if (body?.error) msg = String(body.error);
    } catch {
      // ignore
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as UploadedFile;
}

export function openChatFilePreview(fileUrl: string, fileName: string): void {
  // PDFs and images open inline in a new tab; other files download directly
  const resHeaders = new Headers();
  resHeaders.set('X-Requested-With', 'MeridianEMS');
  if (memoryCsrfToken) resHeaders.set('X-CSRF-Token', memoryCsrfToken);

  fetch(fileUrl, { headers: resHeaders, credentials: 'include' }).then((res) => {
    const cd = res.headers.get('content-disposition') || '';
    const isInline = cd.includes('inline');
    if (isInline) {
      const win = window.open(fileUrl, '_blank');
      if (!win) {
        // fallback: force download if popup blocked
        downloadProtectedFile(fileUrl, fileName);
      }
    } else {
      void downloadProtectedFile(fileUrl, fileName);
    }
  });
}
