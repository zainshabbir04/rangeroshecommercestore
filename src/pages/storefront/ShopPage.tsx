import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sparkles, X, Search } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductCard } from '../../components/storefront/ProductCard';
import { matchesWholeWordProductSearch } from '../../constants/store';
import { isProductInStock, isProductSoldOut } from '../../utils/inventory';
import { trackEvent } from '../../lib/metaPixel';

const SUIT_COLOR_CHIPS = [
  { label: 'All Suits', isAll: true, query: '', dot: 'bg-gradient-to-r from-[#3A1042] via-[#B8862D] to-[#2E6F73]' },
  { label: 'Anna Black', query: 'Anna Black', dot: 'bg-[#18181B]' },
  { label: 'Hazel Red', query: 'Hazel Red', dot: 'bg-[#8C1D2E]' },
  { label: 'Olivia Green', query: 'Olivia Green', dot: 'bg-[#4A5335]' },
  { label: 'Orchid Purple', query: 'Orchid Purple', dot: 'bg-[#3A1042]' },
  { label: 'Sabz Emerald', query: 'Sabz Emerald', dot: 'bg-[#0F5243]' },
  { label: 'Zayna Mustard', query: 'Zayna Mustard', dot: 'bg-[#D99B26]' },
  { label: 'Arabic Midnight Navy', query: 'Arabic Midnight Navy', dot: 'bg-[#121D3D]' },
  { label: 'Ciel Midnight Navy', query: 'Ciel Midnight Navy', dot: 'bg-[#1B2B54]' },
  { label: 'Green Glaze Olive', query: 'Green Glaze Olive', dot: 'bg-[#4E5A28]' },
];

