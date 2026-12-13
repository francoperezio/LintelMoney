// Íconos rellenos de la barra (24 × 24). Mismo set que el demo de referencia.
import type { SVGProps } from "react";

const LINTEL_ISO = (
  <g transform="translate(12 12) scale(.0235) translate(153.6 -139.6)">
    <path d="M-491.833 -90A500 500 0 0 1 0 -500L282.843 -500A300 300 0 0 1 0 -300A300 300 0 0 0 -286.182 -90Z" />
    <path d="M-590 210A500 500 0 0 1 -39 -62A500 500 0 0 1 -590 210Z" />
    <path d="M-25 210A450 450 0 0 1 125 -286A300 300 0 0 1 -25 210Z" />
  </g>
);

const PATHS = {
  user: <path d="M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM3 21c0-4.6 4-7.5 9-7.5s9 2.9 9 7.5z" />,
  provider: <path d="M12 1.5 2 6.5v2.5h20V6.5zM4 11h3.2v7H4zm6.4 0h3.2v7h-3.2zM16.8 11H20v7h-3.2zM2 19.5h20V22H2z" />,
  issuer: <path fillRule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 5-5 5 5 5 5-5z" />,
  admin: LINTEL_ISO,
  phone: <path fillRule="evenodd" d="M7.5 1h9A2.5 2.5 0 0 1 19 3.5v17a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 20.5v-17A2.5 2.5 0 0 1 7.5 1zM10 19.2v1.6h4v-1.6z" />,
  desktop: <path d="M4.5 3.5h15A1.5 1.5 0 0 1 21 5v10H3V5a1.5 1.5 0 0 1 1.5-1.5zM1 16.5h22v.5a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 1 17z" />,
  wallet: <path fillRule="evenodd" d="M4.5 3h13A2.5 2.5 0 0 1 20 5.5V7H5.5a1 1 0 0 0 0 2H20.5A1.5 1.5 0 0 1 22 10.5v8a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18.5v-13A2.5 2.5 0 0 1 4.5 3zM17 13a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z" />,
  globe: <path fillRule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1.6 2.2A8 8 0 0 0 4.1 11h3.9c.1-2.6.9-5 2.4-6.8zm3.2 0c1.5 1.8 2.3 4.2 2.4 6.8h3.9a8 8 0 0 0-6.3-6.8zM10 11h4c-.1-2.3-.8-4.4-2-5.9-1.2 1.5-1.9 3.6-2 5.9zm-5.9 2a8 8 0 0 0 6.3 6.8C8.9 18 8.1 15.6 8 13zm5.9 0c.1 2.3.8 4.4 2 5.9 1.2-1.5 1.9-3.6 2-5.9zm6 0c-.1 2.6-.9 5-2.4 6.8a8 8 0 0 0 6.3-6.8z" />,
  guide: <path fillRule="evenodd" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 13.4a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM12 6c-2.1 0-3.6 1.3-3.6 3.3h2.1c0-.8.6-1.4 1.5-1.4s1.5.5 1.5 1.2c0 1.5-2.6 1.6-2.6 4.1h2.1c0-1.7 2.6-2 2.6-4.2C15.6 7.2 14.1 6 12 6z" />,
  check: <path d="M9.5 16.2 5.3 12a1 1 0 1 0-1.4 1.4l4.9 4.9a1 1 0 0 0 1.4 0l10-10a1 1 0 1 0-1.4-1.4z" />,
  link: <path d="M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14zM5 5h6v2H6v11h11v-5h2v7H4V5z" />,
  chevron: <path d="M5.3 8.3a1 1 0 0 1 1.4 0L12 13.6l5.3-5.3a1 1 0 1 1 1.4 1.4l-6 6a1 1 0 0 1-1.4 0l-6-6a1 1 0 0 1 0-1.4z" />,
  arrow: <path d="M13.3 5.3a1 1 0 0 1 1.4 0l6 6a1 1 0 0 1 0 1.4l-6 6a1 1 0 1 1-1.4-1.4l4.3-4.3H4a1 1 0 1 1 0-2h13.6l-4.3-4.3a1 1 0 0 1 0-1.4z" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, ...rest }: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...rest}>
      {PATHS[name]}
    </svg>
  );
}

/** Símbolo de Lintel solo, para la bienvenida de la guía. */
export function LintelIso(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="-607.457 -517.457 907.757 755.198" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M-491.833 -90A500 500 0 0 1 0 -500L282.843 -500A300 300 0 0 1 0 -300A300 300 0 0 0 -286.182 -90Z" />
      <path d="M-590 210A500 500 0 0 1 -39 -62A500 500 0 0 1 -590 210Z" />
      <path d="M-25 210A450 450 0 0 1 125 -286A300 300 0 0 1 -25 210Z" />
    </svg>
  );
}
