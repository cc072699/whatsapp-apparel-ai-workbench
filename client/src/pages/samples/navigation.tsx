import React, { createContext, useContext } from 'react';
import { UniversalLink } from '@lark-apaas/client-toolkit/components/UniversalLink';

export const SampleNavigation = createContext({ path: '/', navigate: (_path: string) => {} });
export const useNavigate = () => useContext(SampleNavigation).navigate;
export function useParams<T extends { id?: string }>() {
  const { path } = useContext(SampleNavigation);
  return { id: path.split('?')[0].split('/')[2] } as T;
}
export function useSearchParams(): [URLSearchParams] {
  return [new URLSearchParams(useContext(SampleNavigation).path.split('?')[1] || '')];
}
export const Link = React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }>(
  function SampleLink({ to, onClick, ...props }, ref) {
    const navigate = useNavigate();
    return <UniversalLink {...props} ref={ref} to="#" onClick={event => { event.preventDefault(); onClick?.(event); navigate(to); }} />;
  },
);
