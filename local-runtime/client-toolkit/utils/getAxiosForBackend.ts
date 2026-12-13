import axios from 'axios';

export const axiosForBackend = axios.create({
  baseURL: '',
  withCredentials: true,
});

export function getAxiosForBackend() {
  return axiosForBackend;
}
