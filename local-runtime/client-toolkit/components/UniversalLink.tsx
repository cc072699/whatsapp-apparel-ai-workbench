import React from 'react';

export const UniversalLink: React.FC<
  React.AnchorHTMLAttributes<HTMLAnchorElement> & { url?: string; to?: string }
> = ({ url, to, href, children, ...rest }) => {
  const finalHref = href || url || to || '#';
  return (
    <a href={finalHref} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
    </a>
  );
};
