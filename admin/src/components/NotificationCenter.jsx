/* eslint-disable react/prop-types */
import React from 'react';
import { createPortal } from 'react-dom';
import { createNotificationCenter } from '../../../shared/NotificationCenter.js';
import { createNotificationPermission } from '../../../shared/NotificationPermission.js';
import '../../../shared/notifications.css';
const Center = createNotificationCenter(React, createPortal);
const Permission = createNotificationPermission(React);
export function AutomaticNotificationPermission() { return <Permission audience="admin" />; }
export default function NotificationCenter({ token, mode = 'bell', canCampaign = false, onCountsChange }) {
  return <Center key={token || 'signed-out'} api={import.meta.env.VITE_BACKEND_URL} audience="admin" token={token} mode={mode} canCampaign={canCampaign} onCountsChange={onCountsChange} />;
}
