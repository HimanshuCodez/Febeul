/* eslint-disable react/prop-types */
import { useState } from 'react';
import { ArrowUpRight, Crown, Gem, Gift, Headphones, Heart, Pause, Play, Sparkles, Tag, Truck, Zap } from 'lucide-react';
import { luxePopupStyle, resolveLuxePopup } from '../../../shared/luxePopup.js';
import '../../../frontend/src/components/MembershipWelcome.css';

const icons = { Crown, Gem, Gift, Headphones, Heart, Sparkles, Tag, Truck, Zap };

export default function LuxePopupPreview({ content, membershipPrice, member, reduceMotion }) {
  const [paused, setPaused] = useState(false);
  const [failedImage, setFailedImage] = useState('');
  const settings = resolveLuxePopup(content);
  const stopped = paused || reduceMotion;
  const image = stopped ? settings.stillImage : settings.image;
  return <section aria-label="Luxe popup live preview" className="overflow-hidden rounded-[28px] border border-slate-200 shadow-lg">
    <div className="luxe-welcome" style={luxePopupStyle(settings)} data-motion={stopped ? 'paused' : 'playing'}>
      <div className="luxe-hero">
        <div className="luxe-hero-halo" aria-hidden="true" />
        <div className="luxe-wordmark"><span>{settings.brandName}</span><span>{settings.brandTagline}</span></div>
        <div className="luxe-artwork" aria-hidden="true">
          {!image || failedImage === image ? <Heart size={80} /> : <img src={image} alt="" onError={() => setFailedImage(image)} />}
        </div>
        <div className="luxe-hero-caption"><p>{settings.artTitle}<br /><em>{settings.artEmphasis}</em></p><span>{settings.artDescription}</span></div>
        {!reduceMotion && <button type="button" className="luxe-playback" aria-label={paused ? 'Play preview animation' : 'Pause preview animation'} onClick={() => setPaused(value => !value)}>{paused ? <Play size={13} /> : <Pause size={13} />}</button>}
      </div>
      <div className="luxe-details">
        <span className="luxe-invitation"><Gem size={13} />{member ? settings.memberInvitation : settings.invitation}</span>
        <h2 className="luxe-title"><span>{member ? settings.memberTitle : settings.title}</span><em>{member ? settings.memberTitleEmphasis : settings.titleEmphasis}</em></h2>
        <p className="luxe-description">{member ? settings.memberDescription : settings.description}</p>
        {member && <p className="mb-4 text-sm">{settings.activeMemberLabel}</p>}
        <div className="mb-3 flex items-center gap-2"><span className="luxe-divider h-px flex-1" /><p className="luxe-benefits-heading text-[9px] font-bold uppercase tracking-[0.2em]">{settings.benefitsHeading}</p><span className="luxe-divider h-px flex-1" /></div>
        <div className="grid grid-cols-2 gap-2.5">{settings.benefits.map((benefit, index) => {
          const Icon = icons[benefit.icon];
          return <div key={index} className="luxe-perk"><span style={{ backgroundColor: benefit.color }} className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl text-white shadow-sm">{benefit.image ? <img src={benefit.image} alt="" className="h-full w-full object-contain" /> : <Icon size={16} />}</span><div className="min-w-0"><p className="luxe-perk-title font-bold leading-tight">{benefit.title}</p><p className="luxe-perk-description mt-1 leading-snug">{benefit.description}</p></div></div>;
        })}</div>
      </div>
      <div className="luxe-actions">
        <button type="button" className="luxe-join"><Sparkles size={18} /><span>{member ? settings.memberButtonLabel : <>{settings.joinLabel} · ₹{membershipPrice}<span className="text-xs font-normal">{settings.priceSuffix}</span></>}</span><ArrowUpRight size={19} /></button>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4"><button type="button" className="luxe-dismiss min-h-11 text-[11px]">{settings.dismissLabel}</button>{!member && <span className="luxe-signin text-[11px] underline">{settings.signInLabel}</span>}</div>
        <p className="luxe-footer flex items-center justify-center gap-1.5 text-[8px] uppercase tracking-[0.22em]"><Heart size={10} />{settings.footerText}</p>
      </div>
    </div>
  </section>;
}
