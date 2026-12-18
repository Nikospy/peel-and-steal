import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "arrowRight"
  | "back"
  | "bolt"
  | "check"
  | "chevronRight"
  | "close"
  | "copy"
  | "crown"
  | "download"
  | "edit"
  | "gift"
  | "plus"
  | "qr"
  | "share"
  | "star"
  | "tv"
  | "volume"
  | "volumeOff";

/* One family: a single 2.2 stroke, round caps and joins, on a 24 grid. */
const PATHS: Record<IconName, ReactNode> = {
  arrowRight: (
    <>
      <path d="M9.5 5.5 16 12l-6.5 6.5" />
      <path d="M15.5 12H4" />
    </>
  ),
  back: (
    <>
      <path d="M14.5 5.5 8 12l6.5 6.5" />
      <path d="M8.5 12H20" />
    </>
  ),
  bolt: <path d="M13.5 3 6 13.5h5L10.5 21 18 10.5h-5L13.5 3z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  chevronRight: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  close: (
    <>
      <path d="M6.5 6.5l11 11" />
      <path d="M17.5 6.5l-11 11" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
      <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" />
    </>
  ),
  crown: <path d="M4 18 2.8 7.6l4.9 3.4L12 5l4.3 6 4.9-3.4L20 18H4z" />,
  download: (
    <>
      <path d="M12 4v10.5" />
      <path d="M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  edit: (
    <>
      <path d="M4.5 19.5l.9-4.2L16 4.7a2.1 2.1 0 0 1 3 0l.3.3a2.1 2.1 0 0 1 0 3L8.7 18.6l-4.2.9z" />
      <path d="M14.2 6.5l3.3 3.3" />
    </>
  ),
  gift: (
    <>
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M4 10h16M12 6.5V20" />
      <path d="M12 6.5c-1.2 0-4.2.3-4.2-2a1.9 1.9 0 0 1 1.9-2c1.8 0 2.3 2.6 2.3 4z" />
      <path d="M12 6.5c1.2 0 4.2.3 4.2-2a1.9 1.9 0 0 0-1.9-2c-1.8 0-2.3 2.6-2.3 4z" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  qr: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h3v3h-3zM20 17v3h-3" />
    </>
  ),
  share: (
    <>
      <circle cx="6.5" cy="12" r="2.6" />
      <circle cx="17" cy="5.8" r="2.6" />
      <circle cx="17" cy="18.2" r="2.6" />
      <path d="M8.9 10.7l5.7-3.5M8.9 13.3l5.7 3.5" />
    </>
  ),
  star: (
    <path d="M12 3.6l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8L12 3.6z" />
  ),
  tv: (
    <>
      <rect x="3" y="5" width="18" height="12.5" rx="2.5" />
      <path d="M8.5 21h7" />
    </>
  ),
  volume: (
    <>
      <path d="M4 9.5h3.2L12 5.8v12.4L7.2 14.5H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z" />
      <path d="M15.3 9.3a3.8 3.8 0 0 1 0 5.4" />
      <path d="M17.8 7a7.2 7.2 0 0 1 0 10" />
    </>
  ),
  volumeOff: (
    <>
      <path d="M4 9.5h3.2L12 5.8v12.4L7.2 14.5H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z" />
      <path d="M15.5 9.5l5 5" />
      <path d="M20.5 9.5l-5 5" />
    </>
  ),
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 20, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
