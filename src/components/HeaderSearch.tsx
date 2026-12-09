import React, { useState, useRef, useEffect } from 'react';
import { Search, X, ShoppingBag, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Product } from '../types';
import { analytics } from '../services/analyticsService';
import { getRetailPrice, getRetailOriginalPrice, hasRetailDiscount } from '../utils/pricing';
import { getProductPath } from '../utils/productSlug';

interface HeaderSearchProps {
  products: Product[];
  onAddToCart?: (product: Product) => void;
  onSelectComplete?: () => void;
  className?: string;
}

export const HeaderSearch: React.FC<HeaderSearchProps> = ({
  products,
  onAddToCart,
  onSelectComplete,
  className = ''
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filter and rank ALL matching products immediately from the first character typed
  const matchingProducts = React.useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return [];

    const scored: Array<{ product: Product; rank: number }> = [];

    for (const p of products) {
      const name = (p.name || '').toLowerCase();
      const nameBN = (p.nameBN || '').toLowerCase();
      const brand = (p.brand || '').toLowerCase();
      const category = (p.category || '').toLowerCase();
      const barcode = (p.barcode || '').toLowerCase();

      let rank = -1;

      if (name.startsWith(query) || nameBN.startsWith(query)) {
        rank = 0;
      } else if (
        name.split(/[\s\-_/()]+/).some((word) => word.startsWith(query)) ||
        nameBN.split(/[\s\-_/()]+/).some((word) => word.startsWith(query))
      ) {
        rank = 1;
      } else if (name.includes(query) || nameBN.includes(query)) {
        rank = 2;
      } else if (brand.startsWith(query)) {
        rank = 3;
      } else if (brand.includes(query)) {
        rank = 4;
      } else if (category.includes(query) || barcode.includes(query)) {
        rank = 5;
      }

      if (rank !== -1) {
        scored.push({ product: p, rank });
      }
    }

    scored.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return (a.product.name || '').localeCompare(b.product.name || '');
    });

    return scored.map((entry) => entry.product);
  }, [products, searchTerm]);

  const handleSelectProduct = (product: Product) => {
    if (searchTerm.trim()) {
      analytics.trackSearch(searchTerm.trim());
    }
    setIsOpen(false);
    setSearchTerm('');
    onSelectComplete?.();
    navigate(getProductPath(product));
  };

  const handleClear = () => {
    setSearchTerm('');
    setIsOpen(false);
    if (inputRef.current) inputRef.current.focus();
  };

  return (
    <div ref={dropdownRef} className={`relative w-full max-w-md ${className}`}>
      {/* Text-Only Search Input Box */}
      <div className="relative flex items-center">
        <Search className="absolute left-3.5 text-rose-400 w-4 h-4 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={searchTerm}
          onChange={(e) => {
            const val = e.target.value;
            setSearchTerm(val);
            setIsOpen(val.trim().length > 0);
          }}
          onFocus={() => {
            if (searchTerm.trim().length > 0) setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
            } else if (e.key === 'Enter' && searchTerm.trim()) {
              analytics.trackSearch(searchTerm.trim());
              setIsOpen(false);
              onSelectComplete?.();
              navigate(`/shop?search=${encodeURIComponent(searchTerm.trim())}`);
            }
          }}
          placeholder="Search products, brands, barcode..."
          className="w-full bg-slate-50 hover:bg-rose-50/20 focus:bg-white border border-rose-100 hover:border-rose-300 focus:border-rose-500 rounded-xl pl-9 pr-9 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 outline-none transition-all shadow-2xs focus:shadow-md"
        />

        {/* Clear Button */}
        {searchTerm && (
          <div className="absolute right-2 flex items-center">
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-slate-400 hover:text-slate-600 rounded-md transition-colors cursor-pointer"
              title="Clear search"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Live Dropdown Selector Overlay — Shows ALL Matching Products */}
      {isOpen && searchTerm.trim() !== '' && (
        <div className="absolute top-full left-0 md:left-auto right-0 md:min-w-[360px] lg:min-w-[400px] mt-2 bg-white rounded-2xl shadow-xl border border-rose-100 overflow-hidden z-50 animate-fadeIn">
          {/* Dropdown Header */}
          <div className="px-4 py-2 bg-rose-50/60 border-b border-rose-100 flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold text-rose-700 flex items-center gap-1">
              <Search className="w-3.5 h-3.5" /> Matching Products ({matchingProducts.length})
            </span>
            <span className="text-[10px] text-slate-400 font-medium">Click to view</span>
          </div>

          {/* Result List */}
          {matchingProducts.length > 0 ? (
            <div className="max-h-[65vh] sm:max-h-96 overflow-y-auto divide-y divide-slate-100">
              {matchingProducts.map((product) => (
                <div
                  key={product.id}
                  onClick={() => handleSelectProduct(product)}
                  className="p-3 hover:bg-rose-50/50 cursor-pointer transition-colors flex items-center gap-3 group"
                >
                  <img
                    src={product.image || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=200'}
                    alt={product.name}
                    className="w-12 h-12 object-cover rounded-xl bg-slate-100 border border-slate-200 shrink-0 group-hover:scale-105 transition-transform"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider bg-rose-50 px-1.5 py-0.2 rounded border border-rose-100">
                        {product.brand}
                      </span>
                      <span className="text-[10px] text-slate-400 truncate">
                        • {product.category}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold text-slate-800 truncate group-hover:text-rose-600 transition-colors">
                      {product.name}
                    </h4>
                    {product.nameBN && (
                      <p className="text-[11px] text-slate-500 font-bn truncate">
                        {product.nameBN}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs font-black text-rose-600">
                        ৳{getRetailPrice(product).toLocaleString()}
                      </span>
                      {hasRetailDiscount(product) && (
                        <span className="text-[10px] text-slate-400 line-through">
                          ৳{getRetailOriginalPrice(product).toLocaleString()}
                        </span>
                      )}
                      <span className={`text-[10px] font-medium px-1.5 py-0.2 rounded ${
                        product.stock > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                      }`}>
                        {product.stock > 0 ? `${product.stock} available` : 'Out of Stock'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {onAddToCart && product.stock > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToCart(product);
                          setIsOpen(false);
                          setSearchTerm('');
                          onSelectComplete?.();
                        }}
                        className="p-1.5 bg-rose-500 hover:bg-rose-600 text-white rounded-lg transition-colors shadow-2xs cursor-pointer"
                        title="Add to Cart"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-rose-500 group-hover:translate-x-0.5 transition-all" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* Empty State */
            <div className="p-6 text-center space-y-1.5">
              <p className="text-xs font-semibold text-slate-700">No products matched "{searchTerm}"</p>
              <p className="text-[11px] text-slate-500">
                Try searching by product name, brand (COSRX, Anua), category, or barcode.
              </p>
            </div>
          )}

          {/* Footer view all link */}
          {matchingProducts.length > 0 && (
            <div
              onClick={() => {
                setIsOpen(false);
                onSelectComplete?.();
                navigate(`/shop?search=${encodeURIComponent(searchTerm.trim())}`);
              }}
              className="p-2 bg-slate-50 hover:bg-rose-50/80 border-t border-slate-100 text-center text-xs text-rose-600 font-bold cursor-pointer transition-colors flex items-center justify-center gap-1"
            >
              <span>View all results for "{searchTerm.trim()}" in Shop</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
