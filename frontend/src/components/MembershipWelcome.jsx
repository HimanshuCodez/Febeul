import { useEffect, useState } from "react";
import { motion as Motion } from "framer-motion";
import { ArrowUpRight, Crown, Gem, Gift, Headphones, Heart, Pause, Play, Sparkles, Tag, Truck, X, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import "./MembershipWelcome.css";
import { luxePopupFontUrl, luxePopupStyle, resolveLuxePopup } from '../../../shared/luxePopup.js';

// Lingerie runway GIF by fashgif. Keep the still for reduced motion and playback controls.
// Source: https://giphy.com/gifs/fashgif-fashion-pink-fashgif-Z3qghaoYwEbvi
const benefitIcons = { Crown, Gem, Gift, Headphones, Heart, Sparkles, Tag, Truck, Zap };
const sparklePositions = [
  ["12%", "24%"], ["82%", "16%"], ["74%", "62%"],
  ["19%", "70%"], ["55%", "12%"], ["89%", "82%"],
];

const MembershipWelcome = ({
  titleId, user, isLuxeMember, isAuthenticated,
  membershipPrice, reduceMotion, onClose, onJoin, content,
}) => {
  const [paused, setPaused] = useState(false);
  const [failedImage, setFailedImage] = useState('');
  const motionStopped = reduceMotion || paused;
  const settings = resolveLuxePopup(content);
  const imageSource = motionStopped ? settings.stillImage : settings.image;
  const fontUrl = luxePopupFontUrl(settings);
  useEffect(() => {
    if (!fontUrl) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = fontUrl;
    document.head.appendChild(link);
    return () => link.remove();
  }, [fontUrl]);

  return (
    <div className="luxe-welcome" style={luxePopupStyle(settings)} data-motion={motionStopped ? "paused" : "playing"}>
      <button
        type="button"
        autoFocus
        aria-label="Close membership popup"
        onClick={onClose}
        className="luxe-close absolute right-2 top-2 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-white/80 bg-white/85 text-[#77324f] shadow-sm backdrop-blur-md transition hover:bg-white hover:text-pink-600 md:right-3 md:top-3"
      >
        <X size={20} strokeWidth={1.6} />
      </button>

      <div className="luxe-hero">
        <div className="luxe-hero-halo" aria-hidden="true" />
        <div className="luxe-sparkles" aria-hidden="true">
          {sparklePositions.map(([left, top], index) => (
            <Sparkles key={index} style={{ left, top, animationDelay: `${index * 0.6}s` }} />
          ))}
        </div>
        <div className="luxe-wordmark">
          <span>{settings.brandName}</span>
          <span>{settings.brandTagline}</span>
        </div>

        <div className="luxe-artwork" aria-hidden="true">
          {!imageSource || failedImage === imageSource ? (
            <Heart className="h-24 w-24 text-pink-500" strokeWidth={1} />
          ) : (
            <img
              src={imageSource}
              alt=""
              width="319"
              height="480"
              decoding="async"
              onError={() => setFailedImage(imageSource)}
            />
          )}
        </div>

        <div className="luxe-hero-caption">
          <p>{settings.artTitle}<br /> <em>{settings.artEmphasis}</em></p>
          <span>{settings.artDescription}</span>
        </div>
        {!reduceMotion && (
          <button
            type="button"
            className="luxe-playback"
            aria-label={paused ? "Play animations" : "Pause animations"}
            onClick={() => setPaused(value => !value)}
          >
            {paused ? <Play size={13} /> : <Pause size={13} />}
          </button>
        )}
      </div>

      <div className="luxe-details">
        <span className="luxe-invitation">
          {isLuxeMember ? <Crown size={13} /> : <Gem size={13} />}
          {isLuxeMember ? settings.memberInvitation : settings.invitation}
        </span>
        <h2 id={titleId} className="luxe-title">
          <span>{isLuxeMember ? settings.memberTitle : settings.title}</span>
          <em>{isLuxeMember ? settings.memberTitleEmphasis : settings.titleEmphasis}</em>
        </h2>
        <p className="luxe-description">
          {isLuxeMember
            ? settings.memberDescription : settings.description}
        </p>

        {isLuxeMember && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <Crown size={24} className="shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user?.name || "VIP Shopper"}</p>
              <p className="text-[11px]">{settings.activeMemberLabel}</p>
            </div>
          </div>
        )}

        <div className="mb-3 flex items-center gap-2">
          <span className="luxe-divider h-px flex-1" />
          <p className="luxe-benefits-heading text-[9px] font-bold uppercase tracking-[0.2em]">{settings.benefitsHeading}</p>
          <span className="luxe-divider h-px flex-1" />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {settings.benefits.map((benefit, index) => {
            const Icon = benefitIcons[benefit.icon];
            return (
              <Motion.div
                key={index}
                initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.3, delay: reduceMotion ? 0 : 0.1 + index * 0.05 }}
                className="luxe-perk"
              >
                <span style={{ backgroundColor: benefit.color }} className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl text-white shadow-sm">
                  {benefit.image ? <img src={benefit.image} alt="" className="h-full w-full object-contain" /> : <Icon size={16} strokeWidth={1.7} />}
                </span>
                <div className="min-w-0">
                  <p className="luxe-perk-title font-bold leading-tight">{benefit.title}</p>
                  <p className="luxe-perk-description mt-1 leading-snug">{benefit.description}</p>
                </div>
              </Motion.div>
            );
          })}
        </div>
      </div>

      <div className="luxe-actions">
        <button type="button" onClick={onJoin} className="luxe-join">
          {isLuxeMember ? <Crown size={18} /> : <Sparkles size={18} />}
          <span>{isLuxeMember ? settings.memberButtonLabel : <>{settings.joinLabel} <span className="font-normal opacity-80">&middot;</span> ₹{membershipPrice}<span className="text-xs font-normal opacity-90">{settings.priceSuffix}</span></>}</span>
          <ArrowUpRight size={19} />
        </button>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4">
          <button type="button" onClick={onClose} className="luxe-dismiss min-h-11 text-[11px] font-medium transition">
            {settings.dismissLabel}
          </button>
          {!isAuthenticated && (
            <Link to="/auth" onClick={onClose} className="luxe-signin inline-flex min-h-11 items-center text-[11px] font-semibold underline underline-offset-4">
              {settings.signInLabel}
            </Link>
          )}
        </div>
        <p className="luxe-footer flex items-center justify-center gap-1.5 text-[8px] font-semibold uppercase tracking-[0.22em]">
          <Heart size={10} /> {settings.footerText}
        </p>
      </div>
    </div>
  );
};

export default MembershipWelcome;
