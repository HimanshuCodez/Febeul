/* eslint-disable react/prop-types -- Ticket counts are supplied by the admin shell. */
import UnreadCountBadge from './UnreadCountBadge';

const UnreadTicketBadge = ({ count, className = '' }) => <UnreadCountBadge count={count} className={className} label="unread customer messages" />;

export default UnreadTicketBadge;
