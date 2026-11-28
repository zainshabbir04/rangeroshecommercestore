import React, { useEffect } from 'react';
import { Sparkles } from 'lucide-react';

export const ComingSoonBannerOnly: React.FC = () => {
  useEffect(() => {
    document.title = 'Rang e Rosh | Luxury Pret Collection — Coming Soon';
  }, []);

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-[#1B0720] via-[#3A1042] to-[#161F33] text-[#FAF6F0] flex items-center justify-center p-4 sm:p-8 relative overflow-hidden select-none">
      {/* Subtle luxury radial gold glow & ornamental frame */}
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 35%, rgba(216, 181, 114, 0.35), transparent 65%)',
        }}
      />

      <div className="relative z-10 w-full max-w-4xl border border-[#D8B572]/40 bg-[#1B0720]/75 backdrop-blur-md rounded-xs px-6 py-14 sm:px-14 sm:py-20 text-center shadow-2xl">
        {/* Inner Gold Hairline Border */}
        <div className="pointer-events-none absolute inset-3 border border-[#D8B572]/20 rounded-xs" />

        {/* Official Rang e Rosh Emblem */}
        <div className="flex justify-center mb-7">
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1 bg-gradient-to-tr from-[#B8862D] via-[#F2D59B] to-[#B8862D] shadow-xl">
            <img
              src="/assets/logo/rang-e-rosh-logo-v2.jpg"
              alt="Rang e Rosh"
              className="w-full h-full object-cover rounded-full"
            />
          </div>
        </div>

        {/* Brand Name */}
        <p className="text-[11px] sm:text-xs uppercase tracking-[0.38em] text-[#D8B572] font-semibold mb-2">
          Official Store • Pakistan
        </p>
        <h1 className="font-serif-editorial text-4xl sm:text-6xl md:text-7xl font-bold tracking-[0.14em] text-[#FAF6F0] uppercase mb-3">
          Rang e Rosh
        </h1>
        <p className="text-xs sm:text-sm uppercase tracking-[0.28em] text-[#E5D9C5]/80 mb-10">
          Ladies Stitched Suits — Luxury Pret Collection
        </p>

        {/* Ornamental Divider */}
        <div className="flex items-center justify-center gap-4 max-w-md mx-auto mb-10">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#D8B572]/60" />
          <Sparkles className="w-4 h-4 text-[#D8B572]" />
          <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#D8B572]/60" />
        </div>

        {/* Main Coming Soon Banner Headline */}
        <div className="inline-block px-8 py-4 sm:px-12 sm:py-5 border-2 border-[#D8B572] bg-gradient-to-r from-[#3A1042] via-[#591966] to-[#3A1042] rounded-xs shadow-lg mb-8">
          <span className="font-serif-editorial text-3xl sm:text-5xl md:text-6xl font-bold tracking-[0.22em] text-[#F5DFB0] uppercase">
            Coming Soon
          </span>
        </div>

        <p className="max-w-xl mx-auto text-sm sm:text-base text-[#FAF6F0]/85 leading-relaxed font-light tracking-wide">
          Timeless craftsmanship in every thread. Our signature 2-piece embroidered stitched Pret
          collection is launching shortly.
        </p>
      </div>
    </div>
  );
};

export default ComingSoonBannerOnly;
