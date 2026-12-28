import React, { useState, useEffect } from "react";
import axios from "axios";
import useAuthStore from "../store/authStore";
import ResponsiveImage from './ResponsiveImage';

const SYSTEM_FONTS = ['Arial', 'Verdana', 'Times New Roman', 'Georgia', 'Courier New', 'system-ui'];

export default function InfoBar() {
  const { siteSettings } = useAuthStore();
  const [infoBar, setInfoBar] = useState({
    backgroundColor: "#F4B8BE",
    shippingTitle: "Free shipping",
    qrImage: "",
    qrTitle: "Scan & Shop",
    qrSubtitle: "Available on Amazon",
    returnTitle: "FREE RETURN",
    returnSubtitle: "3-Days free return",
    fontFamily: "",
    fontColor: "#000000"
  });

  const backendUrl = import.meta.env.VITE_BACKEND_URL;

  useEffect(() => {
    const fetchInfoBar = async () => {
      try {
        const response = await axios.get(`${backendUrl}/api/cms/info_bar`);
        if (response.data && response.data.content) {
          setInfoBar(prev => ({ ...prev, ...response.data.content }));
        }
      } catch (error) {
        console.error("Error fetching info bar content:", error);
      }
    };

    fetchInfoBar();
  }, [backendUrl]);

  useEffect(() => {
    const font = infoBar.fontFamily;
    if (!font || SYSTEM_FONTS.includes(font)) return;

    const linkId = 'google-font-info-bar';
    let link = document.getElementById(linkId);
    if (!link) {
      link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    link.href = `https://fonts.googleapis.com/css2?family=${font.replace(/\s+/g, '+')}:wght@400;600;700&display=swap`;
  }, [infoBar.fontFamily]);

  const textColor = infoBar.fontColor || '#000000';

  return (
    <div className="w-full" style={{ backgroundColor: infoBar.backgroundColor, color: textColor, fontFamily: infoBar.fontFamily || undefined }}>
      <div className="mx-auto flex max-w-[1440px] flex-nowrap items-center justify-between gap-4 overflow-x-auto px-4 py-3 sm:gap-6 sm:py-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex min-w-max items-center gap-3 whitespace-nowrap">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke={textColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 md:h-[26px] md:w-[26px]"
          >
            <path d="M1 3h15v13H1z"></path>
            <path d="M16 8h5l2 3v5h-7"></path>
            <circle cx="5.5" cy="16.5" r="2.5"></circle>
            <circle cx="18.5" cy="16.5" r="2.5"></circle>
          </svg>

          <div>
            <div className="text-sm font-semibold sm:text-base md:text-lg">
              {infoBar.shippingTitle}
            </div>
            <div className="text-xs sm:text-sm md:text-base">
              on orders over Rs.{siteSettings.shippingThreshold || 499}
            </div>
          </div>
        </div>

        <div className="h-8 w-px shrink-0" style={{ backgroundColor: textColor }} />

        <div className="flex min-w-max items-center gap-3 whitespace-nowrap">
          {infoBar.qrImage && infoBar.qrImage !== '/qramazon.jpeg' && <ResponsiveImage
            src={infoBar.qrImage}
            alt="QR Code"
            width={48} height={48} imageWidth={160} sizes="48px"
            className="h-10 w-10 shrink-0 object-contain sm:h-12 sm:w-12"
          />}

          <div>
            <div className="text-sm font-semibold sm:text-base md:text-lg">
              {infoBar.qrTitle}
            </div>
            <div className="text-xs sm:text-sm md:text-base">
              {infoBar.qrSubtitle}
            </div>
          </div>
        </div>

        <div className="h-8 w-px shrink-0" style={{ backgroundColor: textColor }} />

        <div className="flex min-w-max items-center gap-3 whitespace-nowrap">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke={textColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 md:h-[28px] md:w-[28px]"
          >
            <polyline points="1 4 1 10 7 10"></polyline>
            <path d="M3.51 15a9 9 0 1 0 .49-9.73L1 10"></path>
          </svg>

          <div>
            <div className="text-sm font-semibold sm:text-base md:text-lg">
              {infoBar.returnTitle}
            </div>
            <div className="text-xs sm:text-sm md:text-base">
              {infoBar.returnSubtitle}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