export const ShopPage: React.FC = () => {
  const { products, loading } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialSearch = searchParams.get('search') || '';
  const initialSort = searchParams.get('sort') || 'featured';
  const initialCategory = searchParams.get('category') || 'All';

  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>(
    'all'
  );
  const [sortBy, setSortBy] = useState(initialSort);
  const lastTrackedSearchRef = useRef<string>('');

  useEffect(() => {
    const q = searchParams.get('search') || '';
    const trimmed = q.trim();
    setSearchTerm(q);
    if (trimmed && lastTrackedSearchRef.current.toLowerCase() !== trimmed.toLowerCase()) {
      lastTrackedSearchRef.current = trimmed;
      trackEvent('Search', { search_string: trimmed });
    } else if (!trimmed) {
      lastTrackedSearchRef.current = '';
    }
    const s = searchParams.get('sort');
    if (s !== null) setSortBy(s);
  }, [searchParams]);

  const filteredProducts = useMemo(() => {
    let list = [...products];

    if (selectedCategory !== 'All') {
      list = list.filter((p) => p.category === selectedCategory);
    }

    if (availabilityFilter === 'in_stock') {
      list = list.filter((p) => isProductInStock(p));
    } else if (availabilityFilter === 'out_of_stock') {
      list = list.filter((p) => isProductSoldOut(p));
    }

    if (searchTerm.trim()) {
      list = list.filter((p) => matchesWholeWordProductSearch(p, searchTerm));
    }

    if (sortBy === 'price_asc') {
      list.sort((a, b) => a.effective_price - b.effective_price);
    } else if (sortBy === 'price_desc') {
      list.sort((a, b) => b.effective_price - a.effective_price);
    } else if (sortBy === 'name_asc') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === 'newest') {
      list.sort((a, b) => b.id - a.id);
    }

    return list;
  }, [products, selectedCategory, availabilityFilter, searchTerm, sortBy]);

  const clearFilters = () => {
    setSearchTerm('');
    setSelectedCategory('All');
    setAvailabilityFilter('all');
    setSortBy('featured');
    setSearchParams({});
  };

  return (
    <div className="pt-6 sm:pt-8 space-y-8 sm:space-y-10 animate-page-enter">
      {/* 1. ANIMATED PRET COLLECTION PRODUCT SHOWCASE */}
      <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
        <div className="relative bg-gradient-to-b from-white via-[#FAF6F0]/90 to-white border border-[#D8B572]/60 rounded-2xl p-3 sm:p-8 shadow-[0_14px_40px_-14px_rgba(58,16,66,0.14)] overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#3A1042] via-[#B8862D] to-[#8C2D56]" />

          {searchTerm.trim() && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FAF6F0] border border-[#E5D9C5]">
              <div className="flex items-center gap-2 text-sm text-[#161F33]">
                <Search className="w-4 h-4 text-[#B8862D] shrink-0" />
                {loading ? (
                  <p className="font-medium text-[#161F33]/75">
                    Searching for &ldquo;<strong className="text-[#3A1042]">{searchTerm.trim()}</strong>
                    &rdquo;...
                  </p>
                ) : (
                  <p className="font-medium">
                    Results for &ldquo;<strong className="text-[#3A1042]">{searchTerm.trim()}</strong>
                    &rdquo; ({filteredProducts.length})
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#3A1042]/25 text-[#3A1042] hover:bg-[#3A1042] hover:text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear search</span>
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <div
                  key={n}
                  className="aspect-[3/4] bg-[#F3ECE0] animate-pulse rounded-xl border border-[#E5D9C5]"
                />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-14 text-center space-y-4">
              <h2 className="font-serif-editorial text-3xl font-bold text-[#161F33]">
                No suits found
              </h2>
              <p className="text-sm text-[#161F33]/70 max-w-md mx-auto">
                {searchTerm.trim()
                  ? `No suits matched "${searchTerm.trim()}". Clear your search to explore all ${products.length || 9} stitched ensembles.`
                  : `Reset your filter to view all ${products.length || 9} signature ensembles in the Rang e Rosh Pret Collection.`}
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="px-6 py-2.5 bg-gradient-to-r from-[#3A1042] to-[#561961] text-white text-xs font-bold uppercase tracking-wider rounded-full hover:from-[#8C2D56] hover:to-[#681B3C] cursor-pointer shadow-md"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7">
              {filteredProducts.map((product, idx) => (
                <ProductCard key={product.id} product={product} index={idx} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. LUXURY ROYAL COUTURE PRET COLLECTION BANNER (Below Products, Above Footer) */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#200626] via-[#3A1042] to-[#12192B] text-[#FAF6F0] border-t-2 border-b-2 border-[#B8862D]">
        {/* Ambient Decorative Glows */}
        <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#8C2D56]/30 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-[#B8862D]/25 blur-3xl pointer-events-none" />

        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-8 sm:py-12 relative z-10 text-center space-y-4 sm:space-y-5">
          <div className="feature-pill-animated inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 border border-[#D8B572]/60 text-[#F7E3B5] text-[10px] sm:text-[11px] font-bold tracking-[0.2em] uppercase">
            <Sparkles className="w-3.5 h-3.5 text-[#D8B572] animate-pulse" />
            <span>Rang e Rosh • Official Pret Collection</span>
            <Sparkles className="w-3.5 h-3.5 text-[#D8B572] animate-pulse" />
          </div>

          <h1 className="wordmark-3d font-serif-editorial text-3xl sm:text-6xl font-bold text-white leading-tight">
            Ladies Stitched <span className="italic font-normal text-[#F7E3B5]">Pret</span> Collection
          </h1>

          <div className="collection-gold-line mx-auto rounded-full" />

          <p className="text-xs sm:text-sm text-[#FAF6F0]/80 max-w-2xl mx-auto leading-relaxed">
            Explore our signature 2-piece stitched embroidered dresses crafted with high-density
            seam construction, antique gold tilla, and Premium Cambric Fabric.
          </p>

          {/* Interactive Suit Color / Name Quick Filter Chips */}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            {SUIT_COLOR_CHIPS.map((chip) => {
              const isSelected = searchTerm.trim().toLowerCase() === chip.query.toLowerCase();
              const chipLabel = chip.isAll ? `All ${products.length || 9} Suits` : chip.label;
              return (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    setSearchTerm(chip.query);
                    if (chip.query) {
                      setSearchParams({ search: chip.query });
                    } else {
                      setSearchParams({});
                    }
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`px-3 sm:px-3.5 py-1.5 rounded-full text-[10px] sm:text-[11px] font-bold tracking-wider uppercase flex items-center gap-2 transition-all duration-300 cursor-pointer border ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#B8862D] to-[#9E6F1E] text-white border-[#F7E3B5] shadow-[0_6px_18px_rgba(184,134,45,0.45)] scale-105'
                      : 'bg-white/10 text-[#FAF6F0]/90 border-white/20 hover:bg-white/20 hover:border-[#D8B572]/60'
                  }`}
                >
                  <span className={`w-3 h-3 rounded-full border border-white/60 ${chip.dot}`} />
                  <span>{chipLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
