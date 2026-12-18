import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Phone, MessageCircle, Mail, ShieldCheck, FileText, Truck } from 'lucide-react';
import { POLICY_DOCUMENTS, POLICY_LIST, PolicySlug } from '../../constants/policies';
import { CONTACT, buildShippingWhatsAppUrl } from '../../constants/store';

interface PolicyPageProps {
  slug: PolicySlug;
}

export const PolicyPage: React.FC<PolicyPageProps> = ({ slug }) => {
  const policy = POLICY_DOCUMENTS[slug];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8 animate-page-enter">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="text-xs text-[#161F33]/65 flex items-center gap-2">
        <Link to="/" className="hover:text-[#3A1042] transition-colors">
          Home
        </Link>
        <span>/</span>
        <span className="text-[#3A1042] font-semibold">{policy.title}</span>
      </nav>

      {/* Policy Card */}
      <article className="bg-white border-2 border-[#D8B572]/60 rounded-3xl shadow-md overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#3A1042] via-[#D8B572] to-[#8C2D56]" />

        <header className="px-6 py-7 sm:px-10 sm:py-9 bg-gradient-to-r from-[#200626] via-[#3A1042] to-[#1A051E] text-white border-b border-[#D8B572]/50 space-y-2">
          <div className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] font-bold tracking-[0.22em] uppercase text-[#F7E3B5]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D8B572]" />
            <span>Rang e Rosh • {policy.category}</span>
          </div>
          <h1 className="font-serif-editorial text-3xl sm:text-5xl font-bold text-white leading-tight">
            {policy.title}
          </h1>
          <p className="text-xs sm:text-sm text-[#FAF6F0]/80 max-w-2xl leading-relaxed">
            {policy.summary}
          </p>
        </header>

        <div className="p-6 sm:p-10 space-y-4">
          {policy.points.map((point, idx) => (
            <div
              key={idx}
              className="p-4 sm:p-5 rounded-2xl bg-[#FAF6F0] border border-[#E5D9C5] flex items-start gap-3.5"
            >
              <span className="w-7 h-7 rounded-full bg-[#3A1042] text-[#F7E3B5] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {idx + 1}
              </span>
              <p className="text-xs sm:text-sm text-[#161F33]/85 leading-relaxed">{point}</p>
            </div>
          ))}

          {/* Official Contact Strip */}
          <div className="mt-6 pt-6 border-t border-[#E5D9C5] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <a
              href={CONTACT.callTelHref}
              className="flex items-center gap-2.5 p-3.5 rounded-xl bg-white border border-[#E5D9C5] hover:border-[#3A1042] transition-colors"
            >
              <Phone className="w-4 h-4 text-[#B8862D] shrink-0" />
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-[#161F33]/60">
                  General Inquiries
                </span>
                <strong className="text-[#161F33]">{CONTACT.callDisplay}</strong>
              </div>
            </a>

            <a
              href={CONTACT.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 p-3.5 rounded-xl bg-white border border-[#E5D9C5] hover:border-[#2E6F73] transition-colors"
            >
              <MessageCircle className="w-4 h-4 text-[#25D366] shrink-0" />
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-[#161F33]/60">
                  Official WhatsApp
                </span>
                <strong className="text-[#161F33]">{CONTACT.whatsappDisplay}</strong>
              </div>
            </a>

            <a
              href={buildShippingWhatsAppUrl(
                'Assalam-o-Alaikum Rang e Rosh! I would like to track my order or inquire about shipping.'
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 p-3.5 rounded-xl bg-white border border-[#E5D9C5] hover:border-[#3A1042] transition-colors"
            >
              <Truck className="w-4 h-4 text-[#3A1042] shrink-0" />
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-[#161F33]/60">
                  Shipping &amp; Order Tracking
                </span>
                <strong className="text-[#161F33]">{CONTACT.shippingDisplay}</strong>
              </div>
            </a>

            <a
              href={CONTACT.emailHref}
              className="flex items-center gap-2.5 p-3.5 rounded-xl bg-white border border-[#E5D9C5] hover:border-[#3A1042] transition-colors"
            >
              <Mail className="w-4 h-4 text-[#8C2D56] shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] uppercase tracking-wider text-[#161F33]/60">
                  Official Email
                </span>
                <strong className="text-[#161F33] break-all">{CONTACT.email}</strong>
              </div>
            </a>
          </div>
        </div>
      </article>

      {/* Related Company Policies Navigation */}
      <nav
        aria-label="Company Policies"
        className="bg-white border border-[#E5D9C5] rounded-2xl p-5 sm:p-6 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#3A1042]">
          <FileText className="w-4 h-4 text-[#B8862D]" />
          <span>All Store Policies</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {POLICY_LIST.map((item) => {
            const isCurrent = item.slug === slug;
            return (
              <Link
                key={item.slug}
                to={item.path}
                aria-current={isCurrent ? 'page' : undefined}
                className={`px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
                  isCurrent
                    ? 'bg-[#3A1042] text-[#FAF6F0] border-[#3A1042]'
                    : 'bg-[#FAF6F0] text-[#161F33] border-[#E5D9C5] hover:border-[#3A1042] hover:text-[#3A1042]'
                }`}
              >
                {item.title}
              </Link>
            );
          })}
        </div>
      </nav>

      <div>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#3A1042] hover:text-[#8C2D56]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to collection</span>
        </Link>
      </div>
    </div>
  );
};
