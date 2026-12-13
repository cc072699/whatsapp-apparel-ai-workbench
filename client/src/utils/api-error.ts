import axios from 'axios';
export function isTransientNetworkError(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response;
}
export const retryTransientQuery = (failureCount: number, error: Error): boolean =>
  isTransientNetworkError(error) && failureCount < 2;
export function apiErrorText(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      { message?: unknown; error?: { message?: unknown } } | undefined;
    const message = data?.error?.message || data?.message;
    if (typeof message === 'string') return message;
    return '请求未完成，请检查连接或稍后重试';
  }
  return error instanceof Error ? error.message : '操作未完成，请重试';
}
