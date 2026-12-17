import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShoppingBag } from 'lucide-react';
import { CONTACT } from '../../constants/store';

interface NotFoundPageProps {
  title?: string;
  message?: string;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  title = 'Page Not Found',
  message = "We couldn't find the page or stitched ensemble you were looking for. It may have moved or the link may be incorrect.",
}) => {
  return (
    <section className="max-w-3xl mx-auto px-4 sm:px-6 py-20 sm:py-28 text-center">
      <div className="bg-white border border-[#E5D9C5] rounded-3xl p-8 sm:p-14 shadow-sm space-y-6">
        <span className="inline-block px-4 py-1.5 rounded-full bg-[#3A1042]/10 border border-[#B8862D]/40 text-xs font-bold tracking-[0.22em] uppercase text-[#8C2D56]">
          404 • Not Found
        </span>

        <h1 className="font-serif-editorial text-4xl sm:text-5xl font-bold text-[#161F33]">
          {title}
        </h1>

        <p className="text-sm sm:text-base text-[#161F33]/75 max-w-xl mx-auto leading-relaxed">
          {message}
        </p>

        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/shop"
            className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#3A1042] hover:bg-[#8C2D56] text-[#FAF6F0] text-xs font-bold tracking-[0.16em] uppercase rounded-full transition-colors shadow-sm"
          >
            <ShoppingBag className="w-4 h-4 text-[#D8B572]" />
            <span>Back to collection</span>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-2 px-6 py-3.5 border border-[#3A1042]/30 text-[#3A1042] hover:bg-[#F3ECE0] text-xs font-bold tracking-[0.14em] uppercase rounded-full transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Go to Home</span>
          </Link>
        </div>

        <p className="text-xs text-[#161F33]/60 pt-4 border-t border-[#E5D9C5]/80">
          Need help finding a suit? Call or WhatsApp us at{' '}
          <a href={CONTACT.callTelHref} className="font-semibold text-[#3A1042] hover:underline">
            {CONTACT.callDisplay}
          </a>
          .
        </p>
      </div>
    </section>
  );
};
