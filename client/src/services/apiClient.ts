import { ApiException } from '../types/api.js';

const BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1').replace(/\/$/, '');

let inMemoryCsrfToken: string | null = null;

export function setApiCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(^|;\\s*)(${name})=([^;]*)`));
  return match ? decodeURIComponent(match[3]) : null;
}

export function uploadMultipart<T>(path:string,body:FormData,signal:AbortSignal,onProgress:(ratio:number)=>void){
 return new Promise<T>((resolve,reject)=>{
  const xhr=new XMLHttpRequest();
  const abort=()=>xhr.abort();
  signal.throwIfAborted();
  xhr.open('POST',BASE_URL+path);
  xhr.withCredentials=true;
  xhr.responseType='json';
  xhr.timeout=180000;
  xhr.setRequestHeader('X-CSRF-Token',inMemoryCsrfToken||getCookie('apnavault_csrf')||'');
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(e.loaded/e.total)};
  xhr.upload.onload=()=>onProgress(1);
  xhr.onload=()=>{
    const err=xhr.response?.error;
    if(xhr.status>=200&&xhr.status<300&&xhr.response?.success)resolve(xhr.response.data);
    else reject(new ApiException(err?.message||'Upload failed',xhr.status,err?.code,err?.details));
  };
  xhr.ontimeout=xhr.onerror=()=>reject(new Error('Connection lost. Retry to check the saved result.'));
  xhr.onabort=()=>reject(new DOMException('Cancelled','AbortError'));
  signal.addEventListener('abort',abort,{once:true});
  xhr.onloadend=()=>signal.removeEventListener('abort',abort);
  xhr.send(body);
 });
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
}

async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { params, headers, ...customConfig } = options;

  let url = `${BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  if (params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    });
    const queryString = searchParams.toString();
    if (queryString) {
      url += (url.includes('?') ? '&' : '?') + queryString;
    }
  }

  // Check for CSRF token from memory or cookie
  const csrfToken = inMemoryCsrfToken || getCookie('apnavault_csrf');

  const defaultHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(customConfig.body && !(customConfig.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(customConfig.method || 'GET')
      ? { 'X-CSRF-Token': csrfToken }
      : {}),
    ...(headers as Record<string, string>),
  };

  try {
    const response = await fetch(url, {
      ...customConfig,
      headers: defaultHeaders,
      credentials: 'include',
    });

    // Check for HTTP errors
    if (!response.ok) {
      let errorMessage = `HTTP Error ${response.status}: ${response.statusText}`;
      let errorCode: string | undefined;
      let errorDetails: unknown;

      try {
        const errorData = await response.json();
        if (errorData?.error?.message) {
          errorMessage = errorData.error.message;
        } else if (errorData?.message) {
          errorMessage = errorData.message;
        }
        errorCode = errorData?.error?.code || errorData?.code;
        errorDetails = errorData?.error?.details || errorData?.details;
      } catch {
        // Response was not JSON
      }

      throw new ApiException(errorMessage, response.status, errorCode, errorDetails);
    }

    // For 204 No Content
    if (response.status === 204) {
      return {} as T;
    }

    const data = await response.json();
    return data as T;
  } catch (err: unknown) {
    if (err instanceof ApiException) {
      throw err;
    }

    // Network error or fetch abort
    const message = err instanceof Error ? err.message : 'Network request failed';
    throw new ApiException(
      `Unable to connect to ApnaVault server (${message}). Please verify the backend is running.`,
      0,
      'NETWORK_ERROR'
    );
  }
}

export const apiClient = {
  get: <T>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: 'GET' }),

  post: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),

  put: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),

  patch: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),

  delete: <T>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: 'DELETE' }),

  getBaseUrl: () => BASE_URL,
  setCsrfToken: setApiCsrfToken,
};
