import { policyImageSource } from './policyImages.js';

export const BUSINESS_CONTACT = { email: 'Support@Febeul.com', whatsapp: 'https://wa.link/rkjhle', city: 'Delhi, India', hours: '10:00 AM to 6:30 PM, Monday–Saturday' };
export const POLICY_ROUTES = Object.freeze({ DataPrivacy: '/DataPrivacy', Faq: '/Faq', GiftWrapPolicy: '/GiftWrapPolicy', GrievanceRedressals: '/GrievanceRedressals', LuxePolicy: '/LuxePolicy', PaymentPolicy: '/PaymentPolicy', ReturnRefund: '/ReturnRefund', ReviewRating: '/ReviewRating', TermsConditions: '/TermsConditions' });
const text = value => typeof value === 'string' ? value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '';
export const policyPath = name => POLICY_ROUTES[name] || `/policy/${encodeURIComponent(name)}`;
export function publicDiscovery(input = {}) {
  const socialHosts = ['facebook.com', 'instagram.com', 'threads.com', 'threads.net', 'youtube.com', 'x.com', 'twitter.com', 'linkedin.com', 'pinterest.com', 'tiktok.com'];
  const links = Array.isArray(input.socialSettings?.links) ? input.socialSettings.links : (Array.isArray(input.sameAs) ? input.sameAs : []).map(url => ({ url }));
  const sameAs = links.filter(link => link && (link.showInFooter !== false || link.showInTopBar !== false)).flatMap(link => {
    try { const url = new URL(link.url); return url.protocol === 'https:' && !url.username && !url.password && socialHosts.some(host => url.hostname === host || url.hostname === `www.${host}`) ? [url.href] : []; } catch { return []; }
  });
  const policies = (Array.isArray(input.policies) ? input.policies : []).filter(policy => /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(policy.policyName || '') && Array.isArray(policy.content)).map(policy => ({
    policyName: policy.policyName, path: policyPath(policy.policyName), pageTitle: text(policy.pageTitle),
    ...(Number.isFinite(+new Date(policy.updatedAt)) ? { updatedAt: new Date(policy.updatedAt).toISOString() } : {}),
    content: policy.content.map(section => ({ title: text(section?.title), content: (Array.isArray(section?.content) ? section.content : []).flatMap(item => {
      if (['paragraph', 'subheading'].includes(item?.type) && text(item.text)) return [{ type: item.type, text: text(item.text) }];
      if (item?.type === 'list') { const items = (Array.isArray(item.items) ? item.items : [item.text]).map(text).filter(Boolean); return items.length ? [{ type: 'list', items }] : []; }
      if (item?.type === 'image' && policyImageSource(item.src)) return [{ type: 'image', src: policyImageSource(item.src), alt: text(item.alt), caption: text(item.caption) }];
      return [];
    }) })).filter(section => section.title || section.content.length),
  })).filter(policy => policy.pageTitle && policy.content.length);
  return { sameAs: [...new Set(sameAs)], policies, loaded: true };
}
export function policyForPath(path, discovery = {}) { return discovery.policies?.find(policy => policy.path === path); }
export function isPolicyPath(path) { return Object.values(POLICY_ROUTES).includes(path) || /^\/policy\/[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(path); }

export const BRAND_PAGES = {
  '/about': { title: 'About FEBEUL', description: 'Explore FEBEUL nightwear and lingerie, compare listed fabrics and sizes, and find the store’s contact and shopping information.', sections: [
    { title: 'Nightwear and lingerie you can compare', paragraphs: ['FEBEUL is an online nightwear and lingerie store serving shoppers in India. Browse the published collections and compare the listed fabric, composition, included pieces, sizes, current INR price and availability of each style.'] },
    { title: 'Choose using the details of your style', paragraphs: ['Fit and fabric details vary by product. Check the individual listing and size guide; ask support when a measurement or feature is not listed. The current return and payment policies explain the terms that apply to your purchase.'] },
  ] },
  '/contact': { title: 'Contact FEBEUL', description: 'Contact FEBEUL support for product details, sizing questions and shopping help. Find the store’s published contact channels and support hours.', sections: [
    { title: 'Shopping and product questions', paragraphs: ['Ask support about the published size information, fabric or included pieces of a style before ordering. For an existing order, sign in to use the authenticated support area so order details remain private.'] },
  ] },
};
