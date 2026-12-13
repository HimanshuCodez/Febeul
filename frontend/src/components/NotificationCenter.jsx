import React from 'react';
import { createPortal } from 'react-dom';
import { createNotificationCenter } from '../../../shared/NotificationCenter.js';
import { createNotificationPermission } from '../../../shared/NotificationPermission.js';
import useAuthStore from '../store/authStore';
import '../../../shared/notifications.css';
const Center = createNotificationCenter(React, createPortal);
const Permission = createNotificationPermission(React);
export function AutomaticNotificationPermission() { return <Permission audience="customer" />; }
export default function NotificationCenter({ mode = 'bell' }) {
  const token = useAuthStore(state => state.token);
  return <Center key={token || 'signed-out'} api={import.meta.env.VITE_BACKEND_URL} audience="customer" token={token} mode={mode} />;
}
