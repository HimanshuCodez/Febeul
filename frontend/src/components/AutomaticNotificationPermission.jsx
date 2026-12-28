import React from 'react';
import { createNotificationPermission } from '../../../shared/NotificationPermission.js';

const Permission = createNotificationPermission(React);
export default function AutomaticNotificationPermission() { return <Permission audience="customer" />; }
