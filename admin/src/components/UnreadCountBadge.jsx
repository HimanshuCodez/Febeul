/* eslint-disable react/prop-types -- Counts and labels are supplied by the sidebar and ticket components. */
const UnreadCountBadge = ({ count, label = 'unread updates', className = '' }) => count > 0 ? (
  <span
    aria-label={`${count} ${label}`}
    className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-pink-500 px-1.5 text-[12px] font-semibold leading-none text-white ${className}`}
  >
    {count}
  </span>
) : null;

export default UnreadCountBadge;
