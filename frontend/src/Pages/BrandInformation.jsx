import { Link, useLocation } from 'react-router-dom';
import { BRAND_PAGES, BUSINESS_CONTACT } from '../../../shared/storefrontDiscovery.js';

export default function BrandInformation() {
  const { pathname } = useLocation(), page = BRAND_PAGES[pathname] || BRAND_PAGES['/about'];
  return <main className="mx-auto max-w-4xl space-y-6 px-5 py-12 text-gray-800">
    <nav aria-label="Breadcrumb" className="text-sm"><Link to="/" className="underline">FEBEUL</Link> / {page.title}</nav>
    <h1 className="text-3xl font-semibold">{page.title}</h1><p>{page.description}</p>
    {page.sections.map(section => <section key={section.title} className="space-y-3"><h2 className="text-xl font-semibold">{section.title}</h2>{section.paragraphs.map(paragraph => <p key={paragraph} className="leading-relaxed">{paragraph}</p>)}</section>)}
    <section className="space-y-3 rounded-xl border border-pink-100 bg-pink-50/50 p-6"><h2 className="text-xl font-semibold">Contact and shopping information</h2><p><a className="underline" href={`mailto:${BUSINESS_CONTACT.email}`}>{BUSINESS_CONTACT.email}</a></p><p><a className="underline" href={BUSINESS_CONTACT.whatsapp} target="_blank" rel="noreferrer">Chat with us on WhatsApp</a></p><p>{BUSINESS_CONTACT.city}</p><p>{BUSINESS_CONTACT.hours}</p><p><Link className="underline" to="/support">Sign in for order support</Link></p></section>
    <nav aria-label="Useful store information" className="flex flex-wrap gap-4">{[['/products', 'Shop collections'], ['/guides', 'Shopping guides'], ['/ReturnRefund', 'Returns and refunds'], ['/PaymentPolicy', 'Payment policy'], ['/about', 'About FEBEUL'], ['/contact', 'Contact FEBEUL']].map(([path, label]) => <Link className="underline" key={path} to={path}>{label}</Link>)}</nav>
  </main>;
}
