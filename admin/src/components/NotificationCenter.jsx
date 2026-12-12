/* eslint-disable react/prop-types */
import React from 'react';
import { createPortal } from 'react-dom';
import { createNotificationCenter } from '../../../shared/NotificationCenter.js';
import '../../../shared/notifications.css';
const Center = createNotificationCenter(React, createPortal);
export default function NotificationCenter({ token, mode = 'bell', canCampaign = false }) {
  return <Center key={token || 'signed-out'} api={import.meta.env.VITE_BACKEND_URL} audience="admin" token={token} mode={mode} canCampaign={canCampaign} />;
}
